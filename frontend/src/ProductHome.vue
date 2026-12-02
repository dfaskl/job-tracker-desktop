<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { api, ApiError } from './api'
import { applicationProgressHealth, isScheduleOverdue, schedulePriorityTimestamp } from './applicationProgress'
import { useJobTrackerStore, type JobApplication, type JobEvent } from './jobTrackerStore'
import { confirmDialog } from './modalDialogs'
import HomeScheduleCat from './HomeScheduleCat.vue'
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'

type Page = 'applications' | 'calendar' | 'mail' | 'stats'
type TimelineEntry = { id: string; label: string; date: string; start: string; end: string; status: 'normal' | 'tight' | 'conflict'; flexible: boolean; showWindow: boolean; windowStart?: string; windowEnd?: string }
type ScheduleAdvice = { summary: string; plans: string[]; timeline?: TimelineEntry[]; warnings?: string[]; conflicts: string[] }
type SharedTimelineEvent = Record<string, unknown> & { id: string; type: string; title: string; startsAt: string; endsAt: string; company: string }
type SharedTimelineUser = { email: string; displayName: string; events: SharedTimelineEvent[] }
type TeamTimelineEntry = { id: string; email: string; name: string; color: string; date: string; start: string; label: string; timestamp: number; conflict: boolean }
type TeamConflict = { id: string; text: string }

const emit = defineEmits<{ navigate: [page: Page, applicationId?: string, behavior?: 'detail' | 'focus'] }>()
const store = useJobTrackerStore()
const message = ref('')
const error = ref('')
const busyId = ref('')
const completingEventId = ref('')
const scheduleNow = ref(Date.now())
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
let scheduleClock: ReturnType<typeof setInterval> | null = null

function updateScheduleClock() { scheduleNow.value = Date.now() }
function startScheduleClock() {
  updateScheduleClock()
  if (scheduleClock) clearInterval(scheduleClock)
  scheduleClock = setInterval(updateScheduleClock, 30_000)
}
function stopScheduleClock() {
  if (scheduleClock) clearInterval(scheduleClock)
  scheduleClock = null
}
function scheduleOverdue(event: JobEvent) { return isScheduleOverdue(event, scheduleNow.value) }

const scheduleAdvice = ref<ScheduleAdvice | null>(null)
const adviceLoading = ref(false)
const adviceNotice = ref('')
const sharedTimelines = ref<SharedTimelineUser[]>([])
const sharedGroupName = ref('')
const sharedTimelinesLoading = ref(false)
const sharedTimelinesNotice = ref('')
let adviceTimer: ReturnType<typeof setTimeout> | null = null
let messageTimer: ReturnType<typeof setTimeout> | null = null
let homeViewActive = false
let sharedTimelineRequest = 0

onActivated(() => {
  homeViewActive = true
  startScheduleClock()
  void loadSharedTimelines()
})
onDeactivated(() => {
  homeViewActive = false
  stopScheduleMotion()
  stopScheduleClock()
})
watch([store.events, store.applications], () => { if (homeViewActive) void loadSharedTimelines() })

const applicationsById = computed(() => new Map(store.applications.value.map(item => [item.id, item])))
const eventsByApplication = computed(() => {
  const groups = new Map<string, JobEvent[]>()
  for (const event of store.events.value) {
    if (!event.applicationId) continue
    const group = groups.get(event.applicationId)
    if (group) group.push(event)
    else groups.set(event.applicationId, [event])
  }
  return groups
})

const upcomingItems = computed(() =>
  store.events.value
    .filter(item => !item.completed && !item.missed && !item.abandoned && !isEnded(appFor(item)))
    .sort((a, b) => schedulePriorityTimestamp(a) - schedulePriorityTimestamp(b))
)
const recentSchedules = computed(() => upcomingItems.value)
const overdueSchedules = computed(() => recentSchedules.value.filter(scheduleOverdue))
const scheduleStage = ref<HTMLElement | null>(null)
const frozenSchedules = ref<JobEvent[] | null>(null)
const displayedSchedules = computed(() => frozenSchedules.value ?? recentSchedules.value)
const displayedOverdue = computed(() => displayedSchedules.value.filter(scheduleOverdue))
const scheduledGroups = computed(() => [
  { id: 'home-overdue-schedules', title: '过期待确认', events: displayedOverdue.value },
  { id: 'home-upcoming-schedules', title: '即将到来', events: displayedSchedules.value.filter(event => !scheduleOverdue(event)) },
].filter(group => group.events.length))

const catPerch = ref(34)
const catReaction = ref<'startle' | 'fall' | 'land' | 'sleep' | null>(null)
const catPose = computed(() => catReaction.value ?? (displayedSchedules.value.length ? 'routine' : 'sleep'))
const dissolvingEventId = ref('')
let scheduleMotionStopped = false
const scheduleAnimations = new Set<Animation>()

function updateCatPerch() {
  const perch = scheduleStage.value?.querySelector<HTMLElement>('.schedule-entry, .schedule-empty')
  if (perch) catPerch.value = perch.offsetTop
}
watch([scheduleStage, scheduledGroups], ([stage], _, onCleanup) => {
  updateCatPerch()
  if (!stage) return
  const observer = new ResizeObserver(updateCatPerch)
  observer.observe(stage)
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })

function animateSchedule(element: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
  const animation = element.animate(frames, options)
  scheduleAnimations.add(animation)
  return animation.finished.catch(() => undefined)
}
function stopScheduleMotion() {
  scheduleMotionStopped = true
  for (const animation of scheduleAnimations) animation.cancel()
  scheduleAnimations.clear()
  dissolvingEventId.value = ''
  catReaction.value = null
}
function focusOverdueSchedules() {
  const heading = document.getElementById('home-overdue-schedules')
  heading?.scrollIntoView({ block: 'nearest' })
  heading?.focus({ preventScroll: true })
}

const nextScheduleId = computed(() =>
  recentSchedules.value.find(event => !scheduleOverdue(event) && Number.isFinite(schedulePriorityTimestamp(event)))?.id
)
const adviceCandidates = computed(() => upcomingItems.value)
const adviceSignature = computed(() => JSON.stringify(adviceCandidates.value.map(event => ({
  id: event.id,
  company: eventCompany(event),
  title: String(event.title || event.type || '未命名日程'),
  startsAt: eventStart(event),
  endsAt: String(event.endsAt || event.end || eventStart(event)),
  updatedAt: String(event.updatedAt || ''),
}))))

const memberColors = ['#4f5bd5', '#2e8b6e', '#c27803', '#7c5cbf', '#2d7db8', '#b8536a', '#557b3b', '#8d6447']
const timelineMembers = computed(() =>
  sharedTimelines.value
    .map((user, index) => ({
      ...user,
      name: displayName(user.displayName, user.email),
      color: memberColors[index % memberColors.length],
    }))
    .filter(user => user.events?.length)
)

const teamSchedule = computed<{ items: TeamTimelineEntry[]; conflicts: TeamConflict[] }>(() => {
  const entries = timelineMembers.value
    .flatMap(user => (user.events || []).map(event => {
      const value = eventStart(event)
      const timestamp = parseTime(value)
      return {
        id: `${user.email}:${event.id}`,
        email: user.email,
        name: user.name,
        color: user.color,
        date: value.slice(0, 10),
        start: value.slice(11, 16),
        label: `${String(event.company || '未填写公司')} · ${String(event.title || event.type || '未命名日程')}`,
        timestamp,
        conflict: false,
      }
    }))
    .filter(item => item.date && item.start && Number.isFinite(item.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp)

  const conflictIds = new Set<string>()
  const conflicts: TeamConflict[] = []
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const minutes = Math.round((entries[j].timestamp - entries[i].timestamp) / 60000)
      if (minutes >= 60) break
      conflictIds.add(entries[i].id)
      conflictIds.add(entries[j].id)
      conflicts.push({
        id: `${entries[i].id}:${entries[j].id}`,
        text: `${teamConflictTime(entries[i])}，${entries[i].name}「${entries[i].label}」与 ${entries[j].name}「${entries[j].label}」仅间隔 ${minutes} 分钟`,
      })
    }
  }
  return { items: entries.map(item => ({ ...item, conflict: conflictIds.has(item.id) })), conflicts }
})

const teamTimeline = computed(() => teamSchedule.value.items)
const timelineDays = computed(() => {
  const groups = new Map<string, { date: string; items: TeamTimelineEntry[] }>()
  for (const item of teamTimeline.value) {
    if (!groups.has(item.date)) groups.set(item.date, { date: item.date, items: [] })
    groups.get(item.date)!.items.push(item)
  }
  return [...groups.values()]
})
const teamConflicts = computed(() => teamSchedule.value.conflicts)

const adviceDisplaySummary = computed(() => {
  const aiSummary = String(scheduleAdvice.value?.summary || '').trim()
  if (aiSummary) return aiSummary
  if (teamConflicts.value.length) return '小组日程存在接近时间段，请优先协调标出的冲突项。'
  return '当前待办节奏平稳，按时间顺序依次准备即可。'
})

const staleApplications = computed(() =>
  store.applications.value
    .map(item => ({ item, health: progressHealth(item) }))
    .filter(row => row.health && row.health.days >= 22)
    .sort((a, b) => (b.health?.days || 0) - (a.health?.days || 0))
)

onMounted(() => {
  homeViewActive = true
  startScheduleClock()
  window.addEventListener('focus', updateScheduleClock)
  reducedMotion.addEventListener('change', stopScheduleMotion)
  void loadSharedTimelines()
})

function pad(value: number) { return String(value).padStart(2, '0') }
function localText(date = new Date()) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}` }
function today() { return localText().slice(0, 10) }
function eventStart(item: Record<string, unknown>) { return String(item.startsAt || item.start || item.date || '') }
function eventDeadline(item: Record<string, unknown>) { return String(item.endsAt || item.end || eventStart(item)) }
function parseTime(value: string) { const time = new Date(value.replace(' ', 'T')).getTime(); return Number.isFinite(time) ? time : Infinity }
function teamConflictTime(item: TeamTimelineEntry) {
  const match = item.date.match(/^\d{4}-(\d{2})-(\d{2})$/)
  return match ? `${Number(match[1])}月${Number(match[2])}日 ${item.start}` : `${item.date} ${item.start}`
}
function displayName(name: string | undefined, email: string) { return String(name || '').trim() || String(email || '').split('@')[0] || '未命名用户' }

async function loadSharedTimelines() {
  if (!store.user.value) return
  const request = ++sharedTimelineRequest
  sharedTimelinesLoading.value = true
  sharedTimelinesNotice.value = ''
  try {
    const result = await api<{ groupId: string; groupName: string; users: SharedTimelineUser[] }>('/api/poc/event-sandbox/timelines')
    if (request !== sharedTimelineRequest) return
    sharedTimelines.value = Array.isArray(result.users) ? result.users : []
    sharedGroupName.value = String(result.groupName || '')
  } catch {
    if (request === sharedTimelineRequest) {
      sharedTimelines.value = []
      sharedGroupName.value = ''
      sharedTimelinesNotice.value = '小组时间轴暂时无法加载'
    }
  } finally {
    if (request === sharedTimelineRequest) sharedTimelinesLoading.value = false
  }
}

function adviceCacheKey() { return 'job_tracker_schedule_advice_v12_' + String(store.user.value?.email || 'guest').toLowerCase() }
function scheduleAdviceExpiry() {
  const now = Date.now()
  const times = adviceCandidates.value.map(event => parseTime(eventDeadline(event))).filter(time => Number.isFinite(time) && time > now)
  return times.length ? Math.min(...times) : now
}
function loadScheduleAdvice(signature: string) {
  try {
    const cached = JSON.parse(localStorage.getItem(adviceCacheKey()) || 'null')
    if (Number(cached?.expiresAt) > Date.now() && cached?.signature === signature && cached.advice) {
      scheduleAdvice.value = cached.advice
      return true
    }
  } catch { /* ignore */ }
  return false
}

function localScheduleAdvice(): ScheduleAdvice {
  const duration = 90 * 60 * 1000
  const now = Date.now()
  const items = [...adviceCandidates.value]
  const label = (event: JobEvent) => `${eventCompany(event)} · ${String(event.title || event.type || '未命名日程')}`
  const format = (time: number) => {
    const date = new Date(time)
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
  }
  const fixed = items.filter(event => { const end = String(event.endsAt || event.end || ''); return !end || end === eventStart(event) })
    .map(event => ({ event, start: parseTime(eventStart(event)), end: parseTime(eventStart(event)) + duration }))
  const flexible = items.filter(event => { const end = String(event.endsAt || event.end || ''); return Boolean(end && end !== eventStart(event)) })
    .sort((a, b) => eventDeadline(a).localeCompare(eventDeadline(b)))
  const futureFixed = fixed.filter(slot => Number.isFinite(slot.start) && slot.start >= now)
  const occupied = [...futureFixed], scheduled = [...futureFixed], conflicts: string[] = []
  for (let i = 0; i < futureFixed.length; i++) {
    for (let j = i + 1; j < futureFixed.length; j++) {
      if (futureFixed[i].start < futureFixed[j].end && futureFixed[j].start < futureFixed[i].end) {
        conflicts.push(`${label(futureFixed[i].event)} 与 ${label(futureFixed[j].event)} 的固定时间冲突`)
      }
    }
  }
  for (const event of flexible) {
    const windowStart = parseTime(eventStart(event)), windowEnd = parseTime(eventDeadline(event))
    let candidate = Math.max(windowStart, now)
    while (candidate + duration <= windowEnd) {
      const collision = occupied.filter(slot => candidate < slot.end && slot.start < candidate + duration).sort((a, b) => a.end - b.end)[0]
      if (!collision) break
      candidate = collision.end
    }
    if (!Number.isFinite(candidate) || candidate + duration > windowEnd) {
      conflicts.push(`${label(event)}：可用时间段内无法安排连续 90 分钟`)
      continue
    }
    const slot = { event, start: candidate, end: candidate + duration }
    occupied.push(slot)
    scheduled.push(slot)
  }
  const plans = scheduled.sort((a, b) => a.start - b.start).map(slot => `${format(slot.start)}-${format(slot.end).slice(11)} ${label(slot.event)}`)
  return {
    summary: conflicts.length ? `已保留固定时间并发现 ${conflicts.length} 处冲突` : '已保留固定时间，并将时间段日程安排到可用空档',
    plans,
    conflicts,
  }
}

async function generateScheduleAdvice(signature: string, attempt = 0, force = false) {
  if (!signature || adviceCandidates.value.length < 2) { scheduleAdvice.value = null; adviceNotice.value = ''; return }
  if ((!force && loadScheduleAdvice(signature)) || adviceLoading.value) return
  adviceLoading.value = true
  try {
    const schedules = adviceCandidates.value.map(event => ({
      id: event.id,
      company: eventCompany(event),
      title: String(event.title || event.type || '未命名日程'),
      startsAt: eventStart(event),
      endsAt: String(event.endsAt || event.end || eventStart(event)),
    }))
    const advice = await api<ScheduleAdvice>('/api/poc/ai-sandbox/schedule-advice', { method: 'POST', body: JSON.stringify({ schedules }) })
    if (adviceSignature.value !== signature) return
    scheduleAdvice.value = advice
    localStorage.setItem(adviceCacheKey(), JSON.stringify({ expiresAt: scheduleAdviceExpiry(), signature, advice }))
    if (force) message.value = '安排建议已更新'
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 429 && attempt < 2 && adviceSignature.value === signature) {
      adviceNotice.value = 'AI 请求排队中，稍后自动重试…'
      adviceTimer = setTimeout(() => void generateScheduleAdvice(signature, attempt + 1, force), 3500)
    } else {
      scheduleAdvice.value = localScheduleAdvice()
      adviceNotice.value = ''
    }
  } finally {
    adviceLoading.value = false
  }
}

function isEnded(item: JobApplication | undefined) { return Boolean(item) && (item?.stage === '已结束' || ['未通过', '已放弃', '已结束'].includes(String(item?.status || ''))) }
function progressHealth(item: JobApplication) { return applicationProgressHealth(item, eventsByApplication.value.get(item.id) || []) }
function appFor(event: JobEvent) { return event.applicationId ? applicationsById.value.get(event.applicationId) : undefined }
function openApplicationDetail(event: JobEvent) {
  const application = appFor(event)
  if (!application) { emit('navigate', 'calendar'); return }
  emit('navigate', 'applications', String(application.id))
}
function focusApplication(event: JobEvent) {
  const application = appFor(event)
  if (!application) { error.value = '未找到该日程关联的投递记录'; return }
  emit('navigate', 'applications', String(application.id), 'focus')
}
function eventCompany(event: JobEvent) { return String(appFor(event)?.company?.trim() || event.company || '未填写公司') }
function eventPosition(event: JobEvent) { return String(event.position || appFor(event)?.position || '') }

function scheduleLocationLink(location: JobEvent['location']) {
  const value = String(location || '').trim()
  if (!/^https?:\/\/[^\s]+$/i.test(value)) return undefined
  try { return new URL(value).href } catch { return undefined }
}

function eventDate(event: JobEvent) {
  const value = eventStart(event), endValue = String(event.endsAt || event.end || '')
  const date = new Date(value.replace(' ', 'T')), endDate = new Date(endValue.replace(' ', 'T'))
  if (Number.isNaN(date.getTime())) return { tag: '待定', date: '未设置', time: '', range: false, endDate: '', endTime: '' }
  const range = Boolean(endValue.trim()) && !Number.isNaN(endDate.getTime())
  const same = today() === value.slice(0, 10)
  const dateText = `${date.getMonth() + 1}.${date.getDate()}`
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const endDateText = range ? `${endDate.getMonth() + 1}.${endDate.getDate()}` : ''
  const endTime = range ? `${pad(endDate.getHours())}:${pad(endDate.getMinutes())}` : ''
  return { tag: same ? '今天' : '', date: dateText, time, range, endDate: endDateText, endTime }
}

async function playScheduleCompletion(event: JobEvent, applyCompletion: () => void) {
  const stage = scheduleStage.value
  const entries = Array.from(stage?.querySelectorAll<HTMLElement>('.schedule-entry') ?? [])
  const index = entries.findIndex(entry => entry.dataset.scheduleId === event.id)
  const card = entries[index]?.querySelector('article')
  if (!homeViewActive || reducedMotion.matches || !stage || !card) {
    applyCompletion()
    return
  }

  const catTrack = stage.querySelector('.cat-track')
  const cat = index === 0 ? catTrack : null
  scheduleMotionStopped = false
  frozenSchedules.value = recentSchedules.value
  dissolvingEventId.value = event.id
  if (cat) catReaction.value = 'startle'

  const fadeOut = animateSchedule(card, [
    { opacity: 1, transform: 'translateY(0)' },
    { opacity: 0, transform: 'translateY(-6px)' },
  ], { duration: 220, easing: 'ease-out', fill: 'forwards' })

  if (cat && !scheduleMotionStopped) {
    await animateSchedule(cat, [
      { translate: '0 0' },
      { translate: '0 -6px', offset: 0.5 },
      { translate: '0 0' },
    ], { duration: 220, easing: 'ease-out' })
  }
  await fadeOut

  applyCompletion()
  frozenSchedules.value = null
  if (scheduleMotionStopped) return
  await nextTick()
  updateCatPerch()
  if (cat) catReaction.value = displayedSchedules.value.length ? 'land' : 'sleep'
}

async function completeEvent(event: JobEvent) {
  if (completingEventId.value === event.id || store.readOnly.value) return
  const owner = store.user.value?.id
  completingEventId.value = event.id
  error.value = ''
  message.value = ''
  try {
    const { event: completed } = await api<{ event: JobEvent }>(`/api/poc/event-sandbox/events/${encodeURIComponent(event.id)}/resolution`, {
      method: 'POST',
      body: JSON.stringify({ action: 'complete', expectedUpdatedAt: String(event.updatedAt || event.createdAt || '') }),
    })
    if (store.user.value?.id !== owner) return
    const applyCompletion = () => {
      if (store.user.value?.id !== owner) return
      const current = store.events.value.find(item => item.id === event.id)
      if (!current || current.completed || current.updatedAt !== event.updatedAt) return
      store.data.value.events = store.events.value.map(item => item === current ? { ...item, ...completed, completed: true } : item)
    }
    try {
      await playScheduleCompletion(event, applyCompletion)
    } finally {
      applyCompletion()
      stopScheduleMotion()
      frozenSchedules.value = null
    }
    if (store.user.value?.id === owner) {
      message.value = '日程已标记完成'
      void store.refresh(false, false, false)
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '更新日程失败'
  } finally {
    completingEventId.value = ''
  }
}

async function markRejected(item: JobApplication) {
  if (!await confirmDialog(`确认将「${item.company} · ${item.position}」标记为未通过吗？`, { title: '结束投递', confirmText: '标记未通过', tone: 'warning' })) return
  busyId.value = item.id
  error.value = ''
  message.value = ''
  try {
    await api(`/api/poc/application-sandbox/applications/${encodeURIComponent(item.id)}`, {
      method: 'PUT',
      body: JSON.stringify({
        company: item.company || '',
        position: item.position || '',
        city: item.city || '',
        channel: item.channel || '',
        appliedDate: item.appliedDate || '',
        stage: '已结束',
        status: '未通过',
        notes: item.notes || '',
        expectedUpdatedAt: item.updatedAt || '',
      }),
    })
    await store.refresh()
    message.value = '已标记为未通过'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '更新投递失败'
  } finally {
    busyId.value = ''
  }
}

watch(message, value => {
  if (messageTimer) clearTimeout(messageTimer)
  if (value) messageTimer = setTimeout(() => { if (message.value === value) message.value = '' }, 2600)
})

function syncScheduleAdvice(signature: string) {
  if (adviceTimer) clearTimeout(adviceTimer)
  if (!store.user.value) return
  if (!signature || adviceCandidates.value.length < 2) { scheduleAdvice.value = null; adviceNotice.value = ''; return }
  if (loadScheduleAdvice(signature)) return
  scheduleAdvice.value = localScheduleAdvice()
  adviceTimer = setTimeout(() => void generateScheduleAdvice(signature), 600)
}
watch([adviceSignature, () => store.user.value?.email], ([signature]) => syncScheduleAdvice(signature), { immediate: true })

onUnmounted(() => {
  stopScheduleClock()
  stopScheduleMotion()
  reducedMotion.removeEventListener('change', stopScheduleMotion)
  window.removeEventListener('focus', updateScheduleClock)
  if (adviceTimer) clearTimeout(adviceTimer)
  if (messageTimer) clearTimeout(messageTimer)
})
</script>

<template>
  <WorkspaceSkeleton v-if="!store.initialized.value && store.loading.value" label="正在加载首页" layout="columns" :count="2" />

  <div v-else-if="store.user.value" class="home-dashboard">
    <!-- Team Timeline -->
    <section class="home-section team-timeline" aria-labelledby="team-timeline-title">
      <header class="section-head">
        <div class="section-head-main">
          <h2 id="team-timeline-title">{{ sharedGroupName || '我的' }}日程时间轴</h2>
          <div v-if="timelineMembers.length" class="member-legend" aria-label="成员图例">
            <span v-for="member in timelineMembers" :key="member.email">
              <i :style="{ background: member.color }" aria-hidden="true"></i>
              <b>{{ member.name }}</b>
              <small>{{ member.events.length }}</small>
            </span>
          </div>
        </div>
        <span class="section-count">{{ timelineMembers.length }} 人 · {{ teamTimeline.length }} 项</span>
      </header>

      <div v-if="teamTimeline.length" class="timeline-scroll">
        <div class="timeline-list">
          <div v-for="day in timelineDays" :key="day.date" class="timeline-day" role="group" :aria-label="`${day.date} 的日程`">
            <time class="timeline-day-date" :datetime="day.date">{{ day.date.slice(5).replace('-', '月') + '日' }}</time>
            <div class="timeline-day-items">
              <article
                v-for="item in day.items"
                :key="item.id"
                class="timeline-node"
                :class="{ conflict: item.conflict }"
                :style="{ '--member-color': item.color }"
              >
                <span class="node-dot" aria-hidden="true">
                  <AppIcon v-if="item.conflict" name="alert-triangle" :size="12" />
                </span>
                <time class="node-time">{{ item.start }}</time>
                <div class="node-card">
                  <strong>{{ item.name }}</strong>
                  <span>{{ item.label }}</span>
                </div>
              </article>
            </div>
          </div>
        </div>
      </div>

      <div v-if="teamConflicts.length" class="conflict-banner" role="alert">
        <AppIcon name="alert-triangle" :size="15" />
        <div class="conflict-copy">
          <strong>时间接近提醒</strong>
          <p v-for="item in teamConflicts" :key="item.id">{{ item.text }}</p>
        </div>
      </div>

      <p v-if="!teamTimeline.length && sharedTimelinesLoading" class="timeline-empty" role="status">正在加载小组日程…</p>
      <p v-else-if="!teamTimeline.length && sharedTimelinesNotice" class="timeline-empty">{{ sharedTimelinesNotice }}</p>
      <p v-else-if="!teamTimeline.length" class="timeline-empty">当前小组暂无待完成的固定时间日程</p>
    </section>

    <!-- Schedule Advice -->
    <section v-if="adviceLoading || scheduleAdvice || teamConflicts.length" class="home-section advice-card" aria-live="polite">
      <div class="advice-row">
        <div class="advice-main">
          <span class="advice-badge" aria-hidden="true"><AppIcon name="sparkles" :size="15" /></span>
          <div class="advice-copy">
            <strong>安排建议</strong>
            <p>{{ adviceLoading ? '正在整理近期日程安排…' : adviceDisplaySummary }}</p>
          </div>
        </div>
        <button
          type="button"
          class="secondary advice-refresh"
          :disabled="adviceLoading"
          title="重新生成安排建议"
          @click="generateScheduleAdvice(adviceSignature, 0, true)"
        >
          <AppIcon name="refresh" :size="14" />
          <span>刷新</span>
        </button>
      </div>

      <p v-if="adviceNotice && !adviceLoading" class="advice-notice">{{ adviceNotice }}</p>

      <ul v-if="scheduleAdvice?.warnings?.length" class="advice-warnings">
        <li v-for="item in scheduleAdvice.warnings" :key="item">{{ item }}</li>
      </ul>
      <ul v-if="scheduleAdvice?.conflicts?.length" class="advice-conflicts">
        <li v-for="item in scheduleAdvice.conflicts" :key="item">{{ item }}</li>
      </ul>
    </section>

    <!-- My Schedules (with pixel cat) -->
    <section class="schedule-section" aria-labelledby="my-schedule-title">
      <header class="section-head">
        <div class="section-head-main">
          <h2 id="my-schedule-title">近期日程</h2>
          <button v-if="overdueSchedules.length" type="button" class="overdue-pill" @click="focusOverdueSchedules">
            {{ overdueSchedules.length }} 项已过期
          </button>
        </div>
        <span class="section-count">{{ recentSchedules.length }} 项待完成</span>
      </header>

      <div ref="scheduleStage" class="schedule-stage">
        <HomeScheduleCat :pose="catPose" :style="{ '--cat-perch': catPerch + 'px' }" />

        <template v-if="displayedSchedules.length">
          <div v-for="group in scheduledGroups" :key="group.id" class="schedule-group">
            <h3 v-if="displayedOverdue.length" :id="group.id" class="schedule-group-title" tabindex="-1">{{ group.title }}</h3>
            <div v-for="event in group.events" :key="event.id" class="schedule-entry" :data-schedule-id="event.id">
              <article
                class="schedule-card"
                :inert="dissolvingEventId === event.id"
                :class="{ 'is-overdue': scheduleOverdue(event), 'is-next': event.id === nextScheduleId }"
              >
                <div class="schedule-date" :class="{ 'is-range': eventDate(event).range }">
                  <div class="date-block">
                    <span v-if="eventDate(event).tag" class="today-tag">{{ eventDate(event).tag }}</span>
                    <strong>{{ eventDate(event).date }}</strong>
                    <small>{{ eventDate(event).time }}</small>
                  </div>
                  <template v-if="eventDate(event).range">
                    <span class="range-sep">至</span>
                    <div class="date-block">
                      <strong>{{ eventDate(event).endDate }}</strong>
                      <small>{{ eventDate(event).endTime }}</small>
                    </div>
                  </template>
                </div>

                <div class="schedule-body">
                  <div class="schedule-title-row">
                    <strong>{{ eventCompany(event) }} · {{ event.title || event.type || '未命名日程' }}</strong>
                    <span v-if="event.id === nextScheduleId" class="next-tag">下一场</span>
                    <span v-if="scheduleOverdue(event)" class="overdue-tag">已过期</span>
                  </div>

                  <div class="schedule-meta">
                    <span v-if="eventPosition(event)">{{ eventPosition(event) }}</span>
                    <span v-if="String(event.location || '').trim()" class="schedule-location">
                      <a
                        v-if="scheduleLocationLink(event.location)"
                        :href="scheduleLocationLink(event.location)"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span>{{ event.location }}</span>
                        <AppIcon name="external-link" :size="13" />
                      </a>
                      <span v-else>{{ event.location }}</span>
                    </span>
                  </div>

                  <p v-if="String(event.notes || '').trim()" class="schedule-note">{{ event.notes }}</p>
                </div>

                <div class="schedule-actions">
                  <button
                    v-if="appFor(event)"
                    class="secondary icon-button"
                    type="button"
                    :aria-label="`在投递记录中定位：${eventCompany(event)} · ${event.title || event.type || '未命名日程'}`"
                    title="定位投递记录"
                    @click="focusApplication(event)"
                  >
                    <AppIcon name="arrow-right" :size="16" />
                  </button>
                  <button
                    class="secondary icon-button"
                    type="button"
                    :aria-label="`查看并编辑日程：${event.title || event.type || '未命名日程'}`"
                    title="查看关联投递 / 编辑"
                    @click="openApplicationDetail(event)"
                  >
                    <AppIcon name="edit" :size="16" />
                  </button>
                  <button
                    class="success-button icon-button"
                    type="button"
                    :disabled="completingEventId === event.id || store.readOnly.value"
                    :aria-label="`完成日程：${event.title || event.type || '未命名日程'}`"
                    title="标记完成"
                    @click="completeEvent(event)"
                  >
                    <AppIcon name="check" :size="16" />
                  </button>
                </div>
              </article>
            </div>
          </div>
        </template>

        <div v-else class="empty-card schedule-empty">
          <p>暂无待完成日程。</p>
          <button type="button" class="text-link" @click="emit('navigate', 'calendar')">前往日程页查看</button>
        </div>
      </div>
    </section>

    <!-- Stale Applications Confirmation -->
    <section class="home-section confirmation-panel" aria-labelledby="confirmation-title">
      <header class="section-head">
        <div>
          <h2 id="confirmation-title">待确认进展</h2>
          <p class="section-sub">面试后超过 3 周未更新的投递记录，可在此快速归档或定位跟进。</p>
        </div>
        <span v-if="staleApplications.length" class="section-count">{{ staleApplications.length }} 项</span>
      </header>

      <div v-if="staleApplications.length" class="confirmation-list">
        <article v-for="row in staleApplications" :key="row.item.id" class="confirmation-row">
          <div class="confirmation-info">
            <button
              type="button"
              class="confirmation-link"
              @click="emit('navigate', 'applications', String(row.item.id), 'focus')"
            >
              <strong>{{ row.item.company || '未填写公司' }}</strong>
              <span>{{ row.item.position || '未填写岗位' }}</span>
            </button>
            <div class="confirmation-tags">
              <span class="stage-chip">{{ row.item.stage || '面试' }}</span>
              <span class="stale-days">{{ row.health?.days }} 天无新进展</span>
            </div>
          </div>

          <div class="confirmation-actions">
            <button
              type="button"
              class="secondary"
              @click="emit('navigate', 'applications', String(row.item.id), 'focus')"
            >
              定位记录
            </button>
            <button
              type="button"
              class="danger-outline"
              :disabled="busyId === row.item.id || store.readOnly.value"
              @click="markRejected(row.item)"
            >
              标记未通过
            </button>
          </div>
        </article>
      </div>

      <p v-else class="confirmation-empty">目前没有超过 3 周未更新的面试记录。</p>
    </section>
  </div>

  <section v-else-if="store.initialized.value" class="card sign-in-card">
    <h2>登录后查看求职进展</h2>
    <p>使用已有账号登录即可同步查看投递记录与面试日程。</p>
  </section>

  <div v-if="message || error || store.error.value" class="home-toasts">
    <p v-if="message" class="feedback success">{{ message }}</p>
    <p v-if="error || store.error.value" class="feedback danger" role="alert">
      <span>{{ error || store.error.value }}</span>
      <button v-if="error" type="button" class="toast-dismiss" aria-label="关闭提示" @click="error = ''">
        <AppIcon name="close" :size="14" />
      </button>
    </p>
  </div>
</template>

<style scoped src="./ProductHome.css"></style>
