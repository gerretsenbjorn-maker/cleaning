import { Copy, Download, Pencil, RotateCcw, Share2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { agoText, intervalText, localDate, prettyDate } from '../lib/dates'
import { PALETTE, taskColor } from '../lib/logic'
import {
  addProfile,
  deleteTaskForever,
  exportBackup,
  leaveOnThisPhone,
  renameProfile,
  resolveConflict,
  resolveDouble,
  setPin,
  switchProfile,
  sync,
  updateHousehold,
  useApp,
} from '../lib/store'
import { FLOORS, FLOOR_LABEL, type Completion, type Profile, type Task, type TaskConflict } from '../lib/types'
import { TaskIcon } from './TaskRow'
import { Button, Field, inputClass, Sheet } from './ui'

// ---------------------------------------------------------------------------
// Archive

export function ArchivePanel({
  onClose,
  onRestore,
  onEdit,
}: {
  onClose: () => void
  onRestore: (t: Task) => void
  onEdit: (t: Task) => void
}) {
  const app = useApp()
  const archived = app.snapshot.tasks
    .filter((t) => t.archived)
    .sort((a, b) => (b.archived_at ?? '').localeCompare(a.archived_at ?? ''))
  const [confirm, setConfirm] = useState<string | null>(null)
  const today = localDate()
  return (
    <Sheet title="Archive" onClose={onClose}>
      {archived.length === 0 ? (
        <p className="py-8 text-center text-sm text-stone-500">Deleted tasks appear here. The archive is empty.</p>
      ) : (
        <ul className="space-y-2">
          {archived.map((t) => (
            <li key={t.id} data-archived={t.name} className="rounded-2xl bg-stone-50 p-3">
              <div className="flex items-center gap-3">
                <TaskIcon task={t} color={taskColor(t, app.snapshot.household?.floor_colors)} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium text-stone-800">{t.name}</p>
                  <p className="text-xs text-stone-500">
                    {FLOOR_LABEL[t.floor]} · {intervalText(t.interval_days)}
                    {t.archived_at && ` · archived ${agoText(t.archived_at, today)}`}
                  </p>
                </div>
              </div>
              {confirm === t.id ? (
                <div className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">
                  <p className="mb-2">Delete “{t.name}” and its history for good? This cannot be undone.</p>
                  <div className="flex gap-2">
                    <Button onClick={() => setConfirm(null)}>Keep</Button>
                    <Button
                      variant="danger"
                      onClick={() => {
                        deleteTaskForever(t.id)
                        setConfirm(null)
                      }}
                    >
                      Delete permanently
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button onClick={() => onRestore(t)}>
                    <RotateCcw size={15} /> Restore
                  </Button>
                  <Button onClick={() => onEdit(t)}>
                    <Pencil size={15} /> Edit
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirm(t.id)}>
                    <Trash2 size={15} /> Delete permanently
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Settings

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const app = useApp()
  const hh = app.snapshot.household!
  const me = app.snapshot.profiles.find((p) => p.id === app.profileId)
  const [hhName, setHhName] = useState(hh.name)
  const [defInterval, setDefInterval] = useState(String(hh.default_interval_days))
  const [pin, setPinValue] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [newName, setNewName] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [confirmLeave, setConfirmLeave] = useState(false)

  const base = `${location.origin}${location.pathname}`
  const code = hh.invite_code
  const prettyCode = `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`
  const link = `${base}#join=${code}`

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      setMsg(ok)
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Settings" onClose={onClose}>
      <div className="space-y-7 text-sm">
        <section>
          <h3 className="mb-2 font-medium text-stone-800">Profiles</h3>
          <ul className="space-y-1.5">
            {app.snapshot.profiles.map((p: Profile) => (
              <li key={p.id} className="flex items-center gap-2 rounded-xl bg-stone-50 px-3 py-2">
                {editing === p.id ? (
                  <form
                    className="flex flex-1 gap-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (editName.trim()) void run(() => renameProfile(p.id, editName.trim()), 'Name changed')
                      setEditing(null)
                    }}
                  >
                    <input className={`${inputClass} py-1.5`} value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus />
                    <Button type="submit" variant="primary" className="py-1.5">
                      Save
                    </Button>
                  </form>
                ) : (
                  <>
                    <span className="flex-1 text-stone-700">
                      {p.name}
                      {p.id === app.profileId && <span className="ml-2 text-xs text-stone-400">this phone</span>}
                      {p.has_pin && <span className="ml-2 text-xs text-stone-400">PIN</span>}
                    </span>
                    <button
                      className="text-xs text-stone-500 underline-offset-2 hover:underline"
                      onClick={() => {
                        setEditing(p.id)
                        setEditName(p.name)
                      }}
                    >
                      Rename
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button onClick={switchProfile}>Switch profile</Button>
            {app.snapshot.profiles.length < 2 && (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (newName.trim()) void run(() => addProfile(newName.trim()), 'Profile added')
                  setNewName('')
                }}
              >
                <input className={`${inputClass} py-2`} placeholder="Add a person" value={newName} onChange={(e) => setNewName(e.target.value)} />
                <Button type="submit">Add</Button>
              </form>
            )}
          </div>
        </section>

        <section>
          <h3 className="mb-1 font-medium text-stone-800">PIN for {me?.name}</h3>
          <p className="mb-2 text-xs text-stone-500">
            Optional. Asked when someone picks your profile on a phone, so nobody picks the wrong one by accident.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              className={`${inputClass} w-32 tracking-[0.4em]`}
              inputMode="numeric"
              type="password"
              placeholder="4–8 digits"
              value={pin}
              onChange={(e) => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 8))}
            />
            <Button disabled={busy || pin.length < 4} onClick={() => void run(() => setPin(pin).then(() => setPinValue('')), 'PIN saved')}>
              Save PIN
            </Button>
            {me?.has_pin && (
              <Button variant="ghost" disabled={busy} onClick={() => void run(() => setPin(null), 'PIN removed')}>
                Remove PIN
              </Button>
            )}
          </div>
        </section>

        <section>
          <h3 className="mb-2 font-medium text-stone-800">Invite</h3>
          <div className="rounded-xl bg-stone-50 p-3">
            <p className="text-xs text-stone-500">Invitation code</p>
            <p className="font-mono text-lg tracking-widest text-stone-800" data-invite-code={code}>
              {prettyCode}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  void navigator.clipboard?.writeText(link).then(() => setCopied(true))
                }}
              >
                <Copy size={15} /> {copied ? 'Link copied' : 'Copy invite link'}
              </Button>
              {'share' in navigator && (
                <Button
                  onClick={() => void navigator.share({ title: 'Join our Cleaning household', url: link }).catch(() => undefined)}
                >
                  <Share2 size={15} /> Share
                </Button>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="font-medium text-stone-800">Household</h3>
          <Field label="Name">
            <div className="flex gap-2">
              <input className={inputClass} value={hhName} onChange={(e) => setHhName(e.target.value)} />
              <Button disabled={!hhName.trim() || hhName === hh.name} onClick={() => updateHousehold({ name: hhName })}>
                Save
              </Button>
            </div>
          </Field>
          <Field label="Default interval for new tasks (days)">
            <div className="flex gap-2">
              <input
                className={`${inputClass} w-24`}
                inputMode="numeric"
                value={defInterval}
                onChange={(e) => setDefInterval(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
              <Button
                disabled={!(parseInt(defInterval, 10) > 0) || parseInt(defInterval, 10) === hh.default_interval_days}
                onClick={() => updateHousehold({ defaultInterval: parseInt(defInterval, 10) })}
              >
                Save
              </Button>
            </div>
          </Field>
          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-stone-500">Floor colours</span>
            <div className="space-y-2">
              {FLOORS.map((f) => (
                <div key={f} className="flex items-center gap-3">
                  <span className="w-24 shrink-0 text-stone-600">{FLOOR_LABEL[f]}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {PALETTE.map((c) => (
                      <button
                        key={c}
                        aria-label={`${FLOOR_LABEL[f]} colour ${c}`}
                        onClick={() => updateHousehold({ floorColors: { ...hh.floor_colors, [f]: c } })}
                        className={`h-6 w-6 rounded-full ${hh.floor_colors[f] === c ? 'ring-2 ring-stone-800 ring-offset-2' : ''}`}
                        style={{ background: c }}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section>
          <h3 className="mb-2 font-medium text-stone-800">Backup</h3>
          <Button onClick={exportBackup}>
            <Download size={15} /> Export all data (JSON)
          </Button>
        </section>

        <section className="space-y-2 text-xs text-stone-500">
          <h3 className="text-sm font-medium text-stone-800">About</h3>
          <p>
            {app.online ? 'Online' : 'Offline'} ·{' '}
            {app.outbox.filter((o) => !o.sent).length
              ? `${app.outbox.filter((o) => !o.sent).length} change(s) waiting to sync`
              : 'All changes synced'}
            {app.lastSyncOk && ` · last sync ${new Date(app.lastSyncOk).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}
          </p>
          <Button variant="ghost" className="-ml-2 px-2 py-1 text-xs" onClick={() => void sync()}>
            Sync now
          </Button>
          <p>Cleaning · version {__APP_VERSION__}</p>
          {confirmLeave ? (
            <div className="rounded-xl bg-red-50 p-3 text-red-800">
              <p className="mb-2">
                Remove the household from this phone? The household and its tasks stay; you can join again with the code.
                Changes not yet synced are lost.
              </p>
              <div className="flex gap-2">
                <Button onClick={() => setConfirmLeave(false)}>Cancel</Button>
                <Button variant="danger" onClick={() => void leaveOnThisPhone()}>
                  Remove from this phone
                </Button>
              </div>
            </div>
          ) : (
            <button className="text-red-700/80 hover:underline" onClick={() => setConfirmLeave(true)}>
              Remove household from this phone
            </button>
          )}
        </section>
        {msg && <p className="rounded-xl bg-stone-100 p-3 text-stone-700">{msg}</p>}
      </div>
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Activity popup: what the other person did since your last visit

export function ActivityPopup({
  items,
  profiles,
  tasks,
  onClose,
}: {
  items: Completion[]
  profiles: Profile[]
  tasks: Task[]
  onClose: () => void
}) {
  const byPerson = new Map<string, Completion[]>()
  for (const c of items) {
    const k = c.profile_id ?? '?'
    byPerson.set(k, [...(byPerson.get(k) ?? []), c])
  }
  const name = (id: string) => profiles.find((p) => p.id === id)?.name ?? 'Someone'
  const taskName = (id: string) => tasks.find((t) => t.id === id)?.name ?? 'A deleted task'
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-6" role="dialog" aria-modal="true" aria-label="Activity">
      <div className="absolute inset-0 bg-stone-900/25 animate-fade" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-3xl bg-white p-5 shadow-xl animate-sheet">
        <button
          aria-label="Close"
          onClick={onClose}
          className="absolute top-3 right-3 grid h-9 w-9 place-items-center rounded-full text-stone-500 hover:bg-stone-100"
        >
          ✕
        </button>
        {[...byPerson.entries()].map(([pid, list]) => (
          <div key={pid} className="mb-3 last:mb-0">
            <h2 className="pr-8 text-sm font-semibold uppercase tracking-wide text-stone-800">
              {name(pid)} completed {list.length} {list.length === 1 ? 'task' : 'tasks'}
            </h2>
            <ul className="mt-3 max-h-64 list-disc space-y-1 overflow-y-auto pl-5 text-[15px] text-stone-700">
              {list.map((c) => (
                <li key={c.id}>{taskName(c.task_id)}</li>
              ))}
            </ul>
          </div>
        ))}
        <p className="mt-3 text-xs text-stone-400">Since your last visit.</p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Things that need a decision after offline use

export interface DoubleCompletion {
  task: Task
  completions: Completion[]
}

const FIELD_LABEL: Record<string, string> = {
  name: 'name',
  description: 'description',
  checklist: 'checklist',
  icon: 'icon',
  color: 'colour',
  floor: 'floor',
  interval_days: 'interval',
  next_due: 'next due date',
  archived: 'archive status',
}

function showValue(field: string, v: unknown): string {
  if (v == null) return 'none'
  if (field === 'interval_days') return intervalText(Number(v))
  if (field === 'floor') return FLOOR_LABEL[v as keyof typeof FLOOR_LABEL] ?? String(v)
  if (field === 'next_due') return prettyDate(String(v))
  if (field === 'checklist') return `${(v as unknown[]).length} items`
  if (field === 'archived') return v ? 'archived' : 'active'
  return String(v)
}

export function ConflictsPanel({
  doubles,
  conflicts,
  profiles,
  tasks,
  onClose,
}: {
  doubles: DoubleCompletion[]
  conflicts: TaskConflict[]
  profiles: Profile[]
  tasks: Task[]
  onClose: () => void
}) {
  const name = (id: string | null) => profiles.find((p) => p.id === id)?.name ?? 'Someone'
  return (
    <Sheet title="Needs a look" onClose={onClose}>
      <div className="space-y-3 text-sm">
        {doubles.map(({ task, completions }) => (
          <div key={task.id} className="rounded-2xl bg-stone-50 p-3">
            <p className="font-medium text-stone-800">{task.name}</p>
            <p className="mt-1 text-stone-600">
              Completed by {completions.map((c) => `${name(c.profile_id)} (${new Date(c.completed_at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })})`).join(' and ')} while offline.
            </p>
            <div className="mt-2 flex gap-2">
              <Button onClick={() => resolveDouble(task.id, false)}>Count once</Button>
              <Button onClick={() => resolveDouble(task.id, true)}>Keep both</Button>
            </div>
          </div>
        ))}
        {conflicts.map((c) => {
          const task = tasks.find((t) => t.id === c.task_id)
          return (
            <div key={c.id} className="rounded-2xl bg-stone-50 p-3">
              <p className="font-medium text-stone-800">{task?.name ?? 'Task'}</p>
              <p className="mt-1 text-stone-600">
                Both of you changed the {FIELD_LABEL[c.field] ?? c.field} at the same time. Kept {name(c.kept_by)}’s:{' '}
                <b className="font-medium">{showValue(c.field, c.kept_value)}</b>. {name(c.other_by)} chose{' '}
                <b className="font-medium">{showValue(c.field, c.other_value)}</b>.
              </p>
              <div className="mt-2 flex gap-2">
                <Button onClick={() => resolveConflict(c.id, false)}>Keep {showValue(c.field, c.kept_value)}</Button>
                <Button onClick={() => resolveConflict(c.id, true)}>Use {showValue(c.field, c.other_value)}</Button>
              </div>
            </div>
          )
        })}
        {doubles.length === 0 && conflicts.length === 0 && <p className="py-6 text-center text-stone-500">All sorted.</p>}
      </div>
    </Sheet>
  )
}
