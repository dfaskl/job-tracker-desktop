<script setup lang="ts">
import { computed, onActivated, onMounted, reactive, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import BaseSelect from './BaseSelect.vue'
import EditorDialog from './EditorDialog.vue'
import WorkspaceSkeleton from './WorkspaceSkeleton.vue'
import { api } from './api'
import { confirmDialog } from './modalDialogs'
import { useJobTrackerStore } from './jobTrackerStore'
import {
  buildOfferComparisonMarkdown,
  calculateBaseMetrics,
  createEmptyOffer,
  deadlineCountdown,
  DEFAULT_OFFER_WEIGHTS,
  evaluateOffers,
  findUnlinkedOfferApplications,
  formatRmb,
  formatWan,
  isActiveOfferApplication,
  normalizeWeights,
  type OfferDecisionStatus,
  type OfferRecord,
  type OfferWeights,
  type OfferWorkbenchState,
} from './offerCalculation'

const store = useJobTrackerStore()

const loading = ref(true)
const saving = ref(false)
const error = ref('')
const message = ref('')
const showWeights = ref(false)
const editorOpen = ref(false)
const editingId = ref('')
const aiPanelOpen = ref(true)
const offerSourceText = ref('')
const selectedMailId = ref('')
const recognizing = ref(false)
const aiError = ref('')
const aiSummary = ref('')
const aiWarnings = ref<string[]>([])

type OfferAiResult = {
  company?: string
  position?: string
  city?: string
  baseMonthly?: number | null
  months?: number | null
  bonusAnnual?: number | null
  signOnBonus?: number | null
  signOnYears?: number | null
  equityAnnual?: number | null
  subsidyMonthly?: number | null
  insuranceRate?: number | null
  probationRate?: number | null
  workSchedule?: string
  deadline?: string
  pros?: string
  cons?: string
  notes?: string
  warnings?: string[]
}

const offerMailKeywordPattern = /offer|录用|意向|薪资|薪酬|定薪|谈薪|sp|ssp/i

const mailSelectOptions = computed(() => {
  const sorted = [...store.mailInbox.value.messages].sort((left, right) => {
    const leftLikely = offerMailKeywordPattern.test(`${left.subject} ${left.body}`) ? 1 : 0
    const rightLikely = offerMailKeywordPattern.test(`${right.subject} ${right.body}`) ? 1 : 0
    return rightLikely - leftLikely
  })
  return [
    { value: '', label: sorted.length ? '选择一封已同步邮件（或直接下方粘贴）' : '暂无待处理邮件，可直接粘贴正文' },
    ...sorted.map(mail => {
      const likely = offerMailKeywordPattern.test(`${mail.subject} ${mail.body}`)
      return {
        value: String(mail.id),
        label: `${mail.subject || '无主题邮件'} · ${mail.sender}`,
        badge: likely ? '疑似 Offer' : undefined,
      }
    }),
  ]
})

const weights = reactive<OfferWeights>({ ...DEFAULT_OFFER_WEIGHTS })
const offers = ref<OfferRecord[]>([])
const selectedIds = ref<string[]>([])
const draft = reactive<OfferRecord>(createEmptyOffer())

const decisionOptions = [
  { value: 'considering', label: '考虑中' },
  { value: 'accepted', label: '已接受' },
  { value: 'declined', label: '已婉拒' },
]

const scheduleSuggestions = ['965', '975', '10-8-5', '10-9-5', '995', '大小周']

const weightPresets: { label: string; weights: OfferWeights }[] = [
  { label: '均衡决策', weights: { compensation: 30, growth: 25, wlb: 20, city: 15, team: 10 } },
  { label: '薪酬优先', weights: { compensation: 50, growth: 20, wlb: 10, city: 10, team: 10 } },
  { label: 'WLB 优先', weights: { compensation: 20, growth: 15, wlb: 40, city: 15, team: 10 } },
  { label: '成长优先', weights: { compensation: 20, growth: 45, wlb: 15, city: 10, team: 10 } },
]

const normalizedWeights = computed(() => normalizeWeights(weights))

const unlinkedOfferApplications = computed(() =>
  findUnlinkedOfferApplications(store.applications.value, offers.value)
)

const applicationSelectOptions = computed(() => [
  { value: '', label: '不关联投递（独立录入）' },
  ...store.applications.value
    .filter(app => app.status !== '已放弃' || app.id === draft.applicationId)
    .map(app => ({
      value: app.id,
      label: `${app.company || '未命名公司'} · ${app.position || '未填岗位'}${isActiveOfferApplication(app) ? '（Offer）' : ''}`,
    })),
])

const selectedOffers = computed(() => {
  const idSet = new Set(selectedIds.value)
  const picked = offers.value.filter(item => idSet.has(item.id))
  return picked.length ? picked : offers.value.slice(0, 4)
})

const allMetrics = computed(() => evaluateOffers(offers.value, weights))
const comparedMetrics = computed(() => evaluateOffers(selectedOffers.value, weights))

const draftMetrics = computed(() => calculateBaseMetrics(draft))

const bestFirstYear = computed(() => {
  if (selectedOffers.value.length < 2) return 0
  return Math.max(...selectedOffers.value.map(item => comparedMetrics.value.get(item.id)?.firstYearTotal || 0))
})
const bestAnnualAvg = computed(() => {
  if (selectedOffers.value.length < 2) return 0
  return Math.max(...selectedOffers.value.map(item => comparedMetrics.value.get(item.id)?.annualAverageTotal || 0))
})
const bestFixedAnnual = computed(() => {
  if (selectedOffers.value.length < 2) return 0
  return Math.max(...selectedOffers.value.map(item => comparedMetrics.value.get(item.id)?.fixedAnnual || 0))
})
const bestAfterTax = computed(() => {
  if (selectedOffers.value.length < 2) return 0
  return Math.max(...selectedOffers.value.map(item => comparedMetrics.value.get(item.id)?.estimatedAfterTaxAnnual || 0))
})
const bestWeightedScore = computed(() => {
  if (selectedOffers.value.length < 2) return 0
  return Math.max(...selectedOffers.value.map(item => comparedMetrics.value.get(item.id)?.weightedScore || 0))
})

function applyState(state: OfferWorkbenchState) {
  Object.assign(weights, DEFAULT_OFFER_WEIGHTS, state.weights || {})
  offers.value = (state.offers || []).map(item => createEmptyOffer(item))
  const validIds = new Set(offers.value.map(item => item.id))
  const nextSelected = (state.selectedIds || []).filter(id => validIds.has(id)).slice(0, 4)
  selectedIds.value = nextSelected.length ? nextSelected : offers.value.slice(0, 4).map(item => item.id)
  const settings = (store.data.value.settings && typeof store.data.value.settings === 'object')
    ? store.data.value.settings
    : (store.data.value.settings = {})
  settings.offerWorkbench = {
    weights: { ...weights },
    offers: offers.value.map(item => ({ ...item, scores: { ...item.scores } })),
    selectedIds: [...selectedIds.value],
  }
}

async function loadState() {
  loading.value = true
  error.value = ''
  try {
    const state = await api<OfferWorkbenchState>('/api/poc/offer-workbench')
    applyState(state)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '读取 Offer 对比数据失败'
  } finally {
    loading.value = false
  }
}

async function persist(successText = '') {
  saving.value = true
  error.value = ''
  message.value = ''
  try {
    const saved = await api<OfferWorkbenchState>('/api/poc/offer-workbench', {
      method: 'PUT',
      body: JSON.stringify({
        weights: { ...weights },
        offers: offers.value,
        selectedIds: selectedIds.value,
      }),
    })
    applyState(saved)
    if (successText) message.value = successText
    return true
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存 Offer 数据失败'
    return false
  } finally {
    saving.value = false
  }
}

function resetAiPanel(openByDefault: boolean) {
  aiPanelOpen.value = openByDefault
  offerSourceText.value = ''
  selectedMailId.value = ''
  recognizing.value = false
  aiError.value = ''
  aiSummary.value = ''
  aiWarnings.value = []
}

function onPickMail(mailId: string) {
  selectedMailId.value = mailId
  aiError.value = ''
  if (!mailId) return
  const mail = store.mailInbox.value.messages.find(item => String(item.id) === mailId)
  if (!mail) return
  offerSourceText.value = `主题：${mail.subject || ''}\n发件人：${mail.sender || ''}\n\n${mail.body || ''}`.trim()
}

function matchApplicationByCompany(company: string) {
  const normalized = company.trim().toLowerCase()
  if (!normalized) return null
  const exactOffer = store.applications.value.find(
    app => isActiveOfferApplication(app) && String(app.company || '').trim().toLowerCase() === normalized
  )
  if (exactOffer) return exactOffer
  return store.applications.value.find(
    app => app.status !== '已放弃' && String(app.company || '').trim().toLowerCase() === normalized
  ) || null
}

async function recognizeOfferEmail() {
  const body = offerSourceText.value.trim()
  if (!body) {
    aiError.value = '请先选择邮件或粘贴 Offer 邮件正文'
    return
  }
  recognizing.value = true
  aiError.value = ''
  aiSummary.value = ''
  aiWarnings.value = []
  try {
    const extracted = await api<OfferAiResult>('/api/poc/ai-sandbox/recognize-offer', {
      method: 'POST',
      body: JSON.stringify({ body }),
    })
    const filled: string[] = []
    if (extracted.company?.trim()) {
      draft.company = extracted.company.trim()
      filled.push('公司')
      if (!draft.applicationId) {
        const matched = matchApplicationByCompany(draft.company)
        if (matched) draft.applicationId = matched.id
      }
    }
    if (extracted.position?.trim()) { draft.position = extracted.position.trim(); filled.push('岗位') }
    if (extracted.city?.trim()) { draft.city = extracted.city.trim(); filled.push('城市') }
    if (typeof extracted.baseMonthly === 'number' && Number.isFinite(extracted.baseMonthly)) { draft.baseMonthly = extracted.baseMonthly; filled.push('月薪') }
    if (typeof extracted.months === 'number' && Number.isFinite(extracted.months)) { draft.months = extracted.months; filled.push('薪资月数') }
    if (typeof extracted.bonusAnnual === 'number' && Number.isFinite(extracted.bonusAnnual)) { draft.bonusAnnual = extracted.bonusAnnual; filled.push('年终奖') }
    if (typeof extracted.signOnBonus === 'number' && Number.isFinite(extracted.signOnBonus)) { draft.signOnBonus = extracted.signOnBonus; filled.push('签字费') }
    if (typeof extracted.signOnYears === 'number' && Number.isFinite(extracted.signOnYears)) { draft.signOnYears = extracted.signOnYears }
    if (typeof extracted.equityAnnual === 'number' && Number.isFinite(extracted.equityAnnual)) { draft.equityAnnual = extracted.equityAnnual; filled.push('股票/期权') }
    if (typeof extracted.subsidyMonthly === 'number' && Number.isFinite(extracted.subsidyMonthly)) { draft.subsidyMonthly = extracted.subsidyMonthly; filled.push('月均补贴') }
    if (typeof extracted.insuranceRate === 'number' && Number.isFinite(extracted.insuranceRate)) { draft.insuranceRate = extracted.insuranceRate; filled.push('五险一金') }
    if (typeof extracted.probationRate === 'number' && Number.isFinite(extracted.probationRate)) { draft.probationRate = extracted.probationRate; filled.push('试用期比例') }
    if (extracted.workSchedule?.trim()) { draft.workSchedule = extracted.workSchedule.trim(); filled.push('工作制') }
    if (extracted.deadline?.trim()) { draft.deadline = extracted.deadline.trim(); filled.push('截止日') }
    if (extracted.pros?.trim()) { draft.pros = extracted.pros.trim(); filled.push('亮点') }
    if (extracted.cons?.trim()) { draft.cons = extracted.cons.trim(); filled.push('顾虑') }
    if (extracted.notes?.trim()) { draft.notes = extracted.notes.trim(); filled.push('备注') }
    aiWarnings.value = (extracted.warnings || []).filter(Boolean)
    aiSummary.value = filled.length
      ? `已提取并填充 ${filled.length} 项字段（${filled.join('、')}），请核对下方表单后保存。`
      : '未从正文提取到明确的薪酬或岗位字段，请确认内容是否包含 Offer 信息。'
  } catch (cause) {
    aiError.value = cause instanceof Error ? cause.message : 'Offer 邮件识别失败'
  } finally {
    recognizing.value = false
  }
}

function openCreate(seed?: Partial<OfferRecord>) {
  editingId.value = ''
  Object.assign(draft, createEmptyOffer(seed))
  draft.scores = {
    growth: seed?.scores?.growth ?? 7,
    wlb: seed?.scores?.wlb ?? 7,
    city: seed?.scores?.city ?? 7,
    team: seed?.scores?.team ?? 7,
  }
  resetAiPanel(true)
  if (!store.mailInbox.value.messages.length) void store.refreshMailInbox()
  error.value = ''
  editorOpen.value = true
}

function openFromApplication(app: { id: string; company?: string; position?: string; city?: string }) {
  openCreate({
    applicationId: app.id,
    company: String(app.company || ''),
    position: String(app.position || ''),
    city: String(app.city || ''),
  })
}

function openEdit(offer: OfferRecord) {
  editingId.value = offer.id
  Object.assign(draft, createEmptyOffer(offer))
  draft.scores = { ...offer.scores }
  resetAiPanel(false)
  if (!store.mailInbox.value.messages.length) void store.refreshMailInbox()
  error.value = ''
  editorOpen.value = true
}

function onSelectApplication(applicationId: string) {
  draft.applicationId = applicationId
  if (!applicationId) return
  const app = store.applications.value.find(item => item.id === applicationId)
  if (!app) return
  if (!draft.company.trim() && app.company) draft.company = String(app.company)
  if (!draft.position.trim() && app.position) draft.position = String(app.position)
  if (!draft.city.trim() && app.city) draft.city = String(app.city)
}

async function saveDraft() {
  if (!draft.company.trim()) {
    error.value = '请填写公司名称'
    return
  }
  const snapshot: OfferRecord = createEmptyOffer({
    ...draft,
    company: draft.company.trim(),
    position: draft.position.trim(),
    city: draft.city.trim(),
    workSchedule: draft.workSchedule.trim(),
    pros: draft.pros.trim(),
    cons: draft.cons.trim(),
    notes: draft.notes.trim(),
    scores: { ...draft.scores },
  })
  const previousOffers = [...offers.value]
  const previousSelected = [...selectedIds.value]

  if (editingId.value) {
    offers.value = offers.value.map(item => (item.id === editingId.value ? snapshot : item))
  } else {
    offers.value = [snapshot, ...offers.value]
    if (selectedIds.value.length < 4) {
      selectedIds.value = [snapshot.id, ...selectedIds.value]
    }
  }

  const ok = await persist(editingId.value ? 'Offer 方案已更新' : '已新增 Offer 方案')
  if (ok) {
    editorOpen.value = false
  } else {
    offers.value = previousOffers
    selectedIds.value = previousSelected
  }
}

async function removeOffer(offer: OfferRecord) {
  const confirmed = await confirmDialog(`确认移除「${offer.company}${offer.position ? ` · ${offer.position}` : ''}」的 Offer 方案吗？不会删除对应的投递记录。`, {
    title: '删除 Offer 方案',
    confirmText: '确认移除',
    tone: 'danger',
  })
  if (!confirmed) return
  const previousOffers = [...offers.value]
  const previousSelected = [...selectedIds.value]
  offers.value = offers.value.filter(item => item.id !== offer.id)
  selectedIds.value = selectedIds.value.filter(id => id !== offer.id)
  const ok = await persist('已移除 Offer 方案')
  if (!ok) {
    offers.value = previousOffers
    selectedIds.value = previousSelected
  }
}

async function toggleSelectOffer(id: string) {
  const exists = selectedIds.value.includes(id)
  if (exists) {
    selectedIds.value = selectedIds.value.filter(item => item !== id)
  } else {
    if (selectedIds.value.length >= 4) {
      error.value = '最多同时勾选 4 个 Offer 进行并排对比'
      return
    }
    selectedIds.value = [...selectedIds.value, id]
  }
  await persist()
}

async function applyWeightPreset(preset: OfferWeights) {
  Object.assign(weights, preset)
  await persist('已更新评分权重')
}

async function saveWeights() {
  await persist('已保存自定义权重')
}

async function copyComparisonMarkdown() {
  if (!selectedOffers.value.length) return
  const markdown = buildOfferComparisonMarkdown(selectedOffers.value, weights)
  error.value = ''
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(markdown)
    } else {
      const input = document.createElement('textarea')
      input.value = markdown
      input.readOnly = true
      input.style.position = 'fixed'
      input.style.opacity = '0'
      document.body.appendChild(input)
      input.select()
      try { document.execCommand('copy') } finally { input.remove() }
    }
    message.value = '已复制 Markdown 对比表到剪贴板'
  } catch {
    error.value = '浏览器未允许自动复制，请重试'
  }
}

function decisionLabel(status: OfferDecisionStatus) {
  if (status === 'accepted') return '已接受'
  if (status === 'declined') return '已婉拒'
  return '考虑中'
}

onMounted(loadState)
onActivated(() => {
  if (!loading.value) void loadState()
})
</script>

<template>
  <section class="offer-workbench">
    <header class="offer-header">
      <div class="offer-header-copy">
        <div class="offer-title-row">
          <h1>Offer 对比工作台</h1>
          <span class="offer-count-pill">{{ offers.length }} 个方案</span>
        </div>
        <p>汇总薪资总包、税后估算、工作制与个人权重，横向量化对比辅助决策。</p>
      </div>
      <div class="offer-header-actions">
        <button type="button" class="secondary action-btn" :class="{ active: showWeights }" @click="showWeights = !showWeights">
          <AppIcon name="sliders" :size="15" />
          <span>评分权重</span>
        </button>
        <button type="button" class="secondary action-btn" :disabled="!selectedOffers.length" @click="copyComparisonMarkdown">
          <AppIcon name="copy" :size="15" />
          <span>复制对比表</span>
        </button>
        <button type="button" class="primary-action action-btn" @click="openCreate()">
          <AppIcon name="plus" :size="15" />
          <span>新增 Offer</span>
        </button>
      </div>
    </header>

    <p v-if="message" class="success" role="status">{{ message }}</p>
    <p v-if="error" class="danger" role="alert">{{ error }}</p>

    <section v-if="showWeights" class="panel weights-panel">
      <div class="weights-head">
        <div>
          <h2>自定义评分权重</h2>
          <p>按你的求职偏好调整各维度权重，系统会自动归一化为 100% 并实时重算排行。</p>
        </div>
        <div class="preset-chips">
          <button v-for="preset in weightPresets" :key="preset.label" type="button" class="secondary preset-btn" :disabled="saving" @click="applyWeightPreset(preset.weights)">
            {{ preset.label }}
          </button>
        </div>
      </div>

      <div class="weights-grid">
        <label class="weight-item">
          <div><span>总包薪酬</span><strong>{{ normalizedWeights.compensation }}%</strong></div>
          <input v-model.number="weights.compensation" type="range" min="0" max="100" step="5" @change="saveWeights" />
        </label>
        <label class="weight-item">
          <div><span>成长空间</span><strong>{{ normalizedWeights.growth }}%</strong></div>
          <input v-model.number="weights.growth" type="range" min="0" max="100" step="5" @change="saveWeights" />
        </label>
        <label class="weight-item">
          <div><span>WLB / 作息</span><strong>{{ normalizedWeights.wlb }}%</strong></div>
          <input v-model.number="weights.wlb" type="range" min="0" max="100" step="5" @change="saveWeights" />
        </label>
        <label class="weight-item">
          <div><span>城市与生活</span><strong>{{ normalizedWeights.city }}%</strong></div>
          <input v-model.number="weights.city" type="range" min="0" max="100" step="5" @change="saveWeights" />
        </label>
        <label class="weight-item">
          <div><span>团队氛围</span><strong>{{ normalizedWeights.team }}%</strong></div>
          <input v-model.number="weights.team" type="range" min="0" max="100" step="5" @change="saveWeights" />
        </label>
      </div>
    </section>

    <section v-if="unlinkedOfferApplications.length" class="candidate-strip" role="status" aria-live="polite">
      <div class="candidate-copy">
        <div class="candidate-label">
          <AppIcon name="award" :size="16" />
          <strong>发现 {{ unlinkedOfferApplications.length }} 个新 Offer 待录入</strong>
        </div>
        <p class="candidate-hint">以下投递已进入 Offer 阶段但尚未录入薪资方案，点击即可带入信息并录入对比：</p>
      </div>
      <div class="candidate-actions">
        <button
          v-for="app in unlinkedOfferApplications"
          :key="app.id"
          type="button"
          class="primary-action candidate-chip"
          @click="openFromApplication(app)"
        >
          <AppIcon name="plus" :size="13" />
          <span>录入 {{ app.company }}{{ app.position ? ` · ${app.position}` : '' }}</span>
        </button>
      </div>
    </section>

    <WorkspaceSkeleton v-if="loading && !offers.length" label="正在读取 Offer 对比工作台" layout="columns" :count="2" />

    <section v-else-if="!offers.length" class="panel empty-workbench">
      <div class="empty-icon" aria-hidden="true"><AppIcon name="award" :size="24" /></div>
      <h2>还没有录入 Offer 方案</h2>
      <p>录入你的 Offer 月薪、月数、签字费、补贴与工作制，系统会自动换算年包与税后估算，并支持最多 4 个方案并排量化对比。</p>
      <div class="empty-actions">
        <button type="button" class="primary-action action-btn" @click="openCreate()">
          <AppIcon name="plus" :size="15" />
          <span>录入第一个 Offer</span>
        </button>
      </div>
    </section>

    <template v-else>
      <section class="offer-cards-section">
        <div class="section-bar">
          <h2>Offer 列表</h2>
          <small>勾选最多 4 个方案加入下方并排对比（当前已选 {{ selectedOffers.length }} / {{ Math.min(4, offers.length) }}）</small>
        </div>

        <div class="offer-cards-grid">
          <article
            v-for="offer in offers"
            :key="offer.id"
            class="offer-card"
            :class="{ selected: selectedIds.includes(offer.id), declined: offer.decisionStatus === 'declined' }"
          >
            <div class="offer-card-top">
              <label class="offer-check">
                <input
                  type="checkbox"
                  :checked="selectedIds.includes(offer.id)"
                  :disabled="saving"
                  @change="toggleSelectOffer(offer.id)"
                />
                <span class="offer-identity">
                  <strong>{{ offer.company }}</strong>
                  <small>{{ offer.position || '未填岗位' }}<template v-if="offer.city"> · {{ offer.city }}</template></small>
                </span>
              </label>
              <span class="decision-pill" :class="`is-${offer.decisionStatus}`">{{ decisionLabel(offer.decisionStatus) }}</span>
            </div>

            <div class="offer-card-metrics">
              <div class="total-figure">
                <strong>{{ formatWan(allMetrics.get(offer.id)?.annualAverageTotal || 0) }}</strong>
                <span>年均总包</span>
              </div>
              <div class="score-badge">
                <b>{{ (allMetrics.get(offer.id)?.weightedScore || 0).toFixed(1) }}</b>
                <small>综合分</small>
              </div>
            </div>

            <div class="offer-card-meta">
              <span>{{ formatRmb(offer.baseMonthly) }} × {{ offer.months }}</span>
              <span v-if="offer.workSchedule">{{ offer.workSchedule }}</span>
              <span
                v-if="deadlineCountdown(offer.deadline)"
                class="ddl-tag"
                :class="{ urgent: deadlineCountdown(offer.deadline)?.urgent, expired: deadlineCountdown(offer.deadline)?.expired }"
              >
                <AppIcon name="clock" :size="12" />
                <span>{{ deadlineCountdown(offer.deadline)?.label }}</span>
              </span>
            </div>

            <div class="offer-card-footer">
              <button type="button" class="secondary tiny-action" @click="openEdit(offer)">
                <AppIcon name="edit" :size="13" />
                <span>编辑方案</span>
              </button>
              <button type="button" class="danger-outline icon-button compact-icon" :aria-label="`删除 ${offer.company} Offer`" title="删除" @click="removeOffer(offer)">
                <AppIcon name="trash" :size="14" />
              </button>
            </div>
          </article>
        </div>
      </section>

      <section v-if="selectedOffers.length" class="panel matrix-panel">
        <div class="matrix-head">
          <div>
            <h2>横向对比矩阵</h2>
            <p>绿色标记为当前对比组内的最优值；税后估算按标准综合所得个税与设定五险一金比例测算，仅供参考。</p>
          </div>
        </div>

        <div class="matrix-scroll">
          <table class="compare-table">
            <thead>
              <tr>
                <th scope="col" class="dim-col">对比维度</th>
                <th v-for="offer in selectedOffers" :key="offer.id" scope="col" class="offer-col">
                  <div class="col-head">
                    <div class="col-title-line">
                      <strong>{{ offer.company }}</strong>
                      <span
                        v-if="bestWeightedScore > 0 && comparedMetrics.get(offer.id)?.weightedScore === bestWeightedScore"
                        class="top-badge"
                      >
                        综合最高
                      </span>
                    </div>
                    <small>{{ offer.position || '未填岗位' }}</small>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr class="group-row"><td :colspan="selectedOffers.length + 1">薪酬与现金流</td></tr>
              <tr>
                <th>月薪 × 月数</th>
                <td v-for="offer in selectedOffers" :key="offer.id" class="num-cell">
                  {{ formatRmb(offer.baseMonthly) }} × {{ offer.months }}
                </td>
              </tr>
              <tr>
                <th>固定年薪</th>
                <td
                  v-for="offer in selectedOffers"
                  :key="offer.id"
                  class="num-cell"
                  :class="{ 'is-best': bestFixedAnnual > 0 && comparedMetrics.get(offer.id)?.fixedAnnual === bestFixedAnnual }"
                >
                  {{ formatWan(comparedMetrics.get(offer.id)?.fixedAnnual || 0) }}
                </td>
              </tr>
              <tr>
                <th>额外年终 / 绩效奖</th>
                <td v-for="offer in selectedOffers" :key="offer.id" class="num-cell">
                  {{ offer.bonusAnnual ? formatWan(offer.bonusAnnual) : '—' }}
                </td>
              </tr>
              <tr>
                <th>年化补贴（房/餐/交）</th>
                <td v-for="offer in selectedOffers" :key="offer.id" class="num-cell">
                  {{ comparedMetrics.get(offer.id)?.subsidyAnnual ? `${formatWan(comparedMetrics.get(offer.id)!.subsidyAnnual)}（${formatRmb(offer.subsidyMonthly)}/月）` : '—' }}
                </td>
              </tr>
              <tr>
                <th>签字费</th>
                <td v-for="offer in selectedOffers" :key="offer.id" class="num-cell">
                  {{ offer.signOnBonus ? `${formatWan(offer.signOnBonus)}（分 ${offer.signOnYears} 年）` : '—' }}
                </td>
              </tr>
              <tr>
                <th>股票 / 期权（年化）</th>
                <td v-for="offer in selectedOffers" :key="offer.id" class="num-cell">
                  {{ offer.equityAnnual ? `${formatWan(offer.equityAnnual)} / 年` : '—' }}
                </td>
              </tr>
              <tr class="highlight-row">
                <th>首年总包</th>
                <td
                  v-for="offer in selectedOffers"
                  :key="offer.id"
                  class="num-cell strong-num"
                  :class="{ 'is-best': bestFirstYear > 0 && comparedMetrics.get(offer.id)?.firstYearTotal === bestFirstYear }"
                >
                  {{ formatWan(comparedMetrics.get(offer.id)?.firstYearTotal || 0) }}
                </td>
              </tr>
              <tr class="highlight-row">
                <th>年均总包</th>
                <td
                  v-for="offer in selectedOffers"
                  :key="offer.id"
                  class="num-cell strong-num"
                  :class="{ 'is-best': bestAnnualAvg > 0 && comparedMetrics.get(offer.id)?.annualAverageTotal === bestAnnualAvg }"
                >
                  {{ formatWan(comparedMetrics.get(offer.id)?.annualAverageTotal || 0) }}
                </td>
              </tr>
              <tr>
                <th>税后估算（年）</th>
                <td
                  v-for="offer in selectedOffers"
                  :key="offer.id"
                  class="num-cell"
                  :class="{ 'is-best': bestAfterTax > 0 && comparedMetrics.get(offer.id)?.estimatedAfterTaxAnnual === bestAfterTax }"
                >
                  {{ formatWan(comparedMetrics.get(offer.id)?.estimatedAfterTaxAnnual || 0) }}
                  <small class="sub-muted">（五险一金 {{ offer.insuranceRate }}%）</small>
                </td>
              </tr>

              <tr class="group-row"><td :colspan="selectedOffers.length + 1">工作与决策条件</td></tr>
              <tr>
                <th>工作城市</th>
                <td v-for="offer in selectedOffers" :key="offer.id">{{ offer.city || '—' }}</td>
              </tr>
              <tr>
                <th>工作制</th>
                <td v-for="offer in selectedOffers" :key="offer.id">{{ offer.workSchedule || '—' }}</td>
              </tr>
              <tr>
                <th>试用期薪资</th>
                <td v-for="offer in selectedOffers" :key="offer.id" class="num-cell">{{ offer.probationRate }}%</td>
              </tr>
              <tr>
                <th>答复截止日</th>
                <td v-for="offer in selectedOffers" :key="offer.id">
                  <template v-if="offer.deadline">
                    <span class="num-inline">{{ offer.deadline }}</span>
                    <span
                      v-if="deadlineCountdown(offer.deadline)"
                      class="ddl-tag inline-ddl"
                      :class="{ urgent: deadlineCountdown(offer.deadline)?.urgent, expired: deadlineCountdown(offer.deadline)?.expired }"
                    >
                      {{ deadlineCountdown(offer.deadline)?.label }}
                    </span>
                  </template>
                  <span v-else class="sub-muted">未设置</span>
                </td>
              </tr>

              <tr class="group-row"><td :colspan="selectedOffers.length + 1">多维度打分与加权结果</td></tr>
              <tr>
                <th>总包薪酬分（权重 {{ normalizedWeights.compensation }}%）</th>
                <td v-for="offer in selectedOffers" :key="offer.id">
                  <div class="score-bar-cell">
                    <span>{{ (comparedMetrics.get(offer.id)?.compensationScore || 0).toFixed(1) }} / 10</span>
                    <div class="bar-track"><div class="bar-fill" :style="{ width: `${(comparedMetrics.get(offer.id)?.compensationScore || 0) * 10}%` }"></div></div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>成长空间（权重 {{ normalizedWeights.growth }}%）</th>
                <td v-for="offer in selectedOffers" :key="offer.id">
                  <div class="score-bar-cell">
                    <span>{{ offer.scores.growth }} / 10</span>
                    <div class="bar-track"><div class="bar-fill" :style="{ width: `${offer.scores.growth * 10}%` }"></div></div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>WLB / 作息（权重 {{ normalizedWeights.wlb }}%）</th>
                <td v-for="offer in selectedOffers" :key="offer.id">
                  <div class="score-bar-cell">
                    <span>{{ offer.scores.wlb }} / 10</span>
                    <div class="bar-track"><div class="bar-fill" :style="{ width: `${offer.scores.wlb * 10}%` }"></div></div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>城市与生活（权重 {{ normalizedWeights.city }}%）</th>
                <td v-for="offer in selectedOffers" :key="offer.id">
                  <div class="score-bar-cell">
                    <span>{{ offer.scores.city }} / 10</span>
                    <div class="bar-track"><div class="bar-fill" :style="{ width: `${offer.scores.city * 10}%` }"></div></div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>团队氛围（权重 {{ normalizedWeights.team }}%）</th>
                <td v-for="offer in selectedOffers" :key="offer.id">
                  <div class="score-bar-cell">
                    <span>{{ offer.scores.team }} / 10</span>
                    <div class="bar-track"><div class="bar-fill" :style="{ width: `${offer.scores.team * 10}%` }"></div></div>
                  </div>
                </td>
              </tr>
              <tr class="highlight-row">
                <th>综合加权总分</th>
                <td
                  v-for="offer in selectedOffers"
                  :key="offer.id"
                  class="num-cell strong-num"
                  :class="{ 'is-best': bestWeightedScore > 0 && comparedMetrics.get(offer.id)?.weightedScore === bestWeightedScore }"
                >
                  {{ (comparedMetrics.get(offer.id)?.weightedScore || 0).toFixed(1) }} <small class="sub-muted">/ 100</small>
                </td>
              </tr>

              <tr class="group-row"><td :colspan="selectedOffers.length + 1">定性备忘</td></tr>
              <tr>
                <th>核心亮点</th>
                <td v-for="offer in selectedOffers" :key="offer.id" class="text-cell">{{ offer.pros || '—' }}</td>
              </tr>
              <tr>
                <th>主要顾虑</th>
                <td v-for="offer in selectedOffers" :key="offer.id" class="text-cell">{{ offer.cons || '—' }}</td>
              </tr>
              <tr>
                <th>补充备注</th>
                <td v-for="offer in selectedOffers" :key="offer.id" class="text-cell">{{ offer.notes || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>

    <Teleport to="body">
      <EditorDialog v-if="editorOpen" backdrop-class="edit-backdrop" labelled-by="offer-editor-title" @dismiss="editorOpen = false">
        <form class="offer-editor-modal edit-modal" @submit.prevent="saveDraft">
          <button type="button" class="modal-close icon-button" aria-label="关闭 Offer 编辑窗" title="关闭" @click="editorOpen = false">
            <AppIcon name="close" :size="16" />
          </button>
          <header class="editor-head">
            <h2 id="offer-editor-title">{{ editingId ? '编辑 Offer 方案' : '新增 Offer 方案' }}</h2>
            <p>实时换算首年总包、年均总包与税后估算，所有金额单位均为人民币（元）。</p>
          </header>

          <div class="live-preview-bar">
            <div><span>固定年薪</span><strong>{{ formatWan(draftMetrics.fixedAnnual) }}</strong></div>
            <div><span>首年总包</span><strong>{{ formatWan(draftMetrics.firstYearTotal) }}</strong></div>
            <div><span>年均总包</span><strong>{{ formatWan(draftMetrics.annualAverageTotal) }}</strong></div>
            <div><span>税后估算</span><strong>{{ formatWan(draftMetrics.estimatedAfterTaxAnnual) }}</strong></div>
          </div>

          <div class="editor-scroll">
            <section class="offer-ai-panel">
              <div class="offer-ai-head">
                <div class="offer-ai-title">
                  <AppIcon name="sparkles" :size="15" />
                  <strong>邮件 / 谈薪文本智能识别</strong>
                </div>
                <button type="button" class="secondary tiny-action" @click="aiPanelOpen = !aiPanelOpen">
                  {{ aiPanelOpen ? '收起' : '展开识别' }}
                </button>
              </div>
              <div v-if="aiPanelOpen" class="offer-ai-body">
                <label v-if="store.mailInbox.value.messages.length" class="ai-field">
                  <span>从已同步邮箱选择（可选）</span>
                  <BaseSelect :model-value="selectedMailId" :options="mailSelectOptions" @update:model-value="onPickMail" />
                </label>
                <label class="ai-field">
                  <span>Offer 邮件或谈薪记录正文</span>
                  <textarea
                    v-model="offerSourceText"
                    rows="3"
                    maxlength="100000"
                    placeholder="粘贴录用邮件、意向书或 HR 谈薪聊天记录，AI 将自动提取公司、岗位、薪资、签字费、补贴、截止日期等字段……"
                  ></textarea>
                </label>
                <div class="offer-ai-actions">
                  <button type="button" class="primary-action tiny-action" :disabled="recognizing || !offerSourceText.trim()" @click="recognizeOfferEmail">
                    <AppIcon name="sparkles" :size="14" />
                    <span>{{ recognizing ? '正在识别提取…' : 'AI 识别并填充字段' }}</span>
                  </button>
                  <button v-if="offerSourceText" type="button" class="secondary tiny-action" :disabled="recognizing" @click="offerSourceText = ''; selectedMailId = ''; aiError = ''; aiSummary = ''; aiWarnings = []">
                    清空文本
                  </button>
                </div>
                <p v-if="aiSummary" class="ai-summary" role="status">{{ aiSummary }}</p>
                <div v-if="aiWarnings.length" class="ai-warnings" role="status">
                  <div v-for="warning in aiWarnings" :key="warning" class="ai-warning-item">
                    <AppIcon name="alert-triangle" :size="13" />
                    <span>{{ warning }}</span>
                  </div>
                </div>
                <p v-if="aiError" class="ai-error" role="alert">{{ aiError }}</p>
              </div>
            </section>

            <fieldset class="editor-group">
              <legend>基本信息</legend>
              <div class="form-grid">
                <label class="span-2">
                  <span>关联投递记录（可选）</span>
                  <BaseSelect :model-value="draft.applicationId" :options="applicationSelectOptions" @update:model-value="onSelectApplication" />
                </label>
                <label>
                  <span>公司名称 *</span>
                  <input v-model.trim="draft.company" maxlength="120" required placeholder="如：星河科技" />
                </label>
                <label>
                  <span>岗位名称</span>
                  <input v-model.trim="draft.position" maxlength="160" placeholder="如：前端开发工程师" />
                </label>
                <label>
                  <span>工作城市</span>
                  <input v-model.trim="draft.city" maxlength="80" placeholder="如：上海" />
                </label>
                <label>
                  <span>决策状态</span>
                  <BaseSelect v-model="draft.decisionStatus" :options="decisionOptions" />
                </label>
                <label>
                  <span>工作制</span>
                  <input v-model.trim="draft.workSchedule" list="work-schedule-list" maxlength="60" placeholder="965" />
                  <datalist id="work-schedule-list">
                    <option v-for="item in scheduleSuggestions" :key="item" :value="item" />
                  </datalist>
                </label>
                <label>
                  <span>答复截止日（DDL）</span>
                  <input v-model="draft.deadline" type="date" />
                </label>
              </div>
            </fieldset>

            <fieldset class="editor-group">
              <legend>薪酬构成（元）</legend>
              <div class="form-grid form-grid-3">
                <label>
                  <span>月薪 Base（元/月）</span>
                  <input v-model.number="draft.baseMonthly" type="number" min="0" max="10000000" step="500" />
                </label>
                <label>
                  <span>薪资月数</span>
                  <input v-model.number="draft.months" type="number" min="1" max="36" step="0.5" />
                </label>
                <label>
                  <span>额外年终奖（元/年）</span>
                  <input v-model.number="draft.bonusAnnual" type="number" min="0" max="50000000" step="1000" />
                </label>
                <label>
                  <span>签字费总额（元）</span>
                  <input v-model.number="draft.signOnBonus" type="number" min="0" max="50000000" step="1000" />
                </label>
                <label>
                  <span>签字费分摊年数</span>
                  <input v-model.number="draft.signOnYears" type="number" min="1" max="10" step="1" />
                </label>
                <label>
                  <span>股票/期权（元/年）</span>
                  <input v-model.number="draft.equityAnnual" type="number" min="0" max="50000000" step="1000" />
                </label>
                <label>
                  <span>月均补贴（元/月）</span>
                  <input v-model.number="draft.subsidyMonthly" type="number" min="0" max="500000" step="100" />
                </label>
                <label>
                  <span>五险一金比例（%）</span>
                  <input v-model.number="draft.insuranceRate" type="number" min="0" max="45" step="0.5" />
                </label>
                <label>
                  <span>试用期薪资（%）</span>
                  <input v-model.number="draft.probationRate" type="number" min="50" max="100" step="5" />
                </label>
              </div>
            </fieldset>

            <fieldset class="editor-group">
              <legend>主观维度打分（1–10 分）</legend>
              <div class="score-sliders">
                <label class="score-slider">
                  <div><span>成长空间与技术平台</span><strong>{{ draft.scores.growth }} 分</strong></div>
                  <input v-model.number="draft.scores.growth" type="range" min="1" max="10" step="1" />
                </label>
                <label class="score-slider">
                  <div><span>WLB / 作息满意度</span><strong>{{ draft.scores.wlb }} 分</strong></div>
                  <input v-model.number="draft.scores.wlb" type="range" min="1" max="10" step="1" />
                </label>
                <label class="score-slider">
                  <div><span>城市与通勤生活</span><strong>{{ draft.scores.city }} 分</strong></div>
                  <input v-model.number="draft.scores.city" type="range" min="1" max="10" step="1" />
                </label>
                <label class="score-slider">
                  <div><span>团队氛围与导师印象</span><strong>{{ draft.scores.team }} 分</strong></div>
                  <input v-model.number="draft.scores.team" type="range" min="1" max="10" step="1" />
                </label>
              </div>
            </fieldset>

            <fieldset class="editor-group">
              <legend>优缺点与备注</legend>
              <div class="form-grid">
                <label>
                  <span>核心亮点</span>
                  <textarea v-model.trim="draft.pros" rows="2" maxlength="1000" placeholder="例如：核心业务线、全额公积金、导师带教"></textarea>
                </label>
                <label>
                  <span>主要顾虑</span>
                  <textarea v-model.trim="draft.cons" rows="2" maxlength="1000" placeholder="例如：加班偏多、通勤时间长、毁约金较高"></textarea>
                </label>
                <label class="span-2">
                  <span>补充备注（如三方协议、入职时间、谈薪空间）</span>
                  <textarea v-model.trim="draft.notes" rows="2" maxlength="2000" placeholder="记录其他关键条款"></textarea>
                </label>
              </div>
            </fieldset>
          </div>

          <footer class="editor-actions">
            <button type="button" class="secondary" :disabled="saving" @click="editorOpen = false">取消</button>
            <button type="submit" class="primary-action" :disabled="saving">{{ saving ? '保存中…' : '保存 Offer 方案' }}</button>
          </footer>
        </form>
      </EditorDialog>
    </Teleport>
  </section>
</template>

<style scoped>
.offer-workbench {
  display: grid;
  gap: 18px;
  padding: var(--space-lg) 0 var(--space-xl);
}

.offer-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 14px;
}
.offer-header-copy {
  display: grid;
  gap: 4px;
}
.offer-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.offer-title-row h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.015em;
}
.offer-count-pill {
  padding: 2px 9px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  color: var(--color-muted-foreground);
  background: var(--color-card);
  font-variant-numeric: tabular-nums;
}
.offer-header-copy p {
  margin: 0;
  font-size: 13px;
  color: var(--color-muted-foreground);
}
.offer-header-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 13px;
  white-space: nowrap;
}
.action-btn.active {
  color: var(--color-primary);
  border-color: color-mix(in srgb, var(--color-primary) 40%, var(--color-border));
  background: var(--surface-selected);
}

.panel {
  display: grid;
  gap: 16px;
  padding: 20px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
}
.weights-head,
.matrix-head,
.section-bar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.weights-head h2,
.matrix-head h2,
.section-bar h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
}
.weights-head p,
.matrix-head p,
.section-bar small {
  margin: 3px 0 0;
  font-size: 12.5px;
  color: var(--color-muted-foreground);
}
.preset-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.preset-btn {
  min-height: 30px;
  padding: 4px 10px;
  font-size: 12px;
}
.weights-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}
.weight-item {
  display: grid;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.weight-item > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
}
.weight-item strong {
  color: var(--color-primary);
  font-variant-numeric: tabular-nums;
}
.weight-item input[type="range"] {
  width: 100%;
  min-height: 20px;
  border: 0;
  background: transparent;
  accent-color: var(--color-primary);
}

.candidate-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 16px;
  padding: 14px 16px;
  border: 1px solid color-mix(in srgb, var(--color-success) 38%, var(--color-border));
  border-left: 4px solid var(--color-success);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--color-success) 8%, var(--color-card));
}
.candidate-copy {
  display: grid;
  gap: 3px;
}
.candidate-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13.5px;
  font-weight: 650;
  color: var(--color-foreground);
}
.candidate-hint {
  margin: 0;
  font-size: 12.5px;
  color: var(--color-muted-foreground);
}
.candidate-label svg {
  color: var(--color-success);
  flex: none;
}
.candidate-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.candidate-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 4px 10px;
  font-size: 12px;
}

.empty-workbench {
  justify-items: center;
  text-align: center;
  padding: 48px 24px;
  gap: 10px;
}
.empty-icon {
  display: grid;
  width: 52px;
  height: 52px;
  place-items: center;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  color: var(--color-primary);
  background: var(--surface-selected);
}
.empty-workbench h2 {
  margin: 4px 0 0;
  font-size: 17px;
}
.empty-workbench p {
  max-width: 480px;
  margin: 0;
  font-size: 13px;
  color: var(--color-muted-foreground);
}
.empty-actions {
  margin-top: 8px;
}

.offer-cards-section {
  display: grid;
  gap: 12px;
}
.offer-cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(268px, 1fr));
  gap: 12px;
}
.offer-card {
  display: grid;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.offer-card.selected {
  border-color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 4%, var(--color-card));
}
.offer-card.declined {
  opacity: 0.72;
}
.offer-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}
.offer-check {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  min-width: 0;
  cursor: pointer;
}
.offer-check input[type="checkbox"] {
  width: 16px;
  height: 16px;
  min-height: 16px;
  margin-top: 3px;
  flex: none;
  accent-color: var(--color-primary);
}
.offer-identity {
  display: grid;
  min-width: 0;
  gap: 2px;
}
.offer-identity strong {
  font-size: 15px;
  font-weight: 650;
  color: var(--color-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.offer-identity small {
  font-size: 12px;
  color: var(--color-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.decision-pill {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  border: 1px solid transparent;
}
.decision-pill.is-considering {
  color: var(--color-primary);
  border-color: color-mix(in srgb, var(--color-primary) 28%, var(--color-border));
  background: color-mix(in srgb, var(--color-primary) 9%, var(--color-card));
}
.decision-pill.is-accepted {
  color: var(--color-success);
  border-color: color-mix(in srgb, var(--color-success) 30%, var(--color-border));
  background: color-mix(in srgb, var(--color-success) 10%, var(--color-card));
}
.decision-pill.is-declined {
  color: var(--color-muted-foreground);
  border-color: var(--color-border);
  background: var(--color-muted);
}

.offer-card-metrics {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.total-figure {
  display: grid;
  gap: 1px;
}
.total-figure strong {
  font-size: 20px;
  font-weight: 700;
  color: var(--color-foreground);
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}
.total-figure span {
  font-size: 11.5px;
  color: var(--color-muted-foreground);
}
.score-badge {
  display: grid;
  justify-items: end;
  gap: 1px;
}
.score-badge b {
  font-size: 16px;
  font-weight: 700;
  color: var(--color-primary);
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}
.score-badge small {
  font-size: 11px;
  color: var(--color-muted-foreground);
}

.offer-card-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  font-size: 12px;
  color: var(--color-muted-foreground);
  font-variant-numeric: tabular-nums;
}
.ddl-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: var(--color-muted-foreground);
  background: var(--color-muted);
}
.ddl-tag.urgent {
  color: var(--color-warning);
  background: color-mix(in srgb, var(--color-warning) 14%, var(--color-card));
}
.ddl-tag.expired {
  color: var(--color-destructive);
  background: color-mix(in srgb, var(--color-destructive) 12%, var(--color-card));
}
.inline-ddl {
  margin-left: 6px;
}

.offer-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--color-border);
}
.tiny-action {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 4px 10px;
  font-size: 12px;
}

.matrix-scroll {
  overflow-x: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}
.compare-table {
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
  font-size: 13px;
}
.compare-table th,
.compare-table td {
  padding: 11px 14px;
  border-bottom: 1px solid var(--color-border);
  border-right: 1px solid var(--color-border);
  text-align: left;
  vertical-align: middle;
}
.compare-table tr > :last-child {
  border-right: 0;
}
.compare-table tbody tr:last-child th,
.compare-table tbody tr:last-child td {
  border-bottom: 0;
}
.compare-table thead th {
  background: var(--color-surface-subtle);
  vertical-align: top;
}
.dim-col {
  width: 190px;
  color: var(--color-muted-foreground);
  font-size: 12px;
  font-weight: 600;
}
.offer-col {
  min-width: 180px;
}
.col-head {
  display: grid;
  gap: 3px;
}
.col-title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.col-title-line strong {
  font-size: 14px;
  color: var(--color-foreground);
}
.col-head small {
  font-size: 12px;
  font-weight: 400;
  color: var(--color-muted-foreground);
}
.top-badge {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: var(--color-primary);
  border: 1px solid color-mix(in srgb, var(--color-primary) 30%, var(--color-border));
  background: var(--surface-selected);
}
.compare-table tbody th {
  font-size: 12.5px;
  font-weight: 550;
  color: var(--color-muted-foreground);
  background: var(--color-surface-subtle);
}
.group-row td {
  padding: 8px 14px;
  font-size: 12px;
  font-weight: 650;
  color: var(--color-foreground);
  background: var(--color-muted);
}
.highlight-row th,
.highlight-row td {
  background: color-mix(in srgb, var(--color-primary) 4%, var(--color-card));
}
.num-cell,
.num-inline {
  font-variant-numeric: tabular-nums;
}
.strong-num {
  font-size: 15px;
  font-weight: 700;
  color: var(--color-foreground);
}
.is-best {
  color: var(--color-success);
  font-weight: 650;
  background: color-mix(in srgb, var(--color-success) 8%, var(--color-card)) !important;
}
.sub-muted {
  color: var(--color-muted-foreground);
  font-size: 11.5px;
  font-weight: 400;
}
.text-cell {
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--color-foreground);
  white-space: pre-wrap;
  vertical-align: top !important;
}

.score-bar-cell {
  display: grid;
  gap: 5px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.bar-track {
  height: 6px;
  border-radius: 999px;
  background: var(--color-muted);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--color-primary);
}

/* Editor modal */
.offer-editor-modal {
  position: relative;
  display: flex;
  flex-direction: column;
  width: min(760px, calc(100vw - 32px));
  max-height: min(840px, calc(100dvh - 32px));
  padding: 24px;
  gap: 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  color: var(--color-foreground);
  background: var(--color-card);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}
.offer-editor-modal .modal-close {
  position: absolute;
  top: 16px;
  right: 16px;
  width: 34px;
  min-width: 34px;
  height: 34px;
  min-height: 34px;
}
.editor-head {
  display: grid;
  gap: 4px;
  padding-right: 40px;
}
.editor-head h2 {
  margin: 0;
  font-size: 18px;
}
.editor-head p {
  margin: 0;
  font-size: 12.5px;
  color: var(--color-muted-foreground);
}
.live-preview-bar {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.live-preview-bar > div {
  display: grid;
  gap: 2px;
}
.live-preview-bar span {
  font-size: 11px;
  color: var(--color-muted-foreground);
}
.live-preview-bar strong {
  font-size: 15px;
  font-weight: 700;
  color: var(--color-primary);
  font-variant-numeric: tabular-nums;
}
.editor-scroll {
  display: grid;
  gap: 16px;
  overflow-y: auto;
  padding-right: 4px;
  scrollbar-width: thin;
}
.offer-ai-panel {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 26%, var(--color-border));
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--color-primary) 4%, var(--color-card));
}
.offer-ai-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.offer-ai-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  color: var(--color-foreground);
}
.offer-ai-title svg {
  color: var(--color-primary);
}
.offer-ai-body {
  display: grid;
  gap: 10px;
}
.ai-field {
  display: grid;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-foreground);
}
.ai-field textarea {
  width: 100%;
  min-height: 76px;
  font-size: 12.5px;
  line-height: 1.55;
}
.offer-ai-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.ai-summary {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--color-success) 30%, var(--color-border));
  border-radius: var(--radius-sm);
  color: var(--color-success);
  background: color-mix(in srgb, var(--color-success) 8%, var(--color-card));
  font-size: 12px;
  line-height: 1.5;
}
.ai-warnings {
  display: grid;
  gap: 5px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--color-warning) 32%, var(--color-border));
  border-radius: var(--radius-sm);
  color: var(--color-warning);
  background: color-mix(in srgb, var(--color-warning) 8%, var(--color-card));
  font-size: 12px;
  line-height: 1.5;
}
.ai-warning-item {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}
.ai-warning-item svg {
  flex: none;
  margin-top: 2px;
}
.ai-error {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--color-destructive) 30%, var(--color-border));
  border-radius: var(--radius-sm);
  color: var(--color-destructive);
  background: color-mix(in srgb, var(--color-destructive) 8%, var(--color-card));
  font-size: 12px;
}
.editor-group {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  border: 0;
}
.editor-group legend {
  margin-bottom: 4px;
  font-size: 13px;
  font-weight: 650;
  color: var(--color-foreground);
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;
}
.form-grid-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.span-2 {
  grid-column: 1 / -1;
}
.form-grid label {
  display: grid;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-foreground);
}
.form-grid input,
.form-grid textarea {
  width: 100%;
  min-width: 0;
}
.score-sliders {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.score-slider {
  display: grid;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-subtle);
}
.score-slider > div {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
}
.score-slider strong {
  color: var(--color-primary);
}
.score-slider input[type="range"] {
  width: 100%;
  min-height: 20px;
  border: 0;
  background: transparent;
  accent-color: var(--color-primary);
}
.editor-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--color-border);
}

.success,
.danger {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  font-size: 13px;
}
.success {
  color: var(--color-success);
  border: 1px solid color-mix(in srgb, var(--color-success) 30%, var(--color-border));
  background: color-mix(in srgb, var(--color-success) 8%, var(--color-card));
}
.danger {
  color: var(--color-destructive);
  border: 1px solid color-mix(in srgb, var(--color-destructive) 30%, var(--color-border));
  background: color-mix(in srgb, var(--color-destructive) 8%, var(--color-card));
}

@media (max-width: 920px) {
  .weights-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 680px) {
  .offer-workbench {
    padding-top: 12px;
  }
  .weights-grid,
  .form-grid,
  .form-grid-3,
  .score-sliders {
    grid-template-columns: 1fr;
  }
  .live-preview-bar {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .offer-editor-modal {
    padding: 18px 14px;
  }
}
</style>
