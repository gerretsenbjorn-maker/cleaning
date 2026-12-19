// Pure functions: apply queued changes on top of the last synced data, and sort tasks.
// The server applies the same rules (supabase/schema.sql); this mirror lets the
// phone show the result immediately, also when offline.
import { addDays, dateOf, diffDays, localDate } from './dates'
import type { Completion, Floor, QueuedOp, Snapshot, Task, TaskPatch } from './types'

function patchTask(t: Task, patch: TaskPatch, profileId: string, now: string): Task {
  const n: Task = { ...t }
  if (patch.name !== undefined && patch.name.trim()) n.name = patch.name.trim()
  if (patch.description !== undefined) n.description = patch.description ?? ''
  if (patch.checklist !== undefined) n.checklist = patch.checklist ?? []
  if (patch.icon !== undefined) n.icon = patch.icon
  if (patch.color !== undefined) n.color = patch.color || null
  if (patch.floor !== undefined) n.floor = patch.floor
  let intervalChanged = false
  if (patch.interval_days !== undefined) {
    intervalChanged = patch.interval_days !== t.interval_days
    n.interval_days = patch.interval_days
  }
  const today = localDate()
  if (patch.next_due !== undefined && n.interval_days != null) {
    n.next_due = patch.next_due ?? today
  } else if (intervalChanged) {
    if (n.interval_days == null) n.next_due = null
    else if (n.last_completed_at) n.next_due = addDays(dateOf(n.last_completed_at), n.interval_days)
    else n.next_due = n.next_due ?? today
  }
  if (patch.prioritized !== undefined) {
    if (patch.prioritized && !t.prioritized) {
      n.prioritized = true
      n.prioritized_at = now
      n.prioritized_by = profileId
    } else if (!patch.prioritized) {
      n.prioritized = false
      n.prioritized_at = null
      n.prioritized_by = null
    }
  }
  if (patch.archived !== undefined) {
    if (patch.archived && !t.archived) {
      n.archived = true
      n.archived_at = now
      n.prioritized = false
      n.prioritized_at = null
    } else if (!patch.archived) {
      n.archived = false
      n.archived_at = null
    }
  }
  n.updated_at = now
  n.updated_by = profileId
  return n
}

export function applyOps(snap: Snapshot, ops: QueuedOp[]): Snapshot {
  if (ops.length === 0) return snap
  let tasks = snap.tasks.slice()
  let completions = snap.completions.slice()
  let conflicts = snap.conflicts.slice()
  let profiles = snap.profiles.slice()
  let household = snap.household
  const now = new Date().toISOString()

  const setTask = (id: string, fn: (t: Task) => Task) => {
    tasks = tasks.map((t) => (t.id === id ? fn(t) : t))
  }

  for (const op of ops) {
    switch (op.kind) {
      case 'create_task': {
        if (tasks.some((t) => t.id === op.task.id) || !household) break
        const nt = op.task
        tasks.push({
          ...nt,
          household_id: household.id,
          next_due: nt.interval_days == null ? null : nt.next_due ?? localDate(),
          last_completed_at: null,
          last_completed_by: null,
          last_completion_id: null,
          prioritized: false,
          prioritized_at: null,
          prioritized_by: null,
          archived: false,
          archived_at: null,
          updated_at: now,
          updated_by: op.profileId,
          version: 1,
        })
        break
      }
      case 'update_task':
        setTask(op.taskId, (t) => patchTask(t, op.patch, op.profileId, now))
        break
      case 'complete': {
        if (completions.some((c) => c.id === op.id)) break
        const t = tasks.find((x) => x.id === op.taskId)
        if (!t) break
        const at = op.at
        const doubles = completions.filter(
          (c) =>
            c.task_id === t.id &&
            (op.seen == null || c.completed_at > op.seen) &&
            Math.abs(Date.parse(c.completed_at) - Date.parse(at)) <
              Math.max(t.interval_days ?? 1, 1) * 86400000,
        )
        const conflict = doubles.length > 0
        if (conflict) {
          const ids = new Set(doubles.map((d) => d.id))
          completions = completions.map((c) => (ids.has(c.id) ? { ...c, conflict: true } : c))
        }
        const isLatest = !t.last_completed_at || at >= t.last_completed_at
        const next =
          isLatest && t.interval_days != null ? addDays(dateOf(at), t.interval_days) : null
        const c: Completion = {
          id: op.id,
          household_id: t.household_id,
          task_id: t.id,
          profile_id: op.profileId,
          completed_at: at,
          created_at: now,
          prev_next_due: isLatest ? t.next_due : null,
          prev_last_completed_at: isLatest ? t.last_completed_at : null,
          prev_last_completed_by: isLatest ? t.last_completed_by : null,
          prev_last_completion_id: isLatest ? t.last_completion_id : null,
          prev_prioritized: isLatest ? t.prioritized : null,
          prev_prioritized_at: isLatest ? t.prioritized_at : null,
          prev_prioritized_by: isLatest ? t.prioritized_by : null,
          resulting_next_due: next,
          conflict,
        }
        completions.push(c)
        if (isLatest) {
          setTask(t.id, (x) => ({
            ...x,
            last_completed_at: at,
            last_completed_by: op.profileId,
            last_completion_id: op.id,
            next_due: next,
            prioritized: false,
            prioritized_at: null,
            prioritized_by: null,
          }))
        }
        break
      }
      case 'undo': {
        const c = completions.find((x) => x.id === op.completionId)
        if (!c) break
        completions = completions.filter((x) => x.id !== c.id)
        const t = tasks.find((x) => x.id === c.task_id)
        if (t && t.last_completion_id === c.id) {
          setTask(t.id, (x) => ({
            ...x,
            next_due: x.interval_days == null ? null : c.prev_next_due,
            last_completed_at: c.prev_last_completed_at,
            last_completed_by: c.prev_last_completed_by,
            last_completion_id: c.prev_last_completion_id,
            prioritized: !!c.prev_prioritized,
            prioritized_at: c.prev_prioritized_at,
            prioritized_by: c.prev_prioritized_by,
          }))
        }
        const flagged = completions.filter((x) => x.task_id === c.task_id && x.conflict)
        if (flagged.length < 2) {
          completions = completions.map((x) =>
            x.task_id === c.task_id ? { ...x, conflict: false } : x,
          )
        }
        break
      }
      case 'resolve_double': {
        const t = tasks.find((x) => x.id === op.taskId)
        if (!t) break
        if (!op.keepBoth) {
          completions = completions.filter(
            (c) => !(c.task_id === t.id && c.conflict && c.id !== t.last_completion_id),
          )
        }
        completions = completions.map((c) => (c.task_id === t.id ? { ...c, conflict: false } : c))
        break
      }
      case 'resolve_conflict': {
        const c = conflicts.find((x) => x.id === op.conflictId)
        if (!c) break
        conflicts = conflicts.map((x) => (x.id === c.id ? { ...x, resolved: true } : x))
        if (op.useOther) {
          setTask(c.task_id, (t) =>
            patchTask(t, { [c.field]: c.other_value } as TaskPatch, op.profileId, now),
          )
        }
        break
      }
      case 'delete_task':
        tasks = tasks.filter((t) => !(t.id === op.taskId && t.archived))
        completions = completions.filter((c) => tasks.some((t) => t.id === c.task_id))
        break
      case 'mark_viewed':
        profiles = profiles.map((p) =>
          p.id === op.profileId && p.last_activity_viewed_at < op.until
            ? { ...p, last_activity_viewed_at: op.until }
            : p,
        )
        break
      case 'update_household':
        if (household) {
          household = {
            ...household,
            name: op.name?.trim() || household.name,
            floor_colors: op.floorColors ?? household.floor_colors,
            default_interval_days: op.defaultInterval ?? household.default_interval_days,
          }
        }
        break
    }
  }
  return { ...snap, household, profiles, tasks, completions, conflicts }
}

// ---------------------------------------------------------------------------

export type FloorFilter = 'all' | Floor

export interface Lists {
  todo: Task[]
  upcoming: Task[]
  needsInterval: Task[]
}

export function buildLists(tasks: Task[], filter: FloorFilter, today: string): Lists {
  const active = tasks.filter((t) => !t.archived && (filter === 'all' || t.floor === filter))
  const todo: Task[] = []
  const upcoming: Task[] = []
  const needsInterval: Task[] = []
  for (const t of active) {
    if (t.prioritized) todo.push(t)
    else if (t.interval_days == null || t.next_due == null) needsInterval.push(t)
    else if (t.next_due <= today) todo.push(t)
    else upcoming.push(t)
  }
  const byName = (a: Task, b: Task) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
  todo.sort((a, b) => {
    if (a.prioritized !== b.prioritized) return a.prioritized ? -1 : 1
    if (a.prioritized && b.prioritized) {
      const d = (a.prioritized_at ?? '').localeCompare(b.prioritized_at ?? '')
      return d !== 0 ? d : byName(a, b)
    }
    const d = (a.next_due ?? '').localeCompare(b.next_due ?? '') // most overdue first
    return d !== 0 ? d : byName(a, b)
  })
  upcoming.sort((a, b) => {
    const d = (a.next_due ?? '').localeCompare(b.next_due ?? '')
    return d !== 0 ? d : byName(a, b)
  })
  needsInterval.sort(byName)
  return { todo, upcoming, needsInterval }
}

export function overdueDays(t: Task, today: string): number {
  return t.next_due ? diffDays(t.next_due, today) : 0
}

export function taskColor(t: Pick<Task, 'color' | 'floor'>, floorColors: Record<Floor, string> | undefined): string {
  return t.color || floorColors?.[t.floor] || '#6b7280'
}

export const PALETTE = [
  '#5f6368', // charcoal
  '#5b7a99', // muted blue
  '#6b8f71', // sage
  '#a08c6e', // sand
  '#4f8a8b', // teal
  '#7d6b8a', // muted violet
  '#b07a5f', // terracotta
  '#8a8a5c', // olive
  '#6f7f8f', // steel
  '#9a7b6b', // clay
]

export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
