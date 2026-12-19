import { Archive, Check, ChevronDown, Flag, FlagOff, History, Pencil } from 'lucide-react'
import { memo, useState } from 'react'
import {
  agoText,
  dueStatus,
  intervalText,
  prettyDate,
  prettyDateTime,
} from '../lib/dates'
import { iconFor } from '../lib/icons'
import { taskColor } from '../lib/logic'
import { completeTask, updateTask } from '../lib/store'
import { FLOOR_LABEL, type Completion, type Floor, type Profile, type Task } from '../lib/types'
import { Button, inputClass } from './ui'

export function TaskIcon({ task, color, size = 40 }: { task: Pick<Task, 'icon'>; color: string; size?: number }) {
  const Icon = iconFor(task.icon)
  return (
    <span
      className="grid shrink-0 place-items-center rounded-xl"
      style={{ width: size, height: size, background: `${color}1f`, color }}
    >
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.8} />
    </span>
  )
}

interface Props {
  task: Task
  today: string
  variant: 'todo' | 'upcoming' | 'needs'
  floorColors: Record<Floor, string> | undefined
  profiles: Profile[]
  history: Completion[]
  expanded: boolean
  onToggle: () => void
  onEdit: () => void
  onCompleted: (task: Task, completionId: string) => void
}

function TaskRowInner({
  task,
  today,
  variant,
  floorColors,
  profiles,
  history,
  expanded,
  onToggle,
  onEdit,
  onCompleted,
}: Props) {
  const [completing, setCompleting] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [days, setDays] = useState('')
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const color = taskColor(task, floorColors)
  const nameOf = (id: string | null) => profiles.find((p) => p.id === id)?.name ?? 'Someone'

  const status =
    variant === 'needs'
      ? 'Needs interval'
      : task.prioritized
        ? 'Prioritized'
        : task.next_due
          ? dueStatus(task.next_due, today)
          : ''
  const overdue = !task.prioritized && task.next_due != null && task.next_due < today && variant === 'todo'

  const complete = () => {
    if (completing) return
    setCompleting(true)
    if (navigator.vibrate) navigator.vibrate(12)
    window.setTimeout(() => {
      const id = completeTask(task.id)
      if (id) onCompleted(task, id)
      setCompleting(false)
    }, 620)
  }

  return (
    <li
      data-task={task.name}
      className={`overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200/70 transition-shadow ${
        completing ? 'animate-complete' : ''
      } ${variant === 'upcoming' ? 'bg-white/70' : 'shadow-[0_1px_2px_rgba(0,0,0,0.03)]'}`}
      style={{ borderLeft: `4px solid ${color}` }}
    >
      <div className="flex items-center gap-3 py-3 pr-3 pl-2.5">
        <button
          type="button"
          role="checkbox"
          aria-checked={completing}
          aria-label={`Complete ${task.name}`}
          onClick={complete}
          className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 transition active:scale-90 ${
            completing ? 'border-transparent text-white' : 'border-stone-300 text-transparent hover:border-stone-400'
          }`}
          style={completing ? { background: color } : undefined}
        >
          <Check size={16} strokeWidth={3} className={completing ? 'animate-pop' : ''} />
        </button>
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={expanded}>
          <TaskIcon task={task} color={color} size={variant === 'upcoming' ? 34 : 40} />
          <span className="min-w-0 flex-1">
            <span
              className={`line-clamp-2 leading-snug ${
                variant === 'upcoming' ? 'text-[14px] text-stone-600' : 'text-[15px] font-medium text-stone-800'
              } ${completing ? 'line-through decoration-stone-400' : ''}`}
            >
              {task.name}
            </span>
            {variant === 'upcoming' && (
              <span className="mt-0.5 block text-xs text-stone-400">{FLOOR_LABEL[task.floor]}</span>
            )}
          </span>
          <span
            className={`shrink-0 text-right text-xs ${
              task.prioritized
                ? 'rounded-full bg-amber-50 px-2 py-1 font-medium text-amber-800'
                : overdue
                  ? 'font-medium text-red-700/80'
                  : variant === 'needs'
                    ? 'text-amber-700'
                    : 'text-stone-500'
            }`}
          >
            {task.prioritized && <Flag size={11} className="mr-1 inline -translate-y-px" />}
            {status}
          </span>
          <ChevronDown size={16} className={`shrink-0 text-stone-300 transition ${expanded ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {variant === 'needs' && !expanded && (
        <form
          className="flex items-center gap-2 px-4 pb-3"
          onSubmit={(e) => {
            e.preventDefault()
            const n = parseInt(days, 10)
            if (n > 0) updateTask(task, { interval_days: n })
          }}
        >
          <span className="text-sm text-stone-500">Every</span>
          <input
            className={`${inputClass} w-20 py-1.5 text-center`}
            inputMode="numeric"
            value={days}
            aria-label={`Interval for ${task.name}`}
            onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))}
          />
          <span className="text-sm text-stone-500">days</span>
          <Button type="submit" variant="primary" className="ml-auto py-1.5" disabled={!(parseInt(days, 10) > 0)}>
            Set
          </Button>
        </form>
      )}

      {expanded && (
        <div className="animate-fade space-y-4 border-t border-stone-100 px-4 pt-3 pb-4 text-sm">
          {task.description && <p className="whitespace-pre-wrap leading-relaxed text-stone-600">{task.description}</p>}
          {task.checklist.length > 0 && (
            <ul className="space-y-1.5">
              {task.checklist.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="flex items-center gap-2.5 text-left text-stone-700"
                    onClick={() => setChecked((c) => ({ ...c, [item.id]: !c[item.id] }))}
                  >
                    <span
                      className={`grid h-5 w-5 place-items-center rounded-md border ${
                        checked[item.id] ? 'border-stone-700 bg-stone-700 text-white' : 'border-stone-300'
                      }`}
                    >
                      {checked[item.id] && <Check size={13} strokeWidth={3} />}
                    </span>
                    <span className={checked[item.id] ? 'text-stone-400 line-through' : ''}>{item.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
            <Detail label="Repeats">{intervalText(task.interval_days)}</Detail>
            <Detail label="Floor">{FLOOR_LABEL[task.floor]}</Detail>
            <Detail label="Last done">
              {task.last_completed_at ? (
                <>
                  {agoText(task.last_completed_at, today)} by {nameOf(task.last_completed_by)}
                </>
              ) : (
                'Never'
              )}
            </Detail>
            <Detail label="Next due">{task.next_due ? prettyDate(task.next_due) : '—'}</Detail>
          </dl>
          <div className="flex flex-wrap gap-2">
            {task.prioritized ? (
              <Button onClick={() => updateTask(task, { prioritized: false })}>
                <FlagOff size={16} /> Remove priority
              </Button>
            ) : (
              <Button onClick={() => updateTask(task, { prioritized: true })}>
                <Flag size={16} /> Prioritize
              </Button>
            )}
            <Button onClick={onEdit}>
              <Pencil size={16} /> Edit
            </Button>
            <Button onClick={() => setShowHistory((v) => !v)}>
              <History size={16} /> History
            </Button>
            <Button variant="ghost" onClick={() => updateTask(task, { archived: true })}>
              <Archive size={16} /> Delete
            </Button>
          </div>
          {showHistory && (
            <div className="rounded-xl bg-stone-50 p-3">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-stone-500">History</p>
              {history.length === 0 ? (
                <p className="text-stone-500">Not completed yet.</p>
              ) : (
                <ul className="max-h-56 space-y-1.5 overflow-y-auto">
                  {history.map((c) => (
                    <li key={c.id} className="flex justify-between gap-3 text-stone-700">
                      <span>{prettyDateTime(c.completed_at)}</span>
                      <span className="text-stone-500">{nameOf(c.profile_id)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  )
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-stone-400">{label}</dt>
      <dd className="text-stone-700">{children}</dd>
    </div>
  )
}

export const TaskRow = memo(TaskRowInner)
