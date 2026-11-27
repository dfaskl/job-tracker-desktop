<script setup lang="ts">
import { computed, ref } from 'vue'
import { isFormalInterview } from './eventClassification'
import { useJobTrackerStore } from './jobTrackerStore'
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'

const store = useJobTrackerStore()
const interviewBatchSize = 40
const visibleInterviewCount = ref(interviewBatchSize)
const stages = ['已投递', '测评', '笔试', '面试', 'Offer', '已结束']
const total = computed(() => store.applications.value.length)
const count = (predicate: (item: Record<string, unknown>) => boolean) => store.applications.value.filter(predicate).length
const interviews = computed(() => count(item => hasInterviewProgress(item)))
const offers = computed(() => count(item => item.stage === 'Offer' || item.status === '已通过'))
const percentage = (value: number) => (total.value ? value / total.value * 100 : 0).toFixed(1)
const interviewRate = computed(() => percentage(interviews.value))
const offerRate = computed(() => percentage(offers.value))
const byStage = computed(() => stages.map(name => ({ name, count: count(item => item.stage === name) })))
const byChannel = computed(() => grouped('channel'))
const stageColors = ['var(--stage-applied)', 'var(--stage-assessment)', 'var(--stage-test)', 'var(--stage-interview)', 'var(--stage-offer)', 'var(--stage-stopped)']
const channelColors = ['#39966f', '#6575d1', '#d49537', '#4795ad', '#9870ba', '#c66f73', '#7b9852', '#7b8599']
const donutCircumference = 2 * Math.PI * 38
type DistributionItem = { name: string; count: number }
function distribution(items: DistributionItem[], colors: string[]) {
  const total = items.reduce((sum, item) => sum + item.count, 0)
  let position = 0
  const slices = items.map((item, index) => {
    const start = position
    position += total ? item.count / total * 100 : 0
    const color = colors[index] || `hsl(${Math.round((index * 137.508) % 360)} 55% 50%)`
    const angle = (start + (position - start) / 2) * 3.6 - 90
    const radians = angle * Math.PI / 180
    return { ...item, color, showOnRing: item.count > 0 && position - start >= 13,
      x: `${50 + Math.cos(radians) * 40}%`, y: `${50 + Math.sin(radians) * 40}%`,
      startAngle: start * 3.6 - 90, arcLength: item.count / (total || 1) * donutCircumference }
  })
  return { total, slices }
}
const stageDistribution = computed(() => distribution(byStage.value, stageColors))
const channelDistribution = computed(() => distribution(byChannel.value, channelColors))
const trend = computed(() => {
  const months: { key: string; label: string; count: number }[] = []
  for (let offset = 11; offset >= 0; offset--) {
    const date = new Date(); date.setDate(1); date.setMonth(date.getMonth() - offset)
    const key = `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
    months.push({ key, label: `${date.getMonth() + 1}月`, count: count(item => String(item.appliedDate || '').startsWith(key)) })
  }
  return months
})
const maxTrend = computed(() => Math.max(1, ...trend.value.map(item => item.count)))
const eventsByApplication = computed(() => {
  const grouped = new Map<string, typeof store.events.value>()
  for (const event of store.events.value) {
    if (!event.applicationId) continue
    const events = grouped.get(event.applicationId) || []
    events.push(event)
    grouped.set(event.applicationId, events)
  }
  return grouped
})
const interviewRecords = computed(() => store.applications.value
  .filter(item => hasInterviewProgress(item))
  .map(item => {
    const related = (eventsByApplication.value.get(item.id) || [])
      .filter(event => !event.abandoned && isFormalInterview(event))
      .sort((a,b) => interviewTime(b).localeCompare(interviewTime(a)))
    const ended = item.stage === '已结束' || ['未通过','已放弃','已结束'].includes(String(item.status || ''))
    const offer = item.stage === 'Offer' || item.status === '已通过'
    return { item, related, ended, offer, latest:related[0] ? interviewTime(related[0]) : '' }
  })
  .sort((a,b) => Number(a.ended) - Number(b.ended) || b.latest.localeCompare(a.latest) || String(a.item.company || '').localeCompare(String(b.item.company || ''),'zh-CN')))
const visibleInterviewRecords = computed(() => interviewRecords.value.slice(0, visibleInterviewCount.value)
  .map(record => ({ ...record, flow: compactFlow(record.item) })))

function pad(value: number) { return String(value).padStart(2, '0') }
function interviewTime(event: Record<string, unknown>) { return String(event.completedAt || event.startsAt || event.start || event.date || '') }
function timeOf(value: unknown) {
  const time = new Date(String(value || '').replace(' ', 'T')).getTime()
  return Number.isFinite(time) ? time : 0
}
function eventDeadline(item: Record<string, unknown>) { return String(item.endsAt || item.end || item.startsAt || item.start || item.date || '') }
function eventOccurrenceTime(item: Record<string, unknown>) { return String(item.startsAt || item.start || item.date || item.at || '') }
function compactDate(value: unknown) {
  const source = String(value || '')
  const match = source.match(/\d{4}-(\d{2})-(\d{2})/)
  return match ? `${Number(match[1])}/${Number(match[2])}` : source || '未记录'
}
function compactFlowVisual(label: unknown, type: unknown = '') {
  const value = `${type || ''} ${label || ''}`
  if (/未通过|错过|放弃|已结束/.test(value)) return { style: 'failed', icon: '×' }
  if (/Offer|录用|已通过/.test(value)) return { style: 'offer', icon: '★' }
  if (value.includes('测评')) return { style: 'assessment', icon: '◇' }
  if (value.includes('笔试')) return { style: 'test', icon: '✎' }
  if (/面试|[一二三四五六七八九]面|HR/.test(value)) return { style: 'interview', icon: '◎' }
  if (value.includes('电话')) return { style: 'phone', icon: '☎' }
  if (value.includes('等待')) return { style: 'waiting', icon: '◷' }
  if (value.includes('投递')) return { style: 'applied', icon: '↗' }
  return { style: 'other', icon: '＋' }
}
function compactEventDate(event: Record<string, unknown>) {
  const start = compactDate(eventOccurrenceTime(event))
  const end = String(event.endsAt || event.end || '')
  return end ? `${start}–${compactDate(end)}` : start
}
function compactFlow(item: Record<string, unknown>) {
  const events = (eventsByApplication.value.get(String(item.id)) || [])
    .slice()
    .sort((a, b) => eventDeadline(a).localeCompare(eventDeadline(b)))
  const applied = compactFlowVisual('已投递')
  const nodes = [{ label: '已投递', at: compactDate(item.appliedDate), kind: events.length || item.stage !== '已投递' ? 'done' : 'current', ...applied }]
  events.forEach(event => {
    const deadline = timeOf(eventDeadline(event))
    const kind = event.missed ? 'failed' : event.completed ? 'done' : deadline > Date.now() ? 'upcoming' : 'current'
    const label = String(event.title || event.type || '日程')
    nodes.push({ label, at: compactEventDate(event), kind, ...compactFlowVisual(label, event.type) })
  })
  const last = nodes[nodes.length - 1]
  const latest = events[events.length - 1]
  const latestPending = latest && !latest.completed && !latest.missed
  const terminal = ['未通过', '已放弃', '已结束'].includes(String(item.status || ''))
  const offer = item.stage === 'Offer' || item.status === '已通过'
  const enteredInterview = hasInterviewProgress(item)
  let statusLabel = offer ? 'Offer' : terminal ? String(item.status) : String(item.status || '')
  if (statusLabel === '等待结果' && !enteredInterview) statusLabel = ''
  if (statusLabel && statusLabel !== last.label && !(statusLabel === '等待结果' && latestPending)) {
    nodes.push({ label: statusLabel, at: '当前', kind: offer ? 'success' : terminal ? 'failed' : 'current', ...compactFlowVisual(statusLabel) })
  } else if (!events.length && item.stage !== '已投递') {
    nodes.push({ label: String(item.stage), at: '当前', kind: 'current', ...compactFlowVisual(item.stage, item.stage) })
  }
  return nodes
}
function hasInterviewProgress(item: Record<string, unknown>) {
  if (['面试', 'Offer'].includes(String(item.stage || '')) || item.status === '已通过') return true
  return eventsByApplication.value.get(String(item.id))?.some(event => !event.abandoned && isFormalInterview(event)) ?? false
}
function grouped(field: string) {
  const counts = new Map<string, number>()
  store.applications.value.forEach(item => { const name = String(item[field] || '未填写'); counts.set(name, (counts.get(name) || 0) + 1) })
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
}

</script>

<template>
  <WorkspaceSkeleton v-if="!store.initialized.value && store.loading.value" label="正在汇总完整业务数据" layout="metrics" :count="3" />
  <section v-else-if="!store.user.value" class="card"><h2>请先登录</h2><p>登录后查看投递分析。</p></section>
  <div v-else class="analytics-layout">
    <div class="analytics-main">
      <div class="metrics">
      <article class="workspace-light-surface analytics-tile"><span>投递总数</span><strong>{{ total }}</strong></article>
      <article class="workspace-light-surface analytics-tile"><span>有过面试</span><strong>{{ interviews }}</strong><small>占投递总数 {{ interviewRate }}%</small></article>
      <article class="workspace-light-surface analytics-tile"><span>通过 / Offer 数</span><strong>{{ offers }}</strong><small>占投递总数 {{ offerRate }}%</small></article>
    </div>
      <section class="card trend-panel workspace-light-surface analytics-tile" aria-labelledby="application-trend-title"><div class="section-head"><h2 id="application-trend-title">近 12 个月投递趋势</h2></div><div class="trend"><div v-for="item in trend" :key="item.key"><span role="img" :aria-label="`${item.label}投递 ${item.count} 次`"><span class="trend-bar" :style="{height:`${item.count ? Math.max(3,item.count/maxTrend*100) : 0}%`}"><i /><b>{{ item.count }}</b></span></span><small>{{ item.label }}</small></div></div></section>
    <div class="two-column">
      <section class="card distribution-card workspace-light-surface analytics-tile" aria-labelledby="stage-distribution-title">
        <h2 id="stage-distribution-title">阶段分布</h2>
        <div class="distribution-content">
          <div class="donut-chart" role="img" :aria-label="`阶段分布，共 ${stageDistribution.total} 条；${stageDistribution.slices.map(item => `${item.name} ${item.count} 条`).join('，')}`">
            <svg class="donut-ring" viewBox="0 0 100 100" aria-hidden="true">
              <circle class="donut-track" cx="50" cy="50" r="38" />
              <circle v-for="item in stageDistribution.slices.filter(slice => slice.count > 0)" :key="item.name" class="donut-slice" cx="50" cy="50" r="38" :stroke="item.color" :stroke-dasharray="`${item.arcLength} ${donutCircumference}`" :transform="`rotate(${item.startAngle} 50 50)`" />
            </svg>
            <span v-for="item in stageDistribution.slices.filter(slice => slice.showOnRing)" :key="item.name" class="donut-value" :style="{left:item.x,top:item.y}">{{ item.count }}</span>
            <span class="donut-center" aria-hidden="true"><strong>{{ stageDistribution.total }}</strong><small>条投递</small></span>
          </div>
          <ul class="distribution-legend" aria-label="各阶段数量">
            <li v-for="item in stageDistribution.slices" :key="item.name"><i :style="{background:item.color}" aria-hidden="true" /><span :class="{notranslate:item.name==='Offer'}" :translate="item.name==='Offer'?'no':undefined" :title="item.name">{{ item.name }}</span><strong>{{ item.count }}</strong><small>{{ stageDistribution.total ? Math.round(item.count / stageDistribution.total * 100) : 0 }}%</small></li>
          </ul>
        </div>
      </section>
      <section class="card distribution-card workspace-light-surface analytics-tile" aria-labelledby="channel-distribution-title">
        <h2 id="channel-distribution-title">渠道分布</h2>
        <div class="distribution-content">
          <div class="donut-chart" role="img" :aria-label="`渠道分布，共 ${channelDistribution.total} 条；${channelDistribution.slices.map(item => `${item.name} ${item.count} 条`).join('，') || '暂无数据'}`">
            <svg class="donut-ring" viewBox="0 0 100 100" aria-hidden="true">
              <circle class="donut-track" cx="50" cy="50" r="38" />
              <circle v-for="item in channelDistribution.slices.filter(slice => slice.count > 0)" :key="item.name" class="donut-slice" cx="50" cy="50" r="38" :stroke="item.color" :stroke-dasharray="`${item.arcLength} ${donutCircumference}`" :transform="`rotate(${item.startAngle} 50 50)`" />
            </svg>
            <span v-for="item in channelDistribution.slices.filter(slice => slice.showOnRing)" :key="item.name" class="donut-value" :style="{left:item.x,top:item.y}">{{ item.count }}</span>
            <span class="donut-center" aria-hidden="true"><strong>{{ channelDistribution.total }}</strong><small>条投递</small></span>
          </div>
          <ul v-if="channelDistribution.slices.length" class="distribution-legend" aria-label="各渠道数量">
            <li v-for="item in channelDistribution.slices" :key="item.name"><i :style="{background:item.color}" aria-hidden="true" /><span :title="item.name">{{ item.name }}</span><strong>{{ item.count }}</strong><small>{{ channelDistribution.total ? Math.round(item.count / channelDistribution.total * 100) : 0 }}%</small></li>
          </ul>
          <p v-else class="distribution-empty">暂无数据</p>
        </div>
      </section>
    </div>
    </div>
    <aside class="interview-panel card workspace-light-surface analytics-tile" aria-labelledby="interview-records-title">
      <header><div><h2 id="interview-records-title">面试记录</h2></div><b>{{interviewRecords.length}}</b></header>
      <div v-if="interviewRecords.length" class="interview-list" role="region" aria-label="面试记录列表" tabindex="0">
        <article v-for="record in visibleInterviewRecords" :key="record.item.id" :class="record.offer?'is-offer':record.ended?'is-ended':'is-active'">
          <div class="record-head"><strong>{{record.item.company||'未填写公司'}}</strong><span>{{record.offer?'Offer':record.ended?'已结束':'面试中'}}</span></div>
          <p>{{record.item.position||'未填写岗位'}}</p>
          <div class="compact-flow" :style="{'--flow-count':record.flow.length}" role="list" :aria-label="`${record.item.company||'该投递'}的投递流程`">
            <span v-for="(node,index) in record.flow" :key="`${node.label}-${index}`" class="compact-node" :class="[node.kind,`flow-${node.style}`]" role="listitem" :title="`${node.label} ${node.at}`"><i aria-hidden="true">{{node.icon}}</i><b>{{node.label}}</b><small>{{node.at}}</small></span>
          </div>
          <footer><span>{{record.related.length?`${record.related.length} 场正式面试`:'阶段记录显示已进入面试'}}</span></footer>
        </article>
        <button v-if="visibleInterviewCount < interviewRecords.length" type="button" class="secondary workspace-light-action" @click="visibleInterviewCount += interviewBatchSize">显示更多面试记录</button>
      </div>
      <p v-else class="interview-empty">暂无进入过正式面试环节的投递。</p>
    </aside>
  </div>
</template>

<style scoped>
.analytics-layout {
  display:grid; width:100%; grid-template-columns:repeat(4,minmax(0,1fr));
  gap:12px; align-items:start; padding:22px 0 28px;
}
.analytics-main, .interview-panel { grid-column:span 2; }
.analytics-main { display:grid; min-width:0; align-content:start; gap:12px; }
#app .product-shell .analytics-layout .analytics-tile {
  --surface-light: linear-gradient(transparent, transparent);
  position:relative;
  isolation:isolate;
  min-width:0;
  margin:0;
  padding:clamp(14px,1.5vw,24px);
  overflow:clip;
  border:1px solid var(--workspace-edge);
  border-radius:20px;
  background: var(--surface-light) padding-box, linear-gradient(var(--home-glass),var(--home-glass)) padding-box;
  box-shadow:none;
}
@media (hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference) {
  #app .product-shell .analytics-layout .analytics-tile[data-pointer-active] {
    --surface-light: radial-gradient(circle 300px at var(--light-x) var(--light-y), color-mix(in srgb,var(--workspace-tint) 22%,transparent),transparent);
    border-color:transparent;
    background: var(--surface-light) padding-box, linear-gradient(var(--home-glass),var(--home-glass)) padding-box,
      radial-gradient(circle 300px at var(--light-x) var(--light-y),var(--workspace-tint),var(--workspace-edge)) border-box;
  }
}
#app .product-shell .analytics-tile > :deep(.home-action-ripple) { z-index:2; color:var(--workspace-tint); }
.metrics { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }
.metrics article { display:grid; min-height:124px; align-content:start; gap:8px; }
.metrics span,.metrics small { color:var(--color-muted-foreground); }
.metrics span { font-size:13px; font-weight:700; }
.metrics strong { color:var(--color-foreground); font-family:var(--font-display); font-size:clamp(28px,3vw,44px); line-height:1; font-variant-numeric:tabular-nums; }
.metrics small { font-size:12px; }
.two-column { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
.distribution-card { container-type:inline-size; min-height:200px; }
.card h2 { margin:0 0 22px; font-size:19px; }
.distribution-card h2 { margin-bottom:18px; }
.distribution-content { display:grid; grid-template-columns:minmax(0,1.15fr) minmax(0,1fr); align-items:center; gap:14px; }
.donut-chart { position:relative; width:100%; max-width:170px; aspect-ratio:1; border-radius:50%; }
.donut-ring { display:block; width:100%; height:100%; overflow:visible; }
.donut-ring circle { fill:none; stroke-width:24; stroke-linecap:butt; }
.donut-track { stroke:var(--color-muted); opacity:.65; }
.donut-center { position:absolute; z-index:1; inset:26%; display:flex; align-items:center; justify-content:center; flex-direction:column; border-radius:50%; color:var(--color-foreground); background:var(--color-background); box-shadow:0 0 0 1px color-mix(in srgb,var(--color-border) 50%,transparent); }
.donut-center strong { font-size:25px; line-height:1.1; font-variant-numeric:tabular-nums; }
.donut-center small { margin-top:2px; color:var(--color-muted-foreground); font-size:10px; white-space:nowrap; }
.donut-value { position:absolute; z-index:1; transform:translate(-50%,-50%); color:#fff; font-size:11px; font-weight:800; font-variant-numeric:tabular-nums; line-height:1; text-shadow:0 1px 3px rgba(0,0,0,.48); pointer-events:none; }
.distribution-legend { display:grid; gap:9px; min-width:0; margin:0; padding:0; list-style:none; }
.distribution-legend li { display:grid; grid-template-columns:9px minmax(0,1fr) auto; align-items:center; gap:8px; min-width:0; color:var(--color-muted-foreground); font-size:12px; }
.distribution-legend i { width:9px; height:9px; border-radius:3px; }
.distribution-legend span { overflow-wrap:anywhere; }
.distribution-legend strong { color:var(--color-foreground); font-size:12px; font-variant-numeric:tabular-nums; }
.distribution-empty { margin:0; color:var(--color-muted-foreground); font-size:12px; }
@container (max-width: 215px) {
  .distribution-content { grid-template-columns:minmax(0,1fr); justify-items:center; }
  .distribution-legend { width:100%; }
}

.section-head { display:flex; align-items:center; justify-content:space-between; }
.section-head h2 { margin-bottom:4px; }
.section-head p { margin:0; font-size:12px; }
.trend { position:relative; display:grid; grid-template-columns:repeat(12,minmax(34px,1fr)); align-items:end; height:230px; gap:8px; margin-top:18px; padding-top:12px; background:repeating-linear-gradient(to bottom,transparent 0 43px,color-mix(in srgb,var(--color-border) 55%,transparent) 43px 44px); }
.trend>div { display:grid; grid-template-rows:190px auto; gap:8px; text-align:center; }
.trend>div>span { position:relative; display:flex; align-items:end; justify-content:center; height:100%; padding-top:20px; border-bottom:1px solid var(--color-border-strong); box-sizing:border-box; }
.trend .trend-bar { position:relative; display:flex; width:100%; min-height:4px; align-items:end; justify-content:center; }
.trend i { display:block; width:min(34px,72%); height:100%; border-radius:4px 4px 0 0; background:var(--color-primary); box-shadow:inset 0 1px 0 rgba(255,255,255,.35); }
.trend b { position:absolute; bottom:calc(100% + 4px); color:var(--color-muted-foreground); font:600 11px/1 "Fira Code",monospace; white-space:nowrap; }
.trend small { color:var(--color-muted-foreground); font-size:11px; }
.interview-panel {
  display:flex; flex-direction:column; min-width:0;
  max-height:max(240px, calc(100dvh - 50px));
}
.interview-panel .interview-list {
  min-height:0; overflow-y:auto; scrollbar-gutter:stable;
  padding-inline-end:8px;
}
.interview-list:focus-visible { outline:2px solid var(--color-primary); outline-offset:-2px; }
.interview-panel>header{display:flex;flex:none;align-items:flex-start;justify-content:space-between;gap:12px;padding-bottom:14px;border-bottom:1px solid var(--color-border)}.interview-panel>header>div{display:grid;min-width:0;gap:3px}.interview-panel>header span{color:var(--color-primary);font-size:11px;font-weight:800;letter-spacing:.08em}.interview-panel>header h2{margin:0;font-size:19px}.interview-panel>header p{margin:0;color:var(--color-muted-foreground);font-size:12px;line-height:1.5}.interview-panel>header>b{flex:none;padding:5px 8px;border-radius:999px;color:#315e64;background:#e6f3f1;font-size:11px}.interview-list{display:grid;gap:10px;margin-top:14px}.interview-list article{--record-bg:#fff;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:13px 14px;border:1px solid;border-left-width:5px;border-radius:11px}.interview-list article.is-active{--record-bg:#eaf7ef;border-color:#a9d7bd;border-left-color:#278759;background:var(--record-bg)}.interview-list article.is-ended{--record-bg:#fbeceb;border-color:#e2b8b4;border-left-color:#bd4942;background:var(--record-bg)}.record-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.record-head strong{min-width:0;overflow:hidden;color:var(--color-foreground);font-size:14px;text-overflow:ellipsis;white-space:nowrap}.record-head span{flex:none;padding:4px 7px;border-radius:999px;font-size:10px;font-weight:800;white-space:nowrap}.is-active .record-head span{color:#12623d;background:#d1eddc}.is-ended .record-head span{color:#98342f;background:#f4d3d0}.interview-list article>p{margin:0;color:#4e5d58;font-size:12px}.compact-flow{display:grid;grid-template-columns:repeat(var(--flow-count),minmax(56px,1fr));min-width:0;align-items:start;margin:2px 0;padding:4px 1px 3px;overflow-x:auto;scrollbar-width:thin}.compact-node{--node-color:#718078;--node-soft:#eef2ef;position:relative;display:grid;min-width:56px;justify-items:center;text-align:center}.compact-node:not(:first-child)::before{content:"";position:absolute;left:calc(-50% + 11px);top:11px;width:calc(100% - 22px);height:2px;background:color-mix(in srgb,var(--node-color) 24%,#dce3df)}.compact-node>i{position:relative;z-index:1;display:grid;width:23px;height:23px;place-items:center;border:2px solid color-mix(in srgb,var(--node-color) 72%,white);border-radius:8px;color:var(--node-color);background:var(--node-soft);font:800 12px "Segoe UI Symbol","Microsoft YaHei UI",sans-serif;box-shadow:0 0 0 3px var(--record-bg)}.compact-node>b{max-width:64px;margin-top:5px;overflow:hidden;color:var(--node-color);font-size:10px;text-overflow:ellipsis;white-space:nowrap}.compact-node>small{margin-top:1px;color:#718079;font-size:9px;white-space:nowrap}.compact-node.done>i::after{content:"✓";position:absolute;right:-5px;top:-6px;display:grid;width:12px;height:12px;place-items:center;border:2px solid var(--record-bg);border-radius:50%;color:#fff;background:var(--node-color);font-size:8px}.compact-node.current>i,.compact-node.upcoming>i{box-shadow:0 0 0 3px var(--record-bg),0 0 0 5px color-mix(in srgb,var(--node-color) 14%,transparent)}.compact-node.upcoming>i{border-style:dashed}.compact-node.failed>i,.compact-node.success>i{color:#fff;background:var(--node-color)}.flow-applied{--node-color:#4775be;--node-soft:#eaf1fc}.flow-assessment{--node-color:#7a57ad;--node-soft:#f1ebfa}.flow-test{--node-color:#b77718;--node-soft:#fff2d9}.flow-interview{--node-color:#24828b;--node-soft:#e3f5f5}.flow-phone{--node-color:#596bc2;--node-soft:#ebedfb}.flow-offer{--node-color:#258254;--node-soft:#e3f5e9}.flow-waiting{--node-color:#b06424;--node-soft:#fff0e1}.flow-failed{--node-color:#bc4c48;--node-soft:#fde9e8}.flow-other{--node-color:#69766f;--node-soft:#edf1ef}.interview-list footer{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#68766f;font-size:10px}.interview-list time{text-align:right}.interview-empty{margin:14px 0 0;padding:24px 12px;color:var(--color-muted-foreground);background:var(--color-muted);text-align:center}
.trend{height:158px;grid-template-columns:repeat(12,minmax(30px,1fr));gap:6px}.trend>div{grid-template-rows:120px auto}.trend>div>span{padding-top:12px}
.interview-list article.is-active{--record-bg:#edf4ff;border-color:#b7cbed;border-left-color:#3974c6;background:var(--record-bg)}.interview-list article.is-ended{--record-bg:#fbeceb;border-color:#e2b8b4;border-left-color:#bd4942;background:var(--record-bg)}.interview-list article.is-offer{--record-bg:#eaf7ef;border-color:#a9d7bd;border-left-color:#278759;background:var(--record-bg)}.is-active .record-head span{color:#245ca6;background:#dceaff}.is-ended .record-head span{color:#98342f;background:#f4d3d0}.is-offer .record-head span{color:#12623d;background:#d1eddc}
.trend-panel { min-height:200px; }
.trend-panel .section-head h2 { margin:0; }
.trend-panel .trend { height:158px; grid-template-columns:repeat(12,minmax(0,1fr)); gap:5px; margin-top:12px; }
.trend-panel .trend > div { grid-template-rows:120px auto; gap:6px; }
.trend-panel .trend > div > span { padding-top:12px; }
@media (min-width: 1101px) and (min-height: 320px) {
  #app .product-shell .analytics-layout .interview-panel { position:sticky; top:22px; }
}
@media (max-width: 1100px) {
  .analytics-layout { grid-template-columns:repeat(2,minmax(0,1fr)); }
}
@media (max-width: 820px) {
  .interview-panel { max-height:max(240px, calc(100dvh - 176px - env(safe-area-inset-bottom))); }
}
@media (max-width: 640px) {
  .analytics-layout { padding-top:14px; }
  .two-column { grid-template-columns:minmax(0,1fr); }
  #app .product-shell .analytics-layout .metrics article { padding:14px 9px; }
  .trend-panel .trend { gap:2px; }
  .interview-list footer { align-items:flex-start; flex-direction:column; }
}
@media (max-width: 380px) {
  .distribution-content { gap:10px; }
  .distribution-legend { gap:7px; }
}
</style>

<style src="./ProductAnalytics.presentation.css"></style>
