/** When a note was last edited, as its card says it in every list: a clock time today, then how long ago, then the year. */
export type ModifiedDateInfo =
  | { kind: 'time'; text: string }
  | { kind: 'relative'; text: string }
  | { kind: 'year'; text: string }

const HOUR_MS = 60 * 60 * 1000
const pad2 = (value: number) => String(value).padStart(2, '0')

function monthsBetween(from: Date, to: Date): number {
  const months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth())
  return Math.max(0, to.getDate() < from.getDate() ? months - 1 : months)
}

export function modifiedDateInfo(timestampMs: number, nowMs: number = Date.now()): ModifiedDateInfo {
  const date = new Date(timestampMs)
  const now = new Date(nowMs)
  if (date.toDateString() === now.toDateString()) return { kind: 'time', text: `${pad2(date.getHours())}:${pad2(date.getMinutes())}` }
  const hoursPassed = (nowMs - timestampMs) / HOUR_MS
  if (hoursPassed <= 48) return { kind: 'relative', text: `${Math.floor(hoursPassed)}h` }
  const daysPassed = hoursPassed / 24
  if (daysPassed <= 45) return { kind: 'relative', text: `${Math.floor(daysPassed)}d` }
  const monthsPassed = monthsBetween(date, now)
  if (monthsPassed > 6 && date.getFullYear() !== now.getFullYear()) return { kind: 'year', text: `${date.getFullYear()}` }
  return { kind: 'relative', text: `${monthsPassed}m` }
}
