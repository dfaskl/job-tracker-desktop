<script setup lang="ts">
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from 'vue'
import { api, apiCached, invalidateApiCache } from './api'
import { summarizeInterviewReviews } from './interviewSummary'
import { isFormalInterview } from './eventClassification'
import { applicationProgressHealth } from './applicationProgress'
import { useJobTrackerStore, type JobApplication, type JobEvent } from './jobTrackerStore'
import EditorDialog from './EditorDialog.vue'
import BaseSelect from './BaseSelect.vue'
import DateTime24Input from './DateTime24Input.vue'
import ScheduleTimeModeNotice from './ScheduleTimeModeNotice.vue'
import { confirmDialog } from './modalDialogs'

const store = useJobTrackerStore()
const props = defineProps<{ focusApplicationId?: string }>()
const emit = defineEmits<{ 'exit-location': [] }>()
const query = ref('')
const applicationBatchSize = 60
const visibleCount = ref(applicationBatchSize)
const applicationGrid = ref<HTMLElement | null>(null)
const highlightedApplicationId = ref('')
let highlightTimer = 0
let lastFocusedId = ''
let pendingFocusId = ''
const stageFilter = ref('全部')
const selected = ref<JobApplication | null>(null)
const editing = ref(false)
const eventEditor = ref(false)
const editingEvent = ref<JobEvent | null>(null)
const busy = ref(false)
let editorSnapshot = ''
const message = ref('')
const error = ref('')
const aiChanges = ref<string[]>([])
const aiWarnings = ref<string[]>([])
const undo = ref<{ backupId: number; expected: string } | null>(null)
const applicationCategories = [
  { label:'待参加日程', tone:'pending' },
  { label:'有面试进展', tone:'interview' },
  { label:'测评 / 笔试', tone:'assessment' },
  { label:'仅投递', tone:'applied' },
  { label:'未通过 / 已结束', tone:'stopped' },
  { label:'Offer / 已通过', tone:'offer' }
]
const stageCategories = applicationCategories.map(category=>category.label)
type CompanyDirectoryEntry = {company:string;url:string}
const companyLinks = ref<CompanyDirectoryEntry[]>([])
const officialChoice = ref('__manual__')
const officialManual = ref('')
const officialLinkEditing = ref(false)
const officialLinkDraft = ref('')
const statuses = ['等待结果','已通过','未通过','已放弃','已结束']
const channels = ['官网','Boss直聘','实习僧','牛客','猎聘','智联招聘','前程无忧','国聘','校园招聘平台','内推','其他']
const eventTypes = ['测评','笔试','面试','Offer','其他']
const form = reactive(emptyApplication())
const eventForm = reactive<{type:string;title:string;timeMode:'point'|'range';startsAt:string;endsAt:string;location:string;notes:string;interviewQuestions:string}>({ type:'面试', title:'', timeMode:'point', startsAt:'', endsAt:'', location:'', notes:'', interviewQuestions:'' })
watch(()=>eventForm.timeMode,mode=>{if(mode==='point')eventForm.endsAt=''})
watch(store.newApplicationRequest, () => { if (!store.readOnly.value) openCreate() })
watch(store.applicationDetailRequest, request => {
  if (!request.applicationId) return
  const application = store.applications.value.find(item => item.id === request.applicationId)
  if (!application) return
  selected.value = application
  editing.value = false
  eventEditor.value = false
  editingEvent.value = null
}, { immediate: true })

async function focusApplicationInList() {
  const id = props.focusApplicationId || ''
  if (!id || id === lastFocusedId || id === pendingFocusId) return
  pendingFocusId = id
  selected.value = null
  const index = filtered.value.findIndex(row => row.item.id === id)
  if (index >= visibleCount.value) visibleCount.value = Math.ceil((index + 1) / applicationBatchSize) * applicationBatchSize
  await nextTick()
  const grid = applicationGrid.value
  const row = Array.from(grid?.querySelectorAll<HTMLElement>('[data-application-id]') || []).find(item => item.dataset.applicationId === id)
  if (!grid || !row || !row.isConnected || props.focusApplicationId !== id) { pendingFocusId = ''; return }
  lastFocusedId = id
  pendingFocusId = ''
  window.clearTimeout(highlightTimer)
  highlightedApplicationId.value = ''

  const innerScroll = grid.scrollHeight > grid.clientHeight + 2
  if (innerScroll) {
    grid.scrollTop += row.getBoundingClientRect().top - grid.getBoundingClientRect().top - grid.clientHeight * .28
  } else {
    window.scrollTo({ top: row.getBoundingClientRect().top + window.scrollY - window.innerHeight * .28, behavior: 'instant' })
  }
  highlightedApplicationId.value = id
  highlightTimer = window.setTimeout(() => { highlightedApplicationId.value = '' }, 1500)
}
const listTime = ref(Date.now())
let listClock: number | undefined
onMounted(() => { void loadCompanyLinks() })
onActivated(() => {
  listTime.value = Date.now()
  listClock = window.setInterval(() => { listTime.value = Date.now() }, 30_000)
  void focusApplicationInList()
  void loadCompanyLinks()
})
function stopApplicationView() {
  window.clearInterval(listClock)
  window.clearTimeout(highlightTimer)
  highlightedApplicationId.value = ''
  lastFocusedId = ''
  pendingFocusId = ''
}
onDeactivated(stopApplicationView)
onBeforeUnmount(stopApplicationView)

const eventsByApplication = computed(() => {
  const grouped = new Map<string, JobEvent[]>()
  for (const event of store.events.value) {
    const id = String(event.applicationId || '')
    const group = grouped.get(id)
    if (group) group.push(event)
    else grouped.set(id, [event])
  }
  return grouped
})
const applicationRows = computed(() => {
  const now = listTime.value
  return store.applications.value.map(item => {
    const events = eventsByApplication.value.get(item.id) ?? []
    const tone = cardTone(item, events, now)
    const applied = timeOf(item.appliedDate || item.createdAt)
    let latest = -Infinity
    let pending = Infinity
    for (const event of events) {
      const time = timeOf(eventDeadline(event))
      if (time) latest = Math.max(latest, time)
      if (tone !== 'offer' && tone !== 'stopped' && !event.completed && !event.missed && !event.abandoned && time >= now) {
        pending = Math.min(pending, time)
      }
    }
    return {
      item, tone, applied, rank: currentStageRank(item),
      pending, latest: Number.isFinite(latest) ? latest : applied,
      searchText: Object.values(item).join(' ').toLowerCase(),
      health: health(item, events, now),
      nodes: flow(item, events, now),
    }
  }).sort((a,b) => (a.pending === b.pending ? 0 : a.pending - b.pending)
    || a.rank - b.rank || b.latest - a.latest || b.applied - a.applied
    || String(a.item.id).localeCompare(String(b.item.id), 'zh-CN'))
})
const filtersMatch = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  const category = applicationCategories.find(entry => entry.label === stageFilter.value)
  return applicationRows.value.filter(row => (!category || row.tone === category.tone)
    && (!keyword || row.searchText.includes(keyword)))
})
const filtered = computed(() => {
  const id = props.focusApplicationId
  const target = id && applicationRows.value.find(row => row.item.id === id)
  return target && !filtersMatch.value.some(row => row.item.id === id) ? [target, ...filtersMatch.value] : filtersMatch.value
})
watch([query, stageFilter], () => {
  visibleCount.value = applicationBatchSize
  if (props.focusApplicationId) {
    highlightedApplicationId.value = ''
    window.clearTimeout(highlightTimer)
    emit('exit-location')
  }
}, { flush: 'sync' })
const visibleRows = computed(() => filtered.value.slice(0, visibleCount.value))
watch([() => props.focusApplicationId, () => filtered.value.some(row => row.item.id === props.focusApplicationId)], ([id, found]) => {
  if (!id) { lastFocusedId = ''; return }
  if (found) void focusApplicationInList()
}, { immediate: true })
const applicationMonthBounds = computed(() => {
  const values=store.applications.value.map(item=>String(item.appliedDate||item.createdAt||'').slice(0,7)).filter(value=>/^\d{4}-\d{2}$/.test(value)).sort()
  const fallback=new Date(new Date().getFullYear(),new Date().getMonth(),1)
  if(!values.length)return {first:fallback,last:fallback}
  const parse=(value:string)=>new Date(Number(value.slice(0,4)),Number(value.slice(5,7))-1,1)
  return {first:parse(values[0]),last:parse(values[values.length-1])}
})
const applicationHeatMonth=ref(new Date(new Date().getFullYear(),new Date().getMonth(),1))
const applicationHeatTitle=computed(()=>`${applicationHeatMonth.value.getFullYear()}年${applicationHeatMonth.value.getMonth()+1}月`)
const canHeatPrevious=computed(()=>applicationMonthValue(applicationHeatMonth.value)>applicationMonthValue(applicationMonthBounds.value.first))
const canHeatNext=computed(()=>applicationMonthValue(applicationHeatMonth.value)<applicationMonthValue(applicationMonthBounds.value.last))
const applicationHeatCells=computed(()=>{
  const year=applicationHeatMonth.value.getFullYear(),month=applicationHeatMonth.value.getMonth(),offset=(new Date(year,month,1).getDay()+6)%7
  const first=new Date(year,month,1-offset),counts=new Map<string,number>()
  store.applications.value.forEach(item=>{const key=String(item.appliedDate||item.createdAt||'').slice(0,10);if(/^\d{4}-\d{2}-\d{2}$/.test(key))counts.set(key,(counts.get(key)||0)+1)})
  const prefix=`${year}-${String(month+1).padStart(2,'0')}`
  const maximum=Math.max(1,...[...counts.entries()].filter(([key])=>key.startsWith(prefix)).map(([,count])=>count))
  return Array.from({length:42},(_,index)=>{const date=new Date(first);date.setDate(first.getDate()+index);const key=applicationDateKey(date),count=counts.get(key)||0;return{key,count,inMonth:date.getMonth()===month,level:count?Math.max(1,Math.ceil(count/maximum*4)):0}})
})
watch(applicationMonthBounds,bounds=>{applicationHeatMonth.value=clampApplicationMonth(applicationHeatMonth.value,bounds)},{immediate:true})
const selectedEvents = computed(() => selected.value ? (eventsByApplication.value.get(selected.value.id) ?? []).slice().sort((a,b)=>eventRecordTime(a).localeCompare(eventRecordTime(b))) : [])
const selectedTimeline = computed(() => Array.isArray(selected.value?.timeline) ? selected.value.timeline as Record<string,unknown>[] : [])
const flowSlots = computed(() => Math.max(1, ...filtered.value.map(row => row.nodes.length)))
const officialMatches = computed(() => {
  const key=normalizeCompanyName(form.company)
  if(!key)return []
  return companyLinks.value.map(item=>{const itemKey=normalizeCompanyName(item.company),exact=itemKey===key;return{...item,exact,related:exact||itemKey.includes(key)||key.includes(itemKey)}}).filter(item=>item.related&&item.url).sort((a,b)=>Number(b.exact)-Number(a.exact)||a.company.localeCompare(b.company,'zh-CN')).slice(0,8)
})
const officialMatchStatus = computed(() => {
  if(!form.company.trim())return '输入公司名称后自动检索官网库'
  if(officialMatches.value.some(item=>item.exact))return '已找到该公司的官网链接'
  return officialMatches.value.length?`找到 ${officialMatches.value.length} 个相近公司链接，可选择或手动填写`:'官网库暂无该公司链接，请手动填写'
})
async function loadCompanyLinks(){
  try{
    const result=await apiCached<{items:CompanyDirectoryEntry[]}>('/api/poc/company-links')
    companyLinks.value=result.items||[]
  }catch{/* 官网搜索仍可用 */}
}
function applicationMonthValue(date:Date){return date.getFullYear()*12+date.getMonth()}
function applicationDateKey(date:Date){const pad=(value:number)=>String(value).padStart(2,'0');return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`}
function clampApplicationMonth(date:Date,bounds=applicationMonthBounds.value){const value=applicationMonthValue(date);return value<applicationMonthValue(bounds.first)?bounds.first:value>applicationMonthValue(bounds.last)?bounds.last:date}
function moveApplicationHeatMonth(offset:number){applicationHeatMonth.value=clampApplicationMonth(new Date(applicationHeatMonth.value.getFullYear(),applicationHeatMonth.value.getMonth()+offset,1))}
function stageCategory(item:JobApplication){if(item.stage==='已结束'||['未通过','已放弃','已结束'].includes(String(item.status||'')))return '已结束';return ['测评','笔试','面试','Offer'].includes(String(item.stage||''))?String(item.stage):'仅投递'}
function eventDeadline(item:Record<string,unknown>){return String(item.endsAt||item.end||item.startsAt||item.start||item.date||'')}
function eventOccurrenceTime(item:Record<string,unknown>){return String(item.startsAt||item.start||item.date||item.at||'')}
function eventRecordTime(item:Record<string,unknown>){return eventOccurrenceTime(item)}
function health(item: JobApplication, events: JobEvent[], now: number) {
  const progress = applicationProgressHealth(item, events, now)
  if(!progress)return null
  const days=progress.days
  return {days,label:days<=7?'进展正常':days<=21?'等待较久':'建议确认',tone:days<=7?'good':days<=21?'watch':'risk'}
}
function cardTone(item: JobApplication, events: JobEvent[], now: number) {
  if (item.stage === 'Offer' || item.status === '已通过') return 'offer'
  if (stageCategory(item) === '已结束') return 'stopped'
  if (events.some(event => !event.completed && !event.missed && !event.abandoned
    && timeOf(eventDeadline(event)) >= now)) return 'pending'
  if (item.stage === '面试') return 'interview'
  return item.stage === '测评' || item.stage === '笔试' ? 'assessment' : 'applied'
}
function timeOf(value:unknown){const time=new Date(String(value||'').replace(' ','T')).getTime();return Number.isFinite(time)?time:0}
function hasInterviewProgress(item: JobApplication, events: JobEvent[]) {
  return ['面试', 'Offer'].includes(String(item.stage)) || item.status === '已通过'
    || events.some(event => !event.abandoned && (isFormalInterview(event) || event.type === 'Offer'))
}
function currentStageRank(item:JobApplication){
  const stage=stageCategory(item)
  if(stage==='Offer')return 0
  if(stage==='面试')return 1
  if(stage==='笔试'||stage==='测评')return 2
  if(stage==='仅投递')return 3
  return 4
}
function flowVisual(label:unknown,type:unknown=''){const value=`${type||''} ${label||''}`;if(/未通过|错过|放弃/.test(value))return{style:'failed',icon:'x-circle'};if(/Offer|录用|通过/.test(value))return{style:'offer',icon:'award'};if(value.includes('测评'))return{style:'assessment',icon:'layers'};if(value.includes('笔试'))return{style:'test',icon:'edit'};if(/面试|[一二三四五六七八九]面|HR/.test(value))return{style:'interview',icon:'video'};if(value.includes('电话'))return{style:'phone',icon:'phone'};if(value.includes('等待'))return{style:'waiting',icon:'clock'};if(value.includes('投递'))return{style:'applied',icon:'send'};return{style:'other',icon:'calendar'}}
function eventFlowDate(item:Record<string,unknown>){const start=eventOccurrenceTime(item),end=String(item.endsAt||item.end||'');return end?`${start.slice(0,10)} 至 ${end.slice(0,10)}`:start.slice(0,10)}
function flow(item: JobApplication, relatedEvents: JobEvent[], now: number) {
  const events = relatedEvents.slice().sort((a,b)=>eventDeadline(a).localeCompare(eventDeadline(b)))
  const applied=flowVisual('已投递')
  const nodes=[{label:'已投递',at:String(item.appliedDate||''),kind:events.length||item.stage!=='已投递'?'done':'current',abandoned:false,...applied}]
  events.forEach(event=>{
    const abandoned=Boolean(event.abandoned||(!event.completed&&item.status==='已放弃'))
    const deadline=timeOf(eventDeadline(event)),kind=abandoned?'abandoned':event.missed?'failed':event.completed?'done':deadline>now?'upcoming':'current'
    const title=String(event.title||event.type||'日程')
    nodes.push({label:abandoned?`${title}（已放弃）`:title,at:eventFlowDate(event),kind,abandoned,...flowVisual(event.title||event.type,event.type)})
  })
  const last=nodes[nodes.length-1],latest=events[events.length-1],latestPending=latest&&!latest.completed&&!latest.missed,terminal=['未通过','已放弃','已结束'].includes(String(item.status||'')),offer=item.stage==='Offer'||item.status==='已通过',enteredInterview=hasInterviewProgress(item, events)
  let statusLabel=offer?'Offer':terminal?String(item.status):String(item.status||'')
  if(statusLabel==='等待结果'&&!enteredInterview)statusLabel=''
  if(statusLabel&&statusLabel!==last.label&&!(statusLabel==='等待结果'&&latestPending)){nodes.push({label:statusLabel,at:offer?'':'当前状态',kind:offer?'success':terminal?'failed':'current',abandoned:false,...flowVisual(statusLabel)})}
  else if(!events.length&&item.stage!=='已投递'){nodes.push({label:String(item.stage),at:'当前阶段',kind:'current',abandoned:false,...flowVisual(item.stage,item.stage)})}
  return nodes
}
function normalizeCompanyName(value: unknown) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('zh-CN')
}
function configuredOfficialUrl(item:JobApplication){const company=normalizeCompanyName(item.company);return companyLinks.value.find(link=>normalizeCompanyName(link.company)===company)?.url||''}
function officialUrl(item:JobApplication){return configuredOfficialUrl(item)||'https://www.bing.com/search?q='+encodeURIComponent(String(item.company||'')+' 校园招聘 官网')}
function localParts(date=new Date()){const pad=(v:number)=>String(v).padStart(2,'0');return date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+'T'+pad(date.getHours())+':'+pad(date.getMinutes())}
function today(){return localParts().slice(0,10)}
function emptyApplication(){return {company:'',position:'',city:'',channel:'官网',appliedDate:today(),stage:'已投递',status:'等待结果',notes:''}}
function text(value:unknown,fallback='未填写'){return String(value||fallback)}
function openCreate(){selected.value=null;Object.assign(form,emptyApplication());officialChoice.value='__manual__';officialManual.value='';editing.value=true;message.value='';error.value='';aiChanges.value=[];aiWarnings.value=[];editorSnapshot=editorState()}
function openEdit(item:JobApplication){selected.value=item;aiChanges.value=[];aiWarnings.value=[];Object.assign(form,{company:item.company||'',position:item.position||'',city:item.city||'',channel:item.channel||'其他',appliedDate:item.appliedDate||today(),stage:item.stage||'已投递',status:item.status||'等待结果',notes:item.notes||''});editing.value=true;editorSnapshot=editorState()}
function editorState() {
  return JSON.stringify(eventEditor.value ? eventForm : [form, officialChoice.value, officialManual.value])
}
async function closeEditors() {
  if (busy.value) return
  if (editorState() !== editorSnapshot && !await confirmDialog('本次修改尚未保存。', { title: '放弃修改？', confirmText: '放弃修改', cancelText: '继续编辑' })) return
  editing.value = false
  eventEditor.value = false
  editingEvent.value = null
}
function openOfficialLinkEditor(){if(!selected.value)return;officialLinkDraft.value=configuredOfficialUrl(selected.value);officialLinkEditing.value=true;error.value='';message.value=''}
function closeOfficialLinkEditor(){officialLinkEditing.value=false;officialLinkDraft.value=''}
async function saveSelectedOfficialLink(){
  if(!selected.value)return
  const company=String(selected.value.company||'').trim(),url=officialLinkDraft.value.trim()
  if(!company){error.value='当前投递没有可用于保存官网链接的公司名称';return}
  if(!/^https?:\/\//i.test(url)){error.value='官网链接需以 http:// 或 https:// 开头';return}
  busy.value=true;error.value='';message.value=''
  try{
    const key=normalizeCompanyName(company)
    const prior=companyLinks.value.find(item=>normalizeCompanyName(item.company)===key)
    const items=companyLinks.value.filter(item=>normalizeCompanyName(item.company)!==key&&Boolean(item.company.trim())&&(!item.url.trim()||/^https?:\/\//i.test(item.url.trim()))).map(item=>({...item,company:item.company.trim(),url:item.url.trim()}))
    items.push({...prior,company,url})
    const result=await api<{items:CompanyDirectoryEntry[]}>('/api/poc/company-links',{method:'POST',body:JSON.stringify({items:items.sort((a,b)=>a.company.localeCompare(b.company,'zh-CN'))})})
    invalidateApiCache('/api/poc/company-links')
    companyLinks.value=result.items||items;officialLinkEditing.value=false;officialLinkDraft.value='';message.value='公司官网链接已更新'
  }catch(cause){error.value=cause instanceof Error?cause.message:'保存公司官网链接失败'}finally{busy.value=false}
}
async function normalizeApplication(){
  if(!form.company.trim()||!form.position.trim()){error.value='请先填写公司和岗位';return}
  busy.value=true;error.value='';message.value=''
  try{
    const result=await api<Record<string,unknown>&{changes:string[];warnings:string[]}>('/api/poc/ai-sandbox/normalize-application',{method:'POST',body:JSON.stringify({application:form})})
    Object.assign(form,{company:String(result.company||form.company),position:String(result.position||form.position),city:String(result.city||form.city),channel:String(result.channel||form.channel),stage:String(result.stage||form.stage),status:String(result.status||form.status),notes:String(result.notes??form.notes)})
    aiChanges.value=Array.isArray(result.changes)?result.changes:[];aiWarnings.value=Array.isArray(result.warnings)?result.warnings:[]
    message.value='AI 建议已填入表单，请核对后保存'
  }catch(cause){error.value=cause instanceof Error?cause.message:'AI 规范失败'}finally{busy.value=false}
}
function applyOfficialCompany(){
  if(officialChoice.value==='__manual__')return
  const matched=officialMatches.value.find(item=>item.url===officialChoice.value)
  if(matched)form.company=matched.company
}
async function saveCompanyOfficialLink(){
  const company=form.company.trim(),url=(officialChoice.value==='__manual__'?officialManual.value:officialChoice.value).trim()
  if(!url)return
  if(!/^https?:\/\//i.test(url))throw new Error('官网链接需以 http:// 或 https:// 开头')
  const key=normalizeCompanyName(company)
  const prior=companyLinks.value.find(item=>normalizeCompanyName(item.company)===key)
  const items=companyLinks.value.filter(item=>normalizeCompanyName(item.company)!==key&&Boolean(item.company.trim())&&(!item.url.trim()||/^https?:\/\//i.test(item.url.trim()))).map(item=>({...item,company:item.company.trim(),url:item.url.trim()}))
  items.push({...prior,company,url})
  const result=await api<{items:CompanyDirectoryEntry[]}>('/api/poc/company-links',{method:'POST',body:JSON.stringify({items:items.sort((a,b)=>a.company.localeCompare(b.company,'zh-CN'))})})
  invalidateApiCache('/api/poc/company-links')
  companyLinks.value=result.items||items
}
async function saveApplication(){
  if(!selected.value)applyOfficialCompany()
  if(!selected.value){const duplicate=store.applications.value.find(item=>String(item.company||'').trim().toLowerCase()===form.company.trim().toLowerCase()&&String(item.position||'').trim().toLowerCase()===form.position.trim().toLowerCase());if(duplicate){error.value='已存在相同公司和岗位的投递记录，请直接编辑原记录或为其追加日程';return}}
  busy.value=true;error.value='';message.value=''
  try{
    const current=selected.value
    if(!current)await saveCompanyOfficialLink()
    const payload={...form,stage:form.status==='已通过'?'Offer':['未通过','已放弃','已结束'].includes(form.status)?'已结束':'已投递'}
    const response=current
      ? await api<{application:JobApplication}>(`/api/poc/application-sandbox/applications/${encodeURIComponent(current.id)}`,{method:'PUT',body:JSON.stringify({...payload,expectedUpdatedAt:current.updatedAt||''})})
      : await api<{application:JobApplication}>('/api/poc/application-sandbox/applications',{method:'POST',body:JSON.stringify({...payload,expectedUpdatedAt:''})})
    await store.refresh();await loadCompanyLinks();selected.value=store.applications.value.find(item=>item.id===response.application.id)||response.application;editing.value=false;message.value=current?'投递已更新':'投递已创建';undo.value=null
  }catch(cause){error.value=cause instanceof Error?cause.message:'保存失败'}finally{busy.value=false}
}
async function quickUpdate(stage:string,status:string){
  if(!selected.value)return
  const label = status === '已通过' ? '标记为 Offer' : status === '已放弃' ? '标记为已放弃' : '标记为未通过'
  if(!await confirmDialog(`确认将「${selected.value.company} · ${selected.value.position}」${label}吗？`, { title: label, confirmText: '确认', tone: status === '已通过' ? 'neutral' : 'warning' })) return
  Object.assign(form,{company:selected.value.company||'',position:selected.value.position||'',city:selected.value.city||'',channel:selected.value.channel||'其他',appliedDate:selected.value.appliedDate||today(),notes:selected.value.notes||'',stage,status})
  await saveApplication()
}
function openOfferWorkbench(){
  selected.value = null
  window.location.hash = '/offers'
}
async function removeApplication(){
  const item=selected.value;if(!item||!await confirmDialog(`确认删除“${item.company} / ${item.position}”及其关联日程吗？`,{title:'删除投递记录',confirmText:'删除',tone:'danger'}))return
  busy.value=true;error.value='';message.value=''
  try{
    await api(`/api/poc/application-sandbox/applications/${encodeURIComponent(item.id)}`,{method:'DELETE',body:JSON.stringify({expectedUpdatedAt:item.updatedAt||''})})
    const backups=await api<{items:{id:number}[];currentUpdatedAt:string}>('/api/poc/backup-sandbox/backups')
    undo.value=backups.items.length?{backupId:backups.items[0].id,expected:backups.currentUpdatedAt}:null
    selected.value=null;await store.refresh();message.value='投递及关联日程已删除'
  }catch(cause){error.value=cause instanceof Error?cause.message:'删除失败'}finally{busy.value=false}
}
async function undoDelete(){
  if(!undo.value)return
  busy.value=true;error.value='';message.value=''
  try{
    await api(`/api/poc/backup-sandbox/backups/${undo.value.backupId}/restore`,{method:'POST',body:JSON.stringify({expectedCurrentUpdatedAt:undo.value.expected})})
    undo.value=null;await store.refresh();message.value='刚才删除的投递和日程已恢复'
  }catch(cause){error.value=cause instanceof Error?cause.message:'撤销失败'}finally{busy.value=false}
}
function toInputTime(value:unknown){return String(value||'').replace(' ','T').slice(0,16)}
function eventDateLabel(item:JobEvent){const value=eventOccurrenceTime(item);const match=value.match(/^\d{4}-(\d{2})-(\d{2})/);return match?`${Number(match[1])}月${Number(match[2])}日`:'日期未填'}
function eventTimeLabel(item:JobEvent){const start=eventOccurrenceTime(item),end=String(item.endsAt||item.end||'');const startTime=start.slice(11,16)||'时间未填';return end?`${startTime} 至 ${end.slice(0,10)===start.slice(0,10)?end.slice(11,16):end.slice(0,16).replace('T',' ')}`:startTime}
function eventState(item:JobEvent){return item.abandoned||(!item.completed&&selected.value?.status==='已放弃')?'已放弃':item.missed?'已错过':item.completed?'已完成':'待处理'}
function eventLink(value:unknown){const text=String(value||'').trim();return /^https?:\/\//i.test(text)?text:''}
function eventVersion(item:JobEvent){return String(item.updatedAt||item.createdAt||'')}
async function refreshSelected(){const id=selected.value?.id;await store.refresh();if(id)selected.value=store.applications.value.find(item=>item.id===id)||selected.value}
function openEvent(item?:JobEvent){
  editingEvent.value=item||null
  if(item){Object.assign(eventForm,{type:item.type||'面试',title:item.title||'',timeMode:item.endsAt||item.end?'range':'point',startsAt:toInputTime(item.startsAt||item.start||item.date),endsAt:toInputTime(item.endsAt||item.end),location:item.location||'',notes:item.notes||'',interviewQuestions:item.interviewQuestions||''})}
  else{const tomorrow=new Date();tomorrow.setDate(tomorrow.getDate()+1);tomorrow.setHours(9,0,0,0);Object.assign(eventForm,{type:'面试',title:'',timeMode:'point',startsAt:localParts(tomorrow),endsAt:'',location:'',notes:'',interviewQuestions:''})}
  eventEditor.value=true
  editorSnapshot=editorState()
}
async function saveEvent(){
  if(!selected.value)return
  busy.value=true;error.value='';message.value=''
  try{
    const current=editingEvent.value
    const changedReview=Boolean(current?.completed&&eventForm.interviewQuestions.trim()&&String(current.interviewQuestions||'').trim()!==eventForm.interviewQuestions.trim())
    if(eventForm.timeMode==='range'&&!eventForm.endsAt){error.value='时间段日程必须填写结束时间';return}
    if(eventForm.timeMode==='range'&&new Date(eventForm.endsAt).getTime()<=new Date(eventForm.startsAt).getTime()){error.value='结束时间必须晚于开始时间';return}
    await api(current?`/api/poc/event-sandbox/events/${encodeURIComponent(current.id)}`:'/api/poc/event-sandbox/events',{method:current?'PUT':'POST',body:JSON.stringify({applicationId:selected.value.id,type:eventForm.type,title:eventForm.title,startsAt:eventForm.startsAt.replace('T',' '),endsAt:eventForm.timeMode==='range'?eventForm.endsAt.replace('T',' '):'',location:eventForm.location,notes:eventForm.notes,...(current?.completed&&!current.missed&&!current.abandoned?{interviewQuestions:eventForm.interviewQuestions}:{}),expectedUpdatedAt:current?eventVersion(current):''})})
    eventEditor.value=false;editingEvent.value=null;await refreshSelected();message.value=current?'日程已更新':'关联日程已创建'
    if(changedReview)void summarizeInterviewReviews().catch(()=>{ /* The workbench offers a retry when AI is unavailable. */ })
  }catch(cause){error.value=cause instanceof Error?cause.message:'保存日程失败'}finally{busy.value=false}
}
async function resolveEvent(item:JobEvent,action:'complete'|'abandon'|'restore'){
  busy.value=true;error.value='';message.value=''
  try{await api(`/api/poc/event-sandbox/events/${encodeURIComponent(item.id)}/resolution`,{method:'POST',body:JSON.stringify({action,expectedUpdatedAt:eventVersion(item)})});await refreshSelected();message.value=action==='complete'?'日程已完成':action==='abandon'?'日程已放弃':'日程已恢复为待处理'}
  catch(cause){error.value=cause instanceof Error?cause.message:'更新日程状态失败'}finally{busy.value=false}
}
async function removeEvent(item:JobEvent){
  if(!await confirmDialog(`确认删除“${item.title||item.type||'日程'}”吗？`,{title:'删除日程',confirmText:'删除',tone:'danger'}))return
  busy.value=true;error.value='';message.value=''
  try{await api(`/api/poc/event-sandbox/events/${encodeURIComponent(item.id)}`,{method:'DELETE',body:JSON.stringify({expectedUpdatedAt:eventVersion(item)})});await refreshSelected();message.value='日程已删除'}
  catch(cause){error.value=cause instanceof Error?cause.message:'删除日程失败'}finally{busy.value=false}
}
</script>

<template>
<Teleport defer to="#application-toolbar-slot">
  <div class="application-toolbar-portal">

    <div v-if="store.user.value" class="toolbar">
      <div class="application-filter-stack">
        <div class="application-filter-fields">
          <AppIcon name="search" :size="15" class="search-icon" />
          <input v-model="query" type="search" aria-label="在当前筛选范围内搜索投递记录" placeholder="搜索公司、岗位、地点、渠道或备注">
        </div>
        <div class="application-stage-tabs" role="group" aria-label="投递阶段筛选">
          <button type="button" :aria-pressed="stageFilter==='全部'" :class="{active:stageFilter==='全部'}" @click="stageFilter='全部'">全部</button>
          <button v-for="category in applicationCategories" :key="category.label" type="button" :aria-pressed="stageFilter===category.label" :class="{active:stageFilter===category.label}" @click="stageFilter=category.label"><i class="stage-dot" :class="category.tone" aria-hidden="true"></i>{{category.label}}</button>
        </div>
      </div>
      <aside class="application-heatmap" aria-label="月度投递数量热力图">
        <div class="heatmap-calendar"><span class="heatmap-caption">每日投递</span><div class="heatmap-grid"><i v-for="cell in applicationHeatCells" :key="cell.key" :class="[`level-${cell.level}`,{ outside:!cell.inMonth }]" :title="cell.inMonth ? `${cell.key}：${cell.count} 条投递` : ''"></i></div></div>
        <div class="heatmap-controls">
          <strong aria-live="polite">{{ applicationHeatTitle }}</strong>
          <div>
            <button type="button" :disabled="!canHeatPrevious" aria-label="上一个月" @click="moveApplicationHeatMonth(-1)"><AppIcon name="chevron-left" :size="15" /></button>
            <button type="button" :disabled="!canHeatNext" aria-label="下一个月" @click="moveApplicationHeatMonth(1)"><AppIcon name="chevron-right" :size="15" /></button>
          </div>
        </div>
      </aside>
    </div>

  </div>
</Teleport>
<section class="card workspace">
  <WorkspaceSkeleton v-if="!store.initialized.value && store.loading.value" label="正在加载投递记录" :count="4" />
  <div v-else-if="store.user.value&&filtered.length" ref="applicationGrid" class="grid" :style="{ '--flow-slots': flowSlots }">
    <article v-for="row in visibleRows" :key="row.item.id" v-memo="[row, highlightedApplicationId === row.item.id]" :data-application-id="row.item.id" tabindex="0" role="button" class="application" :class="[`tone-${row.tone}`, { 'application-arrival': highlightedApplicationId === row.item.id }]" @click="selected=row.item" @keydown.enter.self="selected=row.item" @keydown.space.self.prevent="selected=row.item">
      <div class="application-overview">
        <div class="application-title">
          <strong>{{text(row.item.company,'未填写公司')}}</strong>
          <span class="position">{{text(row.item.position,'未填写岗位')}}</span>
          <small v-if="String(row.item.city||'').trim()">{{row.item.city}}</small>
          <small v-if="String(row.item.channel||'').trim()">{{row.item.channel}}</small>
        </div>
        <em v-if="row.health" :class="`health-${row.health?.tone}`">{{row.health?.label}} · {{row.health?.days}}天</em>
        <span v-if="String(row.item.notes||'').trim()" class="application-note" :title="text(row.item.notes)">{{text(row.item.notes)}}</span>
      </div>
      <div class="flow" aria-label="投递流程" @click.stop="selected=row.item">
        <span v-for="(node,index) in row.nodes" :key="`${node.label}-${index}`" class="flow-node" :class="[node.kind,`flow-${node.style}`]">
          <i><AppIcon :name="node.icon" :size="14" /></i>
          <b :title="node.label">{{node.label}}</b>
          <small :title="node.at">{{node.at}}</small>
        </span>
      </div>
    </article>
    <button v-if="visibleCount < filtered.length" type="button" class="secondary load-more-applications" @click="visibleCount += applicationBatchSize">显示更多投递（{{ visibleRows.length }} / {{ filtered.length }}）</button>
  </div>
  <p v-else-if="store.user.value" class="empty">没有符合条件的投递记录。</p><p v-else>登录后查看和管理投递。</p>
</section>
<div v-if="(message||error) && !editing && !eventEditor" class="feedback" :class="{danger:error}">{{error||message}} <button v-if="undo" type="button" class="secondary" @click="undoDelete">撤销删除</button></div>

<Teleport to="body">
<div v-if="selected&&!editing&&!eventEditor" class="backdrop" @click.self="selected=null">
  <section class="modal detail-modal" role="dialog" aria-modal="true" aria-labelledby="application-detail-title">
    <div class="detail-fixed-header">
    <button class="close icon-button" aria-label="关闭投递详情" title="关闭" @click="selected=null"><AppIcon name="close" :size="17" /></button>
    <div class="detail-company-row">
      <div class="company-identity">
        <div class="company-name-line">
          <a :href="officialUrl(selected)" target="_blank" rel="noreferrer" title="打开招聘官网">
            <strong id="application-detail-title">{{text(selected.company)}}</strong>
            <AppIcon name="external-link" :size="15" />
          </a>
          <button v-if="!store.readOnly.value" type="button" class="secondary icon-button compact-icon official-link-edit" :disabled="busy" aria-label="编辑公司官网链接" title="编辑官网链接" @click="openOfficialLinkEditor"><AppIcon name="edit" :size="13" /></button>
        </div>
        <p class="detail-position-line">{{text(selected.position)}}{{ String(selected.city||'').trim() ? ` · ${selected.city}` : '' }}</p>
      </div>
      <div class="badges"><b>{{selected.stage}}</b><i>{{selected.status}}</i></div>
    </div>
    <div v-if="!store.readOnly.value" class="actions detail-actions">
      <button class="secondary detail-btn" :disabled="busy" @click="openEdit(selected)"><AppIcon name="edit" :size="15" /><span>编辑</span></button>
      <button class="primary-action detail-btn" :disabled="busy" @click="openEvent()"><AppIcon name="plus" :size="15" /><span>新增日程</span></button>
      <button v-if="selected.stage === 'Offer' || selected.status === '已通过'" type="button" class="secondary detail-btn" @click="openOfferWorkbench"><AppIcon name="award" :size="15" /><span>Offer 对比</span></button>
      <button v-else class="offer detail-btn" :disabled="busy" @click="quickUpdate('Offer','已通过')">Offer</button>
      <button class="abandon detail-btn" :disabled="busy" @click="quickUpdate('已结束','已放弃')">放弃</button>
      <button class="reject detail-btn" :disabled="busy" @click="quickUpdate('已结束','未通过')">未通过</button>
      <button class="danger-outline push-right icon-button" :disabled="busy" aria-label="删除投递" title="删除投递" @click="removeApplication"><AppIcon name="trash" :size="16" /></button>
    </div>
    </div>
    <div class="detail-scroll">
    <h3 class="section-heading">基本信息</h3>
    <div class="basic-info"><div><strong>投递日期</strong><span>{{text(selected.appliedDate)}}</span><strong>投递渠道</strong><span>{{text(selected.channel)}}</span></div><p v-if="String(selected.notes||'').trim()"><b>备注</b>{{selected.notes}}</p></div>
    <h3 class="section-heading">安排记录</h3>
    <div v-if="selectedEvents.length" class="event-records">
      <article v-for="item in selectedEvents" :key="item.id" class="event-record">
        <div class="event-rail"><i></i></div>
        <div class="event-date"><strong>{{eventDateLabel(item)}}</strong><span>{{eventTimeLabel(item)}}</span></div>
        <div class="event-body"><strong>{{text(selected.company)}} · {{text(item.title||item.type)}}</strong><div class="event-meta"><span>{{text(selected.position)}}</span><a v-if="eventLink(item.location)" :href="eventLink(item.location)" target="_blank" rel="noreferrer">打开链接 <AppIcon name="external-link" :size="12" /></a><span v-else-if="item.location">{{item.location}}</span><b>{{text(item.type,'日程')}}</b><i>{{eventState(item)}}</i></div><p v-if="String(item.notes||'').trim()">备注：{{item.notes}}</p><details v-if="String(item.interviewQuestions||'').trim()" class="event-review"><summary>面试回顾</summary><p>{{item.interviewQuestions}}</p></details></div>
        <div v-if="!store.readOnly.value" class="event-row-actions">
          <button class="secondary icon-button compact-icon" :disabled="busy" aria-label="编辑日程" title="编辑" @click="openEvent(item)"><AppIcon name="edit" :size="15" /></button>
          <button v-if="item.completed" class="secondary icon-button compact-icon" :disabled="busy" aria-label="恢复日程" title="恢复" @click="resolveEvent(item,'restore')"><AppIcon name="undo" :size="15" /></button>
          <template v-else>
            <button class="success-button icon-button compact-icon" :disabled="busy" aria-label="完成日程" title="完成" @click="resolveEvent(item,'complete')"><AppIcon name="check" :size="15" /></button>
            <button class="warning-button icon-button compact-icon" :disabled="busy" aria-label="放弃日程" title="放弃" @click="resolveEvent(item,'abandon')"><AppIcon name="ban" :size="15" /></button>
          </template>
          <button class="event-delete icon-button compact-icon" :disabled="busy" aria-label="删除日程" title="删除" @click="removeEvent(item)"><AppIcon name="trash" :size="15" /></button>
        </div>
      </article>
    </div><p v-else class="empty">暂无安排。</p>
    <h3 class="section-heading">状态历史</h3>
    <div v-if="selectedTimeline.length" class="history-list"><article v-for="(item,index) in selectedTimeline" :key="String(item.id||index)"><i></i><div><strong>{{text(item.title,'状态更新')}}</strong><span>{{text(item.at,'')}}</span></div></article></div><p v-else class="empty">暂无历史。</p>
    </div>
  </section>
</div>
</Teleport>
<Teleport to="body">
<div v-if="officialLinkEditing&&selected" class="backdrop official-link-backdrop" @click.self="closeOfficialLinkEditor"><form class="modal official-link-modal" role="dialog" aria-modal="true" aria-labelledby="official-link-editor-title" @submit.prevent="saveSelectedOfficialLink"><button type="button" class="close icon-button" aria-label="关闭官网链接编辑窗口" title="关闭" @click="closeOfficialLinkEditor"><AppIcon name="close" :size="17" /></button><h2 id="official-link-editor-title">编辑官网链接</h2><p>{{text(selected.company)}} 的招聘官网地址</p><label><span>官网链接 *</span><input v-model="officialLinkDraft" type="url" required autofocus placeholder="https://careers.example.com" autocomplete="url"></label><p v-if="error" class="field-error" role="alert">{{error}}</p><div class="actions"><button class="primary-action" :disabled="busy">{{busy?'正在保存…':'保存链接'}}</button><button type="button" class="secondary" :disabled="busy" @click="closeOfficialLinkEditor">取消</button></div></form></div>
</Teleport>
<Teleport to="body">
<EditorDialog v-if="editing" backdrop-class="backdrop" labelled-by="application-editor-title" @dismiss="closeEditors"><form class="modal form" @submit.prevent="saveApplication"><button type="button" class="close icon-button" aria-label="关闭投递编辑窗口" title="关闭" @click="closeEditors"><AppIcon name="close" :size="17" /></button><h2 id="application-editor-title">{{selected?'编辑投递':'新建投递'}}</h2>
<label><span>公司 *</span><input v-model="form.company" autofocus required maxlength="120" @input="officialChoice=officialMatches.find(item=>item.exact)?.url||'__manual__'"></label><label><span>岗位 *</span><input v-model="form.position" required maxlength="160"></label><label v-if="!selected" class="wide official-link-field"><span>公司官网链接 <small>{{officialMatchStatus}}</small></span><BaseSelect v-model="officialChoice" :options="[{value:'__manual__',label:officialMatches.length?'手动填写其他链接':'手动填写官网链接'},...officialMatches.map(item=>({value:item.url,label:`${item.exact?'〔已匹配〕':'〔相近公司〕'} ${item.company} · ${item.url}`}))]" @update:model-value="applyOfficialCompany" /><input v-if="officialChoice==='__manual__'" v-model="officialManual" type="url" placeholder="https://careers.example.com" autocomplete="url"><small>链接按公司保存，同一公司的其他投递会自动复用。</small></label><label><span>地点</span><input v-model="form.city"></label><label><span>渠道</span><BaseSelect v-model="form.channel" :options="channels" /></label><label><span>投递日期</span><input v-model="form.appliedDate" type="date"></label><label><span>当前阶段</span><input :value="form.status==='已通过'?'Offer':['未通过','已放弃','已结束'].includes(form.status)?'已结束':selected?.stage||'已投递'" readonly /></label><label><span>状态</span><BaseSelect v-model="form.status" :options="statuses" /></label><label class="wide"><span>备注</span><textarea v-model="form.notes" maxlength="4000" rows="3"></textarea></label><div v-if="aiChanges.length||aiWarnings.length" class="ai-review wide"><p v-for="item in aiChanges" :key="item">{{item}}</p><p v-for="item in aiWarnings" :key="item" class="warn">请核对：{{item}}</p></div><p v-if="error" class="field-error wide" role="alert">{{ error }}</p><div class="actions wide"><button type="button" class="secondary detail-btn" :disabled="busy" @click="normalizeApplication"><AppIcon name="sparkles" :size="15" /><span>AI 规范</span></button><button class="primary-action" :disabled="busy">保存</button><button type="button" class="secondary" @click="closeEditors">取消</button></div></form></EditorDialog>
</Teleport>

<Teleport to="body">
<EditorDialog v-if="eventEditor&&selected" backdrop-class="backdrop" labelled-by="schedule-editor-title" @dismiss="closeEditors"><form class="modal form" @submit.prevent="saveEvent"><button type="button" class="close icon-button" aria-label="关闭日程编辑窗口" title="关闭" @click="closeEditors"><AppIcon name="close" :size="17" /></button><h2 id="schedule-editor-title">{{editingEvent?'编辑日程':'新增日程'}}</h2>
<ScheduleTimeModeNotice class="wide" :mode="eventForm.timeMode" selectable @select="eventForm.timeMode=$event" /><label><span>类型</span><BaseSelect v-model="eventForm.type" :options="eventTypes" /></label><label><span>日程名称 *</span><input v-model="eventForm.title" autofocus required placeholder="如：一面"></label><div class="schedule-time-fields wide" :class="{'is-point':eventForm.timeMode==='point'}"><label><span>{{eventForm.timeMode==='range'?'开始时间 *':'时间 *'}}</span><DateTime24Input v-model="eventForm.startsAt" required :aria-label="eventForm.timeMode==='range'?'开始时间':'时间'" /></label><label v-if="eventForm.timeMode==='range'"><span>结束时间 *</span><DateTime24Input v-model="eventForm.endsAt" :min="eventForm.startsAt" required aria-label="结束时间" /></label></div><label class="wide"><span>地点 / 链接</span><input v-model="eventForm.location"></label><label class="wide"><span>备注</span><textarea v-model="eventForm.notes" maxlength="4000" rows="3"></textarea></label><label v-if="editingEvent?.completed&&!editingEvent.missed&&!editingEvent.abandoned" class="wide"><span>面试回顾 · 面试官问题清单</span><textarea v-model="eventForm.interviewQuestions" maxlength="8000" rows="6" placeholder="每行记录一个面试官提出的问题"></textarea><small>与日程备注独立保存，可在面试后随时补充。</small></label><p v-if="error" class="field-error wide" role="alert">{{ error }}</p><div class="actions wide"><button class="primary-action" :disabled="busy">{{editingEvent?'保存日程':'创建日程'}}</button><button type="button" class="secondary" @click="closeEditors">取消</button></div></form></EditorDialog>
</Teleport>
</template>
<style scoped>
.backdrop { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; padding: 20px; }
.modal { position: relative; width: min(720px, 100%); max-height: 90vh; overflow: auto; padding: 24px; }
.close { position: absolute; top: 14px; right: 14px; }
.detail-modal { display: flex; flex-direction: column; width: min(960px, calc(100vw - 40px)); max-height: 90vh; overflow: hidden; padding: 24px 28px; }
.detail-fixed-header { flex: none; padding-bottom: 14px; border-bottom: 1px solid var(--color-border); }
.detail-company-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding-right: 44px; }
.company-identity { min-width: 0; }
.company-name-line { display: flex; align-items: center; gap: 8px; }
.company-name-line > a { display: inline-flex; align-items: center; gap: 6px; color: var(--color-foreground); text-decoration: none; }
.company-name-line > a:hover { color: var(--color-primary); }
.company-name-line strong { font-size: 20px; font-weight: 650; }
.detail-position-line { margin: 4px 0 0; color: var(--color-muted-foreground); font-size: 14px; }
.badges { display: flex; gap: 6px; flex: none; }
.badges b, .badges i { padding: 4px 9px; border-radius: 999px; font-size: 12px; font-style: normal; font-weight: 600; }
.badges b { color: var(--color-primary); background: var(--surface-selected); }
.badges i { color: var(--color-muted-foreground); background: var(--color-muted); }
.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.detail-actions { margin-top: 16px; }
.detail-btn { display: inline-flex; align-items: center; gap: 6px; height: 34px; min-height: 34px; padding: 0 12px; font-size: 13px; }
.detail-actions .push-right { margin-left: auto; }
.detail-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-right: 4px; }
.section-heading { margin: 20px 0 10px; font-size: 14px; font-weight: 650; color: var(--color-foreground); }
.basic-info { padding: 14px 16px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-muted); }
.basic-info > div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 13.5px; }
.basic-info strong { color: var(--color-muted-foreground); font-size: 12.5px; font-weight: 600; }
.basic-info span { color: var(--color-foreground); margin-right: 12px; }
.basic-info p { margin: 12px 0 0; padding-top: 10px; border-top: 1px solid var(--color-border); color: var(--color-foreground); font-size: 13.5px; white-space: pre-wrap; overflow-wrap: anywhere; }
.basic-info p b { display: block; margin-bottom: 4px; color: var(--color-muted-foreground); font-size: 12px; }
.event-records { display: grid; gap: 10px; }
.event-record { position: relative; display: grid; grid-template-columns: 20px 96px minmax(0, 1fr) auto; align-items: center; padding: 12px 14px 12px 6px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-card); }
.event-rail { position: relative; align-self: stretch; }
.event-rail::before { content: ''; position: absolute; left: 7px; top: -18px; bottom: -18px; width: 1px; background: var(--color-border); }
.event-record:first-child .event-rail::before { top: 50%; }
.event-record:last-child .event-rail::before { bottom: 50%; }
.event-rail i { position: absolute; z-index: 1; left: 2px; top: 50%; width: 10px; height: 10px; transform: translateY(-50%); border: 2px solid var(--color-card); border-radius: 50%; background: var(--color-primary); }
.event-date { display: grid; gap: 2px; padding-right: 12px; border-right: 1px solid var(--color-border); }
.event-date strong { color: var(--color-foreground); font-size: 14px; font-weight: 650; }
.event-date span { color: var(--color-muted-foreground); font-size: 12px; }
.event-body { display: grid; min-width: 0; gap: 5px; padding: 0 14px; }
.event-body > strong { font-size: 14px; color: var(--color-foreground); }
.event-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--color-muted-foreground); font-size: 12px; }
.event-meta a { display: inline-flex; align-items: center; gap: 3px; }
.event-meta b { padding: 2px 7px; border-radius: 4px; color: var(--color-foreground); background: var(--color-muted); font-weight: 550; }
.event-meta i { font-style: normal; color: var(--color-muted-foreground); }
.event-body p { margin: 0; padding: 6px 10px; border-radius: 6px; color: var(--color-muted-foreground); background: var(--color-muted); font-size: 12.5px; }
.event-review { margin-top: 6px; border-top: 1px solid var(--color-border); }
.event-review summary { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; color: var(--color-primary); font-size: 12.5px; font-weight: 600; cursor: pointer; }
.event-review p { margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.event-row-actions { display: flex; align-items: center; gap: 6px; }
.history-list { display: grid; margin-left: 8px; }
.history-list article { position: relative; display: flex; gap: 14px; padding: 4px 0 14px 18px; border-left: 1.5px solid var(--color-border); }
.history-list article:last-child { padding-bottom: 4px; }
.history-list article > i { position: absolute; left: -6px; top: 7px; width: 10px; height: 10px; border: 2px solid var(--color-card); border-radius: 50%; background: var(--color-success); }
.history-list article > div { display: grid; gap: 2px; }
.history-list article strong { font-size: 13.5px; color: var(--color-foreground); }
.history-list article span { color: var(--color-muted-foreground); font-size: 12px; }
.official-link-backdrop { z-index: 60; }
.official-link-modal { display: grid; width: min(500px, 100%); gap: 14px; }
.official-link-modal h2, .official-link-modal p { margin: 0; }
.official-link-modal label { display: grid; gap: 6px; font-size: 13px; font-weight: 600; color: var(--color-foreground); }
.official-link-modal input { width: 100%; }
.form { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.form h2 { grid-column: 1 / -1; margin: 0 0 4px; }
.form .wide { grid-column: 1 / -1; }
.form label { display: grid; gap: 6px; color: var(--color-foreground); font-size: 13px; font-weight: 550; }
.form label > small { color: var(--color-muted-foreground); font-size: 12px; font-weight: 400; }
.official-link-field { padding: 12px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-muted); }
.official-link-field > span { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.official-link-field > span small { color: var(--color-muted-foreground); font-size: 11.5px; font-weight: 450; }
.ai-review { padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--color-primary) 26%, var(--color-border)); border-radius: var(--radius-md); background: var(--surface-selected); }
.ai-review p { margin: 3px 0; color: var(--color-foreground); font-size: 12.5px; }
.ai-review .warn { color: var(--color-warning); }
.field-error { margin: 0; padding: 9px 12px; border: 1px solid color-mix(in srgb, var(--color-destructive) 35%, var(--color-border)); border-radius: var(--radius-md); color: var(--color-destructive); background: color-mix(in srgb, var(--color-destructive) 8%, var(--color-card)); font-size: 12.5px; font-weight: 600; }
.schedule-time-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.schedule-time-fields.is-point { grid-template-columns: 1fr; }
.empty { color: var(--color-muted-foreground); font-size: 13px; }
@media (max-width: 720px) {
  .form, .schedule-time-fields { grid-template-columns: 1fr; }
  .detail-modal { width: 100%; padding: 18px 16px; }
  .detail-actions .push-right { margin-left: 0; }
  .event-record { grid-template-columns: 16px 76px minmax(0, 1fr); gap: 4px; }
  .event-row-actions { grid-column: 2 / -1; justify-content: flex-end; margin-top: 8px; }
}
</style>

<style src="./ProductApplications.presentation.css"></style>