import { describe, expect, it } from 'vitest'
import { buildMonthGrid, formatDateTime24Display, formatDateTime24Value, parseDateTime24 } from './dateTime24'
import { formatShanghaiDateTime } from './shanghaiTime'

describe('dateTime24', () => {
  it('parses and formats 24-hour date-time strings cleanly without AM/PM', () => {
    const parsed = parseDateTime24('2026-12-11T16:00')
    expect(parsed).toEqual({ year: 2026, month: 12, day: 11, hour: 16, minute: 0 })
    expect(formatDateTime24Value(parsed!)).toBe('2026-12-11T16:00')
    expect(formatDateTime24Display('2026-12-11T16:00')).toBe('2026-12-11 16:00')
    expect(formatDateTime24Display('2026/12/11 00:05')).toBe('2026-12-11 00:05')
  })

  it('rejects invalid dates and out-of-range 24-hour times', () => {
    expect(parseDateTime24('2026-02-30 10:00')).toBeNull()
    expect(parseDateTime24('2026-12-11 24:00')).toBeNull()
    expect(parseDateTime24('2026-12-11 16:60')).toBeNull()
    expect(parseDateTime24('')).toBeNull()
  })

  it('builds a Monday-first 42-day month grid', () => {
    const grid = buildMonthGrid(2026, 12)
    expect(grid).toHaveLength(42)
    // 2026-12-01 is a Tuesday, so Monday Nov 30 is index 0
    expect(grid[0]).toEqual({ key: '2026-11-30', year: 2026, month: 11, day: 30, inMonth: false })
    expect(grid[1]).toEqual({ key: '2026-12-01', year: 2026, month: 12, day: 1, inMonth: true })
  })

  it('formats Shanghai midnight as 00:xx instead of 24:xx', () => {
    const midnight = formatShanghaiDateTime('2026-12-08T00:05:00+08:00', {
      hour: '2-digit',
      minute: '2-digit',
    })
    expect(midnight).toBe('00:05')
  })
})
