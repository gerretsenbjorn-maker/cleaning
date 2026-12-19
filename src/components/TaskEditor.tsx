import { Plus, Trash2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { addDays, localDate } from '../lib/dates'
import { ICONS, suggestIcon } from '../lib/icons'
import { newId, PALETTE } from '../lib/logic'
import { createTask, updateTask } from '../lib/store'
import { FLOORS, FLOOR_LABEL, type ChecklistItem, type Floor, type Household, type Task, type TaskPatch } from '../lib/types'
import { Button, Field, inputClass, Sheet } from './ui'

const QUICK = [7, 14, 30, 60, 90]

export function TaskEditor({
  task,
  household,
  defaultFloor,
  mode,
  onClose,
  onSaved,
}: {
  task: Task | null
  household: Household
  defaultFloor: Floor
  mode: 'create' | 'edit' | 'restore'
  onClose: () => void
  onSaved?: (msg: string) => void
}) {
  const [name, setName] = useState(task?.name ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [checklist, setChecklist] = useState<ChecklistItem[]>(task?.checklist ?? [])
  const [floor, setFloor] = useState<Floor>(task?.floor ?? defaultFloor)
  const [interval, setInterval] = useState<string>(
    task ? (task.interval_days?.toString() ?? '') : String(household.default_interval_days),
  )
  const today = localDate()
  const [nextDue, setNextDue] = useState<string>(
    mode === 'restore' ? (task?.next_due && task.next_due > today ? task.next_due : today) : (task?.next_due ?? today),
  )
  const [icon, setIcon] = useState<string | null>(task?.icon ?? null) // null = follow suggestion
  const [color, setColor] = useState<string | null>(task?.color ?? null)
  const suggested = useMemo(() => suggestIcon(name), [name])
  const effectiveIcon = icon ?? suggested
  const floorColor = household.floor_colors[floor]
  const days = parseInt(interval, 10)
  const validDays = Number.isFinite(days) && days > 0 && days <= 3650

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const cleanList = checklist.filter((c) => c.text.trim()).map((c) => ({ ...c, text: c.text.trim() }))
    if (mode === 'create') {
      createTask({
        name: name.trim(),
        description: description.trim(),
        checklist: cleanList,
        icon: effectiveIcon,
        color,
        floor,
        interval_days: validDays ? days : null,
        next_due: validDays ? nextDue : null,
      })
      onSaved?.('Task added')
    } else if (task) {
      const patch: TaskPatch = {}
      if (name.trim() !== task.name) patch.name = name.trim()
      if (description.trim() !== task.description) patch.description = description.trim()
      if (JSON.stringify(cleanList) !== JSON.stringify(task.checklist)) patch.checklist = cleanList
      if (effectiveIcon !== task.icon) patch.icon = effectiveIcon
      if (color !== task.color) patch.color = color
      if (floor !== task.floor) patch.floor = floor
      const newInterval = validDays ? days : null
      if (newInterval !== task.interval_days) patch.interval_days = newInterval
      // The date is only sent when it was changed here (or when restoring); otherwise the
      // server recalculates it from the last completion + interval.
      if (newInterval != null && (mode === 'restore' || nextDue !== (task.next_due ?? today))) patch.next_due = nextDue
      if (mode === 'restore') patch.archived = false
      if (Object.keys(patch).length) updateTask(task, patch)
      onSaved?.(mode === 'restore' ? 'Task restored' : 'Saved')
    }
    onClose()
  }

  const title = mode === 'create' ? 'New task' : mode === 'restore' ? 'Restore task' : 'Edit task'

  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" className="flex-1" disabled={!name.trim()} onClick={() => document.getElementById('task-form-submit')?.click()}>
            {mode === 'create' ? 'Add task' : mode === 'restore' ? 'Restore' : 'Save'}
          </Button>
        </div>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <button id="task-form-submit" type="submit" className="hidden" />
        {mode === 'restore' && (
          <p className="rounded-xl bg-stone-50 p-3 text-sm text-stone-600">
            Check how often it repeats and when it is next due before it goes back on the list.
          </p>
        )}
        <Field label="Task">
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Clean kitchen bin"
            autoFocus={mode === 'create'}
            maxLength={120}
          />
        </Field>

        <Field label="Repeats every">
          <div className="flex items-center gap-2">
            <input
              className={`${inputClass} w-24 text-center`}
              inputMode="numeric"
              value={interval}
              aria-label="Interval in days"
              onChange={(e) => setInterval(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="—"
            />
            <span className="text-sm text-stone-500">days</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK.map((q) => (
              <button
                type="button"
                key={q}
                onClick={() => setInterval(String(q))}
                className={`rounded-full px-3 py-1 text-xs transition ${
                  days === q ? 'bg-stone-800 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
              >
                {q === 7 ? '1 week' : q === 14 ? '2 weeks' : `${q} days`}
              </button>
            ))}
          </div>
          {!validDays && <span className="mt-1 block text-xs text-amber-700">Without an interval the task waits in “needs an interval”.</span>}
        </Field>

        {validDays && (
          <Field
            label={mode === 'create' ? 'First due' : 'Next due'}
            hint={mode === 'edit' ? 'After each completion this is recalculated: completion date + interval.' : undefined}
          >
            <div className="flex flex-wrap items-center gap-2">
              <input type="date" className={`${inputClass} w-auto`} value={nextDue} onChange={(e) => setNextDue(e.target.value || today)} />
              <button type="button" className="rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-600" onClick={() => setNextDue(today)}>
                Today
              </button>
              <button type="button" className="rounded-full bg-stone-100 px-3 py-1 text-xs text-stone-600" onClick={() => setNextDue(addDays(today, days))}>
                In {days} days
              </button>
            </div>
          </Field>
        )}

        <Field label="Floor">
          <div className="grid grid-cols-2 gap-2">
            {FLOORS.map((f) => (
              <button
                type="button"
                key={f}
                onClick={() => setFloor(f)}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm transition ${
                  floor === f ? 'bg-stone-800 text-white' : 'bg-stone-50 text-stone-700 ring-1 ring-stone-200'
                }`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: household.floor_colors[f] }} />
                {FLOOR_LABEL[f]}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Icon" hint={icon === null ? 'Suggested from the name. Tap one to choose yourself.' : undefined}>
          <div className="grid grid-cols-7 gap-1.5">
            {ICONS.map(({ key, label, Icon }) => (
              <button
                type="button"
                key={key}
                title={label}
                aria-label={label}
                aria-pressed={effectiveIcon === key}
                onClick={() => setIcon(key)}
                className={`grid aspect-square place-items-center rounded-xl transition ${
                  effectiveIcon === key ? 'text-white' : 'bg-stone-50 text-stone-500 hover:bg-stone-100'
                }`}
                style={effectiveIcon === key ? { background: color ?? floorColor } : undefined}
              >
                <Icon size={18} strokeWidth={1.8} />
              </button>
            ))}
          </div>
        </Field>

        <Field label="Colour">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setColor(null)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs ${
                color === null ? 'bg-stone-800 text-white' : 'bg-stone-100 text-stone-600'
              }`}
            >
              <span className="h-3 w-3 rounded-full" style={{ background: floorColor }} /> Floor colour
            </button>
            {PALETTE.map((c) => (
              <button
                type="button"
                key={c}
                aria-label={`Colour ${c}`}
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-full transition ${color === c ? 'ring-2 ring-stone-800 ring-offset-2' : ''}`}
                style={{ background: c }}
              />
            ))}
          </div>
        </Field>

        <Field label="Description (optional)">
          <textarea
            className={`${inputClass} min-h-20`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Products, tips, details…"
          />
        </Field>

        <Field label="Checklist (optional)">
          <div className="space-y-2">
            {checklist.map((item, i) => (
              <div key={item.id} className="flex gap-2">
                <input
                  className={inputClass}
                  value={item.text}
                  aria-label={`Checklist item ${i + 1}`}
                  onChange={(e) =>
                    setChecklist((l) => l.map((x) => (x.id === item.id ? { ...x, text: e.target.value } : x)))
                  }
                />
                <button
                  type="button"
                  aria-label="Remove item"
                  className="grid w-10 shrink-0 place-items-center rounded-xl text-stone-400 hover:bg-stone-100"
                  onClick={() => setChecklist((l) => l.filter((x) => x.id !== item.id))}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <Button variant="ghost" className="px-2" onClick={() => setChecklist((l) => [...l, { id: newId(), text: '' }])}>
              <Plus size={16} /> Add item
            </Button>
          </div>
        </Field>
      </form>
    </Sheet>
  )
}
