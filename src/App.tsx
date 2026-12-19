import { AlertCircle, Archive, ChevronDown, CloudOff, Plus, Settings, Sparkles, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArchivePanel, ActivityPopup, ConflictsPanel, SettingsPanel, type DoubleCompletion } from './components/Panels'
import { ProfilePicker, Setup } from './components/Setup'
import { TaskEditor } from './components/TaskEditor'
import { TaskRow } from './components/TaskRow'
import { Chip, IconButton } from './components/ui'
import { localDate } from './lib/dates'
import { buildLists, type FloorFilter } from './lib/logic'
import { canUndo, markActivityViewed, start, undoLast, useApp } from './lib/store'
import { FLOORS, FLOOR_LABEL, type Completion, type Task } from './lib/types'

export default function App() {
  const app = useApp()
  useEffect(() => {
    void start()
  }, [])

  if (app.phase === 'loading') {
    return <div className="grid min-h-dvh place-items-center text-stone-400">Loading…</div>
  }
  if (app.phase === 'unconfigured') {
    return (
      <div className="mx-auto max-w-md p-8 text-stone-700">
        <h1 className="mb-2 text-xl font-semibold">Cleaning</h1>
        <p>
          This build has no database connection yet. Set <code>VITE_SUPABASE_URL</code> and{' '}
          <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> (see INSTALLATIE.md) and build again.
        </p>
      </div>
    )
  }
  if (app.phase === 'setup') return <Setup />
  if (app.phase === 'choose_profile') return <ProfilePicker />
  return <Home />
}

function useToday() {
  const [today, setToday] = useState(localDate())
  useEffect(() => {
    const tick = () => setToday(localDate())
    const id = window.setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return today
}

type Overlay =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; task: Task }
  | { kind: 'restore'; task: Task }
  | { kind: 'archive' }
  | { kind: 'settings' }
  | { kind: 'conflicts' }

function Home() {
  const app = useApp()
  const snap = app.snapshot
  const hh = snap.household!
  const me = snap.profiles.find((p) => p.id === app.profileId)
  const today = useToday()
  const [filter, setFilter] = useState<FloorFilter>(() => (localStorage.getItem('cleaning-filter') as FloorFilter) || 'all')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [overlay, setOverlay] = useState<Overlay>({ kind: 'none' })
  const [upcomingOpen, setUpcomingOpen] = useState(() => localStorage.getItem('cleaning-upcoming') !== 'closed')
  const [needsOpen, setNeedsOpen] = useState(false)
  const [toast, setToast] = useState<{ text: string; undo?: boolean; key: number } | null>(null)
  const [activity, setActivity] = useState<Completion[] | null>(null)
  const checkActivity = useRef(true)

  useEffect(() => localStorage.setItem('cleaning-filter', filter), [filter])
  useEffect(() => localStorage.setItem('cleaning-upcoming', upcomingOpen ? 'open' : 'closed'), [upcomingOpen])

  const lists = useMemo(() => buildLists(snap.tasks, filter, today), [snap.tasks, filter, today])

  const history = useMemo(() => {
    const m = new Map<string, Completion[]>()
    for (const c of snap.completions) m.set(c.task_id, [...(m.get(c.task_id) ?? []), c])
    for (const l of m.values()) l.sort((a, b) => b.completed_at.localeCompare(a.completed_at))
    return m
  }, [snap.completions])

  const doubles: DoubleCompletion[] = useMemo(() => {
    const res: DoubleCompletion[] = []
    for (const [taskId, list] of history) {
      const flagged = list.filter((c) => c.conflict)
      const task = snap.tasks.find((t) => t.id === taskId)
      if (flagged.length >= 2 && task) res.push({ task, completions: flagged })
    }
    return res
  }, [history, snap.tasks])
  const openConflicts = snap.conflicts.filter((c) => !c.resolved)
  const attention = doubles.length + openConflicts.length

  // Activity popup: on opening the app, show what the other person completed.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkActivity.current = true
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  useEffect(() => {
    if (!checkActivity.current || !app.freshAt || !me) return
    checkActivity.current = false
    const items = snap.completions
      .filter((c) => c.profile_id && c.profile_id !== me.id && c.created_at > me.last_activity_viewed_at)
      .sort((a, b) => a.completed_at.localeCompare(b.completed_at))
    if (items.length) setActivity(items)
  }, [app.freshAt, me, snap.completions])

  const closeActivity = () => {
    if (activity?.length) {
      const until = activity.reduce((m, c) => (c.created_at > m ? c.created_at : m), activity[0].created_at)
      markActivityViewed(until)
    }
    setActivity(null)
  }

  const showToast = useCallback((text: string, undo = false) => {
    setToast({ text, undo, key: Date.now() })
  }, [])
  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), toast.undo ? 5000 : 2500)
    return () => window.clearTimeout(id)
  }, [toast])

  const onCompleted = useCallback((task: Task) => {
    setExpanded((e) => (e === task.id ? null : e))
    showToast(`Completed “${task.name}”`, true)
  }, [showToast])

  const doUndo = () => {
    const name = undoLast()
    showToast(name ? `Restored “${name}”` : 'Nothing to undo')
  }

  const rowProps = (t: Task) => ({
    task: t,
    today,
    floorColors: hh.floor_colors,
    profiles: snap.profiles,
    history: history.get(t.id) ?? [],
    expanded: expanded === t.id,
    onToggle: () => setExpanded((e) => (e === t.id ? null : t.id)),
    onEdit: () => setOverlay({ kind: 'edit', task: t }),
    onCompleted,
  })

  // Archiving from the expanded row: confirm with a toast.
  const prevArchived = useRef(new Set(snap.tasks.filter((t) => t.archived).map((t) => t.id)))
  useEffect(() => {
    const now = new Set(snap.tasks.filter((t) => t.archived).map((t) => t.id))
    const added = [...now].filter((id) => !prevArchived.current.has(id))
    if (added.length === 1 && overlay.kind === 'none') {
      const t = snap.tasks.find((x) => x.id === added[0])
      if (t && t.updated_by === app.profileId) showToast(`Moved “${t.name}” to the archive`)
    }
    prevArchived.current = now
  }, [snap.tasks, overlay.kind, app.profileId, showToast])

  const pending = app.outbox.filter((o) => !o.sent).length

  return (
    <div className="mx-auto min-h-dvh max-w-xl pb-32">
      <header className="sticky top-0 z-20 bg-[#f6f5f2]/90 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-semibold tracking-tight text-stone-800">Cleaning</h1>
            <button className="text-sm text-stone-500" onClick={() => setOverlay({ kind: 'settings' })}>
              {me?.name}
              {(!app.online || pending > 0) && (
                <span className="ml-2 inline-flex items-center gap-1 text-xs text-stone-400">
                  <CloudOff size={12} /> {app.online ? 'syncing' : 'offline'}
                  {pending > 0 && ` · ${pending}`}
                </span>
              )}
            </button>
          </div>
          <IconButton label="Undo last completion" onClick={doUndo} disabled={!canUndo(app)}>
            <Undo2 size={20} />
          </IconButton>
          <IconButton label="Archive" onClick={() => setOverlay({ kind: 'archive' })}>
            <Archive size={20} />
          </IconButton>
          <IconButton label="Settings" onClick={() => setOverlay({ kind: 'settings' })}>
            <Settings size={20} />
          </IconButton>
        </div>
        <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
          <Chip active={filter === 'all'} onClick={() => setFilter('all')}>
            All
          </Chip>
          {FLOORS.map((f) => (
            <Chip key={f} active={filter === f} onClick={() => setFilter(f)} color={hh.floor_colors[f]}>
              {FLOOR_LABEL[f]}
            </Chip>
          ))}
        </div>
      </header>

      <main className="space-y-6 px-4 pt-3">
        {app.error && (
          <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{app.error}</p>
        )}
        {attention > 0 && (
          <button
            onClick={() => setOverlay({ kind: 'conflicts' })}
            className="flex w-full items-center gap-3 rounded-2xl bg-amber-50 p-3 text-left text-sm text-amber-900 ring-1 ring-amber-200"
          >
            <AlertCircle size={18} />
            <span className="flex-1">
              {attention === 1 ? '1 thing needs a look' : `${attention} things need a look`} after offline use
            </span>
          </button>
        )}

        {lists.needsInterval.length > 0 && (
          <section className="rounded-2xl bg-amber-50/60 ring-1 ring-amber-200/60">
            <button className="flex w-full items-center gap-2 p-3 text-left text-sm text-amber-900" onClick={() => setNeedsOpen((v) => !v)}>
              <AlertCircle size={16} />
              <span className="flex-1 font-medium">
                {lists.needsInterval.length} {lists.needsInterval.length === 1 ? 'task needs' : 'tasks need'} an interval
              </span>
              <ChevronDown size={16} className={`transition ${needsOpen ? 'rotate-180' : ''}`} />
            </button>
            {needsOpen && (
              <ul className="space-y-2 px-2 pb-2">
                {lists.needsInterval.map((t) => (
                  <TaskRow key={t.id} variant="needs" {...rowProps(t)} />
                ))}
              </ul>
            )}
          </section>
        )}

        <section>
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-stone-500" data-testid="todo-heading">
            To do ({lists.todo.length})
          </h2>
          {lists.todo.length === 0 ? (
            <div className="rounded-2xl bg-white/60 px-6 py-10 text-center ring-1 ring-stone-200/60">
              <Sparkles className="mx-auto mb-2 text-stone-300" />
              <p className="text-stone-600">Nothing to do right now.</p>
              {lists.upcoming[0] && (
                <p className="mt-1 text-sm text-stone-400">Next up: {lists.upcoming[0].name}</p>
              )}
            </div>
          ) : (
            <ul className="space-y-2" data-testid="todo-list">
              {lists.todo.map((t) => (
                <TaskRow key={t.id} variant="todo" {...rowProps(t)} />
              ))}
            </ul>
          )}
        </section>

        <section>
          <button
            className="mb-3 flex w-full items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-stone-400"
            onClick={() => setUpcomingOpen((v) => !v)}
            aria-expanded={upcomingOpen}
            data-testid="upcoming-toggle"
          >
            Upcoming ({lists.upcoming.length})
            <ChevronDown size={14} className={`transition ${upcomingOpen ? 'rotate-180' : ''}`} />
          </button>
          {upcomingOpen && (
            <ul className="space-y-1.5" data-testid="upcoming-list">
              {lists.upcoming.map((t) => (
                <TaskRow key={t.id} variant="upcoming" {...rowProps(t)} />
              ))}
            </ul>
          )}
        </section>
      </main>

      <button
        onClick={() => setOverlay({ kind: 'create' })}
        className="fixed right-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-30 flex items-center gap-2 rounded-full bg-stone-800 py-3.5 pr-5 pl-4 text-white shadow-lg shadow-stone-900/20 transition active:scale-95"
      >
        <Plus size={20} /> Add task
      </button>

      {toast && (
        <div key={toast.key} className="fixed inset-x-0 bottom-24 z-30 flex justify-center px-4 animate-toast">
          <div className="flex max-w-md items-center gap-3 rounded-2xl bg-stone-800 py-2.5 pr-2.5 pl-4 text-sm text-white shadow-lg">
            <span className="line-clamp-2">{toast.text}</span>
            {toast.undo && (
              <button className="rounded-xl px-3 py-1.5 font-medium text-amber-200 hover:bg-white/10" onClick={doUndo}>
                Undo
              </button>
            )}
          </div>
        </div>
      )}

      {overlay.kind === 'create' && (
        <TaskEditor
          mode="create"
          task={null}
          household={hh}
          defaultFloor={filter === 'all' ? 'whole' : filter}
          onClose={() => setOverlay({ kind: 'none' })}
          onSaved={showToast}
        />
      )}
      {(overlay.kind === 'edit' || overlay.kind === 'restore') && (
        <TaskEditor
          mode={overlay.kind}
          task={snap.tasks.find((t) => t.id === overlay.task.id) ?? overlay.task}
          household={hh}
          defaultFloor="whole"
          onClose={() => setOverlay(overlay.kind === 'edit' && overlay.task.archived ? { kind: 'archive' } : { kind: 'none' })}
          onSaved={showToast}
        />
      )}
      {overlay.kind === 'archive' && (
        <ArchivePanel
          onClose={() => setOverlay({ kind: 'none' })}
          onRestore={(t) => setOverlay({ kind: 'restore', task: t })}
          onEdit={(t) => setOverlay({ kind: 'edit', task: t })}
        />
      )}
      {overlay.kind === 'settings' && <SettingsPanel onClose={() => setOverlay({ kind: 'none' })} />}
      {overlay.kind === 'conflicts' && (
        <ConflictsPanel
          doubles={doubles}
          conflicts={openConflicts}
          profiles={snap.profiles}
          tasks={snap.tasks}
          onClose={() => setOverlay({ kind: 'none' })}
        />
      )}
      {activity && overlay.kind === 'none' && (
        <ActivityPopup items={activity} profiles={snap.profiles} tasks={snap.tasks} onClose={closeActivity} />
      )}
    </div>
  )
}

