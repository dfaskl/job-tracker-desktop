<script setup lang="ts">
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'
import { computed, nextTick, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from 'vue'
import { api, apiCached, ApiError } from './api'
import { type JobApplication, useJobTrackerStore } from './jobTrackerStore'
import BaseSelect from './BaseSelect.vue'
import type { SelectOption } from './BaseSelect.vue'
import DateTime24Input from './DateTime24Input.vue'
import ScheduleTimeModeNotice from './ScheduleTimeModeNotice.vue'
import { formatShanghaiDateTime, shanghaiDateKey } from './shanghaiTime'
import { validateScheduleTime } from './scheduleValidation'
import MailFuseButton from './MailFuseButton.vue'

type AiStatus = { callsEnabled: boolean; message: string }
type Recognition = { company: string; position: string; noticeType: string; scheduleTitle: string; suggestedStage: string; suggestedStatus: string; startsAt: string; endsAt: string; location: string; notes: string; summary: string }
type CollectedMail = { id: number; sender: string; subject: string; body: string; receivedAt: string; accountEmail: string }
const noticeTypes = ['测评', '笔试', '面试', 'Offer', '未通过', '其他']
const store = useJobTrackerStore()
const status = ref<AiStatus | null>(null)
const mailBody = ref('')
const result = reactive({ company: '', position: '', noticeType: '其他', scheduleTitle: '', suggestedStage: '已投递', suggestedStatus: '等待结果', startsAt: '', endsAt: '', location: '', summary: '', notes: '' })
const hasResult = ref(false)
const recognitionDetails = ref<Recognition | null>(null)
const recognitionDetailsDialog = ref<HTMLDialogElement | null>(null)
const recognitionFieldLabels: Record<string, string> = {
  company: '公司', position: '岗位', noticeType: '通知类型', scheduleTitle: '安排名称',
  suggestedStage: '建议阶段', suggestedStatus: '建议状态', startsAt: '开始时间',
  endsAt: '结束时间', location: '地点 / 视频链接', notes: '备注', summary: '摘要'
}
const timeMode = ref<'point' | 'range'>('point')
const checkingStatus = ref(false)
const recognizing = ref(false)
const saving = ref(false)
const mailStep = ref<'inbox' | 'compose' | 'review'>('inbox')
const noteMode = ref<'keep' | 'append' | 'replace'>('keep')
let recognitionRequest: AbortController | null = null
const inboxHeading = ref<HTMLElement | null>(null)
const composeHeading = ref<HTMLElement | null>(null)
const reviewHeading = ref<HTMLElement | null>(null)
async function openStep(step: typeof mailStep.value, focus = false) {
  mailStep.value = step
  if (focus && window.matchMedia('(max-width: 720px)').matches) {
    await nextTick()
    const heading = { inbox: inboxHeading, compose: composeHeading, review: reviewHeading }[step].value
    heading?.focus()
  }
}
const error = ref('')
const scheduleError = ref('')
const message = ref('')
const selectedApplicationId = ref('')
const inbox = store.mailInbox
const syncing = ref(false)
const selectingMail = ref(false)
const batch = ref<{ ids: number[]; all: boolean } | null>(null)
const batchIds = computed(() => new Set(batch.value?.ids))
const preparingBatch = ref(false)
const processingBatch = ref(false)
const batchBusy = computed(() => Boolean(batch.value) || preparingBatch.value || processingBatch.value)
const moreMailActionsOpen = ref(false)
const moreMailActionsTrigger = ref<HTMLButtonElement | null>(null)
let moreMailActionsCloseTimer = 0
const batchFuseLabel = computed(() => `撤销处理 ${batch.value?.ids.length ?? 0} 封`)
const checkedMailIds = ref<number[]>([])
const listedMailIds = computed(() => inbox.value.messages.map(mail => mail.id))
const allListedMailChecked = computed(() => listedMailIds.value.length > 0 && checkedMailIds.value.length === listedMailIds.value.length)
watch(listedMailIds, ids => {
  const listed = new Set(ids)
  checkedMailIds.value = checkedMailIds.value.filter(id => listed.has(id))
})
const selectedMailId = ref<number | null>(null)
const processNotice = ref('')
let processNoticeTimer = 0
const pendingMail = reactive(new Map<number, CollectedMail>())
const visibleMail = computed(() => [...inbox.value.messages, ...[...pendingMail.values()].filter(mail => !listedMailIds.value.includes(mail.id))])
const processingMailIds = reactive(new Set<number>())
const previewMail = ref<CollectedMail | null>(null)
const previewDialog = ref<HTMLDialogElement | null>(null)
const previewHtml = ref('')
const previewLoading = ref(false)
const previewError = ref('')
const previewDarkTheme = ref(document.documentElement.dataset.theme === 'dark')
let previewThemeObserver: MutationObserver | null = null
let disposed = false
const previewSrcdoc = computed(() => previewHtml.value
  ? `${previewHtml.value}${previewDarkTheme.value ? '<style>html{background:#fff!important;filter:invert(1) hue-rotate(180deg)!important}</style>' : ''}`
  : '')

const matchedApplication = computed(() => store.applications.value.find(item => item.id === selectedApplicationId.value))
const terminalNotice = computed(() => result.noticeType === '未通过')
const terminalStatus = computed(() => ['未通过','已放弃','已结束'].includes(result.suggestedStatus) ? result.suggestedStatus : result.noticeType === '未通过' ? '未通过' : '已结束')
const rankedApplications = computed(() => store.applications.value.slice().sort((a,b) =>
  applicationMatchScore(b, result.company, result.position) - applicationMatchScore(a, result.company, result.position)
))
const recommendedApplications = computed(() => rankedApplications.value.filter(isRecommendedApplication))
const otherApplications = computed(() => rankedApplications.value.filter(item => !isRecommendedApplication(item)))
const applicationProgress = computed(() => {
  const latest = new Map<string, (typeof store.events.value)[number]>()
  const deadline = (event: (typeof store.events.value)[number]) => String(event.endsAt || event.end || event.startsAt || event.start || event.date || '')
  for (const event of store.events.value) {
    if (!event.applicationId || event.abandoned || event.missed) continue
    const previous = latest.get(event.applicationId)
    if (!previous || deadline(event) > deadline(previous)) latest.set(event.applicationId, event)
  }
  return new Map(store.applications.value.map(item => {
    const terminalStatus = ['未通过', '已放弃', '已结束'].includes(String(item.status || '')) ? String(item.status) : item.stage === '已结束' ? '已结束' : ''
    const terminal = Boolean(terminalStatus)
    const offer = item.stage === 'Offer' || item.status === '已通过'
    const event = latest.get(item.id)
    const badge = terminal ? terminalStatus : offer ? 'Offer' : String(event?.title || event?.type || item.stage || '已投递')
    const stage = terminal ? 'stopped' : offer ? 'offer' : event?.type || item.stage
    const token = ({ '面试': 'interview', '测评': 'assessment', '笔试': 'test', 'Offer': 'offer', '未通过': 'stopped', stopped: 'stopped', offer: 'offer' } as Record<string, string>)[String(stage)] || 'applied'
    return [item.id, { badge, badgeColor: `var(--stage-${token})` }] as const
  }))
})
const applicationOptions = computed<SelectOption[]>(() => {
  const option = (item: JobApplication, recommended = false): SelectOption => ({
    value: item.id,
    label: `${recommended ? `★ ${matchPercent(item)}%｜` : ''}${item.company} · ${item.position}`,
    group: terminalNotice.value ? undefined : recommended ? '★ 高匹配推荐' : '其他已有投递',
    ...applicationProgress.value.get(item.id)
  })
  return terminalNotice.value
    ? [{ value: '', label: '请选择已有投递（不会新建）' }, ...rankedApplications.value.map(item => option(item))]
    : [{ value: '', label: '不关联，新建一条投递' }, ...recommendedApplications.value.map(item => option(item, true)), ...otherApplications.value.map(item => option(item))]
})
const canCreateSchedule = computed(() => Boolean(result.startsAt))
const actionSummary = computed(() => hasResult.value
  ? terminalNotice.value
    ? (matchedApplication.value ? `只更新“${matchedApplication.value.company} · ${matchedApplication.value.position}”的结束状态，不创建日程` : '结束类通知不能新建投递或日程')
    : `${matchedApplication.value ? '为已有投递添加日程' : '新建一条投递并添加日程'}`
  : '')

const duplicateEvent = computed(() => {
  if (terminalNotice.value || !matchedApplication.value || !result.startsAt) return
  const type = result.noticeType
  const start = apiTime(result.startsAt)
  const end = timeMode.value === 'range' ? apiTime(result.endsAt) : ''
  return store.events.value.find(event => event.applicationId === matchedApplication.value?.id && event.type === type
    && apiTime(String(event.startsAt || event.start || event.date || '')) === start
    && apiTime(String(event.endsAt || event.end || '')) === end)
})
const duplicateNote = computed(() => {
  const oldNote = String(duplicateEvent.value?.notes || '').trim()
  const newNote = result.notes.trim()
  if (noteMode.value === 'replace') return newNote
  if (noteMode.value === 'append' && newNote && oldNote !== newNote) return [oldNote, newNote].filter(Boolean).join('\n\n')
  return oldNote
})
watch(duplicateEvent, () => { noteMode.value = 'keep' })
watch([mailBody, selectedMailId], () => {
  recognitionRequest?.abort()
  recognitionRequest = null
  recognizing.value = false
  hasResult.value = false
  recognitionDetails.value = null
  scheduleError.value = ''
  error.value = ''
  message.value = ''
  if (mailStep.value === 'review') void openStep('compose')
}, { flush: 'sync' })
watch(selectedApplicationId, () => {
  const matched = matchedApplication.value
  if (!matched) return
  result.company = String(matched.company || '')
  result.position = String(matched.position || '')
})
watch(timeMode, mode => { if (mode === 'point') result.endsAt = ''; scheduleError.value = '' })
watch([()=>result.startsAt,()=>result.endsAt],()=>{scheduleError.value=''})

onMounted(async () => {
  previewThemeObserver = new MutationObserver(() => { previewDarkTheme.value = document.documentElement.dataset.theme === 'dark' })
  previewThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  await store.initialize()
  await Promise.all([checkStatus(), loadInbox(true)])
})
onBeforeUnmount(() => {
  disposed = true
  window.clearTimeout(moreMailActionsCloseTimer)
  window.clearTimeout(processNoticeTimer)
  previewThemeObserver?.disconnect()
  recognitionRequest?.abort()
})
onDeactivated(() => {
  closeMoreMailActions()
  recognitionDetailsDialog.value?.close()
})
function closeMoreMailActions() {
  window.clearTimeout(moreMailActionsCloseTimer)
  moreMailActionsOpen.value = false
}
function enterMoreMailActions(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return
  window.clearTimeout(moreMailActionsCloseTimer)
  moreMailActionsOpen.value = true
}
function leaveMoreMailActions(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return
  const menu = event.currentTarget as HTMLElement
  window.clearTimeout(moreMailActionsCloseTimer)
  moreMailActionsCloseTimer = window.setTimeout(() => {
    if (!menu.querySelector(':focus-visible')) closeMoreMailActions()
  }, 140)
}
function toggleMoreMailActions(event: MouseEvent) {
  if (event instanceof PointerEvent && event.pointerType === 'mouse' && event.detail > 0) {
    enterMoreMailActions(event)
  } else if (moreMailActionsOpen.value) {
    closeMoreMailActions()
  } else {
    moreMailActionsOpen.value = true
  }
}
function leaveMoreMailActionsFocus(event: FocusEvent) {
  const menu = event.currentTarget as HTMLElement
  if (!(event.relatedTarget instanceof Node && menu.contains(event.relatedTarget)) && !menu.matches(':hover')) closeMoreMailActions()
}
function dismissMoreMailActions() {
  moreMailActionsTrigger.value?.focus()
  closeMoreMailActions()
}
function normalize(value: unknown) { return String(value || '').trim().toLocaleLowerCase().replace(/[^0-9a-z一-龥]/gi, '') }
function companyKey(value: unknown) { return normalize(value).replace(/股份有限公司|有限责任公司|有限公司|集团|公司$/g, '') }
function textSimilarity(left: unknown, right: unknown) {
  const a=normalize(left),b=normalize(right)
  if(!a||!b)return 0
  if(a===b)return 1
  if(a.includes(b)||b.includes(a))return .86
  const chars=new Set(a),other=new Set(b),common=[...other].filter(char=>chars.has(char)).length
  return common/Math.max(chars.size,other.size)
}
function applicationMatchScore(item:JobApplication,company:unknown,position:unknown) {
  return textSimilarity(companyKey(item.company),companyKey(company))*.68+textSimilarity(item.position,position)*.32
}
function isRecommendedApplication(item:JobApplication) {
  return textSimilarity(companyKey(item.company),companyKey(result.company))>=.72&&applicationMatchScore(item,result.company,result.position)>=.65
}
function matchPercent(item:JobApplication) { return Math.round(applicationMatchScore(item,result.company,result.position)*100) }
function suggestApplication(company:unknown,position:unknown) {
  const targetCompany=normalize(company),targetPosition=normalize(position)
  if(!targetCompany||!targetPosition)return undefined
  return store.applications.value.find(item=>normalize(item.company)===targetCompany&&normalize(item.position)===targetPosition)
}
function inputTime(value: string) { return value ? value.replace(' ', 'T').slice(0, 16) : '' }
function apiTime(value: string) { return value ? value.replace('T', ' ').slice(0, 16) : '' }
function today() { return shanghaiDateKey() }
function failure(cause: unknown, fallback: string) {
  if (cause instanceof ApiError && cause.status === 401) return '请先登录'
  return cause instanceof Error ? cause.message : fallback
}
async function checkStatus() {
  checkingStatus.value = true; error.value = ''
  try {
    status.value = await apiCached<AiStatus>('/api/poc/ai-sandbox/status')
  } catch (cause) { error.value = failure(cause, '检查 AI 服务失败') }
  finally { checkingStatus.value = false }
}
async function loadInbox(sync = false) {
  syncing.value = sync
  if (sync) error.value = ''
  try {
    await store.refreshMailInbox(sync, true)
    if (sync) {
      const failed = inbox.value.accounts.filter(account => account.lastError)
      if (failed.length) error.value = failed.map(account => `${account.email}：${account.lastError}`).join('；')
    }
  } catch (cause) {
    if (!(cause instanceof ApiError && cause.status === 401)) error.value = failure(cause, '读取邮件收集箱失败')
  } finally { syncing.value = false }
}
function selectMail(mail: CollectedMail) {
  if (saving.value) return
  selectedMailId.value = mail.id
  mailBody.value = [mail.subject ? `主题：${mail.subject}` : '', mail.sender ? `发件人：${mail.sender}` : '', '', mail.body].join('\n').trim()
  void openStep('compose', true)
}
function queueMail(mail: CollectedMail) {
  if (batchBusy.value || pendingMail.has(mail.id) || processingMailIds.has(mail.id)) return
  if (!listedMailIds.value.includes(mail.id)) return
  pendingMail.set(mail.id, mail)
  if (previewMail.value?.id === mail.id) closeMailPreview()
}
async function processMail(id: number) {
  if (!pendingMail.has(id) || processingMailIds.has(id)) return
  processingMailIds.add(id)
  await commitMail([id])
  pendingMail.delete(id)
  processingMailIds.delete(id)
}
function showProcessNotice(value: string) {
  processNotice.value = value
  window.clearTimeout(processNoticeTimer)
  processNoticeTimer = window.setTimeout(() => { processNotice.value = '' }, 2600)
}
function toggleMailSelection() {
  selectingMail.value = !selectingMail.value
  checkedMailIds.value = []
}
function toggleAllListedMail() {
  checkedMailIds.value = allListedMailChecked.value ? [] : [...listedMailIds.value]
}
function queueSelectedMail() {
  if (batchBusy.value || pendingMail.size || !checkedMailIds.value.length) return
  batch.value = { ids: [...checkedMailIds.value], all: false }
}
async function queueAllMail() {
  if (batchBusy.value || pendingMail.size || !inbox.value.pendingCount || syncing.value) return
  preparingBatch.value = true
  error.value = ''
  try {
    const { ids } = await api<{ ids: number[] }>('/api/poc/mail-inbox/messages/pending-ids')
    if (disposed) return
    if (ids.length) {
      batch.value = { ids, all: true }
    } else {
      await loadInbox()
    }
  } catch (cause) {
    error.value = failure(cause, '读取待处理邮件失败')
  } finally {
    preparingBatch.value = false
  }
}
function undoBatch() {
  batch.value = null
}
async function processBatch() {
  if (!batch.value || processingBatch.value) return
  processingBatch.value = true
  const saved = await commitMail(batch.value.ids)
  batch.value = null
  processingBatch.value = false
  if (saved && selectingMail.value) toggleMailSelection()
}
async function commitMail(ids: number[]) {
  error.value = ''
  try {
    const { processed } = await api<{ processed: number }>('/api/poc/mail-inbox/messages/batch-processed', {
      method: 'PATCH', body: JSON.stringify({ ids })
    })
    if (disposed) return true
    const submitted = new Set(ids)
    inbox.value.messages = inbox.value.messages.filter(mail => !submitted.has(mail.id))
    inbox.value.pendingCount = Math.max(0, inbox.value.pendingCount - processed)
    if (selectedMailId.value !== null && submitted.has(selectedMailId.value)) selectedMailId.value = null
    showProcessNotice(processed ? `已标记 ${processed} 封邮件为已处理` : '邮件已不在待处理列表')
    await store.refreshMailInbox(false, false, true)
    return true
  } catch (cause) {
    if (!disposed) error.value = failure(cause, '处理邮件失败，请重试')
    return false
  }
}
async function openMailPreview(mail: CollectedMail) {
  previewMail.value = mail
  previewHtml.value = ''
  previewError.value = ''
  previewLoading.value = !previewHtml.value
  await nextTick()
  previewDialog.value?.showModal()
  if (!previewHtml.value) {
    try {
      const original = await api<{ bodyHtml: string }>(`/api/poc/mail-inbox/messages/${mail.id}/original`)
      previewHtml.value = original.bodyHtml || ''
    } catch (cause) {
      previewError.value = failure(cause, '暂时无法读取邮箱中的原始排版，当前显示收取时保存的正文。')
    } finally { previewLoading.value = false }
  }
}
function closeMailPreview() {
  previewDialog.value?.close()
  previewMail.value = null
  previewHtml.value = ''
  previewLoading.value = false
  previewError.value = ''
}
function mailDate(value: string) {
  if (!value) return '时间未知'
  return formatShanghaiDateTime(value, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }, value)
}
async function recognize() {
  if (recognizing.value || !status.value?.callsEnabled || !mailBody.value.trim()) return
  const request = new AbortController()
  recognitionRequest = request
  recognizing.value = true; error.value = ''; scheduleError.value = ''; message.value = ''; hasResult.value = false
  try {
    const value = await api<Recognition>('/api/poc/ai-sandbox/recognize', { method: 'POST', body: JSON.stringify({ body: mailBody.value }), signal: request.signal })
    if (recognitionRequest !== request) return
    recognitionDetails.value = value
    Object.assign(result, value, { scheduleTitle: value.scheduleTitle?.trim() || value.noticeType || '其他', startsAt: inputTime(value.startsAt), endsAt: inputTime(value.endsAt), notes: value.notes || '' })
    if (value.noticeType === '未通过' || value.suggestedStage === '已结束' || ['未通过','已放弃','已结束'].includes(value.suggestedStatus)) {
      result.noticeType = '未通过'
      result.startsAt = ''; result.endsAt = ''; result.location = ''
    }
    selectedApplicationId.value = suggestApplication(value.company,value.position)?.id || ''
    hasResult.value = true
    timeMode.value = value.endsAt ? 'range' : 'point'
    message.value = '识别完成，请核对后确认录入'
    void openStep('review', true)
  } catch (cause) {
    if (recognitionRequest === request) error.value = failure(cause, '邮件识别失败')
  } finally {
    if (recognitionRequest === request) {
      recognitionRequest = null
      recognizing.value = false
    }
  }
}
function applicationPayload(item?: JobApplication) {
  const payload = {
    company: String(item?.company || result.company).trim(), position: String(item?.position || result.position).trim(),
    city: String(item?.city || ''), channel: String(item?.channel || '邮件识别'),
    appliedDate: String(item?.appliedDate || today()), stage: String(item?.stage || '已投递'),
    status: String(item?.status || '等待结果'), notes: String(item?.notes || ''),
    expectedUpdatedAt: String(item?.updatedAt || '')
  }
  if(item)return payload
  const eventType=result.noticeType==='其他'||result.noticeType==='未通过'?'其他':result.noticeType
  return {...payload,scheduleType:eventType,scheduleTitle:result.scheduleTitle.trim()||result.noticeType||'邮件通知',scheduleStartsAt:apiTime(result.startsAt),scheduleEndsAt:timeMode.value==='range'?apiTime(result.endsAt):'',scheduleLocation:result.location.trim(),scheduleNotes:result.notes.trim()}
}
async function saveResult() {
  if (saving.value || !hasResult.value) return
  if (duplicateEvent.value && duplicateNote.value.length > 4000) { scheduleError.value = '合并备注超过 4000 字，请缩短新备注或选择其他方式。'; return }
  const matched = matchedApplication.value
  if (!String(matched?.company || result.company).trim() || !String(matched?.position || result.position).trim()) { error.value = '请补全公司和岗位后再录入'; return }
  if (terminalNotice.value && !matched) { error.value = '这是结束类通知，不会新建投递或日程。请先关联一条已有投递。'; return }
  if (!terminalNotice.value) {
    scheduleError.value=validateScheduleTime(timeMode.value,result.startsAt,result.endsAt)
    if(scheduleError.value){error.value='';return}
  }
  const existingSchedule = duplicateEvent.value
  const notesToSave = duplicateNote.value
  saving.value = true; error.value = ''; message.value = ''
  try {
    if (terminalNotice.value && matched) {
      const payload = { ...applicationPayload(matched), stage: '已结束', status: terminalStatus.value }
      await api<{ application: JobApplication }>(`/api/poc/application-sandbox/applications/${encodeURIComponent(matched.id)}`, { method: 'PUT', body: JSON.stringify(payload) })
      await store.refresh()
      mailBody.value = ''; hasResult.value = false; selectedApplicationId.value = ''
      void openStep('inbox', true)
      message.value = `已将 ${matched.company} · ${matched.position} 标记为${terminalStatus.value}，未创建日程`
      return
    }
    const response = matched
      ? { application: matched }
      : await api<{ application: JobApplication }>('/api/poc/application-sandbox/applications', { method: 'POST', body: JSON.stringify(applicationPayload()) })
    let duplicateSchedule=false
    let updatedScheduleNote=false
    if (matched) {
      const eventType=result.noticeType==='其他'||result.noticeType==='未通过'?'其他':result.noticeType
      const startsAt=apiTime(result.startsAt),endsAt=timeMode.value==='range'?apiTime(result.endsAt):''
      duplicateSchedule=Boolean(existingSchedule)
      if(existingSchedule && noteMode.value !== 'keep' && notesToSave !== String(existingSchedule.notes || '').trim()){
        await api(`/api/poc/event-sandbox/events/${encodeURIComponent(existingSchedule.id)}`,{method:'PUT',body:JSON.stringify({
          applicationId:response.application.id,type:String(existingSchedule.type||eventType),title:String(existingSchedule.title||result.scheduleTitle.trim()||eventType),
          startsAt:apiTime(String(existingSchedule.startsAt||existingSchedule.start||existingSchedule.date||'')),
          endsAt:apiTime(String(existingSchedule.endsAt||existingSchedule.end||'')),location:String(existingSchedule.location||''),
          notes:notesToSave,expectedUpdatedAt:String(existingSchedule.updatedAt||existingSchedule.createdAt||'')
        })})
        updatedScheduleNote=true
      }else if(!existingSchedule)await api('/api/poc/event-sandbox/events', { method: 'POST', body: JSON.stringify({
        applicationId: response.application.id, type: eventType,
        title: result.scheduleTitle.trim()||(eventType==='其他'?'邮件通知':eventType),
        startsAt, endsAt,
        location: result.location.trim(), notes: result.notes.trim(), expectedUpdatedAt: ''
      }) })
    }
    const processedId = selectedMailId.value
    if (processedId) {
      await api(`/api/poc/mail-inbox/${processedId}/process`, { method: 'POST' }).catch(() => { /* ignore */ })
      selectedMailId.value = null
      void store.refreshMailInbox(false, false, true)
    }
    await store.refresh()
    mailBody.value = ''; hasResult.value = false; selectedApplicationId.value = ''
    void openStep('inbox', true)
    message.value = duplicateSchedule ? (updatedScheduleNote?'已更新现有日程备注':'相同日程已存在，已保留原日程') : `已${matched ? '更新投递' : '新建投递'}并自动创建关联日程`
  } catch (cause) { error.value = failure(cause, '录入识别结果失败') }
  finally { saving.value = false }
}
function skipTerminalUpdate() {
  hasResult.value = false
  selectedApplicationId.value = ''
  void openStep('inbox', true)
  message.value = '未修改投递，也未创建日程；邮件仍保留在待处理列表中'
  error.value = ''
}
function preventImplicitSubmit(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.target instanceof HTMLInputElement) event.preventDefault()
}
</script>

<template>
  <section class="mail-page">
    <nav class="mail-steps" aria-label="邮件识别步骤">
      <button type="button" class="secondary" :aria-pressed="mailStep === 'inbox'" :disabled="saving" @click="openStep('inbox')">邮件</button>
      <button type="button" class="secondary" :aria-pressed="mailStep === 'compose'" :disabled="saving" @click="openStep('compose')">识别</button>
      <button type="button" class="secondary" :aria-pressed="mailStep === 'review'" :disabled="!hasResult || saving" @click="openStep('review')">核对</button>
    </nav>
    <div class="mail-grid" :data-step="mailStep">
      <section class="card inbox-panel" :inert="saving">
        <div class="inbox-heading">
          <div class="inbox-title-group">
            <span class="step inbox-step" aria-hidden="true"><AppIcon name="mail" :size="15" /></span>
            <h3 ref="inboxHeading" tabindex="-1">待处理邮件</h3>
            <span class="inbox-count">{{inbox.pendingCount}}</span>
          </div>
          <div class="inbox-actions">
            <button class="secondary sync-button icon-button compact-icon" type="button" aria-label="立即收取新邮件" :title="syncing?'正在收取邮件':'收取新邮件'" :disabled="syncing || batchBusy || pendingMail.size > 0 || !inbox.accounts.length" @click="loadInbox(true)"><AppIcon name="refresh" :size="15" /></button>
            <button class="secondary compact-btn" type="button" :disabled="syncing || batchBusy || pendingMail.size > 0 || (!selectingMail && !inbox.messages.length)" @click="toggleMailSelection">{{selectingMail?'取消':'多选'}}</button>
            <div class="mail-more" @focusout="leaveMoreMailActionsFocus" @keydown.esc.stop="dismissMoreMailActions">
              <button ref="moreMailActionsTrigger" type="button" class="secondary icon-button compact-icon mail-more-trigger" title="更多操作" aria-label="更多操作"
                aria-controls="mail-more-panel" :aria-expanded="moreMailActionsOpen" @click="toggleMoreMailActions"><AppIcon name="more-horizontal" :size="16" /></button>
              <div id="mail-more-panel" class="mail-more-panel" :class="{ 'is-open': moreMailActionsOpen }">
                <MailFuseButton class="secondary" progress-bar
                  :label="preparingBatch ? '正在读取…' : `全部标为已处理 (${inbox.pendingCount})`"
                  :undo-label="batchFuseLabel" :window-ms="10000"
                  :pending="batch?.all" :submitting="batch?.all && processingBatch"
                  :disabled="syncing || Boolean(batch) || pendingMail.size > 0 || !inbox.pendingCount"
                  :aria-busy="preparingBatch"
                  @press="queueAllMail" @undo="undoBatch" @expire="processBatch" />
              </div>
            </div>
          </div>
        </div>
        <div class="mail-list-region" :aria-busy="syncing||processingBatch">
          <WorkspaceSkeleton v-if="syncing" label="正在收取邮件" :count="3" />
          <div v-else class="mail-cards" aria-label="待处理邮件">
            <article v-for="mail in visibleMail" :key="mail.id" :class="{selected:!selectingMail&&selectedMailId===mail.id,'mail-card-queued': batchIds.has(mail.id)}">
              <label v-if="selectingMail" class="mail-check-row">
                <input v-model="checkedMailIds" type="checkbox" :value="mail.id" :disabled="batchBusy" :aria-label="`勾选邮件：${mail.subject||'无主题'}`" />
                <span class="mail-card-copy"><strong>{{mail.subject||'（无主题）'}}</strong><span>{{mail.sender||mail.accountEmail}}</span><small>{{mailDate(mail.receivedAt)}}</small></span>
              </label>
              <template v-else>
                <button class="mail-select" :aria-label="'选择邮件：'+(mail.subject||'无主题')" @click="selectMail(mail)"><span class="mail-card-copy"><strong>{{mail.subject||'（无主题）'}}</strong><span>{{mail.sender||mail.accountEmail}}</span><small>{{mailDate(mail.receivedAt)}}</small></span></button>
                <div class="mail-card-actions"><button class="secondary icon-button compact-icon" type="button" :aria-label="`查看邮件原文：${mail.subject||'无主题'}`" title="查看原文" @click="openMailPreview(mail)"><AppIcon name="eye" :size="15" /></button><MailFuseButton class="success-button icon-button compact-icon processed" label="标记为已处理"
                    :action-label="`标记邮件为已处理：${mail.subject || '无主题'}`"
                    progress-bar :window-ms="4000" :pending="pendingMail.has(mail.id)"
                    :disabled="batchBusy" :submitting="processingMailIds.has(mail.id)"
                    @press="queueMail(mail)" @undo="pendingMail.delete(mail.id)" @expire="processMail(mail.id)">
                    <AppIcon name="check" :size="15" />
                  </MailFuseButton></div>
              </template>
            </article>
          </div>
          <div v-if="!syncing&&!visibleMail.length" class="inbox-empty">{{inbox.accounts.length?'暂无待处理邮件':'请先在个人主页连接 QQ 或网易邮箱'}}</div>
        </div>
        <div v-if="selectingMail" class="mail-batch-bar">
          <button v-if="selectingMail && !batch" class="secondary compact-btn" type="button" title="选择当前列表中的邮件"
            :disabled="syncing || batchBusy || !listedMailIds.length" @click="toggleAllListedMail">{{ allListedMailChecked ? '取消全选' : '全选' }}</button>
          <small v-if="selectingMail && !batch" role="status">已选 {{ checkedMailIds.length }} 封</small>
          <MailFuseButton class="secondary compact-btn" progress-bar
            :label="`标为已处理 (${checkedMailIds.length})`" :undo-label="batchFuseLabel"
            :window-ms="8000" :pending="Boolean(batch && !batch.all)" :submitting="Boolean(batch && !batch.all && processingBatch)"
            :disabled="syncing || batchBusy || pendingMail.size > 0 || !checkedMailIds.length"
            @press="queueSelectedMail" @undo="undoBatch" @expire="processBatch" />
        </div>
      </section>

      <section class="card compose-panel" :inert="saving">
        <div class="panel-title"><div><span class="step">1</span><h3 ref="composeHeading" tabindex="-1">粘贴通知正文</h3></div><button class="secondary icon-button compact-icon" type="button" :disabled="!mailBody" aria-label="清空通知正文" title="清空正文" @click="mailBody = ''"><AppIcon name="broom" :size="15" /></button></div>
        <textarea v-model="mailBody" maxlength="100000" rows="18" placeholder="将笔试、面试、测评或 Offer 通知完整粘贴到这里……" />
        <div v-if="status && !status.callsEnabled" class="service-unavailable">{{ status.message || '邮件识别服务当前不可用' }}</div>
        <button class="primary-action recognize-btn" :disabled="recognizing || checkingStatus || !status?.callsEnabled || !mailBody.trim()" :aria-busy="recognizing" @click="recognize"><span v-if="recognizing" class="recognition-spinner" aria-hidden="true"></span><AppIcon v-else name="sparkles" :size="15" /><span>{{ recognizing ? '正在识别…' : checkingStatus ? '正在检查服务…' : '开始识别' }}</span></button>
      </section>

      <section class="card review-panel">
        <div class="panel-title">
          <div>
            <span class="step">2</span><h3 ref="reviewHeading" tabindex="-1">核对并录入</h3>
            <button v-if="hasResult" class="secondary icon-button compact-icon" type="button" aria-label="查看识别字段" aria-haspopup="dialog" title="查看识别字段" @click="recognitionDetailsDialog?.showModal()">
              <AppIcon name="info" :size="15" />
            </button>
          </div>
          <span v-if="hasResult" class="match-badge">{{ matchedApplication ? '已匹配现有投递' : '将新建投递' }}</span>
        </div>
        <form v-if="hasResult" class="result-form" :inert="saving" @submit.prevent="saveResult" @keydown.enter="preventImplicitSubmit">
          <label class="wide application-match"><span>{{terminalNotice?'关联要结束的已有投递':'关联已有投递'}}</span><BaseSelect v-model="selectedApplicationId" :options="applicationOptions" /><small>{{terminalNotice ? (matchedApplication ? '确认后将把该投递标记为已结束。' : '结束类通知请选择一条已有投递。') : matchedApplication ? '将为所选投递添加日程，阶段自动同步。' : '未匹配到时将新建投递并同步生成日程。'}}</small></label>
          <div v-if="terminalNotice" class="terminal-notice wide" role="status"><AppIcon name="info" :size="16" /><div><strong>招聘流程结束通知</strong><span>不会创建新日程，请确认是否将关联投递标记为已结束。</span></div></div>
          <label><span>公司 *</span><input v-model="result.company" maxlength="120" required /></label>
          <label><span>岗位 *</span><input v-model="result.position" maxlength="160" required /></label>
          <label><span>通知类型</span><BaseSelect v-model="result.noticeType" :options="noticeTypes" /></label>
          <label v-if="!terminalNotice"><span>日程名称</span><input v-model="result.scheduleTitle" maxlength="160" placeholder="如：一面、二面、HR面试" /></label>
          <ScheduleTimeModeNotice v-if="!terminalNotice" class="wide" :mode="timeMode" :detected="canCreateSchedule" selectable @select="timeMode=$event" />
          <label v-if="!terminalNotice"><span>{{timeMode==='range'?'开始时间 *':'时间 *'}}</span><DateTime24Input v-model="result.startsAt" required :aria-label="timeMode==='range'?'开始时间':'时间'" /></label>
          <label v-if="!terminalNotice&&timeMode==='range'"><span>结束时间 *</span><DateTime24Input v-model="result.endsAt" :min="result.startsAt" required aria-label="结束时间" /></label>
          <label v-if="!terminalNotice"><span>地点 / 链接</span><input v-model="result.location" maxlength="1000" /></label>
          <label v-if="!terminalNotice" class="wide"><span>备注</span><textarea v-model="result.notes" rows="3" maxlength="4000" placeholder="账号密码、考试码或其他需要记住的信息" /></label>
          <label v-if="duplicateEvent" class="wide duplicate-note">
            <span>已有相同日程，选择如何处理备注</span>
            <BaseSelect v-model="noteMode" aria-label="备注处理方式" :options="[{value:'keep',label:'保留原备注'},{value:'append',label:'追加新备注'},{value:'replace',label:'替换为新备注'}]" />
            <small v-if="duplicateEvent.notes">原备注：{{ duplicateEvent.notes }}</small>
          </label>
          <p v-if="scheduleError" class="schedule-error wide" role="alert">{{scheduleError}}</p>
          <div class="commit-box wide"><template v-if="terminalNotice"><span>{{actionSummary}}</span><div class="terminal-actions"><button type="button" class="secondary" :disabled="saving" @click="skipTerminalUpdate">暂不修改</button><button type="submit" class="primary-action" :disabled="saving||!matchedApplication">{{saving?'正在更新…':'标记已结束'}}</button></div></template><template v-else><span>{{ actionSummary }}</span><button type="submit" class="primary-action" :disabled="saving">{{ saving ? '正在录入…' : '确认录入' }}</button></template></div>
        </form>
        <div v-else-if="recognizing" class="recognition-state" role="status" aria-live="polite" aria-busy="true"><span class="recognition-spinner large" aria-hidden="true"></span><strong>正在分析邮件内容…</strong></div>
        <div v-else class="empty-state review-empty">选择左侧邮件或粘贴通知正文后，点击「开始识别」。</div>
      </section>
    </div>
    <p v-if="message" class="feedback success">{{ message }}</p>
    <p v-if="error" class="feedback danger" role="alert">{{ error }}</p>
    <Transition name="process-notice"><div v-if="processNotice" class="process-notice" role="status"><AppIcon name="check" :size="15" /><span>{{processNotice}}</span></div></Transition>

    <dialog ref="recognitionDetailsDialog" class="recognition-details" aria-labelledby="recognition-details-title">
      <header>
        <div>
          <h2 id="recognition-details-title">原始识别字段</h2>
          <p>AI 提取出的结构化结果，可与当前表单核对。</p>
        </div>
        <button class="secondary icon-button" type="button" aria-label="关闭识别结果" title="关闭" autofocus @click="recognitionDetailsDialog?.close()"><AppIcon name="close" :size="17" /></button>
      </header>
      <dl class="recognition-fields" tabindex="0" aria-label="识别字段">
        <div v-for="(value, key) in recognitionDetails" :key="key">
          <dt>{{ recognitionFieldLabels[key] ?? key }}</dt>
          <dd>{{ value === '' || value == null ? '无' : typeof value === 'string' ? value : JSON.stringify(value, null, 2) }}</dd>
        </div>
      </dl>
    </dialog>

    <dialog ref="previewDialog" class="mail-preview" aria-labelledby="mail-preview-title" @close="previewMail = null; previewHtml = ''; previewLoading = false">
      <article v-if="previewMail" class="mail-preview-card">
        <header>
          <div class="mail-preview-heading"><span class="preview-icon" aria-hidden="true"><AppIcon name="mail" :size="18" /></span><div><span>邮件原文</span><h2 id="mail-preview-title">{{ previewMail.subject || '（无主题）' }}</h2></div></div>
          <button class="preview-close icon-button" type="button" aria-label="关闭邮件原文" title="关闭" @click="closeMailPreview"><AppIcon name="close" :size="17" /></button>
        </header>
        <dl class="mail-preview-meta">
          <div><dt>发件人</dt><dd>{{ previewMail.sender || '未知发件人' }}</dd></div>
          <div><dt>收件邮箱</dt><dd>{{ previewMail.accountEmail }}</dd></div>
          <div><dt>收取时间</dt><dd>{{ mailDate(previewMail.receivedAt) }}</dd></div>
        </dl>
        <div class="mail-preview-body" tabindex="0"><div v-if="previewLoading" class="mail-preview-loading" role="status"><span class="recognition-spinner" aria-hidden="true"></span>正在读取邮件原始排版…</div><iframe v-else-if="previewHtml" class="mail-preview-iframe" :srcdoc="previewSrcdoc" title="邮件原文内容" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe><div v-else class="mail-preview-plain">{{ previewMail.body || '这封邮件没有可显示的正文。' }}</div></div>
        <footer><small>{{ previewError || (previewHtml ? '邮件中的外部图片已隐藏以保护隐私。' : '以上为系统同步的邮件纯文本正文。') }}</small><div><button type="button" class="secondary" @click="closeMailPreview">关闭</button><button type="button" class="success-button" :disabled="batchBusy || pendingMail.has(previewMail.id)" @click="queueMail(previewMail)">标记为已处理</button></div></footer>
      </article>
    </dialog>
  </section>
</template>

<style scoped>
.mail-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 12px;
}

.mail-steps {
  display: none;
  gap: 6px;
}

.mail-grid {
  display: grid;
  grid-template-columns: minmax(280px, 0.92fr) minmax(300px, 1.05fr) minmax(320px, 1.15fr);
  gap: 16px;
  flex: 1 1 auto;
  min-height: 0;
}

.inbox-panel,
.compose-panel,
.review-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 18px;
  gap: 12px;
}

.inbox-heading,
.panel-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex: none;
}

.inbox-title-group,
.panel-title > div {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.inbox-heading h3,
.panel-title h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  color: var(--color-foreground);
  white-space: nowrap;
}

.step {
  display: inline-grid;
  width: 24px;
  height: 24px;
  place-items: center;
  border-radius: 6px;
  color: var(--color-primary);
  background: var(--surface-selected);
  font-size: 12px;
  font-weight: 700;
  flex: none;
}

.inbox-count {
  padding: 2px 7px;
  border-radius: 999px;
  color: var(--color-muted-foreground);
  background: var(--color-muted);
  font-size: 12px;
  font-weight: 600;
}

.inbox-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.compact-btn {
  height: 32px;
  min-height: 32px;
  padding: 0 10px;
  font-size: 12.5px;
}

.mail-more { position: relative; }
.mail-more-panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 20;
  display: none;
  min-width: 176px;
  padding: 6px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-elevated);
  box-shadow: var(--shadow-float);
}
.mail-more-panel.is-open { display: grid; }
.mail-more-panel :deep(button) { width: 100%; justify-content: center; font-size: 12.5px; }

.mail-list-region {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}

.mail-cards {
  display: grid;
  align-content: start;
  gap: 8px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
}

.mail-cards article {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-background);
  transition: border-color var(--duration-fast), background-color var(--duration-fast);
}
.mail-cards article:hover {
  border-color: var(--color-border-strong);
  background: var(--surface-hover);
}
.mail-cards article.selected {
  border-color: var(--color-primary);
  background: var(--surface-selected);
}
.mail-cards article.mail-card-queued { opacity: 0.6; }

.mail-select {
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
}
.mail-check-row {
  grid-column: 1 / -1;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  cursor: pointer;
}
.mail-check-row input {
  width: 16px;
  height: 16px;
  min-height: 16px;
  margin-top: 3px;
}

.mail-card-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.mail-card-copy strong {
  overflow: hidden;
  color: var(--color-foreground);
  font-size: 13.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mail-card-copy span,
.mail-card-copy small {
  overflow: hidden;
  color: var(--color-muted-foreground);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mail-card-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.inbox-empty {
  display: grid;
  place-items: center;
  flex: 1 1 auto;
  min-height: 120px;
  padding: 20px;
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-md);
  color: var(--color-muted-foreground);
  font-size: 13px;
  text-align: center;
}

.mail-batch-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--color-border);
  flex: none;
}
.mail-batch-bar small { color: var(--color-muted-foreground); font-size: 12.5px; }

/* Compose panel */
.compose-panel textarea {
  flex: 1 1 auto;
  min-height: 220px;
  width: 100%;
  resize: none;
  font-size: 13.5px;
  line-height: 1.6;
}
.recognize-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  height: 40px;
  font-size: 14px;
  font-weight: 600;
  flex: none;
}
.service-unavailable {
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--color-destructive) 32%, var(--color-border));
  border-radius: var(--radius-md);
  color: var(--color-destructive);
  background: color-mix(in srgb, var(--color-destructive) 8%, var(--color-card));
  font-size: 12.5px;
}

/* Review panel */
.match-badge {
  padding: 3px 9px;
  border-radius: 999px;
  color: var(--color-primary);
  background: var(--surface-selected);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.result-form {
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-content: start;
  gap: 12px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
}
.result-form .wide { grid-column: 1 / -1; }
.result-form label {
  display: grid;
  gap: 5px;
  color: var(--color-foreground);
  font-size: 12.5px;
  font-weight: 550;
}
.result-form label small {
  color: var(--color-muted-foreground);
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.45;
}
.application-match {
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-muted);
}
.terminal-notice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--color-warning) 35%, var(--color-border));
  border-radius: var(--radius-md);
  color: var(--color-warning);
  background: color-mix(in srgb, var(--color-warning) 8%, var(--color-card));
  font-size: 12.5px;
}
.terminal-notice div { display: grid; gap: 2px; }
.terminal-notice span { color: var(--color-muted-foreground); }
.duplicate-note {
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--color-warning) 35%, var(--color-border));
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--color-warning) 6%, var(--color-card));
}
.schedule-error {
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  color: var(--color-destructive);
  background: color-mix(in srgb, var(--color-destructive) 8%, var(--color-card));
  font-size: 12.5px;
}
.commit-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-muted);
}
.commit-box > span {
  color: var(--color-muted-foreground);
  font-size: 12.5px;
  flex: 1 1 180px;
}
.commit-box button { padding: 0 14px; font-size: 13px; }
.terminal-actions { display: flex; gap: 8px; }

.review-empty,
.recognition-state {
  display: grid;
  place-items: center;
  align-content: center;
  gap: 10px;
  flex: 1 1 auto;
  min-height: 200px;
  padding: 24px;
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-md);
  color: var(--color-muted-foreground);
  background: var(--color-background);
  font-size: 13.5px;
  text-align: center;
}

.recognition-spinner {
  width: 15px;
  height: 15px;
  border: 2px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: spin 700ms linear infinite;
}
.recognition-spinner.large { width: 24px; height: 24px; color: var(--color-primary); }
@keyframes spin { to { transform: rotate(360deg); } }

/* Toasts */
.feedback,
.process-notice {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 60;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-float);
}
.process-notice {
  border: 1px solid color-mix(in srgb, var(--color-success) 35%, var(--color-border));
  color: var(--color-success);
  background: var(--color-elevated);
  font-size: 13px;
  font-weight: 550;
}

/* Dialogs */
.recognition-details,
.mail-preview {
  width: min(680px, calc(100vw - 32px));
  max-height: 88dvh;
  padding: 0;
  overflow: hidden;
}
.mail-preview { width: min(820px, calc(100vw - 32px)); }
.recognition-details header,
.mail-preview-card header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--color-border);
}
.recognition-details header h2,
.mail-preview-card header h2 { margin: 0; font-size: 16px; }
.recognition-details header p { margin: 2px 0 0; font-size: 12.5px; }
.recognition-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 0;
  padding: 16px 20px;
  max-height: 65dvh;
  overflow-y: auto;
}
.recognition-fields > div {
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-muted);
}
.recognition-fields dt { color: var(--color-muted-foreground); font-size: 11.5px; font-weight: 600; }
.recognition-fields dd { margin: 4px 0 0; color: var(--color-foreground); font-size: 13px; overflow-wrap: anywhere; }

.mail-preview-card {
  display: flex;
  flex-direction: column;
  max-height: 88dvh;
}
.mail-preview-heading { display: flex; align-items: center; gap: 10px; min-width: 0; }
.mail-preview-heading span { color: var(--color-muted-foreground); font-size: 11.5px; }
.preview-icon {
  display: inline-grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border-radius: var(--radius-md);
  color: var(--color-primary);
  background: var(--surface-selected);
  flex: none;
}
.mail-preview-meta {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin: 0;
  padding: 12px 20px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-muted);
}
.mail-preview-meta dt { color: var(--color-muted-foreground); font-size: 11.5px; }
.mail-preview-meta dd { margin: 2px 0 0; color: var(--color-foreground); font-size: 12.5px; overflow-wrap: anywhere; }
.mail-preview-body { flex: 1 1 auto; min-height: 280px; overflow: auto; background: var(--color-card); }
.mail-preview-iframe { display: block; width: 100%; height: 55dvh; border: 0; background: #ffffff; }
.mail-preview-plain { padding: 18px 20px; color: var(--color-foreground); font-size: 13.5px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.mail-preview-loading { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 48px 20px; color: var(--color-muted-foreground); }
.mail-preview-card footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  border-top: 1px solid var(--color-border);
  background: var(--color-muted);
}
.mail-preview-card footer small { color: var(--color-muted-foreground); font-size: 12px; }
.mail-preview-card footer > div { display: flex; gap: 8px; flex: none; }
.mail-preview-card footer button { padding: 0 14px; font-size: 13px; }

@media (max-width: 1080px) {
  .mail-grid { grid-template-columns: 1fr; }
  .mail-steps { display: grid; grid-template-columns: repeat(3, 1fr); }
  .mail-steps button[aria-pressed="true"] {
    color: var(--color-on-primary);
    border-color: var(--color-primary);
    background: var(--color-primary);
  }
  .mail-grid[data-step="inbox"] > :not(.inbox-panel),
  .mail-grid[data-step="compose"] > :not(.compose-panel),
  .mail-grid[data-step="review"] > :not(.review-panel) { display: none; }
}
@media (max-width: 640px) {
  .result-form, .recognition-fields, .mail-preview-meta { grid-template-columns: 1fr; }
}
</style>

<style src="./MailRecognition.presentation.css"></style>