// App state, offline queue and synchronisation with Supabase.
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js'
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import { useSyncExternalStore } from 'react'
import { applyOps, newId } from './logic'
import type { Floor, NewTask, Op, QueuedOp, Snapshot, Task, TaskPatch } from './types'

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as
  | string
  | undefined

export const configured = !!(URL_ && KEY)

export const supabase: SupabaseClient | null = configured
  ? createClient(URL_!, KEY!, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'cleaning-auth' },
    })
  : null

const STORE_KEY = 'cleaning-state-v1'

export type Phase = 'loading' | 'unconfigured' | 'setup' | 'choose_profile' | 'ready'

interface Persisted {
  snapshot: Snapshot
  outbox: QueuedOp[]
  profileId: string | null
  undoStack: string[]
}

export interface AppState {
  phase: Phase
  snapshot: Snapshot // last synced data + queued changes
  synced: Snapshot
  outbox: QueuedOp[]
  profileId: string | null
  undoStack: string[]
  online: boolean
  syncing: boolean
  lastSyncOk: string | null
  error: string | null
  /** set after the first successful pull in this app session */
  freshAt: number
}

const emptySnapshot: Snapshot = {
  household: null,
  profiles: [],
  tasks: [],
  completions: [],
  conflicts: [],
  pulledAt: null,
}

let state: AppState = {
  phase: 'loading',
  snapshot: emptySnapshot,
  synced: emptySnapshot,
  outbox: [],
  profileId: null,
  undoStack: [],
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  syncing: false,
  lastSyncOk: null,
  error: null,
  freshAt: 0,
}

const listeners = new Set<() => void>()

function emit(next: Partial<AppState>) {
  state = { ...state, ...next }
  if ('synced' in next || 'outbox' in next) {
    state.snapshot = applyOps(state.synced, state.outbox)
  }
  listeners.forEach((l) => l())
}

export function useApp(): AppState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

export function getState() {
  return state
}

let persistTimer: number | undefined
function persist() {
  window.clearTimeout(persistTimer)
  const data: Persisted = {
    snapshot: state.synced,
    outbox: state.outbox,
    profileId: state.profileId,
    undoStack: state.undoStack,
  }
  // Queue writes go out right away so nothing is lost if the app is closed.
  void idbSet(STORE_KEY, data)
}

// ---------------------------------------------------------------------------
// Errors

function isNetworkError(err: unknown): boolean {
  if (!navigator.onLine) return true
  const e = err as { message?: string; code?: string; status?: number; name?: string }
  const msg = `${e?.name ?? ''} ${e?.message ?? ''}`
  if (/fetch|network|load failed|timed? ?out|abort/i.test(msg)) return true
  if (e?.code === '' || e?.code === undefined) return true
  if (e?.status === 0 || (e?.status !== undefined && e.status >= 500)) return true
  return false
}

function friendly(err: unknown): string {
  const m = (err as { message?: string })?.message ?? String(err)
  if (m.includes('invalid_code')) return 'That invitation code is not valid.'
  if (m.includes('already_in_household')) return 'This phone is already part of a household.'
  if (m.includes('pin_must_be')) return 'The PIN must be 4 to 8 digits.'
  if (m.includes('Anonymous sign-ins are disabled'))
    return 'Anonymous sign-ins are switched off in Supabase (Authentication → Sign In / Providers).'
  return m
}

// ---------------------------------------------------------------------------
// Startup

let started = false

export async function start() {
  if (started) return
  started = true
  if (!supabase) {
    emit({ phase: 'unconfigured' })
    return
  }
  window.addEventListener('online', () => {
    emit({ online: true })
    void sync()
  })
  window.addEventListener('offline', () => emit({ online: false }))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void sync()
  })
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void sync()
  }, 60_000)

  const saved = (await idbGet(STORE_KEY)) as Persisted | undefined
  if (saved) {
    emit({
      synced: saved.snapshot,
      outbox: saved.outbox ?? [],
      profileId: saved.profileId,
      undoStack: saved.undoStack ?? [],
    })
  }
  const { data } = await supabase.auth.getSession()
  if (!data.session) {
    emit({ phase: 'setup' })
    return
  }
  if (saved?.snapshot.household && saved.profileId) {
    emit({ phase: 'ready' })
    subscribeRealtime(saved.snapshot.household.id)
    void sync()
    return
  }
  // Signed in but nothing stored on this phone yet: ask the server.
  try {
    await pull()
    const s = state.synced
    if (!s.household) emit({ phase: 'setup' })
    else if (!state.profileId) emit({ phase: 'choose_profile' })
    else {
      emit({ phase: 'ready' })
      subscribeRealtime(s.household.id)
    }
  } catch (e) {
    emit({ phase: 'setup', error: friendly(e) })
  }
}

async function ensureSession() {
  const { data } = await supabase!.auth.getSession()
  if (data.session) return
  const { error } = await supabase!.auth.signInAnonymously()
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Household setup (needs internet)

export async function createHousehold(name: string, myName: string, otherName: string) {
  await ensureSession()
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Amsterdam'
  const { data, error } = await supabase!.rpc('create_household', {
    p_name: name,
    p_my_name: myName,
    p_other_name: otherName,
    p_timezone: tz,
  })
  if (error) throw new Error(friendly(error))
  emit({ profileId: (data as { profile_id: string }).profile_id })
  await pull()
  persist()
  emit({ phase: 'ready' })
  subscribeRealtime(state.synced.household!.id)
}

export async function joinHousehold(code: string) {
  await ensureSession()
  const { error } = await supabase!.rpc('join_household', { p_code: code })
  if (error) throw new Error(friendly(error))
  emit({ profileId: null })
  await pull()
  persist()
  emit({ phase: 'choose_profile' })
}

/** Returns false when the PIN was wrong. */
export async function selectProfile(profileId: string, pin: string | null): Promise<boolean> {
  const { data, error } = await supabase!.rpc('select_profile', {
    p_profile_id: profileId,
    p_pin: pin,
  })
  if (error) throw new Error(friendly(error))
  if (!data) return false
  emit({ profileId, undoStack: [] })
  persist()
  emit({ phase: 'ready' })
  if (state.synced.household) subscribeRealtime(state.synced.household.id)
  void sync()
  return true
}

export function switchProfile() {
  emit({ phase: 'choose_profile' })
}

export function cancelSwitchProfile() {
  if (state.profileId) emit({ phase: 'ready' })
}

export async function setPin(pin: string | null) {
  const { error } = await supabase!.rpc('set_pin', { p_pin: pin })
  if (error) throw new Error(isNetworkError(error) ? 'You need an internet connection for this.' : friendly(error))
  await pull()
}

export async function addProfile(name: string) {
  const { error } = await supabase!.rpc('add_profile', { p_name: name })
  if (error) throw new Error(isNetworkError(error) ? 'You need an internet connection for this.' : friendly(error))
  await pull()
}

export async function renameProfile(id: string, name: string) {
  const { error } = await supabase!.rpc('rename_profile', { p_profile_id: id, p_name: name })
  if (error) throw new Error(isNetworkError(error) ? 'You need an internet connection for this.' : friendly(error))
  await pull()
}

/** Removes this phone's data and sign-in (the household itself stays). */
export async function leaveOnThisPhone() {
  await supabase!.auth.signOut().catch(() => undefined)
  await idbDel(STORE_KEY)
  localStorage.removeItem('cleaning-auth')
  location.reload()
}

// ---------------------------------------------------------------------------
// Queueing changes

type OpInput = Op extends infer O ? (O extends Op ? Omit<O, 'id'> & { id?: string } : never) : never

function enqueue(op: OpInput) {
  const queued = { ...op, id: op.id ?? newId(), profileId: state.profileId! } as QueuedOp
  emit({ outbox: [...state.outbox, queued] })
  persist()
  scheduleSync(50)
  return queued
}

export function completeTask(taskId: string) {
  const t = state.snapshot.tasks.find((x) => x.id === taskId)
  if (!t) return
  const id = newId()
  enqueue({
    kind: 'complete',
    id,
    taskId,
    at: new Date().toISOString(),
    seen: t.last_completed_at,
  })
  emit({ undoStack: [...state.undoStack, id].slice(-30) })
  persist()
  return id
}

/** Undoes the most recent completion made on this phone. Returns the task name. */
export function undoLast(): string | null {
  const stack = state.undoStack.slice()
  while (stack.length) {
    const id = stack.pop()!
    const c = state.snapshot.completions.find((x) => x.id === id)
    if (!c) continue
    const name = state.snapshot.tasks.find((t) => t.id === c.task_id)?.name ?? null
    emit({ undoStack: stack })
    enqueue({ kind: 'undo', completionId: id })
    return name
  }
  emit({ undoStack: stack })
  persist()
  return null
}

export function canUndo(s: AppState): boolean {
  return s.undoStack.some((id) => s.snapshot.completions.some((c) => c.id === id))
}

export function updateTask(task: Task, patch: TaskPatch) {
  const base: TaskPatch = {}
  for (const k of Object.keys(patch) as (keyof TaskPatch)[]) {
    ;(base as Record<string, unknown>)[k] = task[k]
  }
  enqueue({ kind: 'update_task', taskId: task.id, patch, base })
}

export function createTask(task: Omit<NewTask, 'id' | 'created_at'>) {
  const id = newId()
  enqueue({ kind: 'create_task', task: { ...task, id, created_at: new Date().toISOString() } })
  return id
}

export function deleteTaskForever(taskId: string) {
  enqueue({ kind: 'delete_task', taskId })
}

export function resolveDouble(taskId: string, keepBoth: boolean) {
  enqueue({ kind: 'resolve_double', taskId, keepBoth })
}

export function resolveConflict(conflictId: string, useOther: boolean) {
  enqueue({ kind: 'resolve_conflict', conflictId, useOther })
}

export function markActivityViewed(until: string) {
  enqueue({ kind: 'mark_viewed', until })
}

export function updateHousehold(p: {
  name?: string
  floorColors?: Record<Floor, string>
  defaultInterval?: number
}) {
  enqueue({
    kind: 'update_household',
    name: p.name ?? null,
    floorColors: p.floorColors ?? null,
    defaultInterval: p.defaultInterval ?? null,
  })
}

// ---------------------------------------------------------------------------
// Sync

let syncTimer: number | undefined
function scheduleSync(ms: number) {
  window.clearTimeout(syncTimer)
  syncTimer = window.setTimeout(() => void sync(), ms)
}

let running: Promise<void> | null = null
let again = false

export function sync(): Promise<void> {
  if (!supabase || state.phase === 'unconfigured') return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    emit({ syncing: true })
    try {
      let ok = true
      do {
        again = false
        ok = await flush()
        if (!ok) break
        await pull()
      } while (again)
      if (ok) emit({ online: true, lastSyncOk: new Date().toISOString(), error: null })
    } catch (e) {
      if (isNetworkError(e)) emit({ online: false })
      else emit({ error: friendly(e) })
    } finally {
      emit({ syncing: false })
      running = null
      // Something asked for a sync while this one was busy (e.g. back online): run again.
      if (again) {
        again = false
        scheduleSync(200)
      }
    }
  })()
  return running
}

async function rpcFor(op: QueuedOp) {
  const sb = supabase!
  switch (op.kind) {
    case 'create_task':
      return sb.rpc('create_task', { p_task: op.task })
    case 'update_task':
      return sb.rpc('update_task', { p_task_id: op.taskId, p_patch: op.patch, p_base: op.base })
    case 'complete':
      return sb.rpc('complete_task', {
        p_completion_id: op.id,
        p_task_id: op.taskId,
        p_completed_at: op.at,
        p_seen_last_completed_at: op.seen,
      })
    case 'undo':
      return sb.rpc('undo_completion', { p_completion_id: op.completionId })
    case 'resolve_double':
      return sb.rpc('resolve_double_completion', { p_task_id: op.taskId, p_keep_both: op.keepBoth })
    case 'resolve_conflict':
      return sb.rpc('resolve_task_conflict', { p_conflict_id: op.conflictId, p_use_other: op.useOther })
    case 'delete_task':
      return sb.rpc('delete_task_permanently', { p_task_id: op.taskId })
    case 'mark_viewed':
      return sb.rpc('mark_activity_viewed', { p_until: op.until })
    case 'update_household':
      return sb.rpc('update_household', {
        p_name: op.name,
        p_floor_colors: op.floorColors,
        p_default_interval: op.defaultInterval,
      })
  }
}

/** Sends queued changes in order. Returns false if it had to stop (offline). */
async function flush(): Promise<boolean> {
  for (;;) {
    const op = state.outbox.find((o) => !o.sent)
    if (!op) return true
    const res = await rpcFor(op)
    const error = res?.error
    if (error) {
      if (isNetworkError(error)) {
        emit({ online: false })
        return false
      }
      if (/JWT|token/i.test(error.message)) {
        await supabase!.auth.refreshSession().catch(() => undefined)
        return false
      }
      if (/no_profile_selected/.test(error.message)) {
        emit({ phase: 'choose_profile' })
        return false
      }
      // The server refused this change; drop it so the queue keeps moving.
      console.warn('Change refused by server', op, error)
      emit({
        outbox: state.outbox.filter((o) => o.id !== op.id),
        error: `A change could not be saved: ${friendly(error)}`,
      })
      persist()
      continue
    }
    emit({ outbox: state.outbox.map((o) => (o.id === op.id ? { ...o, sent: true } : o)) })
    persist()
  }
}

async function pull() {
  const sb = supabase!
  const sentBefore = new Set(state.outbox.filter((o) => o.sent).map((o) => o.id))
  const { data: userData } = await sb.auth.getSession()
  const uid = userData.session?.user.id
  if (!uid) return
  const dev = await sb.from('devices').select('household_id, profile_id').eq('auth_uid', uid).maybeSingle()
  if (dev.error) throw dev.error
  if (!dev.data) {
    emit({ synced: emptySnapshot })
    return
  }
  const hh = dev.data.household_id as string
  const [h, p, t, c, k] = await Promise.all([
    sb.from('households').select('*').eq('id', hh).single(),
    sb
      .from('profiles')
      .select('id, household_id, name, has_pin, last_activity_viewed_at, sort, created_at')
      .eq('household_id', hh)
      .order('sort'),
    sb.from('tasks').select('*').eq('household_id', hh),
    sb.from('completions').select('*').eq('household_id', hh).order('completed_at', { ascending: false }).limit(5000),
    sb.from('task_conflicts').select('*').eq('household_id', hh).eq('resolved', false),
  ])
  for (const r of [h, p, t, c, k]) if (r.error) throw r.error
  const snapshot: Snapshot = {
    household: h.data,
    profiles: p.data ?? [],
    tasks: t.data ?? [],
    completions: c.data ?? [],
    conflicts: k.data ?? [],
    pulledAt: new Date().toISOString(),
  }
  const serverProfile = (dev.data.profile_id as string | null) ?? null
  emit({
    synced: snapshot,
    outbox: state.outbox.filter((o) => !sentBefore.has(o.id)),
    profileId: state.profileId ?? serverProfile,
    freshAt: Date.now(),
  })
  persist()
}

// ---------------------------------------------------------------------------
// Live updates

let channel: RealtimeChannel | null = null
function subscribeRealtime(householdId: string) {
  if (!supabase || channel) return
  const onChange = () => scheduleSync(300)
  channel = supabase.channel(`household-${householdId}`)
  for (const table of ['tasks', 'completions', 'task_conflicts', 'profiles']) {
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter: `household_id=eq.${householdId}` },
      onChange,
    )
  }
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'households', filter: `id=eq.${householdId}` }, onChange)
  channel.subscribe()
}

export function exportBackup() {
  const s = state.snapshot
  const blob = new Blob(
    [
      JSON.stringify(
        {
          exported_at: new Date().toISOString(),
          app: 'Cleaning',
          household: s.household && { ...s.household, invite_code: undefined },
          profiles: s.profiles,
          tasks: s.tasks,
          completions: s.completions,
        },
        null,
        2,
      ),
    ],
    { type: 'application/json' },
  )
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `cleaning-backup-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
