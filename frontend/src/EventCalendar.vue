<script setup lang="ts">
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useJobTrackerStore } from './jobTrackerStore'
import EditorDialog from './EditorDialog.vue'
import BaseSelect from './BaseSelect.vue'
import DateTime24Input from './DateTime24Input.vue'
import ScheduleTimeModeNotice from './ScheduleTimeModeNotice.vue'
import { jsonFetch } from './api'
import { summarizeInterviewReviews } from './interviewSummary'
import { useCalendarEventCapacity } from './useCalendarEventCapacity'
import { confirmDialog } from './modalDialogs'

type ApplicationOption = { id: string; company: string; position: string; appliedDate: string }
type EventItem = {
  id: string
  applicationId: string
  type: string
  title: string
  startsAt: string
  endsAt: string
  location: string
  notes: string
  interviewQuestions: string
  company: string
  position: string
  completed: boolean
  missed: boolean
  abandoned: boolean
  completedAt: string
  createdAt: string
  updatedAt: string
  recordAt: string
}
type EventForm = {
  applicationId: string
  type: string
  title: string
  timeMode: 'point' | 'range'
  startsAt: string
  endsAt: string
  location: string
  notes: string
  interviewQuestions: string
}
type CalendarEvent = { event: EventItem; position: 'point' | 'start' | 'middle' | 'end'; lane: number }
type CalendarCell = { key: string; day: number; inMonth: boolean; events: CalendarEvent[] }

const eventTypes = ['测评', '笔试', '面试', 'Offer', '其他']
const store = useJobTrackerStore()
const { calendarGrid, hiddenCalendarEntryCount, recalculateCalendarCapacity, visibleCalendarEntries } = useCalendarEventCapacity()

const applications = computed<ApplicationOption[]>(() => store.applications.value.map(item => ({
  id: String(item.id),
  company: String(item.company || ''),
  position: String(item.position || ''),
  appliedDate: String(item.appliedDate || ''),
})))

const events = computed<EventItem[]>(() => store.events.value.map(item => {
  const application = store.applications.value.find(value => value.id === item.applicationId)
  const startsAt = String(item.startsAt || item.start || item.date || item.at || '')
  const endsAt = String(item.endsAt || item.end || '')
  const abandoned = Boolean(item.abandoned || (!item.completed && application?.status === '已放弃'))
  const completed = Boolean(item.completed) || abandoned
  const completedAt = String(item.completedAt || '')
  return {
    applicationId: '', type: '', title: '', location: '', notes: '', interviewQuestions: '', missed: false, createdAt: '', updatedAt: '',
    ...item,
    id: String(item.id), startsAt, endsAt, completed, abandoned, completedAt,
    company: String(item.company || application?.company || '未关联公司'),
    position: String(item.position || application?.position || ''),
    recordAt: startsAt,
  } as EventItem
}))

const month = ref(firstOfMonth(new Date()))
const selectedDate = ref(dateKey(new Date()))
const mobileAgenda = ref(false)

const agendaRows = computed(() => {
  const prefix = dateKey(month.value).slice(0, 7)
  const today = dateKey(new Date())
  const rows = new Map<string, CalendarEvent[]>()
  for (const event of events.value) {
    if (event.completed || event.missed || event.abandoned) continue
    const start = event.startsAt.slice(0, 10)
    const end = (event.endsAt || event.startsAt).slice(0, 10)
    const first = dateKey(month.value)
    if (!start || end < first || start.slice(0, 7) > prefix) continue
    const day = start < first ? first : start
    const key = start < today && today <= end && today.startsWith(prefix) ? today : day
    const group = rows.get(key) || []
    group.push({ event, position: 'point', lane: 0 })
    rows.set(key, group)
  }
  return [...rows].sort(([left], [right]) => left.localeCompare(right)).map(([key, entries]) => ({
    key,
    entries: entries.sort((left, right) => (left.event.endsAt || left.event.startsAt).localeCompare(right.event.endsAt || right.event.startsAt)),
  }))
})

const displayedDayGroups = computed(() =>
  mobileAgenda.value ? agendaRows.value : [{ key: selectedDate.value, entries: selectedEvents.value }]
)

const editorOpen = ref(false)
const editing = ref<EventItem | null>(null)
const loading = ref(false)
const error = ref('')
const message = ref('')
let messageTimer: ReturnType<typeof setTimeout> | null = null
const form = reactive<EventForm>(emptyForm())

watch(message, value => {
  if (messageTimer) clearTimeout(messageTimer)
  if (value) messageTimer = setTimeout(() => { if (message.value === value) message.value = '' }, 2600)
})

const monthTitle = computed(() => `${month.value.getFullYear()}年${month.value.getMonth() + 1}月`)
const eventLanes = computed(() => allocateEventLanes(events.value))
const eventEntries = computed(() => new Map(events.value.map(event => [event.id, buildCalendarEntries(event)])))

const eventsByDate = computed(() => {
  const result = new Map<string, CalendarEvent[]>()
  for (const event of events.value) {
    for (const entry of calendarEntries(event)) {
      const items = result.get(entry.key) || []
      items.push({ event, position: entry.position, lane: eventLanes.value.get(event.id) || 0 })
      result.set(entry.key, items)
    }
  }
  return result
})

const selectedEvents = computed(() =>
  calendarEventsOn(selectedDate.value).sort((left, right) => left.event.recordAt.localeCompare(right.event.recordAt))
)

const monthEventCount = computed(() => {
  const prefix = `${month.value.getFullYear()}-${pad(month.value.getMonth() + 1)}`
  return events.value.filter(event => calendarEntries(event).some(entry => entry.key.startsWith(prefix))).length
})

const cells = computed<CalendarCell[]>(() => {
  const year = month.value.getFullYear()
  const monthIndex = month.value.getMonth()
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7
  const firstCell = new Date(year, monthIndex, 1 - offset)
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(firstCell)
    date.setDate(firstCell.getDate() + index)
    const key = dateKey(date)
    return { key, day: date.getDate(), inMonth: date.getMonth() === monthIndex, events: calendarEventsOn(key) }
  })
})

watch(cells, () => nextTick(recalculateCalendarCapacity), { flush: 'post' })
watch(mobileAgenda, isAgenda => {
  if (!isAgenda) nextTick(recalculateCalendarCapacity)
}, { flush: 'post' })

function pad(value: number) { return String(value).padStart(2, '0') }
function dateKey(date: Date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` }
function firstOfMonth(date: Date) { return new Date(date.getFullYear(), date.getMonth(), 1) }

function defaultStartTime(dayKey?: string) {
  if (dayKey && /^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return `${dayKey}T10:00`
  const date = new Date()
  date.setDate(date.getDate() + 1)
  return `${dateKey(date)}T10:00`
}
function emptyForm(dayKey?: string): EventForm {
  return {
    applicationId: applications.value[0]?.id || '',
    type: '面试',
    title: '',
    timeMode: 'point',
    startsAt: defaultStartTime(dayKey),
    endsAt: '',
    location: '',
    notes: '',
    interviewQuestions: '',
  }
}
function toInputTime(value: string) { return value ? value.replace(' ', 'T').slice(0, 16) : '' }
function toApiTime(value: string) { return value ? value.replace('T', ' ').slice(0, 16) : '' }
function formatTime(value: string) { return value ? value.replace('T', ' ') : '未设置' }
function displayAt(event: EventItem) { return event.startsAt || event.recordAt }
function locationLink(value: string) { return String(value || '').match(/https?:\/\/[^\s]+/i)?.[0] || '' }
function locationText(value: string) {
  const link = locationLink(value)
  return String(value || '').replace(link, '').replace(/^[\s·,，;；:：-]+|[\s·,，;；:：-]+$/g, '')
}

async function requestJson(url: string, init?: RequestInit) {
  return jsonFetch<Record<string, any>>(url, { cache: 'no-store', ...init })
}

function datesBetween(start: string, end: string) {
  const result: string[] = []
  const cursor = new Date(`${start}T00:00:00`)
  const last = new Date(`${end}T00:00:00`)
  while (cursor <= last && result.length < 370) {
    result.push(dateKey(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return result
}

function buildCalendarEntries(event: EventItem): Array<{ key: string; position: CalendarEvent['position'] }> {
  if (event.endsAt) {
    const dates = datesBetween(event.startsAt.slice(0, 10), event.endsAt.slice(0, 10))
    return dates.map((key, index) => ({
      key,
      position: dates.length === 1 ? 'point' : index === 0 ? 'start' : index === dates.length - 1 ? 'end' : 'middle',
    }))
  }
  return [{ key: displayAt(event).slice(0, 10), position: 'point' }]
}

function calendarEntries(event: EventItem) { return eventEntries.value.get(event.id) || buildCalendarEntries(event) }

function semanticColorToken(event: EventItem): string {
  if (event.missed) return 'var(--stage-stopped)'
  if (event.abandoned || event.completed) return 'var(--stage-applied)'
  if (event.type === '面试') return 'var(--stage-interview)'
  if (event.type === '测评') return 'var(--stage-assessment)'
  if (event.type === '笔试') return 'var(--stage-test)'
  if (event.type === 'Offer') return 'var(--stage-offer)'
  return 'var(--stage-pending)'
}

function allocateEventLanes(items: EventItem[]) {
  const occupied: Array<Set<string>> = []
  const result = new Map<string, number>()
  const ordered = [...items].sort((left, right) => {
    const leftStart = calendarEntries(left)[0]?.key || ''
    const rightStart = calendarEntries(right)[0]?.key || ''
    return leftStart.localeCompare(rightStart) || left.recordAt.localeCompare(right.recordAt) || left.id.localeCompare(right.id)
  })
  for (const event of ordered) {
    const dates = calendarEntries(event).map(entry => entry.key)
    let lane = occupied.findIndex(taken => dates.every(date => !taken.has(date)))
    if (lane < 0) { lane = occupied.length; occupied.push(new Set()) }
    dates.forEach(date => occupied[lane].add(date))
    result.set(event.id, lane)
  }
  return result
}

function calendarEventsOn(key: string): CalendarEvent[] {
  return eventsByDate.value.get(key) || []
}

function eventStyle(entry: CalendarEvent, displayIndex?: number) {
  return {
    '--event-color': semanticColorToken(entry.event),
    gridRow: String((displayIndex ?? entry.lane) + 1),
  }
}

function changeMonth(offset: number) {
  const nextMonth = new Date(month.value.getFullYear(), month.value.getMonth() + offset, 1)
  month.value = nextMonth
  const day = Math.min(Number(selectedDate.value.slice(-2)) || 1, new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate())
  selectedDate.value = dateKey(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), day))
}

function resetMonth() {
  month.value = firstOfMonth(new Date())
  selectedDate.value = dateKey(new Date())
}

function selectDate(key: string) {
  selectedDate.value = key
  const match = key.match(/^(\d{4})-(\d{2})/)
  if (match) {
    const y = Number(match[1]), m = Number(match[2]) - 1
    if (y !== month.value.getFullYear() || m !== month.value.getMonth()) {
      month.value = new Date(y, m, 1)
    }
  }
}

let editorSnapshot = ''
async function dismissEditor() {
  if (loading.value) return
  if (JSON.stringify(form) !== editorSnapshot && !await confirmDialog('本次修改尚未保存。', { title: '放弃修改？', confirmText: '放弃修改', cancelText: '继续编辑' })) return
  closeEditor()
}

function openCreate() {
  if (!applications.value.length) {
    error.value = '请先在投递记录中添加至少一条投递，再创建日程'
    return
  }
  editing.value = null
  Object.assign(form, emptyForm(selectedDate.value))
  editorSnapshot = JSON.stringify(form)
  editorOpen.value = true
  message.value = ''
  error.value = ''
}

function edit(item: EventItem) {
  editing.value = item
  Object.assign(form, {
    applicationId: item.applicationId,
    type: item.type,
    title: item.title,
    timeMode: item.endsAt ? 'range' : 'point',
    startsAt: toInputTime(item.startsAt),
    endsAt: toInputTime(item.endsAt),
    location: item.location,
    notes: item.notes,
    interviewQuestions: item.interviewQuestions,
  })
  editorSnapshot = JSON.stringify(form)
  editorOpen.value = true
  message.value = ''
  error.value = ''
}

function closeEditor() {
  editorOpen.value = false
  editing.value = null
  Object.assign(form, emptyForm())
}

async function save() {
  if (!form.applicationId) { error.value = '请选择关联投递'; return }
  if (form.timeMode === 'range' && !form.endsAt) { error.value = '时间段日程必须填写结束时间'; return }
  if (form.timeMode === 'range' && new Date(form.endsAt).getTime() <= new Date(form.startsAt).getTime()) {
    error.value = '结束时间必须晚于开始时间'
    return
  }
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    const current = editing.value
    const changedReview = Boolean(current?.completed && form.interviewQuestions.trim()
      && current.interviewQuestions?.trim() !== form.interviewQuestions.trim())
    const payload = {
      applicationId: form.applicationId,
      type: form.type,
      title: form.title,
      startsAt: toApiTime(form.startsAt),
      endsAt: form.timeMode === 'range' ? toApiTime(form.endsAt) : '',
      location: form.location,
      notes: form.notes,
      ...(current?.completed && !current.missed && !current.abandoned ? { interviewQuestions: form.interviewQuestions } : {}),
      expectedUpdatedAt: current?.updatedAt || '',
    }
    const result = await requestJson(
      current ? `/api/poc/event-sandbox/events/${encodeURIComponent(current.id)}` : '/api/poc/event-sandbox/events',
      { method: current ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
    )
    if (!result.response.ok) throw new Error(result.body.message || '保存日程失败')
    message.value = current ? '日程已更新' : '日程已创建'
    closeEditor()
    await store.refresh()
    if (changedReview) void summarizeInterviewReviews().catch(() => { /* ignore */ })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存日程失败'
  } finally {
    loading.value = false
  }
}

async function resolve(item: EventItem, action: 'complete' | 'miss' | 'abandon' | 'restore') {
  if ((action === 'abandon' || action === 'miss') && !await confirmDialog(
    `确认将「${item.company} · ${item.title || item.type}」标记为${action === 'abandon' ? '已放弃' : '已错过'}吗？`,
    { title: action === 'abandon' ? '放弃日程' : '标记错过', confirmText: '确认', tone: 'warning' }
  )) return
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await requestJson(`/api/poc/event-sandbox/events/${encodeURIComponent(item.id)}/resolution`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, expectedUpdatedAt: item.updatedAt }),
    })
    if (!result.response.ok) throw new Error(result.body.message || '更新日程状态失败')
    message.value = action === 'complete' ? '日程已完成' : action === 'miss' ? '日程已标记错过' : action === 'abandon' ? '日程已放弃' : '日程已恢复为待完成'
    await store.refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '更新日程状态失败'
  } finally {
    loading.value = false
  }
}

async function remove(item: EventItem) {
  if (!await confirmDialog(`确认删除「${item.company} · ${item.title || item.type}」日程吗？`, { title: '删除日程', confirmText: '删除', tone: 'danger' })) return
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await requestJson(`/api/poc/event-sandbox/events/${encodeURIComponent(item.id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedUpdatedAt: item.updatedAt }),
    })
    if (!result.response.ok) throw new Error(result.body.message || '删除日程失败')
    message.value = '日程已删除'
    if (editing.value?.id === item.id) closeEditor()
    await store.refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '删除日程失败'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section class="event-sandbox">
    <WorkspaceSkeleton v-if="!store.initialized.value && store.loading.value" label="正在加载日程" layout="columns" :count="2" />

    <template v-else>
      <div class="calendar-topbar">
        <div class="calendar-view-toggle" role="group" aria-label="日程视图">
          <button type="button" :aria-pressed="!mobileAgenda" :class="{ active: !mobileAgenda }" @click="mobileAgenda = false">月历视图</button>
          <button type="button" :aria-pressed="mobileAgenda" :class="{ active: mobileAgenda }" @click="mobileAgenda = true">本月待办</button>
        </div>
        <button type="button" class="primary-action create-event-btn" :disabled="!applications.length" @click="openCreate">
          <AppIcon name="plus" :size="15" />
          <span>新增日程</span>
        </button>
      </div>

      <div class="calendar-layout" :class="{ 'is-agenda': mobileAgenda }">
        <div class="calendar-pane">
          <div class="calendar-head">
            <div class="calendar-title">
              <strong>{{ monthTitle }}</strong>
              <span>共 {{ monthEventCount }} 项</span>
            </div>
            <div class="calendar-nav">
              <button type="button" class="secondary icon-button compact-icon" aria-label="上一个月" title="上一个月" @click="changeMonth(-1)">
                <AppIcon name="chevron-left" :size="16" />
              </button>
              <button type="button" class="secondary today-btn" @click="resetMonth">今天</button>
              <button type="button" class="secondary icon-button compact-icon" aria-label="下一个月" title="下一个月" @click="changeMonth(1)">
                <AppIcon name="chevron-right" :size="16" />
              </button>
            </div>
          </div>

          <div class="weekdays">
            <b v-for="day in ['一', '二', '三', '四', '五', '六', '日']" :key="day">周{{ day }}</b>
          </div>

          <div ref="calendarGrid" class="calendar-grid">
            <button
              v-for="(cell, cellIndex) in cells"
              :key="cell.key"
              :data-calendar-date="cell.key"
              type="button"
              :class="[
                'day',
                {
                  outside: !cell.inMonth,
                  selected: cell.key === selectedDate,
                  today: cell.key === dateKey(new Date())
                }
              ]"
              :aria-label="`${cell.key}，${cell.events.length} 项日程`"
              :aria-pressed="cell.key === selectedDate"
              @click="selectDate(cell.key)"
            >
              <span class="day-number">{{ cell.day }}</span>
              <span class="day-events">
                <small
                  v-for="(entry, index) in visibleCalendarEntries(cell.key, cell.events)"
                  :key="entry.event.id + entry.position"
                  :style="eventStyle(entry, index)"
                  :class="['event-chip', entry.position, { completed: entry.event.completed, missed: entry.event.missed, abandoned: entry.event.abandoned }]"
                >
                  {{ entry.position === 'point' || entry.position === 'start' || cellIndex % 7 === 0 ? `${entry.event.company} · ${entry.event.title || entry.event.type}` : '' }}
                </small>
              </span>
              <i v-if="hiddenCalendarEntryCount(cell.key, cell.events)" class="event-overflow">+{{ hiddenCalendarEntryCount(cell.key, cell.events) }}</i>
            </button>
          </div>
        </div>

        <aside class="selected-list">
          <div class="selected-head">
            <h3 aria-live="polite">{{ mobileAgenda ? `${monthTitle}待办` : `${selectedDate} 日程` }}</h3>
            <span class="selected-count">{{ mobileAgenda ? agendaRows.reduce((s, g) => s + g.entries.length, 0) : selectedEvents.length }} 项</span>
          </div>

          <div :key="mobileAgenda ? 'agenda' : selectedDate" class="selected-scroll">
            <p v-if="mobileAgenda && !displayedDayGroups.length" class="empty">本月暂无待办日程。</p>

            <template v-for="group in displayedDayGroups" :key="group.key">
              <h4 v-if="mobileAgenda" class="agenda-day">{{ group.key }}</h4>
              <article
                v-for="entry in group.entries"
                :key="entry.event.id"
                class="agenda-card"
                :style="eventStyle(entry)"
                :class="{ completed: entry.event.completed, missed: entry.event.missed, abandoned: entry.event.abandoned }"
              >
                <div class="event-main">
                  <div class="event-title-row">
                    <a
                      v-if="locationLink(entry.event.location)"
                      class="event-title-link"
                      :href="locationLink(entry.event.location)"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <strong>{{ entry.event.company }} · {{ entry.event.title || entry.event.type }}</strong>
                      <AppIcon name="external-link" :size="13" />
                    </a>
                    <strong v-else>{{ entry.event.company }} · {{ entry.event.title || entry.event.type }}</strong>
                    <span class="event-status" :class="{ missed: entry.event.missed, done: entry.event.completed && !entry.event.missed && !entry.event.abandoned }">
                      {{ entry.event.abandoned ? '已放弃' : entry.event.missed ? '已错过' : entry.event.completed ? '已完成' : '待完成' }}
                    </span>
                  </div>
                  <span class="event-sub">{{ entry.event.position ? `${entry.event.position} · ` : '' }}{{ entry.event.type }}</span>
                  <span class="event-time">{{ entry.event.endsAt ? `${formatTime(entry.event.startsAt)} 至 ${formatTime(entry.event.endsAt)}` : formatTime(entry.event.startsAt || entry.event.recordAt) }}</span>
                  <span v-if="locationText(entry.event.location)" class="event-location">{{ locationText(entry.event.location) }}</span>
                  <p v-if="entry.event.notes?.trim()" class="event-note">{{ entry.event.notes }}</p>
                </div>

                <div class="event-actions">
                  <button type="button" class="secondary icon-button compact-icon" aria-label="编辑日程" title="编辑" @click="edit(entry.event)"><AppIcon name="edit" :size="15" /></button>
                  <button v-if="entry.event.completed" type="button" class="secondary icon-button compact-icon" aria-label="恢复日程" title="恢复待办" @click="resolve(entry.event, 'restore')"><AppIcon name="undo" :size="15" /></button>
                  <template v-else>
                    <button type="button" class="success-button icon-button compact-icon" aria-label="完成日程" title="标记完成" @click="resolve(entry.event, 'complete')"><AppIcon name="check" :size="15" /></button>
                    <button type="button" class="warning-button icon-button compact-icon" aria-label="放弃日程" title="放弃" @click="resolve(entry.event, 'abandon')"><AppIcon name="ban" :size="15" /></button>
                    <button type="button" class="warning-button icon-button compact-icon" aria-label="标记错过" title="错过" @click="resolve(entry.event, 'miss')"><AppIcon name="clock-x" :size="15" /></button>
                  </template>
                  <button type="button" class="danger-outline icon-button compact-icon push-right" aria-label="删除日程" title="删除" @click="remove(entry.event)"><AppIcon name="trash" :size="15" /></button>
                </div>
              </article>
            </template>

            <div v-if="!mobileAgenda && !selectedEvents.length" class="empty-day">
              <p>当天暂无日程安排</p>
              <button v-if="applications.length" type="button" class="secondary" @click="openCreate">为此日新增日程</button>
            </div>
          </div>
        </aside>
      </div>

      <Teleport to="body">
        <EditorDialog v-if="editorOpen" backdrop-class="edit-backdrop" labelled-by="event-editor-title" @dismiss="dismissEditor">
          <form class="event-form edit-modal" @submit.prevent="save">
            <button type="button" class="modal-close icon-button" aria-label="关闭日程编辑窗口" title="关闭" @click="dismissEditor"><AppIcon name="close" :size="17" /></button>
            <h3 id="event-editor-title" class="wide">{{ editing ? '编辑日程' : '新增日程' }}</h3>
            <ScheduleTimeModeNotice class="wide" :mode="form.timeMode" selectable @select="form.timeMode = $event" />
            <label class="wide">
              <span>关联投递 *</span>
              <BaseSelect v-model="form.applicationId" :options="applications.map(item => ({ value: item.id, label: `${item.company} · ${item.position}` }))" :disabled="Boolean(editing)" />
            </label>
            <label><span>类型</span><BaseSelect v-model="form.type" :options="eventTypes" /></label>
            <label><span>日程名称 *</span><input v-model="form.title" autofocus maxlength="200" required placeholder="如：技术一面" /></label>
            <div class="schedule-time-fields wide" :class="{ 'is-point': form.timeMode === 'point' }">
              <label><span>{{ form.timeMode === 'range' ? '开始时间 *' : '时间 *' }}</span><DateTime24Input v-model="form.startsAt" required :aria-label="form.timeMode === 'range' ? '开始时间' : '时间'" /></label>
              <label v-if="form.timeMode === 'range'"><span>结束时间 *</span><DateTime24Input v-model="form.endsAt" :min="form.startsAt" required aria-label="结束时间" /></label>
            </div>
            <label class="wide"><span>地点 / 链接</span><input v-model="form.location" maxlength="1000" placeholder="会议链接或面试地点" /></label>
            <label class="wide"><span>备注</span><textarea v-model="form.notes" maxlength="4000" rows="3" /></label>
            <label v-if="editing?.completed && !editing.missed && !editing.abandoned" class="wide">
              <span>面试回顾 · 面试官问题清单</span>
              <textarea v-model="form.interviewQuestions" maxlength="8000" rows="6" placeholder="每行记录一个面试官提出的问题" />
              <small>与日程备注独立保存，用于面试总结。</small>
            </label>
            <p v-if="error" class="wide field-error" role="alert">{{ error }}</p>
            <div class="form-actions wide">
              <button class="primary-action" :disabled="loading">{{ editing ? '保存修改' : '创建日程' }}</button>
              <button type="button" class="secondary" @click="dismissEditor">取消</button>
            </div>
          </form>
        </EditorDialog>
      </Teleport>

      <div v-if="message || (error && !editorOpen)" class="calendar-toasts">
        <p v-if="message" class="feedback success">{{ message }}</p>
        <p v-if="error && !editorOpen" class="feedback danger" role="alert">{{ error }}</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.event-sandbox {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 12px;
}

.calendar-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: none;
}

.calendar-view-toggle {
  display: inline-flex;
  padding: 3px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-card);
  gap: 2px;
}
.calendar-view-toggle button {
  min-height: 30px;
  padding: 4px 12px;
  border: 0;
  border-radius: 6px;
  color: var(--color-muted-foreground);
  background: transparent;
  font-size: 13px;
  font-weight: 550;
}
.calendar-view-toggle button:hover {
  color: var(--color-foreground);
}
.calendar-view-toggle button.active {
  color: var(--color-on-primary);
  background: var(--color-primary);
}

.create-event-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  min-height: 36px;
  padding: 0 14px;
  font-size: 13px;
}

.calendar-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: 16px;
  flex: 1 1 auto;
  min-height: 0;
}
.calendar-layout.is-agenda {
  grid-template-columns: 1fr;
}
.calendar-layout.is-agenda .calendar-pane {
  display: none;
}

.calendar-pane,
.selected-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
  overflow: hidden;
}

.calendar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--color-border);
  flex: none;
}
.calendar-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.calendar-title strong {
  font-size: 17px;
  font-weight: 650;
  color: var(--color-foreground);
}
.calendar-title span {
  color: var(--color-muted-foreground);
  font-size: 12.5px;
}
.calendar-nav {
  display: flex;
  align-items: center;
  gap: 6px;
}
.today-btn {
  height: 32px;
  min-height: 32px;
  padding: 0 12px;
  font-size: 12.5px;
}

.weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  border-bottom: 1px solid var(--color-border);
  background: var(--color-muted);
  flex: none;
}
.weekdays b {
  padding: 8px 6px;
  color: var(--color-muted-foreground);
  font-size: 12px;
  font-weight: 600;
  text-align: center;
}

.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  grid-template-rows: repeat(6, minmax(0, 1fr));
  flex: 1 1 auto;
  min-height: 0;
}

.day {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 0;
  min-height: 82px;
  padding: 6px;
  border: 0;
  border-right: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  border-radius: 0;
  background: var(--color-card);
  text-align: left;
  overflow: hidden;
  transition: background-color var(--duration-fast) ease-out;
}
.day:nth-child(7n) { border-right: 0; }
.day:nth-child(n + 36) { border-bottom: 0; }
.day:hover { background: var(--surface-hover); }
.day.outside { background: var(--color-background); }
.day.outside .day-number { color: var(--color-muted-foreground); opacity: 0.55; }
.day.selected {
  background: var(--surface-selected);
  box-shadow: inset 0 0 0 1.5px var(--color-primary);
}

.day-number {
  display: inline-grid;
  width: 24px;
  height: 24px;
  place-items: center;
  margin-bottom: 4px;
  border-radius: 6px;
  color: var(--color-foreground);
  font-size: 12.5px;
  font-weight: 600;
  flex: none;
}
.day.today .day-number {
  color: var(--color-on-primary);
  background: var(--color-primary);
}

.day-events {
  display: grid;
  flex: 0 1 auto;
  min-height: 0;
  align-content: start;
  --calendar-event-row-height: 18px;
  grid-auto-rows: var(--calendar-event-row-height);
  gap: 2px;
  min-width: 0;
}

.event-chip {
  display: block;
  height: 18px;
  padding: 0 6px;
  overflow: hidden;
  border-radius: 4px;
  color: color-mix(in srgb, var(--event-color) 85%, var(--color-foreground));
  background: color-mix(in srgb, var(--event-color) 14%, var(--color-card));
  font-size: 11px;
  font-weight: 550;
  line-height: 18px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.event-chip.start {
  margin-right: -6px;
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
  border-left: 2.5px solid var(--event-color);
}
.event-chip.middle {
  margin-inline: -6px;
  border-radius: 0;
  background: color-mix(in srgb, var(--event-color) 18%, var(--color-card));
}
.event-chip.end {
  margin-left: -6px;
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
}
.event-chip.point {
  border-left: 2.5px solid var(--event-color);
}
.event-chip.completed,
.event-chip.abandoned {
  opacity: 0.65;
  text-decoration: line-through;
}

.event-overflow {
  flex: none;
  margin-top: 2px;
  color: var(--color-muted-foreground);
  font-size: 11px;
  font-style: normal;
  font-weight: 600;
  line-height: 14px;
}

/* Right agenda pane */
.selected-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-border);
  flex: none;
}
.selected-head h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
}
.selected-count {
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--color-muted-foreground);
  background: var(--color-muted);
  font-size: 12px;
  font-weight: 550;
}

.selected-scroll {
  display: grid;
  align-content: start;
  gap: 10px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 14px;
}

.agenda-day {
  margin: 8px 0 0;
  color: var(--color-muted-foreground);
  font-size: 12px;
  font-weight: 600;
}
.agenda-day:first-child { margin-top: 0; }

.agenda-card {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--color-border);
  border-left: 3px solid var(--event-color, var(--color-primary));
  border-radius: var(--radius-md);
  background: var(--color-background);
}
.agenda-card.completed,
.agenda-card.abandoned {
  opacity: 0.72;
}

.event-main {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.event-title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.event-title-row strong {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-foreground);
  overflow-wrap: anywhere;
}
.event-title-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--color-foreground);
  text-decoration: none;
}
.event-title-link:hover { color: var(--color-primary); }

.event-status {
  padding: 2px 7px;
  border-radius: 999px;
  color: var(--color-warning);
  background: color-mix(in srgb, var(--color-warning) 12%, var(--color-card));
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
}
.event-status.done {
  color: var(--color-success);
  background: color-mix(in srgb, var(--color-success) 12%, var(--color-card));
}
.event-status.missed {
  color: var(--color-destructive);
  background: color-mix(in srgb, var(--color-destructive) 12%, var(--color-card));
}

.event-sub,
.event-time,
.event-location {
  color: var(--color-muted-foreground);
  font-size: 12.5px;
}
.event-note {
  margin: 4px 0 0;
  padding: 6px 9px;
  border-radius: 6px;
  color: var(--color-muted-foreground);
  background: var(--color-card);
  font-size: 12px;
  line-height: 1.5;
}

.event-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border);
}
.event-actions .push-right {
  margin-left: auto;
}

.empty-day {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 28px 14px;
  text-align: center;
}
.empty-day p { margin: 0; font-size: 13px; }

/* Modal form */
.edit-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  padding: 20px;
}
.edit-modal {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  width: min(640px, 100%);
  max-height: 90vh;
  overflow: auto;
  padding: 24px;
}
.edit-modal .modal-close {
  position: absolute;
  top: 14px;
  right: 14px;
}
.edit-modal h3 { margin: 0 0 4px; font-size: 18px; }
.edit-modal .wide { grid-column: 1 / -1; }
.edit-modal label { display: grid; gap: 6px; font-size: 13px; font-weight: 550; color: var(--color-foreground); }
.edit-modal label > small { color: var(--color-muted-foreground); font-size: 12px; font-weight: 400; }
.schedule-time-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.schedule-time-fields.is-point { grid-template-columns: 1fr; }
.form-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.form-actions button { padding: 0 16px; }
.field-error {
  margin: 0;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--color-destructive) 35%, var(--color-border));
  border-radius: var(--radius-md);
  color: var(--color-destructive);
  background: color-mix(in srgb, var(--color-destructive) 8%, var(--color-card));
  font-size: 12.5px;
  font-weight: 600;
}

.calendar-toasts {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 60;
  display: grid;
  gap: 8px;
}
.calendar-toasts .feedback {
  margin: 0;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-float);
}

@media (max-width: 960px) {
  .calendar-layout {
    grid-template-columns: 1fr;
    height: auto;
  }
  .day { min-height: 68px; }
}
@media (max-width: 600px) {
  .edit-modal, .schedule-time-fields { grid-template-columns: 1fr; }
}
</style>
