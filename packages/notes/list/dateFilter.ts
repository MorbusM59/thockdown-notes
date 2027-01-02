/** THE DATE FILTER of both apps' lists: the months and the years a note may have been last edited in. */

export const FILTER_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const

/** A year, or every one before those there is a button for. */
export type FilterYear = number | 'older'

const SINGLE_YEARS = 5

/** What can be chosen, the present year last. */
export function filterYears(now: Date = new Date()): readonly FilterYear[] {
  const earliest = now.getFullYear() - SINGLE_YEARS + 1
  return ['older', ...Array.from({ length: SINGLE_YEARS }, (_, index) => earliest + index)]
}

export interface DateFilter {
  readonly months: ReadonlySet<number>
  readonly years: ReadonlySet<FilterYear>
}

export const NO_DATE_FILTER: DateFilter = { months: new Set(), years: new Set() }

export const hasDateFilter = ({ months, years }: DateFilter): boolean => months.size > 0 || years.size > 0

/** One of the months and one of the years, where any are chosen. */
export function matchesDateFilter({ months, years }: DateFilter, timestampMs: number, now: Date = new Date()): boolean {
  const date = new Date(timestampMs)
  const year = date.getFullYear()
  return (months.size === 0 || months.has(date.getMonth() + 1))
    && (years.size === 0 || years.has(year) || (years.has('older') && year <= now.getFullYear() - SINGLE_YEARS))
}
