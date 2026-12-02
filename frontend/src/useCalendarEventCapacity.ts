import { nextTick, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue'

type CalendarLaneEntry = { lane: number }
type CellCapacity = { max: number; withOverflow: number }

const fallbackCapacity: CellCapacity = { max: 3, withOverflow: 2 }

export function useCalendarEventCapacity() {
  const calendarGrid = ref<HTMLElement | null>(null)
  const capacityByDate = ref<Record<string, CellCapacity>>({})
  let resizeObserver: ResizeObserver | null = null
  let resizeFrame = 0

  function measureCapacities() {
    resizeFrame = 0
    const grid = calendarGrid.value
    if (!grid || grid.clientHeight <= 0) return

    const capacities: Record<string, CellCapacity> = {}
    let measuredAny = false

    grid.querySelectorAll<HTMLElement>('[data-calendar-date]').forEach(cell => {
      const date = cell.dataset.calendarDate
      const eventArea = cell.querySelector<HTMLElement>('.day-events')
      if (!date || !eventArea || cell.clientHeight <= 0) return

      const cellStyles = window.getComputedStyle(cell)
      const areaStyles = window.getComputedStyle(eventArea)
      const rowHeight = Number.parseFloat(areaStyles.getPropertyValue('--calendar-event-row-height'))
        || Number.parseFloat(areaStyles.gridAutoRows)
        || 19
      const rowGap = Number.parseFloat(areaStyles.rowGap) || 3

      // Measure directly from the cell's stable available height so toggling `.event-overflow`
      // or starting with 0 rendered chips never causes a zero-height feedback loop.
      const paddingY = (Number.parseFloat(cellStyles.paddingTop) || 0) + (Number.parseFloat(cellStyles.paddingBottom) || 0)
      const dayHeader = cell.querySelector<HTMLElement>('.day-number')
      let headerSpace = 0
      if (dayHeader) {
        const headerStyles = window.getComputedStyle(dayHeader)
        headerSpace = dayHeader.offsetHeight
          + (Number.parseFloat(headerStyles.marginTop) || 0)
          + (Number.parseFloat(headerStyles.marginBottom) || 0)
      }
      const availableHeight = Math.max(0, cell.clientHeight - paddingY - headerSpace)
      const overflowReserve = 16

      const max = Math.max(0, Math.floor((availableHeight + rowGap) / (rowHeight + rowGap)))
      const withOverflow = Math.max(0, Math.floor((Math.max(0, availableHeight - overflowReserve) + rowGap) / (rowHeight + rowGap)))
      capacities[date] = { max, withOverflow }
      measuredAny = true
    })

    if (measuredAny) {
      capacityByDate.value = capacities
    }
  }

  function recalculateCalendarCapacity() {
    if (resizeFrame) window.cancelAnimationFrame(resizeFrame)
    resizeFrame = window.requestAnimationFrame(measureCapacities)
  }

  function capacityFor(date: string, entryCount: number) {
    const cap = capacityByDate.value[date] ?? fallbackCapacity
    if (entryCount <= cap.max) return cap.max
    return Math.min(cap.max, cap.withOverflow)
  }

  function visibleCalendarEntries<T extends CalendarLaneEntry>(date: string, entries: T[]) {
    const capacity = capacityFor(date, entries.length)
    return [...entries].sort((left, right) => left.lane - right.lane).slice(0, capacity)
  }

  function hiddenCalendarEntryCount<T extends CalendarLaneEntry>(date: string, entries: T[]) {
    return Math.max(0, entries.length - capacityFor(date, entries.length))
  }

  watch(calendarGrid, (current, previous) => {
    if (previous) resizeObserver?.unobserve(previous)
    if (current) resizeObserver?.observe(current)
    nextTick(recalculateCalendarCapacity)
  }, { flush: 'post' })

  onMounted(() => {
    if (typeof ResizeObserver !== 'undefined') resizeObserver = new ResizeObserver(recalculateCalendarCapacity)
    if (calendarGrid.value) resizeObserver?.observe(calendarGrid.value)
    window.addEventListener('resize', recalculateCalendarCapacity, { passive: true })
    nextTick(recalculateCalendarCapacity)
  })

  onActivated(() => {
    nextTick(recalculateCalendarCapacity)
  })

  onBeforeUnmount(() => {
    resizeObserver?.disconnect()
    window.removeEventListener('resize', recalculateCalendarCapacity)
    if (resizeFrame) window.cancelAnimationFrame(resizeFrame)
  })

  return {
    calendarGrid,
    hiddenCalendarEntryCount,
    recalculateCalendarCapacity,
    visibleCalendarEntries
  }
}
