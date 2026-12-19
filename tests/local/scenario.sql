-- Database scenario test: two phones, completions, undo, offline doubles, conflicts, isolation.
\set ON_ERROR_STOP 1
set role authenticated;
create temp table if not exists ctx(k text primary key, v text);
reset role;
grant all on ctx to authenticated;
set role authenticated;

-- Phone A (Charlène) creates the household
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
insert into ctx select 'code', create_household('Our home', 'Charlène', 'Bjorn')->>'invite_code';
insert into ctx select 'hh', my_household_id()::text;
insert into ctx select 'charlene', my_profile_id()::text;

do $$ declare n int; m int; begin
  select count(*), count(*) filter (where interval_days is null) into n, m from tasks;
  assert n = 28, 'expected 28 seeded tasks, got ' || n;
  assert m = 9, 'expected 9 to confirm, got ' || m;
  assert (select count(*) from tasks where next_due = (now() at time zone 'Europe/Amsterdam')::date) = 19, 'due today';
end $$;

-- Phone B joins with the code and picks Bjorn
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
select join_household((select v from ctx where k='code'));
do $$ begin assert (select count(*) from profiles) = 2, 'B sees 2 profiles'; end $$;
select select_profile((select id from profiles where name='Bjorn'), null);
insert into ctx select 'bjorn', my_profile_id()::text;
do $$ begin assert (select count(*) from tasks) = 28, 'B sees tasks'; end $$;

-- Bjorn sets a PIN; wrong PIN fails, right PIN works
select set_pin('1234');
do $$ begin
  assert not select_profile((select v::uuid from ctx where k='bjorn'), '0000'), 'wrong pin accepted';
  assert select_profile((select v::uuid from ctx where k='bjorn'), '1234'), 'right pin rejected';
end $$;

-- Fridge: completed early by Bjorn → next due = today + 60
insert into ctx select 'fridge', id::text from tasks where name='Clean refrigerator';
select update_task((select v::uuid from ctx where k='fridge'), '{"next_due":"2027-01-09"}', '{}');
select update_task((select v::uuid from ctx where k='fridge'), '{"prioritized":true}', '{}');
do $$ begin assert (select prioritized from tasks where name='Clean refrigerator'), 'prioritized'; end $$;
select complete_task('10000000-0000-0000-0000-000000000001', (select v::uuid from ctx where k='fridge'), now(), null);
do $$ declare t tasks; begin
  select * into t from tasks where name='Clean refrigerator';
  assert t.next_due = (now() at time zone 'Europe/Amsterdam')::date + 60, 'fridge due +60';
  assert not t.prioritized, 'priority cleared after completion';
  assert t.interval_days = 60, 'interval kept';
end $$;
-- idempotent replay
do $$ begin assert (complete_task('10000000-0000-0000-0000-000000000001', (select v::uuid from ctx where k='fridge'), now(), null))->>'status' = 'duplicate'; end $$;

-- Undo restores due date and priority, and removes the record
select undo_completion('10000000-0000-0000-0000-000000000001');
do $$ declare t tasks; begin
  select * into t from tasks where name='Clean refrigerator';
  assert t.next_due = '2027-01-09', 'undo restored due ' || t.next_due;
  assert t.prioritized, 'undo restored priority';
  assert t.last_completed_at is null, 'undo restored last completed';
  assert (select count(*) from completions) = 0, 'undo removed completion';
  assert (select count(*) from activity_events) = 0, 'undo removed activity';
end $$;

-- Both complete the toilet while offline (both saw no previous completion)
insert into ctx select 'toilet', id::text from tasks where name='Clean toilet' and floor='first';
select complete_task('20000000-0000-0000-0000-00000000000b', (select v::uuid from ctx where k='toilet'), now() - interval '2 hours', null);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
do $$ begin
  assert (complete_task('20000000-0000-0000-0000-00000000000a', (select v::uuid from ctx where k='toilet'), now() - interval '3 hours', null))->>'status' = 'conflict', 'double detected';
  assert (select count(*) from completions where conflict) = 2, 'both flagged';
  -- task follows the latest actual completion (Bjorn, 2h ago)
  assert (select last_completed_by from tasks where name='Clean toilet' and floor='first') = (select v::uuid from ctx where k='bjorn'), 'latest wins';
end $$;
select resolve_double_completion((select v::uuid from ctx where k='toilet'), false);
do $$ begin
  assert (select count(*) from completions where task_id=(select v::uuid from ctx where k='toilet')) = 1, 'count once';
  assert (select count(*) from completions where conflict) = 0, 'flags cleared';
end $$;

-- A normal later completion is not a conflict
do $$ begin
  assert (complete_task('20000000-0000-0000-0000-0000000000a2', (select v::uuid from ctx where k='toilet'), now(),
          (select last_completed_at from tasks where id=(select v::uuid from ctx where k='toilet'))))->>'status' = 'ok', 'no false conflict';
end $$;

-- Conflicting edits: both change the oven interval from 30
insert into ctx select 'oven', id::text from tasks where name='Clean oven';
select update_task((select v::uuid from ctx where k='oven'), '{"interval_days":45}', '{"interval_days":30}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
select update_task((select v::uuid from ctx where k='oven'), '{"interval_days":21}', '{"interval_days":30}');
do $$ begin
  assert (select interval_days from tasks where name='Clean oven') = 21, 'latest edit kept';
  assert (select count(*) from task_conflicts where not resolved and other_value = '45') = 1, 'conflict recorded';
end $$;
select resolve_task_conflict((select id from task_conflicts limit 1), true);
do $$ begin assert (select interval_days from tasks where name='Clean oven') = 45, 'use other'; end $$;

-- Setting an interval on a TO CONFIRM task makes it due today
select update_task((select id from tasks where name='Vacuum stairs'), '{"interval_days":7}', '{"interval_days":null}');
do $$ begin assert (select next_due from tasks where name='Vacuum stairs') = (now() at time zone 'Europe/Amsterdam')::date, 'stairs due'; end $$;

-- Archive, restore, permanent delete
select update_task((select id from tasks where name='Dust desk'), '{"archived":true}', '{}');
select delete_task_permanently((select id from tasks where name='Clean sink'));  -- not archived: ignored
do $$ begin assert (select count(*) from tasks where name='Clean sink') = 1, 'non-archived not deleted'; end $$;
select delete_task_permanently((select id from tasks where name='Dust desk'));
do $$ begin assert (select count(*) from tasks where name='Dust desk') = 0, 'archived deleted'; end $$;

-- Create task (idempotent)
select create_task('{"id":"30000000-0000-0000-0000-000000000001","name":"Water plants","floor":"third","interval_days":5,"icon":"plant"}');
select create_task('{"id":"30000000-0000-0000-0000-000000000001","name":"Water plants","floor":"third","interval_days":5,"icon":"plant"}');
do $$ begin assert (select count(*) from tasks where name='Water plants') = 1, 'create idempotent'; end $$;

-- Isolation: a stranger sees nothing and cannot write
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000cc"}', false);
do $$ begin
  assert (select count(*) from tasks) = 0, 'stranger sees tasks';
  assert (select count(*) from profiles) = 0, 'stranger sees profiles';
  begin perform update_task((select v::uuid from ctx where k='oven'), '{"name":"hacked"}', '{}'); assert false, 'stranger wrote';
  exception when others then null; end;
  begin perform join_household('WRONGCODE1'); assert false, 'bad code accepted';
  exception when others then null; end;
end $$;
do $$ begin
  begin insert into tasks(household_id, name) values ((select v::uuid from ctx where k='hh'), 'x'); assert false, 'direct insert allowed';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
do $$ begin
  begin perform pin_hash from profiles; assert false, 'pin hash readable';
  exception when insufficient_privilege then null; end;
end $$;
select 'ALL SCENARIO CHECKS PASSED' as result;
