-- =====================================================================
-- Cleaning app: database schema for Supabase
-- Paste this whole file into Supabase → SQL Editor → Run.
-- It is safe to run on an empty project. Requires "Allow anonymous sign-ins".
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table if not exists public.households (
  id            uuid primary key default gen_random_uuid(),
  name          text not null default 'Home' check (length(name) between 1 and 80),
  invite_code   text not null unique,
  timezone      text not null default 'Europe/Amsterdam',
  floor_colors  jsonb not null default
    '{"whole":"#5f6368","first":"#5b7a99","second":"#6b8f71","third":"#a08c6e"}'::jsonb,
  default_interval_days int not null default 14 check (default_interval_days between 1 and 3650),
  created_at    timestamptz not null default now()
);

-- The people in the household (Charlène, Bjorn). "Users" in the spec.
create table if not exists public.profiles (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  name          text not null check (length(name) between 1 and 40),
  pin_hash      text,
  has_pin       boolean generated always as (pin_hash is not null) stored,
  last_activity_viewed_at timestamptz not null default now(),
  sort          int not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists profiles_household_idx on public.profiles(household_id);

-- Each phone signs in anonymously; this links that sign-in to a household
-- and to the profile chosen on that phone.
create table if not exists public.devices (
  auth_uid      uuid primary key,
  household_id  uuid not null references public.households(id) on delete cascade,
  profile_id    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);
create index if not exists devices_household_idx on public.devices(household_id);

create table if not exists public.tasks (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references public.households(id) on delete cascade,
  name               text not null check (length(trim(name)) between 1 and 120),
  description        text not null default '',
  checklist          jsonb not null default '[]'::jsonb,
  icon               text not null default 'sparkles',
  color              text,                       -- null = use the floor colour
  floor              text not null default 'whole'
                       check (floor in ('whole','first','second','third')),
  interval_days      int check (interval_days is null or interval_days between 1 and 3650),
  last_completed_at  timestamptz,
  last_completed_by  uuid references public.profiles(id) on delete set null,
  last_completion_id uuid,
  next_due           date,                       -- null only while interval_days is null
  prioritized        boolean not null default false,
  prioritized_at     timestamptz,
  prioritized_by     uuid references public.profiles(id) on delete set null,
  archived           boolean not null default false,
  archived_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid references public.profiles(id) on delete set null,
  version            int not null default 1
);
create index if not exists tasks_household_idx on public.tasks(household_id, archived, next_due);

create table if not exists public.completions (
  id                     uuid primary key,          -- generated on the phone (idempotent sync)
  household_id           uuid not null references public.households(id) on delete cascade,
  task_id                uuid not null references public.tasks(id) on delete cascade,
  profile_id             uuid references public.profiles(id) on delete set null,
  completed_at           timestamptz not null,       -- when it was ticked on the phone
  created_at             timestamptz not null default now(), -- when it reached the server
  prev_next_due          date,
  prev_last_completed_at timestamptz,
  prev_last_completed_by uuid,
  prev_last_completion_id uuid,
  prev_prioritized       boolean,
  prev_prioritized_at    timestamptz,
  prev_prioritized_by    uuid,
  resulting_next_due     date,
  conflict               boolean not null default false  -- both completed it while offline
);
create index if not exists completions_task_idx on public.completions(task_id, completed_at desc);
create index if not exists completions_household_idx on public.completions(household_id, created_at desc);

create table if not exists public.activity_events (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  profile_id    uuid references public.profiles(id) on delete set null,
  task_id       uuid references public.tasks(id) on delete cascade,
  completion_id uuid references public.completions(id) on delete cascade,
  event_type    text not null,
  created_at    timestamptz not null default now()
);
create index if not exists activity_household_idx on public.activity_events(household_id, created_at desc);

-- Edits to the same field of the same task from two phones at once.
create table if not exists public.task_conflicts (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  task_id       uuid not null references public.tasks(id) on delete cascade,
  field         text not null,
  kept_value    jsonb,
  kept_by       uuid references public.profiles(id) on delete set null,
  other_value   jsonb,
  other_by      uuid references public.profiles(id) on delete set null,
  resolved      boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists task_conflicts_household_idx on public.task_conflicts(household_id, resolved);

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------

create or replace function public.my_household_id() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from public.devices where auth_uid = auth.uid()
$$;

create or replace function public.my_profile_id() returns uuid
language sql stable security definer set search_path = public as $$
  select profile_id from public.devices where auth_uid = auth.uid()
$$;

-- Require a linked household and chosen profile; returns (household, profile, timezone)
create or replace function public._me(out hh uuid, out prof uuid, out tz text)
language plpgsql stable security definer set search_path = public as $$
begin
  select d.household_id, d.profile_id, h.timezone into hh, prof, tz
    from public.devices d join public.households h on h.id = d.household_id
   where d.auth_uid = auth.uid();
  if hh is null then raise exception 'not_in_household' using errcode = 'P0001'; end if;
  if prof is null then raise exception 'no_profile_selected' using errcode = 'P0001'; end if;
end $$;

create or replace function public._new_invite_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..10 loop
      code := code || substr(alphabet, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % 32), 1);
    end loop;
    exit when not exists (select 1 from public.households where invite_code = code);
  end loop;
  return code;
end $$;

create or replace function public._local_date(ts timestamptz, tz text) returns date
language sql immutable as $$ select (ts at time zone tz)::date $$;

-- ---------------------------------------------------------------------
-- Initial task list (spec section 14). Intervals marked TO CONFIRM are null.
-- ---------------------------------------------------------------------
create or replace function public._seed_tasks(p_household uuid, p_tz text) returns void
language plpgsql security definer set search_path = public as $$
declare
  today date := public._local_date(now(), p_tz);
begin
  insert into public.tasks (household_id, name, floor, interval_days, icon, next_due)
  select p_household, t.name, t.floor, t.days, t.icon,
         case when t.days is null then null else today end
  from (values
    ('Clean toilet',                                     'first',  7,    'toilet'),
    ('Clean bathroom mirror',                            'first',  14,   'mirror'),
    ('Clean toilet sink',                                'first',  null, 'sink'),
    ('Dust wall shelves and ceramic shelf',              'first',  12,   'shelf'),
    ('Dust window sills',                                'first',  12,   'window'),
    ('Clean oven',                                       'first',  30,   'oven'),
    ('Clean refrigerator',                               'first',  60,   'fridge'),
    ('Clean freezer',                                    'first',  90,   'freezer'),
    ('Dust stereo furniture and electronic devices',     'first',  14,   'speaker'),
    ('Clean inside kitchen cabinet doors and drawers',   'first',  30,   'cabinet'),
    ('Clean outside kitchen cabinet doors and handles',  'first',  30,   'cabinet'),
    ('Clean oven hood',                                  'first',  45,   'fan'),
    ('Dust both living room furniture pieces and globe', 'first',  20,   'globe'),
    ('Clean bedside tables',                             'second', null, 'bed'),
    ('Clean window sills',                               'second', 12,   'window'),
    ('Clean toilet',                                     'second', 7,    'toilet'),
    ('Clean ceramic bathroom wall',                      'second', 10,   'bath'),
    ('Clean sink',                                       'second', 7,    'sink'),
    ('Dust desk',                                        'second', 10,   'desk'),
    ('Clean light switches',                             'whole',  30,   'switch'),
    ('Dust light fixtures',                              'whole',  60,   'lamp'),
    ('Vacuum stairs',                                    'whole',  null, 'stairs'),
    ('Vacuum first floor',                               'first',  null, 'vacuum'),
    ('Vacuum second floor',                              'second', null, 'vacuum'),
    ('Vacuum third floor',                               'third',  null, 'vacuum'),
    ('Wash floors first floor',                          'first',  null, 'mop'),
    ('Wash floors second floor',                         'second', null, 'mop'),
    ('Wash floors third floor',                          'third',  null, 'mop')
  ) as t(name, floor, days, icon);
end $$;

-- ---------------------------------------------------------------------
-- Household setup
-- ---------------------------------------------------------------------

create or replace function public.create_household(
  p_name text, p_my_name text, p_other_name text, p_timezone text default 'Europe/Amsterdam')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_hh uuid; v_me uuid; v_code text; v_tz text;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.devices where auth_uid = auth.uid()) then
    raise exception 'already_in_household';
  end if;
  v_tz := coalesce(nullif(p_timezone, ''), 'Europe/Amsterdam');
  if not exists (select 1 from pg_timezone_names where name = v_tz) then v_tz := 'Europe/Amsterdam'; end if;
  v_code := public._new_invite_code();
  insert into public.households(name, invite_code, timezone)
    values (coalesce(nullif(trim(p_name), ''), 'Home'), v_code, v_tz) returning id into v_hh;
  insert into public.profiles(household_id, name, sort) values (v_hh, trim(p_my_name), 0) returning id into v_me;
  if coalesce(trim(p_other_name), '') <> '' then
    insert into public.profiles(household_id, name, sort) values (v_hh, trim(p_other_name), 1);
  end if;
  insert into public.devices(auth_uid, household_id, profile_id) values (auth.uid(), v_hh, v_me);
  perform public._seed_tasks(v_hh, v_tz);
  return jsonb_build_object('household_id', v_hh, 'profile_id', v_me, 'invite_code', v_code);
end $$;

create or replace function public.join_household(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_hh uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select id into v_hh from public.households
   where invite_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if v_hh is null then
    perform pg_sleep(0.5);  -- slow down guessing
    raise exception 'invalid_code';
  end if;
  insert into public.devices(auth_uid, household_id) values (auth.uid(), v_hh)
    on conflict (auth_uid) do update set household_id = excluded.household_id,
      profile_id = case when public.devices.household_id = excluded.household_id
                        then public.devices.profile_id else null end;
  return v_hh;
end $$;

create or replace function public.select_profile(p_profile_id uuid, p_pin text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_hash text; v_hh uuid;
begin
  v_hh := public.my_household_id();
  if v_hh is null then raise exception 'not_in_household'; end if;
  select pin_hash into v_hash from public.profiles where id = p_profile_id and household_id = v_hh;
  if not found then raise exception 'unknown_profile'; end if;
  if v_hash is not null and (p_pin is null or extensions.crypt(p_pin, v_hash) <> v_hash) then
    perform pg_sleep(0.5);
    return false;
  end if;
  update public.devices set profile_id = p_profile_id, last_seen_at = now() where auth_uid = auth.uid();
  return true;
end $$;

create or replace function public.add_profile(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_hh uuid := public.my_household_id(); v_id uuid;
begin
  if v_hh is null then raise exception 'not_in_household'; end if;
  if (select count(*) from public.profiles where household_id = v_hh) >= 6 then raise exception 'too_many_profiles'; end if;
  insert into public.profiles(household_id, name, sort)
    values (v_hh, trim(p_name), (select coalesce(max(sort), 0) + 1 from public.profiles where household_id = v_hh))
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.rename_profile(p_profile_id uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set name = trim(p_name)
   where id = p_profile_id and household_id = public.my_household_id();
end $$;

-- Set or clear (p_pin null) the PIN of the profile chosen on this phone.
create or replace function public.set_pin(p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare me record;
begin
  select * into me from public._me();
  if p_pin is not null and p_pin !~ '^[0-9]{4,8}$' then raise exception 'pin_must_be_4_to_8_digits'; end if;
  update public.profiles
     set pin_hash = case when p_pin is null then null else extensions.crypt(p_pin, extensions.gen_salt('bf')) end
   where id = me.prof;
end $$;

create or replace function public.update_household(p_name text, p_floor_colors jsonb, p_default_interval int)
returns void language plpgsql security definer set search_path = public as $$
declare me record;
begin
  select * into me from public._me();
  update public.households set
    name = coalesce(nullif(trim(p_name), ''), name),
    floor_colors = coalesce(p_floor_colors, floor_colors),
    default_interval_days = coalesce(p_default_interval, default_interval_days)
  where id = me.hh;
end $$;

create or replace function public.mark_activity_viewed(p_until timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare me record;
begin
  select * into me from public._me();
  update public.profiles set last_activity_viewed_at = greatest(last_activity_viewed_at, least(p_until, now()))
   where id = me.prof;
end $$;

-- ---------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------

create or replace function public.create_task(p_task jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me record; v_id uuid; v_interval int; v_due date;
begin
  select * into me from public._me();
  v_id := coalesce((p_task->>'id')::uuid, gen_random_uuid());
  if exists (select 1 from public.tasks where id = v_id) then return v_id; end if;  -- already synced
  v_interval := (p_task->>'interval_days')::int;
  v_due := case when v_interval is null then null
                else coalesce((p_task->>'next_due')::date, public._local_date(now(), me.tz)) end;
  insert into public.tasks(id, household_id, name, description, checklist, icon, color, floor,
                           interval_days, next_due, created_at, updated_by)
  values (v_id, me.hh, trim(p_task->>'name'), coalesce(p_task->>'description', ''),
          coalesce(p_task->'checklist', '[]'::jsonb), coalesce(p_task->>'icon', 'sparkles'),
          nullif(p_task->>'color', ''), coalesce(p_task->>'floor', 'whole'),
          v_interval, v_due, coalesce((p_task->>'created_at')::timestamptz, now()), me.prof);
  return v_id;
end $$;

-- Applies a partial update. p_base holds the values this phone saw before editing;
-- if another phone changed the same field meanwhile, the newest edit is kept and the
-- other value is recorded in task_conflicts so the household can choose.
create or replace function public.update_task(p_task_id uuid, p_patch jsonb, p_base jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record; t public.tasks; cur jsonb; k text; v jsonb;
  allowed text[] := array['name','description','checklist','icon','color','floor','interval_days',
                          'next_due','prioritized','archived'];
  v_interval int; v_due date; v_interval_changed boolean := false;
begin
  select * into me from public._me();
  select * into t from public.tasks where id = p_task_id and household_id = me.hh for update;
  if not found then return; end if;  -- deleted meanwhile: nothing to do
  cur := to_jsonb(t);

  for k, v in select * from jsonb_each(p_patch) loop
    if not k = any(allowed) then continue; end if;
    if p_base ? k and (cur->k) is distinct from (p_base->k) and (cur->k) is distinct from v
       and k not in ('prioritized') then
      insert into public.task_conflicts(household_id, task_id, field, kept_value, kept_by, other_value, other_by)
      values (me.hh, t.id, k, v, me.prof, cur->k, t.updated_by);
    end if;
  end loop;

  if p_patch ? 'name' and length(trim(p_patch->>'name')) > 0 then t.name := trim(p_patch->>'name'); end if;
  if p_patch ? 'description' then t.description := coalesce(p_patch->>'description', ''); end if;
  if p_patch ? 'checklist' then t.checklist := coalesce(p_patch->'checklist', '[]'::jsonb); end if;
  if p_patch ? 'icon' then t.icon := coalesce(p_patch->>'icon', t.icon); end if;
  if p_patch ? 'color' then t.color := nullif(p_patch->>'color', ''); end if;
  if p_patch ? 'floor' then t.floor := p_patch->>'floor'; end if;

  if p_patch ? 'interval_days' then
    v_interval := (p_patch->>'interval_days')::int;
    v_interval_changed := v_interval is distinct from t.interval_days;
    t.interval_days := v_interval;
  end if;

  if p_patch ? 'next_due' and t.interval_days is not null then
    t.next_due := coalesce((p_patch->>'next_due')::date, public._local_date(now(), me.tz));
  elsif v_interval_changed then
    if t.interval_days is null then
      t.next_due := null;
    elsif t.last_completed_at is not null then
      t.next_due := public._local_date(t.last_completed_at, me.tz) + t.interval_days;
    else
      t.next_due := coalesce(t.next_due, public._local_date(now(), me.tz));
    end if;
  end if;

  if p_patch ? 'prioritized' then
    if (p_patch->>'prioritized')::boolean and not t.prioritized then
      t.prioritized := true; t.prioritized_at := now(); t.prioritized_by := me.prof;
    elsif not (p_patch->>'prioritized')::boolean then
      t.prioritized := false; t.prioritized_at := null; t.prioritized_by := null;
    end if;
  end if;

  if p_patch ? 'archived' then
    if (p_patch->>'archived')::boolean and not t.archived then
      t.archived := true; t.archived_at := now(); t.prioritized := false; t.prioritized_at := null;
    elsif not (p_patch->>'archived')::boolean then
      t.archived := false; t.archived_at := null;
    end if;
  end if;

  update public.tasks set
    name = t.name, description = t.description, checklist = t.checklist, icon = t.icon, color = t.color,
    floor = t.floor, interval_days = t.interval_days, next_due = t.next_due,
    prioritized = t.prioritized, prioritized_at = t.prioritized_at, prioritized_by = t.prioritized_by,
    archived = t.archived, archived_at = t.archived_at,
    updated_at = now(), updated_by = me.prof, version = t.version + 1
  where id = t.id;
end $$;

create or replace function public.delete_task_permanently(p_task_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me record;
begin
  select * into me from public._me();
  delete from public.tasks where id = p_task_id and household_id = me.hh and archived;
end $$;

-- ---------------------------------------------------------------------
-- Completing, undoing and reconciling
-- ---------------------------------------------------------------------

-- p_seen_last_completed_at: the last completion this phone knew about when the task was
-- ticked. If someone else completed it after that, both records are kept and flagged.
create or replace function public.complete_task(
  p_completion_id uuid, p_task_id uuid, p_completed_at timestamptz, p_seen_last_completed_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me record; t public.tasks; v_at timestamptz; v_conflict boolean := false; v_next date;
begin
  select * into me from public._me();
  if exists (select 1 from public.completions where id = p_completion_id) then
    return jsonb_build_object('status', 'duplicate');
  end if;
  select * into t from public.tasks where id = p_task_id and household_id = me.hh for update;
  if not found then return jsonb_build_object('status', 'task_missing'); end if;

  v_at := least(coalesce(p_completed_at, now()), now());

  -- Someone completed it after what this phone had seen, and that happened
  -- within one interval of this completion → probably the same chore twice.
  if exists (
      select 1 from public.completions c
       where c.task_id = t.id
         and (p_seen_last_completed_at is null or c.completed_at > p_seen_last_completed_at)
         and abs(extract(epoch from (c.completed_at - v_at))) < greatest(coalesce(t.interval_days, 1), 1) * 86400) then
    v_conflict := true;
    update public.completions c set conflict = true
     where c.task_id = t.id
       and (p_seen_last_completed_at is null or c.completed_at > p_seen_last_completed_at);
  end if;

  if t.last_completed_at is null or v_at >= t.last_completed_at then
    v_next := case when t.interval_days is null then null
                   else public._local_date(v_at, me.tz) + t.interval_days end;
    insert into public.completions(id, household_id, task_id, profile_id, completed_at,
      prev_next_due, prev_last_completed_at, prev_last_completed_by, prev_last_completion_id,
      prev_prioritized, prev_prioritized_at, prev_prioritized_by, resulting_next_due, conflict)
    values (p_completion_id, me.hh, t.id, me.prof, v_at,
      t.next_due, t.last_completed_at, t.last_completed_by, t.last_completion_id,
      t.prioritized, t.prioritized_at, t.prioritized_by, v_next, v_conflict);
    update public.tasks set
      last_completed_at = v_at, last_completed_by = me.prof, last_completion_id = p_completion_id,
      next_due = v_next, prioritized = false, prioritized_at = null, prioritized_by = null,
      updated_at = now(), version = version + 1
    where id = t.id;
  else
    -- An older completion arriving late (was offline): keep it in history only.
    insert into public.completions(id, household_id, task_id, profile_id, completed_at, conflict)
    values (p_completion_id, me.hh, t.id, me.prof, v_at, v_conflict);
  end if;

  insert into public.activity_events(household_id, profile_id, task_id, completion_id, event_type)
  values (me.hh, me.prof, t.id, p_completion_id, 'completed');

  return jsonb_build_object('status', case when v_conflict then 'conflict' else 'ok' end);
end $$;

create or replace function public.undo_completion(p_completion_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me record; c public.completions; t public.tasks; latest public.completions;
begin
  select * into me from public._me();
  select * into c from public.completions where id = p_completion_id and household_id = me.hh;
  if not found then return; end if;
  select * into t from public.tasks where id = c.task_id for update;

  delete from public.completions where id = c.id;   -- not kept in history

  if t.last_completion_id = c.id then
    if c.prev_last_completion_id is null
       or exists (select 1 from public.completions where id = c.prev_last_completion_id) then
      update public.tasks set
        next_due = case when interval_days is null then null else c.prev_next_due end,
        last_completed_at = c.prev_last_completed_at,
        last_completed_by = c.prev_last_completed_by,
        last_completion_id = c.prev_last_completion_id,
        prioritized = coalesce(c.prev_prioritized, false),
        prioritized_at = c.prev_prioritized_at,
        prioritized_by = c.prev_prioritized_by,
        updated_at = now(), version = version + 1
      where id = t.id;
    else
      -- The previous completion was removed meanwhile; rebuild from what is left.
      select * into latest from public.completions where task_id = t.id order by completed_at desc limit 1;
      update public.tasks set
        last_completed_at = latest.completed_at, last_completed_by = latest.profile_id,
        last_completion_id = latest.id,
        next_due = case when interval_days is null then null
                        when latest.id is null then coalesce(c.prev_next_due, public._local_date(now(), me.tz))
                        else public._local_date(latest.completed_at, me.tz) + interval_days end,
        prioritized = coalesce(c.prev_prioritized, false), prioritized_at = c.prev_prioritized_at,
        prioritized_by = c.prev_prioritized_by,
        updated_at = now(), version = version + 1
      where id = t.id;
    end if;
  end if;

  -- Clear the conflict flag if only one flagged completion is left.
  update public.completions set conflict = false
   where task_id = t.id and conflict
     and (select count(*) from public.completions where task_id = t.id and conflict) < 2;
end $$;

-- Both phones completed the same task while offline.
-- p_keep_both = true keeps both records; false keeps only the one the schedule is based on.
create or replace function public.resolve_double_completion(p_task_id uuid, p_keep_both boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me record; t public.tasks;
begin
  select * into me from public._me();
  select * into t from public.tasks where id = p_task_id and household_id = me.hh for update;
  if not found then return; end if;
  if not p_keep_both then
    delete from public.completions
     where task_id = t.id and conflict and id is distinct from t.last_completion_id;
  end if;
  update public.completions set conflict = false where task_id = t.id and conflict;
end $$;

create or replace function public.resolve_task_conflict(p_conflict_id uuid, p_use_other boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me record; c public.task_conflicts;
begin
  select * into me from public._me();
  select * into c from public.task_conflicts where id = p_conflict_id and household_id = me.hh and not resolved;
  if not found then return; end if;
  update public.task_conflicts set resolved = true where id = c.id;
  if p_use_other then
    perform public.update_task(c.task_id, jsonb_build_object(c.field, c.other_value), '{}'::jsonb);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Row level security: each phone sees only its own household
-- ---------------------------------------------------------------------

alter table public.households      enable row level security;
alter table public.profiles        enable row level security;
alter table public.devices         enable row level security;
alter table public.tasks           enable row level security;
alter table public.completions     enable row level security;
alter table public.activity_events enable row level security;
alter table public.task_conflicts  enable row level security;

drop policy if exists hh_read on public.households;
create policy hh_read on public.households for select to authenticated using (id = public.my_household_id());
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (household_id = public.my_household_id());
drop policy if exists devices_read on public.devices;
create policy devices_read on public.devices for select to authenticated using (auth_uid = auth.uid());
drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated using (household_id = public.my_household_id());
drop policy if exists completions_read on public.completions;
create policy completions_read on public.completions for select to authenticated using (household_id = public.my_household_id());
drop policy if exists activity_read on public.activity_events;
create policy activity_read on public.activity_events for select to authenticated using (household_id = public.my_household_id());
drop policy if exists conflicts_read on public.task_conflicts;
create policy conflicts_read on public.task_conflicts for select to authenticated using (household_id = public.my_household_id());

-- All writes go through the functions above.
revoke all on public.households, public.profiles, public.devices, public.tasks, public.completions,
              public.activity_events, public.task_conflicts from anon, authenticated;
grant select on public.households, public.devices, public.tasks, public.completions,
                public.activity_events, public.task_conflicts to authenticated;
-- The PIN hash stays hidden.
grant select (id, household_id, name, has_pin, last_activity_viewed_at, sort, created_at)
  on public.profiles to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.my_household_id(), public.my_profile_id(),
  public.create_household(text, text, text, text), public.join_household(text),
  public.select_profile(uuid, text), public.add_profile(text), public.rename_profile(uuid, text),
  public.set_pin(text), public.update_household(text, jsonb, int), public.mark_activity_viewed(timestamptz),
  public.create_task(jsonb), public.update_task(uuid, jsonb, jsonb), public.delete_task_permanently(uuid),
  public.complete_task(uuid, uuid, timestamptz, timestamptz), public.undo_completion(uuid),
  public.resolve_double_completion(uuid, boolean), public.resolve_task_conflict(uuid, boolean)
to authenticated;

-- ---------------------------------------------------------------------
-- Live updates between the two phones
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['households','profiles','tasks','completions','task_conflicts'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
