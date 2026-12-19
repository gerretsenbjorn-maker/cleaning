// All "days" are calendar days on the phone's own clock.

export function localDate(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function dateOf(iso: string): string {
  return localDate(new Date(iso))
}

function toUTC(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function addDays(ymd: string, days: number): string {
  const t = new Date(toUTC(ymd) + days * 86400000)
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`
}

/** b − a in days */
export function diffDays(a: string, b: string): number {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000)
}

export function dueStatus(nextDue: string, today: string): string {
  const d = diffDays(today, nextDue)
  if (d < 0) return `${-d} ${-d === 1 ? 'day' : 'days'} overdue`
  if (d === 0) return 'Due today'
  return `Due ${inDays(d)}`
}

export function inDays(d: number): string {
  if (d === 1) return 'tomorrow'
  if (d < 14) return `in ${d} days`
  if (d < 60) {
    const w = Math.round(d / 7)
    return `in ${w} weeks`
  }
  const m = Math.round(d / 30)
  return `in ${m} months`
}

export function agoText(iso: string, today: string): string {
  const d = diffDays(dateOf(iso), today)
  if (d <= 0) return 'today'
  if (d === 1) return 'yesterday'
  if (d < 14) return `${d} days ago`
  if (d < 60) return `${Math.round(d / 7)} weeks ago`
  return `${Math.round(d / 30)} months ago`
}

export function intervalText(days: number | null): string {
  if (days == null) return 'Not set'
  if (days === 1) return 'Every day'
  if (days === 7) return 'Every week'
  if (days % 7 === 0 && days <= 56) return `Every ${days / 7} weeks`
  return `Every ${days} days`
}

export function intervalChip(days: number | null): string {
  if (days == null) return '—'
  if (days === 7) return '1 week'
  if (days % 7 === 0 && days <= 56) return `${days / 7} weeks`
  return `${days} days`
}

export function prettyDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const sameYear = y === new Date().getFullYear()
  return date.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

export function prettyDateTime(iso: string): string {
  const date = new Date(iso)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  })
}
