import { describe, expect, it } from 'vitest'
import { filterYears, matchesDateFilter, type DateFilter } from './dateFilter'

const now = new Date(2027, 0, 2)
const filter = (months: number[], years: DateFilter['years'] extends ReadonlySet<infer Y> ? Y[] : never): DateFilter => ({ months: new Set(months), years: new Set(years) })
const matches = (given: DateFilter, year: number, month: number) => matchesDateFilter(given, new Date(year, month - 1, 15).getTime(), now)

describe('the date filter', () => {
  it('has the last five years one by one', () => {
    expect(filterYears(now)).toEqual(['older', 2023, 2024, 2025, 2026, 2027])
  })

  it('asks for one of the months in one of the years, and for nothing where none is chosen', () => {
    expect(matches(filter([], []), 2001, 5)).toBe(true)
    expect(matches(filter([3, 4], []), 2001, 4)).toBe(true)
    expect(matches(filter([3, 4], [2026]), 2026, 3)).toBe(true)
    expect(matches(filter([3, 4], [2026]), 2025, 3)).toBe(false)
    expect(matches(filter([3, 4], [2026]), 2026, 5)).toBe(false)
  })

  it('leaves no year between the older ones and the first with a button', () => {
    expect(matches(filter([], ['older']), 2022, 12)).toBe(true)
    expect(matches(filter([], ['older']), 2023, 1)).toBe(false)
  })
})
