import { describe, expect, it } from 'vitest'
import { addDays, dueStatus, inDays } from './dates'
import { suggestIcon } from './icons'
import { buildLists } from './logic'
import type { Task } from './types'

const base: Task = {
  id: '', household_id: 'h', name: '', description: '', checklist: [], icon: 'sparkles', color: null,
  floor: 'first', interval_days: 7, last_completed_at: null, last_completed_by: null, last_completion_id: null,
  next_due: '2026-12-19', prioritized: false, prioritized_at: null, prioritized_by: null, archived: false,
  archived_at: null, created_at: '', updated_at: '', updated_by: null, version: 1,
}
const t = (p: Partial<Task>): Task => ({ ...base, id: p.name ?? '', ...p })

describe('ordering', () => {
  it('prioritized (oldest first), then most overdue, then due today, then by name', () => {
    const tasks = [
      t({ name: 'b today', next_due: '2026-12-19' }),
      t({ name: 'a today', next_due: '2026-12-19' }),
      t({ name: 'overdue 1', next_due: '2026-12-18' }),
      t({ name: 'overdue 3', next_due: '2026-12-16' }),
      t({ name: 'prio new', next_due: '2027-02-01', prioritized: true, prioritized_at: '2026-12-19T10:00:00Z' }),
      t({ name: 'prio old', next_due: '2027-01-01', prioritized: true, prioritized_at: '2026-12-18T10:00:00Z' }),
      t({ name: 'later', next_due: '2026-12-25' }),
      t({ name: 'soon', next_due: '2026-12-20' }),
      t({ name: 'unset', interval_days: null, next_due: null }),
      t({ name: 'gone', archived: true }),
    ]
    const l = buildLists(tasks, 'all', '2026-12-19')
    expect(l.todo.map((x) => x.name)).toEqual(['prio old', 'prio new', 'overdue 3', 'overdue 1', 'a today', 'b today'])
    expect(l.upcoming.map((x) => x.name)).toEqual(['soon', 'later'])
    expect(l.needsInterval.map((x) => x.name)).toEqual(['unset'])
  })
})

describe('dates', () => {
  it('formats relative dates', () => {
    expect(dueStatus('2026-12-16', '2026-12-19')).toBe('3 days overdue')
    expect(dueStatus('2026-12-18', '2026-12-19')).toBe('1 day overdue')
    expect(dueStatus('2026-12-19', '2026-12-19')).toBe('Due today')
    expect(inDays(5)).toBe('in 5 days')
    expect(inDays(14)).toBe('in 2 weeks')
    expect(addDays('2026-12-10', 60)).toBe('2027-02-08') // spec example: fridge
  })
})

describe('icon suggestions', () => {
  it.each([
    ['Clean oven', 'oven'],
    ['Clean toilet', 'toilet'],
    ['Clean toilet sink', 'sink'],
    ['Vacuum floors', 'vacuum'],
    ['Wash floors second floor', 'mop'],
    ['Dust furniture', 'chair'],
    ['Clean refrigerator', 'fridge'],
    ['Clean oven hood', 'fan'],
    ['Clean light switches', 'switch'],
    ['Dust light fixtures', 'lamp'],
    ['Clean kitchen bin', 'trash'],
  ])('%s → %s', (name, icon) => expect(suggestIcon(name)).toBe(icon))
})
