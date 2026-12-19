export type Floor = 'whole' | 'first' | 'second' | 'third'

export const FLOORS: Floor[] = ['whole', 'first', 'second', 'third']

export const FLOOR_LABEL: Record<Floor, string> = {
  whole: 'Whole house',
  first: 'First floor',
  second: 'Second floor',
  third: 'Third floor',
}

export interface ChecklistItem {
  id: string
  text: string
}

export interface Household {
  id: string
  name: string
  invite_code: string
  timezone: string
  floor_colors: Record<Floor, string>
  default_interval_days: number
  created_at: string
}

export interface Profile {
  id: string
  household_id: string
  name: string
  has_pin: boolean
  last_activity_viewed_at: string
  sort: number
  created_at: string
}

export interface Task {
  id: string
  household_id: string
  name: string
  description: string
  checklist: ChecklistItem[]
  icon: string
  color: string | null
  floor: Floor
  interval_days: number | null
  last_completed_at: string | null
  last_completed_by: string | null
  last_completion_id: string | null
  next_due: string | null // YYYY-MM-DD
  prioritized: boolean
  prioritized_at: string | null
  prioritized_by: string | null
  archived: boolean
  archived_at: string | null
  created_at: string
  updated_at: string
  updated_by: string | null
  version: number
}

export interface Completion {
  id: string
  household_id: string
  task_id: string
  profile_id: string | null
  completed_at: string
  created_at: string
  prev_next_due: string | null
  prev_last_completed_at: string | null
  prev_last_completed_by: string | null
  prev_last_completion_id: string | null
  prev_prioritized: boolean | null
  prev_prioritized_at: string | null
  prev_prioritized_by: string | null
  resulting_next_due: string | null
  conflict: boolean
}

export interface TaskConflict {
  id: string
  household_id: string
  task_id: string
  field: string
  kept_value: unknown
  kept_by: string | null
  other_value: unknown
  other_by: string | null
  resolved: boolean
  created_at: string
}

export interface Snapshot {
  household: Household | null
  profiles: Profile[]
  tasks: Task[]
  completions: Completion[]
  conflicts: TaskConflict[]
  pulledAt: string | null
}

export type TaskPatch = Partial<
  Pick<
    Task,
    | 'name'
    | 'description'
    | 'checklist'
    | 'icon'
    | 'color'
    | 'floor'
    | 'interval_days'
    | 'next_due'
    | 'prioritized'
    | 'archived'
  >
>

export interface NewTask {
  id: string
  name: string
  description: string
  checklist: ChecklistItem[]
  icon: string
  color: string | null
  floor: Floor
  interval_days: number | null
  next_due: string | null
  created_at: string
}

export type Op =
  | { kind: 'create_task'; id: string; task: NewTask }
  | { kind: 'update_task'; id: string; taskId: string; patch: TaskPatch; base: TaskPatch }
  | { kind: 'complete'; id: string; taskId: string; at: string; seen: string | null }
  | { kind: 'undo'; id: string; completionId: string }
  | { kind: 'resolve_double'; id: string; taskId: string; keepBoth: boolean }
  | { kind: 'resolve_conflict'; id: string; conflictId: string; useOther: boolean }
  | { kind: 'delete_task'; id: string; taskId: string }
  | { kind: 'mark_viewed'; id: string; until: string }
  | {
      kind: 'update_household'
      id: string
      name: string | null
      floorColors: Record<Floor, string> | null
      defaultInterval: number | null
    }

export type QueuedOp = Op & { sent?: boolean; profileId: string }
