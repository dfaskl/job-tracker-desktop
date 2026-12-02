<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, ref, watch } from 'vue'
import { api } from './api'
import { notifyInterviewSummaryUpdated, summarizeInterviewReviewsStream } from './interviewSummary'
import { useJobTrackerStore, type JobApplication, type JobEvent } from './jobTrackerStore'
import { confirmDialog } from './modalDialogs'
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'

type Topic = {
  name: string
  count?: number
  frequency?: number
  kind: 'project' | 'knowledge' | 'general' | 'other'
  summary?: string
  questionAnswers: {
    question: string
    answer: string
    answerStatus?: string
    frequency?: number
    sourceQuestions?: { question: string; eventId?: string }[]
    rawQuestions?: string[]
  }[]
}
type Summary = { sourceKey: string; stale?: boolean; topics: Topic[] }
type Workbench = {
  sourceKey: string
  requiresFullRebuild?: boolean
  overallSummary?: Summary
  changedReviewIds?: string[]
  removedReviewIds?: string[]
  summaryJob?: { stage?: string; classificationBatches?: { status: string }[] }
}
type Review = { event: JobEvent; application: JobApplication; company: string; position: string; title: string; questions: string }

const emit = defineEmits<{ navigate: [page: 'profile']; 'focus-resume': [] }>()
const store = useJobTrackerStore()
const state = ref<Workbench | null>(null)
const loading = ref(false)
const summarizing = ref(false)
const streamingQuestions = ref<{ question: string; answer: string; frequency: number }[]>([])
const streamingStatus = ref('')
const error = ref('')
const message = ref('')
const selectedReviewId = ref('')
const reviewDialog = ref<HTMLDialogElement | null>(null)
const selectedTopicKey = ref('')
const activeTopicKind = ref<'project' | 'knowledge' | 'other'>('project')
const activePane = ref<'reviews' | 'workbench'>('workbench')
const reviewsCollapsed = ref(false)
const workbenchScroll = ref<HTMLElement | null>(null)

const applicationsById = computed(() => new Map(store.applications.value.map(item => [item.id, item])))
const reviews = computed<Review[]>(() =>
  store.events.value
    .flatMap(event => {
      const questions = String(event.interviewQuestions || '').trim()
      const application = applicationsById.value.get(String(event.applicationId || ''))
      if (!questions || !event.completed || event.missed || event.abandoned || !application) return []
      return [{
        event,
        application,
        company: String(application.company || '未填写公司'),
        position: String(application.position || '未填写岗位'),
        title: String(event.title || event.type || '面试'),
        questions,
      }]
    })
    .sort((a, b) => String(b.event.startsAt || b.event.date || '').localeCompare(String(a.event.startsAt || a.event.date || '')))
)

const reviewSignature = computed(() =>
  reviews.value.map(item => `${item.event.id}|${item.application.id}|${item.company}|${item.position}|${item.title}|${item.questions}`).sort().join('\n')
)
const summary = computed(() => state.value?.overallSummary)
const changedReviews = computed(() => {
  const ids = new Set(state.value?.changedReviewIds || [])
  return reviews.value.filter(review => ids.has(String(review.event.id)))
})
const hasIncompleteAnswers = computed(() =>
  (summary.value?.topics || []).some(topic => topic.questionAnswers.some(item => !item.answer))
)

function topicCount(topic: Topic) {
  return topic.count ?? topic.frequency ?? topic.questionAnswers?.length ?? 0
}
function normalizeKind(kind: Topic['kind']): 'project' | 'knowledge' | 'other' {
  if (kind === 'project') return 'project'
  if (kind === 'knowledge' || kind === 'general') return 'knowledge'
  return 'other'
}

const projectTopics = computed(() => (summary.value?.topics || []).filter(item => normalizeKind(item.kind) === 'project').sort((a, b) => topicCount(b) - topicCount(a)))
const knowledgeTopics = computed(() => (summary.value?.topics || []).filter(item => normalizeKind(item.kind) === 'knowledge').sort((a, b) => topicCount(b) - topicCount(a)))
const otherTopics = computed(() => (summary.value?.topics || []).filter(item => normalizeKind(item.kind) === 'other').sort((a, b) => topicCount(b) - topicCount(a)))

const topicGroups = computed<{ kind: 'project' | 'knowledge' | 'other'; label: string; shortLabel: string; topics: Topic[] }[]>(() => [
  { kind: 'project', label: '项目考点', shortLabel: '项目', topics: projectTopics.value },
  { kind: 'knowledge', label: '通用八股', shortLabel: '八股', topics: knowledgeTopics.value },
  { kind: 'other', label: '其他问题', shortLabel: '其他', topics: otherTopics.value },
])
const activeTopicGroup = computed(() => topicGroups.value.find(group => group.kind === activeTopicKind.value)!)
const activeTopics = computed(() => activeTopicGroup.value.topics)
const topicEntries = computed(() => activeTopics.value.map((topic, index) => ({
  key: `${activeTopicKind.value}:${index}:${topic.name}`,
  group: activeTopicGroup.value.label,
  topic,
  count: topicCount(topic),
})))
const selectedTopic = computed(() => topicEntries.value.find(item => item.key === selectedTopicKey.value) || null)
const selectedReview = computed(() => reviews.value.find(item => item.event.id === selectedReviewId.value) || null)

const streamingBatch = computed(() => {
  const match = streamingStatus.value.match(/(?:第\s*)?(\d+)\s*[\/／]\s*(\d+)\s*批/)
  if (!match) return null
  const current = Number(match[1]), total = Number(match[2])
  return total > 0 ? { current, total, percent: Math.min(100, Math.round(current / total * 100)) } : null
})

const hasResume = computed(() => {
  const resume = (store.data.value.settings?.interviewWorkbench as { resume?: { internships?: Record<string, unknown>[]; projects?: Record<string, unknown>[] } } | undefined)?.resume
  const hasConfiguredEntries = (entries?: Record<string, unknown>[]) => !!entries?.some(entry =>
    Object.values(entry).some(value => typeof value === 'string' && value.trim().length > 0)
  )
  return hasConfiguredEntries(resume?.internships) || hasConfiguredEntries(resume?.projects)
})

const primaryActionLabel = computed(() => {
  if (summarizing.value) return '正在汇总…'
  if (summary.value?.stale) return state.value?.requiresFullRebuild ? '全量重建考点' : '增量更新考点'
  if (hasIncompleteAnswers.value) return '继续生成讲解'
  if (summary.value) return '重新汇总'
  return '开始 AI 汇总'
})

function goToResume() {
  emit('navigate', 'profile')
  emit('focus-resume')
}

async function loadState() {
  if (loading.value) return
  loading.value = true
  try {
    state.value = await api<Workbench>('/api/poc/interview-workbench')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '读取面试总结失败'
  } finally {
    loading.value = false
  }
}

async function summarize(force = false) {
  if (!hasResume.value || !reviews.value.length || summarizing.value) return
  summarizing.value = true
  error.value = ''
  message.value = ''
  streamingQuestions.value = []
  streamingStatus.value = '正在准备面试回顾…'
  try {
    await summarizeInterviewReviewsStream(event => {
      if (event.type === 'progress') streamingStatus.value = event.message
      else if (event.type === 'classified') {
        state.value = { ...state.value, sourceKey: state.value?.sourceKey || '', overallSummary: event.summary as Summary }
        streamingStatus.value = '分类已完成，正在逐批生成学习讲解…'
      } else {
        streamingQuestions.value.push({ question: event.question, answer: event.answer, frequency: event.frequency || 1 })
      }
    }, force)
    state.value = await api<Workbench>('/api/poc/interview-workbench')
    notifyInterviewSummaryUpdated()
    message.value = '面试考点总结已更新'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '考点汇总失败'
  } finally {
    summarizing.value = false
    streamingStatus.value = ''
  }
}

async function onSummarizeClick() {
  if (!hasResume.value) { goToResume(); return }
  const requiresFullRebuild = !!summary.value && (state.value?.requiresFullRebuild || (!summary.value.stale && !hasIncompleteAnswers.value))
  if (!requiresFullRebuild) { void summarize(false); return }
  const confirmed = await confirmDialog(
    '全量重建会重新分类全部面试回顾并重新生成学习讲解，耗时和模型调用量都会增加。确定继续吗？',
    { title: '全量重建面试总结', confirmText: '继续重建', tone: 'warning' }
  )
  if (confirmed) void summarize(true)
}

function activate() { void store.refresh(false, false, false).then(() => loadState()) }
async function openReview(id: string) {
  selectedReviewId.value = id
  await nextTick()
  reviewDialog.value?.showModal()
}
function closeReview() { reviewDialog.value?.close() }
function onReviewDialogClick(event: MouseEvent) {
  if (event.target === event.currentTarget) closeReview()
}
async function selectTopic(key: string) {
  selectedTopicKey.value = key
  await nextTick()
  workbenchScroll.value?.scrollTo({ top: 0 })
}
function switchTopicKind(kind: 'project' | 'knowledge' | 'other') {
  if (activeTopicKind.value === kind) return
  activeTopicKind.value = kind
  selectedTopicKey.value = ''
  workbenchScroll.value?.scrollTo({ top: 0 })
}

onActivated(activate)
onDeactivated(closeReview)
watch(reviewSignature, (next, previous) => { if (previous && next !== previous) void loadState() })
watch(topicEntries, entries => {
  if (!entries.some(item => item.key === selectedTopicKey.value)) selectedTopicKey.value = entries[0]?.key || ''
})
</script>

<template>
  <section class="interview-summary" aria-label="面试总结">
    <header class="summary-toolbar">
      <div class="toolbar-info">
        <span class="toolbar-hint">
          {{ hasResume ? '考点汇总会结合你在个人主页维护的实习与项目经历。' : '请先配置至少一段实习或项目经历以启用面试总结。' }}
        </span>
        <button type="button" class="text-link resume-link" @click="goToResume">
          {{ hasResume ? '查看我的简历' : '去配置简历' }}
        </button>
      </div>
      <div class="toolbar-actions">
        <button
          v-if="hasResume"
          type="button"
          class="primary-action summarize-btn"
          :disabled="summarizing || !reviews.length"
          @click="onSummarizeClick"
        >
          <AppIcon name="sparkles" :size="15" />
          <span>{{ primaryActionLabel }}</span>
        </button>
        <button v-else type="button" class="primary-action summarize-btn" @click="goToResume">
          去配置简历
        </button>
      </div>
    </header>

    <p v-if="error" class="feedback danger" role="alert">{{ error }}</p>
    <p v-if="message" class="feedback success" role="status">{{ message }}</p>

    <nav class="mobile-pane-tabs" aria-label="面试总结栏目">
      <button type="button" :class="{ active: activePane === 'reviews' }" @click="activePane = 'reviews'">面试回顾 ({{ reviews.length }})</button>
      <button type="button" :class="{ active: activePane === 'workbench' }" @click="activePane = 'workbench'">考点与讲解</button>
    </nav>

    <WorkspaceSkeleton v-if="loading && !state" label="正在加载面试总结" layout="columns" :count="2" />

    <div v-else class="summary-columns" :class="{ 'reviews-collapsed': reviewsCollapsed }">
      <section
        id="review-list-panel"
        class="review-column summary-pane"
        :class="{ 'mobile-pane-active': activePane === 'reviews' }"
        aria-labelledby="review-list-title"
      >
        <div class="pane-head">
          <div>
            <h2 id="review-list-title">面试回顾</h2>
          </div>
          <span class="pane-count">{{ reviews.length }} 条</span>
        </div>

        <div class="pane-scroll">
          <p v-if="!reviews.length" class="empty-state">暂无已完成且填写了面试回顾的日程。可在日程编辑中补充面试官问题。</p>
          <ol v-else class="review-list">
            <li v-for="item in reviews" :key="item.event.id">
              <button type="button" class="review-card" @click="openReview(item.event.id)">
                <span class="review-card-heading">
                  <strong>{{ item.company }}</strong>
                  <span class="review-stage">{{ item.title }}</span>
                </span>
                <span class="review-card-position">{{ item.position }}</span>
              </button>
            </li>
          </ol>
        </div>
      </section>

      <div class="collapse-rail">
        <button
          type="button"
          class="secondary icon-button compact-icon collapse-btn"
          :aria-expanded="!reviewsCollapsed"
          aria-controls="review-list-panel"
          :title="reviewsCollapsed ? '展开回顾列表' : '收起回顾列表'"
          @click="reviewsCollapsed = !reviewsCollapsed"
        >
          <AppIcon :name="reviewsCollapsed ? 'chevron-right' : 'chevron-left'" :size="15" />
        </button>
      </div>

      <section
        class="workbench-column summary-pane"
        :class="{ 'mobile-pane-active': activePane === 'workbench' }"
        aria-labelledby="topic-title"
      >
        <div v-if="!hasResume" class="resume-required">
          <span class="resume-required-icon" aria-hidden="true"><AppIcon name="file-text" :size="22" /></span>
          <h2>配置简历后即可汇总考点</h2>
          <p>添加至少一段实习或项目经历后，系统会将面试问题与对应经历关联，并生成针对性的学习讲解。</p>
          <button type="button" class="primary-action" @click="goToResume">前往个人主页配置简历</button>
        </div>

        <template v-else>
          <div class="workbench-header">
            <div class="workbench-heading">
              <h2 id="topic-title" class="workbench-breadcrumb" aria-live="polite">
                <span>{{ activeTopicGroup.shortLabel }}</span>
                <span class="sep" aria-hidden="true">/</span>
                <strong>{{ selectedTopic?.topic.name || '暂无主题' }}</strong>
              </h2>

              <div class="topic-kind-switch" role="group" aria-label="切换考点分类">
                <button
                  v-for="group in topicGroups"
                  :key="group.kind"
                  type="button"
                  :class="{ active: activeTopicKind === group.kind }"
                  :aria-pressed="activeTopicKind === group.kind"
                  @click="switchTopicKind(group.kind)"
                >
                  {{ group.shortLabel }}
                  <small>{{ group.topics.length }}</small>
                </button>
              </div>
            </div>

            <div v-if="summary" class="topic-tags" role="group" :aria-label="`${activeTopicGroup.label}列表`">
              <button
                v-for="entry in topicEntries"
                :key="entry.key"
                type="button"
                class="topic-tag"
                :class="{ selected: selectedTopicKey === entry.key }"
                :aria-pressed="selectedTopicKey === entry.key"
                @click="selectTopic(entry.key)"
              >
                <span class="topic-tag-name">{{ entry.topic.name }}</span>
                <span class="topic-tag-count">{{ entry.count }}</span>
              </button>
              <span v-if="!topicEntries.length" class="topic-tag-empty">当前分类下暂无考点</span>
            </div>
            <div v-else class="topic-tags">
              <span class="topic-tag-empty">汇总后将在此展示各考点主题</span>
            </div>
          </div>

          <div ref="workbenchScroll" class="pane-scroll workbench-content">
            <div v-if="summary?.stale" class="summary-note">
              <p role="status">{{ state?.requiresFullRebuild ? '简历或汇总规则已变更，可点击右上角「全量重建考点」更新。' : '面试回顾有新增或修改，可点击右上角「增量更新考点」同步。' }}</p>
              <details v-if="changedReviews.length || state?.removedReviewIds?.length">
                <summary>查看变更明细</summary>
                <ul>
                  <li v-for="review in changedReviews" :key="review.event.id">{{ review.company }} · {{ review.title }}</li>
                  <li v-if="state?.removedReviewIds?.length">{{ state.removedReviewIds.length }} 条回顾已移除</li>
                </ul>
              </details>
            </div>

            <section v-if="summarizing" class="stream-preview" aria-label="正在生成考点讲解">
              <div class="stream-status" role="status" aria-live="polite">
                <span class="stream-spinner" aria-hidden="true"></span>
                <span>{{ streamingStatus }}</span>
                <span v-if="streamingQuestions.length" class="stream-count">已生成 {{ streamingQuestions.length }} 题</span>
              </div>
              <div v-if="streamingBatch" class="batch-progress">
                <span>第 {{ streamingBatch.current }} / {{ streamingBatch.total }} 批</span>
                <span class="batch-progress-track"><span :style="{ width: `${streamingBatch.percent}%` }"></span></span>
              </div>
              <ol v-if="streamingQuestions.length" class="question-answer-list">
                <li v-for="(item, index) in streamingQuestions" :key="`${index}:${item.question}`" class="question-answer">
                  <div class="qa-head">
                    <span class="qa-index">Q{{ index + 1 }}</span>
                    <h5>{{ item.question }}</h5>
                  </div>
                  <div class="reference-answer">
                    <strong>学习讲解</strong>
                    <p>{{ item.answer }}</p>
                  </div>
                </li>
              </ol>
            </section>

            <p v-if="!reviews.length" class="empty-state">完成面试并填写回顾后，点击右上角「开始 AI 汇总」生成个人考点与讲解。</p>
            <p v-else-if="!summary && !summarizing" class="empty-state">已有 {{ reviews.length }} 条面试回顾，点击右上角「开始 AI 汇总」开始整理。</p>

            <div v-else-if="selectedTopic" :key="selectedTopic.key" class="topic-detail">
              <section v-if="selectedTopic.topic.summary" class="detail-section">
                <h4>主题概览</h4>
                <p class="topic-overview">{{ selectedTopic.topic.summary }}</p>
              </section>

              <section v-if="selectedTopic.topic.questionAnswers?.length" class="detail-section">
                <div class="detail-section-head">
                  <h4>归纳问题与讲解</h4>
                  <span>{{ selectedTopic.topic.questionAnswers.length }} 题</span>
                </div>
                <ol class="question-answer-list">
                  <li v-for="(item, index) in selectedTopic.topic.questionAnswers" :key="`${selectedTopic.key}:${index}:${item.question}`" class="question-answer">
                    <div class="qa-head">
                      <span class="qa-index">Q{{ index + 1 }}</span>
                      <h5>{{ item.question }}</h5>
                      <span v-if="(item.frequency || 1) > 1" class="merged-frequency">{{ item.frequency }} 次问法</span>
                    </div>
                    <details v-if="item.sourceQuestions?.length || item.rawQuestions?.length" class="source-questions">
                      <summary>查看原始问法（{{ item.sourceQuestions?.length || item.rawQuestions?.length }}）</summary>
                      <ul>
                        <li v-for="(source, idx) in (item.sourceQuestions || item.rawQuestions || [])" :key="idx">
                          {{ typeof source === 'string' ? source : source.question }}
                        </li>
                      </ul>
                    </details>
                    <div class="reference-answer">
                      <strong>学习讲解</strong>
                      <p>{{ item.answer }}</p>
                    </div>
                  </li>
                </ol>
              </section>
            </div>
            <p v-else-if="!summarizing" class="empty-state">请在上方选择一个考点主题查看详情。</p>
          </div>
        </template>
      </section>
    </div>

    <dialog v-if="selectedReview" ref="reviewDialog" class="review-dialog" aria-labelledby="review-dialog-title" @close="selectedReviewId = ''" @click="onReviewDialogClick">
      <div class="review-dialog-header">
        <div>
          <span class="eyebrow">面试回顾原文</span>
          <h2 id="review-dialog-title">{{ selectedReview.company }} · {{ selectedReview.title }}</h2>
          <p>{{ selectedReview.position }}</p>
        </div>
        <button type="button" class="secondary icon-button" aria-label="关闭" @click="closeReview"><AppIcon name="close" :size="16" /></button>
      </div>
      <div class="review-dialog-content">{{ selectedReview.questions }}</div>
    </dialog>
  </section>
</template>

<style scoped>
.interview-summary {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 12px;
}

.summary-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
  flex: none;
}
.toolbar-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  font-size: 13px;
  color: var(--color-muted-foreground);
}
.resume-link {
  min-height: 28px;
  padding: 2px 8px;
  font-size: 13px;
  font-weight: 600;
}
.summarize-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  min-height: 36px;
  padding: 0 14px;
  font-size: 13px;
  white-space: nowrap;
}

.mobile-pane-tabs {
  display: none;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 3px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-card);
}
.mobile-pane-tabs button {
  min-height: 34px;
  border: 0;
  border-radius: 6px;
  color: var(--color-muted-foreground);
  background: transparent;
  font-size: 13px;
  font-weight: 550;
}
.mobile-pane-tabs button.active {
  color: var(--color-on-primary);
  background: var(--color-primary);
}

.summary-columns {
  display: grid;
  grid-template-columns: 280px 32px minmax(0, 1fr);
  gap: 0;
  flex: 1 1 auto;
  min-height: 0;
}
.summary-columns.reviews-collapsed {
  grid-template-columns: 0 32px minmax(0, 1fr);
}
.summary-columns.reviews-collapsed .review-column {
  overflow: hidden;
  border: 0;
  opacity: 0;
  pointer-events: none;
}

.summary-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
  overflow: hidden;
}

.collapse-rail {
  display: grid;
  place-items: center;
}

.pane-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-border);
  flex: none;
}
.pane-head h2 { margin: 0; font-size: 15px; font-weight: 650; }
.pane-count {
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--color-muted-foreground);
  background: var(--color-muted);
  font-size: 12px;
  font-weight: 600;
}

.pane-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 14px;
}

.review-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.review-card {
  display: grid;
  width: 100%;
  gap: 4px;
  padding: 11px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  color: var(--color-foreground);
  background: var(--color-background);
  text-align: left;
}
.review-card:hover {
  border-color: var(--color-border-strong);
  background: var(--surface-hover);
}
.review-card-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.review-card-heading strong { font-size: 13.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.review-stage { color: var(--color-primary); font-size: 12px; font-weight: 600; flex: none; }
.review-card-position { color: var(--color-muted-foreground); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Workbench */
.workbench-header {
  display: grid;
  gap: 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--color-border);
  flex: none;
}
.workbench-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.workbench-breadcrumb {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0;
  font-size: 15.5px;
  font-weight: 650;
}
.workbench-breadcrumb span { color: var(--color-muted-foreground); font-size: 13px; font-weight: 550; }
.workbench-breadcrumb .sep { opacity: 0.5; }

.topic-kind-switch {
  display: inline-flex;
  padding: 3px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-muted);
  gap: 2px;
}
.topic-kind-switch button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  padding: 3px 10px;
  border: 0;
  border-radius: 6px;
  color: var(--color-muted-foreground);
  background: transparent;
  font-size: 12.5px;
  font-weight: 550;
}
.topic-kind-switch button small { font-size: 11px; opacity: 0.8; }
.topic-kind-switch button.active {
  color: var(--color-foreground);
  background: var(--color-card);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.topic-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 84px;
  overflow-y: auto;
}
.topic-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 3px 10px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  color: var(--color-foreground);
  background: var(--color-background);
  font-size: 12.5px;
  font-weight: 550;
}
.topic-tag:hover { border-color: var(--color-border-strong); background: var(--surface-hover); }
.topic-tag.selected {
  color: var(--color-primary);
  border-color: color-mix(in srgb, var(--color-primary) 45%, var(--color-border));
  background: var(--surface-selected);
}
.topic-tag-count {
  display: inline-grid;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  place-items: center;
  border-radius: 999px;
  color: var(--color-muted-foreground);
  background: var(--color-muted);
  font-size: 11px;
  font-weight: 600;
}
.topic-tag.selected .topic-tag-count {
  color: var(--color-on-primary);
  background: var(--color-primary);
}
.topic-tag-empty { color: var(--color-muted-foreground); font-size: 12.5px; }

.workbench-content { padding: 18px 20px; }

.summary-note {
  margin-bottom: 16px;
  padding: 10px 14px;
  border: 1px solid color-mix(in srgb, var(--color-warning) 35%, var(--color-border));
  border-radius: var(--radius-md);
  color: var(--color-warning);
  background: color-mix(in srgb, var(--color-warning) 7%, var(--color-card));
  font-size: 13px;
}
.summary-note p { margin: 0; color: var(--color-foreground); }
.summary-note details { margin-top: 6px; }

.detail-section + .detail-section { margin-top: 20px; }
.detail-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 12px;
}
.detail-section h4 { margin: 0 0 8px; font-size: 14px; font-weight: 650; color: var(--color-foreground); }
.detail-section-head h4 { margin: 0; }
.detail-section-head span { color: var(--color-muted-foreground); font-size: 12px; }
.topic-overview { margin: 0; font-size: 13.5px; line-height: 1.65; }

.question-answer-list {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.question-answer {
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-background);
}
.qa-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.qa-index {
  padding: 2px 7px;
  border-radius: 5px;
  color: var(--color-primary);
  background: var(--surface-selected);
  font-size: 11.5px;
  font-weight: 700;
  flex: none;
}
.qa-head h5 {
  margin: 0;
  flex: 1;
  color: var(--color-foreground);
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.45;
}
.merged-frequency {
  padding: 2px 7px;
  border-radius: 999px;
  color: var(--color-muted-foreground);
  background: var(--color-muted);
  font-size: 11.5px;
  white-space: nowrap;
  flex: none;
}

.source-questions {
  margin-top: 8px;
  font-size: 12.5px;
  color: var(--color-muted-foreground);
}
.source-questions summary { cursor: pointer; font-weight: 550; }
.source-questions ul { margin: 6px 0 0; padding-left: 18px; }

.reference-answer {
  margin-top: 12px;
  padding: 12px 14px;
  border-left: 3px solid var(--color-primary);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--color-card);
}
.reference-answer strong {
  display: block;
  margin-bottom: 6px;
  color: var(--color-primary);
  font-size: 12px;
  font-weight: 650;
}
.reference-answer p {
  margin: 0;
  color: var(--color-foreground);
  font-size: 13.5px;
  line-height: 1.7;
  white-space: pre-wrap;
}

.resume-required {
  display: grid;
  place-items: center;
  align-content: center;
  gap: 10px;
  flex: 1;
  padding: 40px 24px;
  text-align: center;
}
.resume-required-icon {
  display: inline-grid;
  width: 48px;
  height: 48px;
  place-items: center;
  border-radius: 12px;
  color: var(--color-primary);
  background: var(--surface-selected);
}
.resume-required h2 { margin: 0; font-size: 17px; }
.resume-required p { max-width: 44ch; margin: 0; font-size: 13.5px; }
.resume-required button { margin-top: 6px; padding: 0 18px; }

.stream-preview { display: grid; gap: 12px; margin-bottom: 16px; }
.stream-status { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--color-foreground); }
.stream-spinner {
  width: 15px;
  height: 15px;
  border: 2px solid var(--color-primary);
  border-top-color: transparent;
  border-radius: 50%;
  animation: spin 700ms linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.batch-progress { display: grid; gap: 6px; font-size: 12px; color: var(--color-muted-foreground); }
.batch-progress-track { height: 6px; border-radius: 999px; background: var(--color-muted); overflow: hidden; }
.batch-progress-track > span { display: block; height: 100%; background: var(--color-primary); transition: width 220ms ease-out; }

.empty-state {
  margin: 0;
  padding: 28px 16px;
  color: var(--color-muted-foreground);
  font-size: 13.5px;
  text-align: center;
}

.feedback {
  margin: 0;
  padding: 10px 14px;
  border-radius: var(--radius-md);
}

.review-dialog {
  width: min(720px, calc(100vw - 32px));
  max-height: 82dvh;
  margin: auto;
  padding: 22px;
}
.review-dialog-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--color-border);
}
.review-dialog-header h2 { margin: 4px 0; font-size: 17px; }
.review-dialog-header p { margin: 0; font-size: 13px; }
.review-dialog-content {
  padding-top: 16px;
  color: var(--color-foreground);
  font-size: 13.5px;
  line-height: 1.75;
  white-space: pre-wrap;
}

@media (max-width: 900px) {
  .summary-toolbar { flex-direction: column; align-items: stretch; }
  .summarize-btn { width: 100%; justify-content: center; }
  .mobile-pane-tabs { display: grid; }
  .summary-columns { grid-template-columns: 1fr; }
  .collapse-rail { display: none; }
  .summary-pane { display: none; }
  .summary-pane.mobile-pane-active { display: flex; }
}
</style>
