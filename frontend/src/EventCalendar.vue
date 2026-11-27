<script setup lang="ts">
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useJobTrackerStore } from './jobTrackerStore'
import EditorDialog from './EditorDialog.vue'
import BaseSelect from './BaseSelect.vue'
import ScheduleTimeModeNotice from './ScheduleTimeModeNotice.vue'
import { jsonFetch } from './api'
import { summarizeInterviewReviews } from './interviewSummary'
import { useCalendarEventCapacity } from './useCalendarEventCapacity'
import { confirmDialog } from './modalDialogs'

type SandboxStatus = { enabled: boolean; configured: boolean; isolated: boolean; message: string }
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
type CalendarEvent = { event: EventItem; position: 'point' | 'start' | 'middle' | 'end'; lane: number; color: number }
type CalendarCell = { key: string; day: number; inMonth: boolean; events: CalendarEvent[] }

const eventTypes = ['测评', '笔试', '面试', 'Offer', '其他']
const eventColors = [
  ['#356fc0','#e3efff'], ['#7b58bd','#eee7fb'], ['#c47819','#fff0d5'], ['#198176','#ddf4f0'],
  ['#c34f5a','#fde6e9'], ['#347f9d','#e0f1f7'], ['#66752e','#edf2d8'], ['#a04f91','#f7e4f3']
] as const
const store = useJobTrackerStore()
const { calendarGrid, hiddenCalendarEntryCount, recalculateCalendarCapacity, visibleCalendarEntries } = useCalendarEventCapacity()
const sandbox: SandboxStatus = { enabled:true, configured:true, isolated:false, message:'可写数据源' }
const applications = computed<ApplicationOption[]>(() => store.applications.value.map(item => ({
  id:String(item.id), company:String(item.company || ''), position:String(item.position || ''), appliedDate:String(item.appliedDate || '')
})))
const events = computed<EventItem[]>(() => store.events.value.map(item => {
  const application = store.applications.value.find(value => value.id === item.applicationId)
  const startsAt = String(item.startsAt || item.start || item.date || item.at || '')
  const endsAt = String(item.endsAt || item.end || '')
  const abandoned = Boolean(item.abandoned || (!item.completed && application?.status === '已放弃'))
  const completed = Boolean(item.completed) || abandoned
  const completedAt = String(item.completedAt || '')
  return {
    applicationId:'', type:'', title:'', location:'', notes:'', interviewQuestions:'', missed:false, createdAt:'', updatedAt:'',
    ...item,
    id:String(item.id), startsAt, endsAt, completed, abandoned, completedAt,
    company:String(item.company || application?.company || '未关联公司'),
    position:String(item.position || application?.position || '未关联岗位'),
    recordAt:startsAt
  } as EventItem
}))
const month = ref(firstOfMonth(new Date()))
const selectedDate = ref(dateKey(new Date()))
const mobileAgenda = ref(false)
const agendaRows = computed(() => {
  const prefix = dateKey(month.value).slice(0,7)
  const today = dateKey(new Date())
  const rows = new Map<string, CalendarEvent[]>()
  for (const event of events.value) {
    if (event.completed || event.missed || event.abandoned) continue
    const start = event.startsAt.slice(0,10)
    const end = (event.endsAt || event.startsAt).slice(0,10)
    const first = dateKey(month.value)
    if (!start || end < first || start.slice(0,7) > prefix) continue
    const day = start < first ? first : start
    const key = start < today && today <= end && today.startsWith(prefix) ? today : day
    const group = rows.get(key) || []
    group.push({ event, position: 'point', lane: 0, color: eventColor(event) })
    rows.set(key, group)
  }
  return [...rows].sort(([left], [right]) => left.localeCompare(right)).map(([key, entries]) => ({
    key, entries: entries.sort((left,right) => (left.event.endsAt || left.event.startsAt).localeCompare(right.event.endsAt || right.event.startsAt))
  }))
})
const displayedDayGroups = computed(() => mobileAgenda.value ? agendaRows.value : [{ key: selectedDate.value, entries: selectedEvents.value }])
const editing = ref<EventItem | null>(null)
const loading = ref(false)
const error = ref('')
const message = ref('')
const form = reactive<EventForm>(emptyForm())
const monthTitle = computed(() => `${month.value.getFullYear()}年${month.value.getMonth() + 1}月`)
const eventLanes = computed(() => allocateEventLanes(events.value))
const eventColorAssignments = computed(() => allocateEventColors(events.value))
const eventEntries = computed(() => new Map(events.value.map(event => [event.id, buildCalendarEntries(event)])))
const eventsByDate = computed(() => {
  const result = new Map<string, CalendarEvent[]>()
  for (const event of events.value) {
    for (const entry of calendarEntries(event)) {
      const items = result.get(entry.key) || []
      items.push({ event, position:entry.position, lane:eventLanes.value.get(event.id) || 0, color:eventColor(event) })
      result.set(entry.key, items)
    }
  }
  return result
})
const selectedEvents = computed(() => calendarEventsOn(selectedDate.value).sort((left, right) => left.event.recordAt.localeCompare(right.event.recordAt)))
const monthEventCount = computed(() => {
  const prefix = `${month.value.getFullYear()}-${pad(month.value.getMonth() + 1)}`
  return events.value.filter(event => calendarEntries(event).some(entry => entry.key.startsWith(prefix))).length
})
const canGoPrevious = computed(() => monthValue(month.value) > monthValue(scheduleBounds().first))
const canGoNext = computed(() => monthValue(month.value) < monthValue(scheduleBounds().last))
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

function pad(value: number) { return String(value).padStart(2, '0') }
function dateKey(date: Date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` }
function firstOfMonth(date: Date) { return new Date(date.getFullYear(), date.getMonth(), 1) }
function monthValue(date: Date) { return date.getFullYear() * 12 + date.getMonth() }
function scheduleBounds() {
  const values = [
    dateKey(firstOfMonth(new Date())).slice(0,7),
    ...applications.value.map(application => String(application.appliedDate || '').slice(0, 7)),
    ...events.value.flatMap(event => calendarEntries(event).map(entry => entry.key.slice(0, 7)))
  ].filter(value => /^\d{4}-\d{2}$/.test(value)).sort()
  const fallback = firstOfMonth(new Date())
  if (!values.length) return { first:fallback, last:fallback }
  const toDate = (value:string) => new Date(Number(value.slice(0,4)), Number(value.slice(5,7)) - 1, 1)
  return { first:toDate(values[0]), last:toDate(values[values.length - 1]) }
}
function clampMonth(candidate: Date) {
  const bounds = scheduleBounds(), value = monthValue(candidate)
  if (value < monthValue(bounds.first)) return bounds.first
  if (value > monthValue(bounds.last)) return bounds.last
  return candidate
}
function tomorrowAtNine() {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(9, 0, 0, 0)
  return `${dateKey(date)}T09:00`
}
function emptyForm(): EventForm {
  return { applicationId: '', type: '面试', title: '', timeMode: 'point', startsAt: tomorrowAtNine(), endsAt: '', location: '', notes: '', interviewQuestions: '' }
}
function toInputTime(value: string) { return value ? value.replace(' ', 'T').slice(0, 16) : '' }
function toApiTime(value: string) { return value ? value.replace('T', ' ').slice(0, 16) : '' }
function formatTime(value: string) { return value ? value.replace('T', ' ') : '未设置' }
function displayAt(event: EventItem) { return event.startsAt || event.recordAt }
function locationLink(value: string) { return String(value || '').match(/https?:\/\/[^\s]+/i)?.[0] || '' }
function locationText(value: string) { const link=locationLink(value); return String(value || '').replace(link,'').replace(/^[\s·,，;；:：-]+|[\s·,，;；:：-]+$/g,'') }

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
      position: dates.length === 1 ? 'point' : index === 0 ? 'start' : index === dates.length - 1 ? 'end' : 'middle'
    }))
  }
  return [{ key: displayAt(event).slice(0, 10), position: 'point' }]
}

function calendarEntries(event: EventItem) { return eventEntries.value.get(event.id) || buildCalendarEntries(event) }

function stableColor(event: EventItem) {
  let hash = 0
  for (const character of String(event.id || `${event.company}-${event.title}-${event.startsAt}`)) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0
  return Math.abs(hash) % eventColors.length
}
function allocateEventColors(items: EventItem[]) {
  const result = new Map<string, number>()
  const dateColors = new Map<string, Set<number>>()
  const ordered = [...items].sort((left, right) => (calendarEntries(left)[0]?.key || '').localeCompare(calendarEntries(right)[0]?.key || '') || left.id.localeCompare(right.id))
  for (const event of ordered) {
    const dates = calendarEntries(event).map(entry => entry.key)
    const used = new Set(dates.flatMap(date => [...(dateColors.get(date) || [])]))
    const preferred = stableColor(event)
    const color = [preferred, ...eventColors.map((_, index) => index)].find(index => !used.has(index)) ?? preferred
    result.set(event.id, color)
    dates.forEach(date => { if (!dateColors.has(date)) dateColors.set(date, new Set()); dateColors.get(date)!.add(color) })
  }
  return result
}
function eventColor(event: EventItem) { return eventColorAssignments.value.get(event.id) ?? stableColor(event) }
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


function eventStyle(entry: CalendarEvent, displayIndex?: number) { const color=eventColors[entry.color]; return { '--event-color':color[0], '--event-bg':color[1], gridRow:String((displayIndex ?? entry.lane) + 1) } }

function changeMonth(offset: number) {
  const nextMonth = clampMonth(new Date(month.value.getFullYear(), month.value.getMonth() + offset, 1))
  if (monthValue(nextMonth) === monthValue(month.value)) return
  month.value = nextMonth
  const day = Math.min(Number(selectedDate.value.slice(-2)) || 1, new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate())
  selectDate(dateKey(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), day)))
}
function resetMonth() {
  const nextMonth = firstOfMonth(new Date())
  const today = dateKey(new Date())
  month.value = nextMonth
  selectDate(today)
}
function selectDate(key: string) {
  if (selectedDate.value === key) return
  selectedDate.value = key
}

let editorSnapshot = ''
async function dismissEditor() {
  if (loading.value) return
  if (JSON.stringify(form) !== editorSnapshot && !await confirmDialog('本次修改尚未保存。', { title: '放弃修改？', confirmText: '放弃修改', cancelText: '继续编辑' })) return
  resetForm()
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
    interviewQuestions: item.interviewQuestions
  })
  editorSnapshot = JSON.stringify(form)
  message.value = ''
  error.value = ''
}

function resetForm() {
  editing.value = null
  const fresh = emptyForm()
  fresh.applicationId = applications.value[0]?.id || ''
  Object.assign(form, fresh)
}

async function save() {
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
      expectedUpdatedAt: current?.updatedAt || ''
    }
    const result = await requestJson(
      current ? `/api/poc/event-sandbox/events/${encodeURIComponent(current.id)}` : '/api/poc/event-sandbox/events',
      { method: current ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
    )
    if (!result.response.ok) throw new Error(result.body.message || '保存日程失败')
    message.value = current ? '日程已更新，并已生成变更前备份' : '日程已新增，并已同步岗位进度'
    resetForm()
    await store.refresh()
    if (changedReview) void summarizeInterviewReviews().catch(() => { /* The workbench offers a retry when AI is unavailable. */ })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存日程失败'
  } finally {
    loading.value = false
  }
}

async function resolve(item: EventItem, action: 'complete' | 'miss' | 'abandon' | 'restore') {
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await requestJson(`/api/poc/event-sandbox/events/${encodeURIComponent(item.id)}/resolution`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, expectedUpdatedAt: item.updatedAt })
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
  if (!await confirmDialog(`确认从测试库删除“${item.company} / ${item.title || item.type}”日程吗？`, { title: '删除日程', confirmText: '删除', tone: 'danger' })) return
  loading.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await requestJson(`/api/poc/event-sandbox/events/${encodeURIComponent(item.id)}`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedUpdatedAt: item.updatedAt })
    })
    if (!result.response.ok) throw new Error(result.body.message || '删除日程失败')
    message.value = '日程及对应岗位历史已删除'
    if (editing.value?.id === item.id) resetForm()
    await store.refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '删除日程失败'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section class="card event-sandbox">

    <div v-if="sandbox && !sandbox.enabled" class="notice">
      <strong>{{ sandbox.message }}</strong><span>日程写入与职位 CRUD 共用同一套隔离测试库开关。</span>
    </div>

    <WorkspaceSkeleton v-else-if="!store.initialized.value && store.loading.value" label="正在加载日程" layout="columns" :count="2" />
    <template v-else-if="sandbox?.enabled">
<p v-if="message" class="success">{{ message }}</p>
      <div class="calendar-view-toggle" role="group" aria-label="日程视图">
        <button type="button" :aria-pressed="!mobileAgenda" @click="mobileAgenda = false"><AppIcon name="check" :size="16" />月历</button>
        <button type="button" :aria-pressed="mobileAgenda" @click="mobileAgenda = true"><AppIcon name="check" :size="16" />待办列表</button>
      </div>
      <div class="calendar-layout" :class="{ 'is-agenda': mobileAgenda }">
        <div class="calendar-pane workspace-light-surface">
          <div class="calendar-head">
            <div><strong>{{ monthTitle }}</strong><span>当月 {{ monthEventCount }} 项日程</span></div>
            <div><button class="secondary compact icon-button compact-icon workspace-light-action" :disabled="!canGoPrevious" aria-label="上一个月" title="上一个月" @click="changeMonth(-1)"><AppIcon name="chevron-left" /></button><button class="secondary compact" @click="resetMonth">本月</button><button class="secondary compact icon-button compact-icon workspace-light-action" :disabled="!canGoNext" aria-label="下一个月" title="下一个月" @click="changeMonth(1)"><AppIcon name="chevron-right" /></button></div>
          </div>
          <div class="weekdays"><b v-for="day in ['一','二','三','四','五','六','日']" :key="day">周{{ day }}</b></div>
          <div ref="calendarGrid" class="calendar-grid">
            <button v-for="cell in cells" :key="cell.key" :data-calendar-date="cell.key" type="button" :disabled="!cell.inMonth" :class="['day', { outside: !cell.inMonth, selected: cell.inMonth && cell.key === selectedDate, today: cell.inMonth && cell.key === dateKey(new Date()) }]" :aria-label="cell.inMonth ? `${cell.key}，${cell.events.length} 项日程` : `${cell.key}，非本月日期，不可选择`" :aria-pressed="cell.inMonth && cell.key === selectedDate" @click="selectDate(cell.key)">
              <span class="day-number">{{ cell.day }}</span>
              <span class="day-events">
                <small v-for="(entry,index) in visibleCalendarEntries(cell.key,cell.events)" :key="entry.event.id + entry.position" :style="eventStyle(entry,index)" :class="['event-chip', entry.position, { completed:entry.event.completed, missed:entry.event.missed, abandoned:entry.event.abandoned }]">
                  {{ entry.position === 'middle' ? '' : entry.position === 'start' ? `开始 ${entry.event.company} · ${entry.event.title || entry.event.type}` : entry.position === 'end' ? `截止 ${entry.event.company} · ${entry.event.title || entry.event.type}` : `${entry.event.company} · ${entry.event.title || entry.event.type}` }}
                </small>
              </span>
              <i v-if="hiddenCalendarEntryCount(cell.key,cell.events)" class="event-overflow">+{{ hiddenCalendarEntryCount(cell.key,cell.events) }}</i>
            </button>
          </div>
        </div>

        <aside class="selected-list workspace-light-surface">
          <h3 aria-live="polite">{{ mobileAgenda ? '本月待办' : selectedDate + ' 的日程' }}</h3>
          <div :key="mobileAgenda ? 'agenda' : selectedDate" class="selected-scroll">
            <p v-if="mobileAgenda && !displayedDayGroups.length" class="empty">本月没有待办日程。</p>
            <template v-for="group in displayedDayGroups" :key="group.key">
            <h4 v-if="mobileAgenda" class="agenda-day">{{ group.key }}</h4>
            <article v-for="entry in group.entries" :key="entry.event.id" :style="eventStyle(entry)" :class="{ completed:entry.event.completed, missed:entry.event.missed, abandoned:entry.event.abandoned }">
              <div class="event-main">
                <a v-if="locationLink(entry.event.location)" class="event-title-link" :href="locationLink(entry.event.location)" target="_blank" rel="noopener noreferrer" :aria-label="`打开${entry.event.company} · ${entry.event.title || entry.event.type}的日程链接`"><strong>{{ entry.event.company }} · {{ entry.event.title || entry.event.type }}</strong><span aria-hidden="true">↗</span></a>
                <strong v-else>{{ entry.event.company }} · {{ entry.event.title || entry.event.type }}</strong>
                <span>{{ entry.event.position }} · {{ entry.event.type }}</span>
                <span>{{ entry.event.endsAt ? `${formatTime(entry.event.startsAt)} 至 ${formatTime(entry.event.endsAt)}` : formatTime(entry.event.startsAt || entry.event.recordAt) }}</span>
                <span v-if="locationText(entry.event.location)" class="event-location">{{ locationText(entry.event.location) }}</span>
                <span v-if="entry.event.notes?.trim()" class="event-note">备注：{{ entry.event.notes }}</span>
              </div>
              <div class="event-actions">
                <b :class="{ missed: entry.event.missed, done: entry.event.completed && !entry.event.missed }">{{ entry.event.abandoned ? '已放弃' : entry.event.missed ? '已错过' : entry.event.completed ? '已完成' : '待完成' }}</b>
                <button class="secondary compact icon-button compact-icon" aria-label="编辑日程" title="编辑" @click="edit(entry.event)"><AppIcon name="edit" :size="16" /></button>
                <button v-if="entry.event.completed" class="secondary compact icon-button compact-icon" aria-label="恢复日程" title="恢复" @click="resolve(entry.event, 'restore')"><AppIcon name="undo" :size="16" /></button>
                <template v-else><button class="success-button compact icon-button compact-icon" aria-label="完成日程" title="完成" @click="resolve(entry.event, 'complete')"><AppIcon name="check" :size="16" /></button><button class="warning-button compact icon-button compact-icon" aria-label="放弃日程" title="放弃" @click="resolve(entry.event, 'abandon')"><AppIcon name="ban" :size="16" /></button><button class="warning-button compact icon-button compact-icon" aria-label="标记日程为错过" title="错过" @click="resolve(entry.event, 'miss')"><AppIcon name="clock-x" :size="16" /></button></template>
                <button class="danger-button compact icon-button compact-icon" aria-label="删除日程" title="删除" @click="remove(entry.event)"><AppIcon name="trash" :size="16" /></button>
              </div>
            </article>
            </template>
            <div v-if="!mobileAgenda && !selectedEvents.length" class="empty">当天没有日程</div>
          </div>
        </aside>
      </div>
      <Teleport to="body">
      <EditorDialog v-if="editing" backdrop-class="edit-backdrop" labelled-by="event-editor-title" @dismiss="dismissEditor">
        <form class="event-form edit-modal" @submit.prevent="save">
          <button type="button" class="modal-close icon-button" aria-label="关闭日程编辑窗口" title="关闭" @click="dismissEditor"><AppIcon name="close" /></button>
          <h3 id="event-editor-title" class="wide">编辑日程</h3>
          <ScheduleTimeModeNotice class="wide" :mode="form.timeMode" selectable @select="form.timeMode=$event" />
          <label class="wide"><span>关联岗位</span><BaseSelect v-model="form.applicationId" :options="applications.map(item=>({value:item.id,label:`${item.company} · ${item.position}`}))" disabled /></label>
          <label><span>类型</span><BaseSelect v-model="form.type" :options="eventTypes" /></label>
          <label><span>安排名称 *</span><input v-model="form.title" autofocus maxlength="200" required /></label>
          <div class="schedule-time-fields wide" :class="{ 'is-point':form.timeMode==='point' }">
            <label><span>{{form.timeMode==='range'?'开始时间 *':'时间 *'}}</span><input v-model="form.startsAt" type="datetime-local" required /></label>
            <label v-if="form.timeMode==='range'"><span>结束时间 *</span><input v-model="form.endsAt" type="datetime-local" :min="form.startsAt" required /></label>
          </div>
          <label class="wide"><span>地点 / 会议方式</span><input v-model="form.location" maxlength="1000" /></label>
          <label class="wide"><span>备注</span><textarea v-model="form.notes" maxlength="4000" rows="3" /></label>
          <label v-if="editing.completed && !editing.missed && !editing.abandoned" class="wide"><span>面试回顾 · 面试官问题清单</span><textarea v-model="form.interviewQuestions" maxlength="8000" rows="6" placeholder="每行记录一个面试官提出的问题" /><small>与日程备注分开保存。</small></label>
          <p v-if="error" class="wide error" role="alert">{{ error }}</p>
          <div class="form-actions wide"><button :disabled="loading">保存修改</button><button type="button" class="secondary" @click="dismissEditor">取消</button></div>
        </form>
      </EditorDialog>
      </Teleport>
    </template>

    <p v-else>正在检查日程沙箱…</p>
    <p v-if="error" class="danger" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.edit-backdrop{position:fixed;inset:0;z-index:40;display:grid;place-items:center;padding:20px;background:rgba(17,24,39,.58)}.edit-modal{position:relative;width:min(720px,100%);max-height:90vh;overflow:auto;margin:0;padding:24px;border-radius:16px;background:#fff}.edit-modal h3{margin:0}.modal-close{position:absolute;top:10px;right:10px;padding:4px 10px;color:var(--color-muted-foreground);background:var(--color-muted);font-size:20px}.section-head, .calendar-head, .selected-list article, .form-actions, .event-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.section-kicker { display: block; margin-bottom: 5px; color: var(--color-primary); font-size: 12px; font-weight: 800; letter-spacing: .08em; }
.section-head h2 { margin-bottom: 0; }
.mode-badge { padding: 7px 10px; border-radius: 999px; font-size: 12px; font-weight: 800; white-space: nowrap; }
.mode-badge.enabled { color: #167647; background: #e9f8ef; }
.mode-badge.disabled { color: #7a4d0b; background: #fff3d6; }
.notice, .empty { display: grid; gap: 7px; padding: 18px; border: 1px solid var(--color-border); border-radius: 12px; background: #f7f9fc; }
.notice span { color: var(--color-muted-foreground); }
.event-form { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin: 22px 0; }
.event-form label { display: grid; gap: 7px; color: var(--color-muted-foreground); font-size: 13px; font-weight: 700; }
.event-form .wide { grid-column: 1 / -1; }
.schedule-time-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px; min-width:0; }
.schedule-time-fields.is-point { grid-template-columns:minmax(0,1fr); }
.schedule-time-fields input { min-width:0; width:100%; }
select, textarea { width: 100%; padding: 12px 14px; border: 1px solid #d4dbea; border-radius: 10px; background: #fff; font: inherit; }
.form-actions { justify-content: flex-start; }
.calendar-head { margin: 24px 0 12px; padding-top: 18px; border-top: 1px solid #edf0f5; }
.calendar-head > div { display: flex; align-items: center; gap: 10px; }
.calendar-head span { color: var(--color-muted-foreground); font-size: 13px; }
.weekdays, .calendar-grid { display: grid; grid-template-columns: repeat(7, 1fr); }
.weekdays b { padding: 8px; color: var(--color-muted-foreground); font-size: 12px; text-align: center; }
.day { min-height: 92px; padding: 7px; border: 1px solid #e5e9f1; border-radius: 0; color: var(--color-card-foreground); background: #fff; text-align: left; }
.day.outside,
.day.outside:disabled {
  color: color-mix(in srgb, var(--color-muted-foreground) 58%, transparent);
  background: color-mix(in srgb, var(--color-muted) 52%, var(--color-card));
  cursor: default;
  opacity: 1;
}
.day.outside .day-events,
.day.outside .event-overflow { opacity: .28; }
.day.outside .day-number { opacity: .72; }
.day.selected { position: relative; z-index: 1; outline: 2px solid var(--color-primary); }
.day.today > .day-number { display: inline-grid; width: 24px; height: 24px; border-radius: 50%; color: #fff; background: var(--color-primary); place-items: center; }
.day > small { --event-color:#4357ad; --event-bg:#edf1ff; display:block; overflow:hidden; margin-top:4px; padding:3px 5px; border-radius:5px; color:var(--event-color); background:var(--event-bg); font-size:10px; text-overflow:ellipsis; white-space:nowrap; }
.day > small.type-测评 { --event-color:#71602f; --event-bg:#f7edc7; }
.day > small.type-笔试 { --event-color:#8a5a16; --event-bg:#f8e7ca; }
.day > small.type-面试 { --event-color:#27656b; --event-bg:#dceff0; }
.day > small.type-Offer { --event-color:#1f7448; --event-bg:#dff3e8; }
.day > small.type-其他 { --event-color:#596579; --event-bg:#e8edf3; }
.day > small.completed { --event-color:#7b8491; --event-bg:#e5e7eb; color:#707782; background:#e5e7eb; opacity:.78; text-decoration:line-through; }.day > small.middle.completed { background:#9aa1aa; text-decoration:none; }.day > small.missed { --event-color:#a15a5a; --event-bg:#f3dfdf; }.day > small.middle { height:3px; margin:7px -7px 0; padding:0; border-radius:0; color:transparent; background:var(--event-color); opacity:.55; }
.day > small.start { border-radius:5px 2px 2px 5px; }
.day > small.end { border-radius:2px 5px 5px 2px; }
.day > i { color: var(--color-muted-foreground); font-size: 10px; }
.selected-list { margin-top: 20px; }
.selected-list h3 { font-size: 16px; }
.selected-list article { align-items: flex-start; padding: 14px 0; border-top: 1px solid #edf0f5; }
.event-main { display: grid; gap: 4px; }
.event-title-link { display: inline-flex; width: fit-content; max-width: 100%; align-items: baseline; gap: 4px; color: var(--color-primary); text-decoration: none; }
.event-title-link:hover { text-decoration: underline; text-underline-offset: 3px; }
.event-title-link:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 3px; border-radius: 2px; }
.event-main .event-title-link > span { flex: none; color: var(--color-primary); font-size: 12px; }
.event-main span { color: var(--color-muted-foreground); font-size: 13px; }
.event-main .event-note { white-space: pre-wrap; overflow-wrap: anywhere; }
.event-actions { justify-content: flex-end; flex-wrap: wrap; }
.event-actions b { color: #7a4d0b; font-size: 12px; }
.event-actions b.done { color: #167647; }
.event-actions b.missed { color: #ad2f2f; }
.secondary { color: var(--color-card-foreground); background: var(--color-muted); }.secondary:disabled { cursor:not-allowed; opacity:.35; }
.success-button { color: #167647; background: #e9f8ef; }
.warning-button { color: #8a5608; background: #fff1cf; }
.danger-button { color: #a52d2d; background: #fceaea; }
.compact { padding: 8px 11px; }

.calendar-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,340px);gap:16px;height:clamp(570px,calc(100vh - 205px),720px);margin-top:20px}.calendar-pane,.selected-list{min-width:0;min-height:0;border:1px solid var(--color-border);border-radius:14px;background:#fff;overflow:hidden}.calendar-pane{display:flex;flex-direction:column}.calendar-pane .calendar-head{flex:0 0 auto;margin:0;padding:14px 16px;border-top:0;border-bottom:1px solid #edf0f5}.calendar-pane .weekdays{flex:0 0 auto}.calendar-pane .calendar-grid{min-height:0;flex:1;grid-template-rows:repeat(6,minmax(0,1fr))}.day{position:relative;display:flex;min-height:0;flex-direction:column;align-items:stretch;padding:6px;overflow:hidden}.day-number{position:absolute;top:6px;left:6px;z-index:2;display:inline-grid;width:24px;height:24px;place-items:center}.day.today>.day-number{display:inline-grid;width:24px;height:24px}.day-events{display:grid;margin-top:24px;min-height:60px;flex:1;grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(3,20px);align-content:start}.day-events>.event-chip{--event-color:#4357ad;--event-bg:#edf1ff;display:block;align-self:center;min-width:0;max-width:100%;height:18px;margin:0;padding:2px 5px;overflow:hidden;border-radius:5px;color:var(--event-color);background:var(--event-bg);font-size:10px;font-style:normal;line-height:14px;text-overflow:ellipsis;white-space:nowrap}.day-events>.event-chip.middle{height:4px;margin:0 -6px;padding:0;border-radius:0;background:var(--event-color);opacity:.58}.day-events>.event-chip.start{margin-right:-6px;border-radius:5px 0 0 5px}.day-events>.event-chip.end{margin-left:-6px;border-radius:0 5px 5px 0}.day-events>.event-chip.completed{--event-color:#858c96!important;--event-bg:#e5e7eb!important;opacity:.75;text-decoration:line-through}.day-events>.event-chip.middle.completed{text-decoration:none}.day-events>.event-chip.missed{--event-color:#a15a5a!important;--event-bg:#f3dfdf!important}.day>i{position:absolute;right:5px;bottom:3px}.selected-list{display:flex;margin:0;flex-direction:column}.selected-list>h3{flex:0 0 auto;margin:0;padding:16px;border-bottom:1px solid #edf0f5;font-size:16px}.selected-scroll{min-height:0;flex:1;overflow-y:auto;padding:0 14px 16px;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#b9c5d5 transparent}.selected-list article{display:flex;margin-top:10px;padding:12px 10px;border:0;border-left:4px solid var(--event-color);border-radius:9px;background:color-mix(in srgb,var(--event-bg) 55%,#fff)}.selected-list .empty{margin-top:14px}.selected-list article.completed{--event-color:#858c96!important;--event-bg:#e5e7eb!important}.selected-list article.missed{--event-color:#a15a5a!important;--event-bg:#f3dfdf!important}.event-location{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.event-location a{display:inline-flex;padding:3px 8px;border:1px solid #cbd7eb;border-radius:999px;color:#315ca8;background:#f3f7ff;font-size:12px;font-weight:700;text-decoration:none}.event-location a:hover{border-color:#7998ce;background:#e9f1ff}
@media(min-width:821px) and (min-height:620px){.event-sandbox{display:block;height:calc(100vh - 20px);min-height:0;margin-top:12px!important;overflow:hidden}.event-sandbox>.calendar-layout{height:calc(100vh - 74px)!important;min-height:0;max-height:none;margin-top:0}}
@media (max-width: 720px) {
  .event-sandbox { width: 100%; max-width: 100%; overflow: hidden; }
  .calendar-layout { display: flex; width: 100%; height: auto; min-height: 0; flex-direction: column; gap: 12px; margin-top: 12px; }
  .calendar-pane, .selected-list { width: 100%; min-width: 0; }
  .calendar-pane { min-height: 440px; }
  .calendar-pane .calendar-head { padding: 12px; }
  .calendar-pane .calendar-grid { min-height: 360px; flex: none; grid-template-rows: repeat(6, 60px); }
  .selected-list { max-height: none; }
  .selected-scroll { overflow: visible; }
  .event-form { grid-template-columns: 1fr; }
  .event-form .wide { grid-column: auto; }
  .schedule-time-fields { grid-template-columns:minmax(0,1fr); }
  .day { min-width: 0; min-height: 60px; padding: 3px; }
  .day-number, .day.today > .day-number { top: 4px; left: 4px; width: 20px; height: 20px; font-size: 11px; }
  .day-events { min-height: 0; margin-top: 21px; grid-template-rows: repeat(3, 9px); row-gap: 2px; }
  .day-events > .event-chip { width: 100%; height: 7px; padding: 0; border-radius: 99px; color: transparent; font-size: 0; line-height: 0; }
  .day-events > .event-chip.start, .day-events > .event-chip.end { margin-inline: 0; border-radius: 99px; }
  .day-events > .event-chip.middle { height: 5px; margin-inline: -3px; }
  .day > small { font-size: 0; height: 5px; padding: 0; }
  .selected-list article { flex-direction: column; }
  .event-actions { justify-content: flex-start; }
}
</style>
<style scoped>
.calendar-pane .calendar-grid .day{padding:8px;transition:background-color .18s ease,border-color .18s ease,box-shadow .18s ease,transform .18s ease}.calendar-pane .calendar-grid .day-number{top:8px;left:8px}.calendar-pane .calendar-grid .day:not(:disabled):hover{position:relative;z-index:2;border-color:color-mix(in srgb,var(--color-primary) 52%,var(--color-border));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--color-primary) 34%,transparent),0 3px 10px color-mix(in srgb,var(--color-primary) 9%,transparent)}.calendar-pane .calendar-grid .day:not(:disabled):hover .event-chip:not(.middle){filter:saturate(1.12) brightness(.98);box-shadow:0 2px 7px color-mix(in srgb,var(--event-color) 16%,transparent)}.day-events{--calendar-event-row-height:20px;min-height:0;grid-template-rows:none;grid-auto-rows:var(--calendar-event-row-height)}.day-events>.event-chip{padding-inline:7px}.day-events>.event-chip.middle{padding:0}@media(max-width:720px){.calendar-pane .calendar-grid .day{padding:4px}.calendar-pane .calendar-grid .day-number{top:4px;left:4px}.day-events{--calendar-event-row-height:9px;row-gap:2px}.day-events>.event-chip{padding:0}}
.calendar-view-toggle { display:flex; gap:8px; margin-bottom:10px; }
:global(#app .calendar-view-toggle button) {
  display:inline-flex; align-items:center; gap:5px; padding-inline:10px;
  border-color:var(--color-border); color:var(--color-foreground); background:var(--color-card);
}
.calendar-view-toggle button[aria-pressed="false"] svg { visibility:hidden; }
:global(#app .calendar-view-toggle button[aria-pressed="true"]) {
  border-color:var(--color-primary); color:var(--color-on-primary); background:var(--color-primary);
}
.calendar-layout.is-agenda { grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); }
.calendar-layout.is-agenda :is(.weekdays,.calendar-grid) { display:none; }
.calendar-layout.is-agenda .calendar-pane { min-height:0; }
.is-agenda .event-main { flex:1; min-width:0; overflow-wrap:anywhere; }
.is-agenda .event-actions { flex:none; }
.agenda-day { margin:14px 0 0; color:var(--color-muted-foreground); }
</style>

<style src="./EventCalendar.presentation.css"></style>
