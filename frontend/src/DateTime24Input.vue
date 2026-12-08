<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import {
  buildMonthGrid,
  formatDateTime24Display,
  formatDateTime24Value,
  nowShanghaiParts,
  parseDateTime24,
  type CalendarDayCell,
  type DateTime24Parts,
} from './dateTime24'

const props = withDefaults(defineProps<{
  modelValue: string
  required?: boolean
  min?: string
  disabled?: boolean
  placeholder?: string
  ariaLabel?: string
}>(), {
  required: false,
  min: '',
  disabled: false,
  placeholder: 'YYYY-MM-DD HH:mm',
  ariaLabel: '选择日期和时间（24小时制）',
})

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const root = ref<HTMLElement | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
const popoverEl = ref<HTMLElement | null>(null)
const hourListEl = ref<HTMLElement | null>(null)
const minuteListEl = ref<HTMLElement | null>(null)

const open = ref(false)
const draftText = ref(formatDateTime24Display(props.modelValue))
const viewYear = ref(nowShanghaiParts().year)
const viewMonth = ref(nowShanghaiParts().month)
const popoverStyle = ref<Record<string, string>>({})

const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const hours = Array.from({ length: 24 }, (_, index) => index)
const minutes = Array.from({ length: 60 }, (_, index) => index)

const selectedParts = computed<DateTime24Parts | null>(() => parseDateTime24(props.modelValue))
const minParts = computed<DateTime24Parts | null>(() => parseDateTime24(props.min))
const today = computed(() => nowShanghaiParts())
const todayKey = computed(() => `${today.value.year}-${String(today.value.month).padStart(2, '0')}-${String(today.value.day).padStart(2, '0')}`)
const selectedDateKey = computed(() => {
  const parts = selectedParts.value
  if (!parts) return ''
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`
})
const monthCells = computed(() => buildMonthGrid(viewYear.value, viewMonth.value))

watch(() => props.modelValue, value => {
  draftText.value = formatDateTime24Display(value)
  const parsed = parseDateTime24(value)
  if (parsed && open.value) {
    viewYear.value = parsed.year
    viewMonth.value = parsed.month
  }
})

function pad2(value: number) {
  return String(value).padStart(2, '0')
}

function syncViewToCurrent() {
  const base = selectedParts.value || minParts.value || nowShanghaiParts()
  viewYear.value = base.year
  viewMonth.value = base.month
}

function updatePosition() {
  if (!open.value || !root.value) return
  const rect = root.value.getBoundingClientRect()
  const popWidth = Math.min(392, window.innerWidth - 16)
  const popHeight = 328
  const spaceBelow = window.innerHeight - rect.bottom - 8
  const top = spaceBelow >= popHeight || spaceBelow >= rect.top
    ? Math.min(rect.bottom + 6, window.innerHeight - popHeight - 8)
    : Math.max(8, rect.top - popHeight - 6)
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - popWidth - 8))
  popoverStyle.value = {
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
    width: `${Math.round(popWidth)}px`,
  }
}

function scrollSelectedTimeIntoView() {
  const activeHour = hourListEl.value?.querySelector<HTMLElement>('.is-selected')
  const activeMinute = minuteListEl.value?.querySelector<HTMLElement>('.is-selected')
  if (activeHour && hourListEl.value) {
    hourListEl.value.scrollTop = Math.max(0, activeHour.offsetTop - 72)
  }
  if (activeMinute && minuteListEl.value) {
    minuteListEl.value.scrollTop = Math.max(0, activeMinute.offsetTop - 72)
  }
}

function openPopover() {
  if (props.disabled) return
  syncViewToCurrent()
  open.value = true
  void nextTick(() => {
    updatePosition()
    scrollSelectedTimeIntoView()
  })
}

function closePopover() {
  open.value = false
}

function togglePopover() {
  if (open.value) closePopover()
  else openPopover()
}

function moveMonth(delta: number) {
  const shifted = new Date(Date.UTC(viewYear.value, viewMonth.value - 1 + delta, 1))
  viewYear.value = shifted.getUTCFullYear()
  viewMonth.value = shifted.getUTCMonth() + 1
}

function commitParts(parts: DateTime24Parts) {
  const formatted = formatDateTime24Value(parts)
  draftText.value = formatDateTime24Display(formatted)
  emit('update:modelValue', formatted)
}

function selectDay(cell: CalendarDayCell) {
  const fallback = selectedParts.value || minParts.value || nowShanghaiParts()
  viewYear.value = cell.year
  viewMonth.value = cell.month
  commitParts({
    year: cell.year,
    month: cell.month,
    day: cell.day,
    hour: fallback.hour,
    minute: fallback.minute,
  })
}

function selectHour(hour: number) {
  const base = selectedParts.value || minParts.value || nowShanghaiParts()
  commitParts({ ...base, hour })
}

function selectMinute(minute: number) {
  const base = selectedParts.value || minParts.value || nowShanghaiParts()
  commitParts({ ...base, minute })
}

function pickNow() {
  const now = nowShanghaiParts()
  viewYear.value = now.year
  viewMonth.value = now.month
  commitParts(now)
  void nextTick(scrollSelectedTimeIntoView)
}

function clearValue() {
  draftText.value = ''
  emit('update:modelValue', '')
  closePopover()
}

function commitTypedText() {
  const raw = draftText.value.trim()
  if (!raw) {
    if (!props.required) {
      emit('update:modelValue', '')
    } else {
      draftText.value = formatDateTime24Display(props.modelValue)
    }
    return
  }
  const current = selectedParts.value
  const parsed = parseDateTime24(raw, current?.hour ?? 9, current?.minute ?? 0)
  if (!parsed) {
    draftText.value = formatDateTime24Display(props.modelValue)
    return
  }
  commitParts(parsed)
}

function isBeforeMinDate(cell: CalendarDayCell): boolean {
  const min = minParts.value
  if (!min) return false
  if (cell.year !== min.year) return cell.year < min.year
  if (cell.month !== min.month) return cell.month < min.month
  return cell.day < min.day
}

function onInputKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    commitTypedText()
    closePopover()
  } else if (event.key === 'Escape') {
    closePopover()
  } else if (event.key === 'ArrowDown' && !open.value) {
    event.preventDefault()
    openPopover()
  }
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!open.value) return
  const target = event.target as Node | null
  if (!target) return
  if (root.value?.contains(target) || popoverEl.value?.contains(target)) return
  commitTypedText()
  closePopover()
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (open.value && event.key === 'Escape') {
    event.stopPropagation()
    closePopover()
    inputEl.value?.focus()
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeydown, true)
  window.addEventListener('resize', updatePosition)
  window.addEventListener('scroll', updatePosition, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeydown, true)
  window.removeEventListener('resize', updatePosition)
  window.removeEventListener('scroll', updatePosition, true)
})
</script>

<template>
  <div ref="root" class="dt24-field" :class="{ open, disabled }">
    <input
      ref="inputEl"
      v-model="draftText"
      type="text"
      inputmode="numeric"
      autocomplete="off"
      class="dt24-input"
      :required="required"
      :disabled="disabled"
      :placeholder="placeholder"
      :aria-label="ariaLabel"
      @focus="openPopover"
      @blur="commitTypedText"
      @keydown="onInputKeydown"
    />
    <button
      type="button"
      class="dt24-trigger"
      :disabled="disabled"
      tabindex="-1"
      aria-label="打开24小时日期时间选择器"
      @mousedown.prevent
      @click="togglePopover"
    >
      <AppIcon name="calendar" :size="15" />
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="popoverEl"
        class="dt24-popover"
        :style="popoverStyle"
        role="dialog"
        aria-label="选择日期和24小时时间"
        @mousedown.prevent
      >
        <div class="dt24-panels">
          <div class="dt24-calendar">
            <div class="dt24-cal-head">
              <button type="button" class="dt24-nav-btn" aria-label="上个月" @click="moveMonth(-1)">
                <AppIcon name="chevron-left" :size="14" />
              </button>
              <strong>{{ viewYear }}年{{ pad2(viewMonth) }}月</strong>
              <button type="button" class="dt24-nav-btn" aria-label="下个月" @click="moveMonth(1)">
                <AppIcon name="chevron-right" :size="14" />
              </button>
            </div>
            <div class="dt24-weekdays">
              <span v-for="dayName in weekdays" :key="dayName">{{ dayName }}</span>
            </div>
            <div class="dt24-days">
              <button
                v-for="cell in monthCells"
                :key="cell.key"
                type="button"
                class="dt24-day"
                :class="{
                  'is-outside': !cell.inMonth,
                  'is-today': cell.key === todayKey,
                  'is-selected': cell.key === selectedDateKey,
                  'is-before-min': isBeforeMinDate(cell),
                }"
                @click="selectDay(cell)"
              >
                {{ cell.day }}
              </button>
            </div>
          </div>

          <div class="dt24-time">
            <div class="dt24-time-col">
              <div class="dt24-time-head">时 (24h)</div>
              <div ref="hourListEl" class="dt24-time-list">
                <button
                  v-for="hour in hours"
                  :key="hour"
                  type="button"
                  class="dt24-time-item"
                  :class="{ 'is-selected': selectedParts?.hour === hour }"
                  @click="selectHour(hour)"
                >
                  {{ pad2(hour) }}
                </button>
              </div>
            </div>
            <div class="dt24-time-col">
              <div class="dt24-time-head">分</div>
              <div ref="minuteListEl" class="dt24-time-list">
                <button
                  v-for="minute in minutes"
                  :key="minute"
                  type="button"
                  class="dt24-time-item"
                  :class="{ 'is-selected': selectedParts?.minute === minute }"
                  @click="selectMinute(minute)"
                >
                  {{ pad2(minute) }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="dt24-footer">
          <div class="dt24-footer-left">
            <button type="button" class="dt24-link-btn" @click="pickNow">此刻</button>
            <button v-if="!required && modelValue" type="button" class="dt24-link-btn" @click="clearValue">清空</button>
          </div>
          <span class="dt24-preview">{{ draftText || '未选择' }}</span>
          <button type="button" class="dt24-confirm-btn" @click="closePopover">确定</button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.dt24-field {
  position: relative;
  display: flex;
  width: 100%;
  min-width: 0;
  align-items: center;
}

.dt24-input {
  width: 100%;
  min-width: 0;
  padding-inline: 12px 36px;
  font-variant-numeric: tabular-nums;
}

.dt24-trigger {
  position: absolute;
  right: 4px;
  display: inline-flex;
  width: 30px;
  height: 30px;
  min-height: 30px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 6px;
  color: var(--color-muted-foreground);
  background: transparent;
}

.dt24-trigger:hover:not(:disabled) {
  color: var(--color-foreground);
  background: var(--surface-hover);
}
</style>

<style>
.dt24-popover {
  position: fixed;
  z-index: 1200;
  display: grid;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg, 10px);
  color: var(--color-foreground);
  background: var(--color-elevated, var(--color-card));
  box-shadow: var(--shadow-lg);
  overflow: hidden;
  user-select: none;
}

.dt24-panels {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 124px;
}

.dt24-calendar {
  padding: 12px;
  border-right: 1px solid var(--color-border);
}

.dt24-cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.dt24-cal-head strong {
  font-size: 13px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.dt24-nav-btn {
  display: inline-flex;
  width: 26px;
  height: 26px;
  min-height: 26px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--color-muted-foreground);
  background: transparent;
}

.dt24-nav-btn:hover {
  color: var(--color-foreground);
  border-color: var(--color-border);
  background: var(--surface-hover);
}

.dt24-weekdays,
.dt24-days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 2px;
  text-align: center;
}

.dt24-weekdays {
  margin-bottom: 4px;
  color: var(--color-muted-foreground);
  font-size: 11px;
}

.dt24-day {
  display: inline-flex;
  height: 30px;
  min-height: 30px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--color-foreground);
  background: transparent;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.dt24-day:hover {
  background: var(--surface-hover);
}

.dt24-day.is-outside {
  color: var(--color-muted-foreground);
  opacity: 0.45;
}

.dt24-day.is-before-min {
  opacity: 0.4;
}

.dt24-day.is-today {
  border-color: color-mix(in srgb, var(--color-primary) 55%, var(--color-border));
  color: var(--color-primary);
  font-weight: 650;
}

.dt24-day.is-selected {
  border-color: var(--color-primary);
  color: var(--color-on-primary);
  background: var(--color-primary);
  font-weight: 650;
}

.dt24-time {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  min-width: 0;
  height: 274px;
}

.dt24-time-col {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
}

.dt24-time-col + .dt24-time-col {
  border-left: 1px solid var(--color-border);
}

.dt24-time-head {
  flex: none;
  padding: 8px 4px;
  border-bottom: 1px solid var(--color-border);
  color: var(--color-muted-foreground);
  font-size: 11px;
  font-weight: 600;
  text-align: center;
}

.dt24-time-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px;
  scrollbar-width: thin;
}

.dt24-time-item {
  display: flex;
  width: 100%;
  height: 28px;
  min-height: 28px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 5px;
  color: var(--color-foreground);
  background: transparent;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.dt24-time-item:hover {
  background: var(--surface-hover);
}

.dt24-time-item.is-selected {
  color: var(--color-on-primary);
  background: var(--color-primary);
  font-weight: 650;
}

.dt24-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-top: 1px solid var(--color-border);
  background: color-mix(in srgb, var(--color-muted) 45%, var(--color-card));
}

.dt24-footer-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.dt24-link-btn {
  padding: 2px 6px;
  min-height: 26px;
  border: 0;
  border-radius: 5px;
  color: var(--color-primary);
  background: transparent;
  font-size: 12px;
  font-weight: 550;
}

.dt24-link-btn:hover {
  background: var(--surface-hover);
}

.dt24-preview {
  color: var(--color-muted-foreground);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.dt24-confirm-btn {
  padding: 4px 12px;
  min-height: 28px;
  border: 0;
  border-radius: 6px;
  color: var(--color-on-primary);
  background: var(--color-primary);
  font-size: 12px;
  font-weight: 600;
}

.dt24-confirm-btn:hover {
  filter: brightness(1.06);
}
</style>
