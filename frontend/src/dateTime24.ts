import { SHANGHAI_TIME_ZONE } from './shanghaiTime'

export type DateTime24Parts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

export type CalendarDayCell = {
  key: string
  year: number
  month: number
  day: number
  inMonth: boolean
}

const pad2 = (value: number) => String(value).padStart(2, '0')

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || year < 1970 || year > 2199) return false
  if (!Number.isInteger(month) || month < 1 || month > 12) return false
  if (!Number.isInteger(day) || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function parseDateTime24(value: string, fallbackHour = 9, fallbackMinute = 0): DateTime24Parts | null {
  const raw = String(value || '').trim()
  if (!raw) return null
  const match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::\d{1,2})?)?$/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = match[4] !== undefined ? Number(match[4]) : fallbackHour
  const minute = match[5] !== undefined ? Number(match[5]) : fallbackMinute
  if (!isValidCalendarDate(year, month, day)) return null
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null
  return { year, month, day, hour, minute }
}

export function formatDateTime24Value(parts: DateTime24Parts): string {
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(parts.minute)}`
}

export function formatDateTime24Display(value: string): string {
  const parts = parseDateTime24(value)
  if (!parts) return String(value || '').trim()
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)} ${pad2(parts.hour)}:${pad2(parts.minute)}`
}

export function nowShanghaiParts(now: Date = new Date()): DateTime24Parts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SHANGHAI_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(item => item.type === type)?.value || 0)
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour') % 24,
    minute: read('minute'),
  }
}

export function buildMonthGrid(year: number, month: number): CalendarDayCell[] {
  const firstDay = new Date(Date.UTC(year, month - 1, 1))
  const mondayOffset = (firstDay.getUTCDay() + 6) % 7
  const cells: CalendarDayCell[] = []
  for (let index = 0; index < 42; index += 1) {
    const current = new Date(Date.UTC(year, month - 1, 1 - mondayOffset + index))
    const cellYear = current.getUTCFullYear()
    const cellMonth = current.getUTCMonth() + 1
    const cellDay = current.getUTCDate()
    cells.push({
      key: `${cellYear}-${pad2(cellMonth)}-${pad2(cellDay)}`,
      year: cellYear,
      month: cellMonth,
      day: cellDay,
      inMonth: cellYear === year && cellMonth === month,
    })
  }
  return cells
}
