export type OfferDecisionStatus = 'considering' | 'accepted' | 'declined'

export type OfferWeights = {
  compensation: number
  growth: number
  wlb: number
  city: number
  team: number
}

export type OfferScores = {
  growth: number
  wlb: number
  city: number
  team: number
}

export type OfferRecord = {
  id: string
  applicationId: string
  company: string
  position: string
  city: string
  baseMonthly: number
  months: number
  bonusAnnual: number
  signOnBonus: number
  signOnYears: number
  equityAnnual: number
  subsidyMonthly: number
  insuranceRate: number
  probationRate: number
  workSchedule: string
  deadline: string
  decisionStatus: OfferDecisionStatus
  scores: OfferScores
  pros: string
  cons: string
  notes: string
  updatedAt: string
}

export type OfferWorkbenchState = {
  weights: OfferWeights
  offers: OfferRecord[]
  selectedIds: string[]
}

export type OfferMetrics = {
  fixedAnnual: number
  subsidyAnnual: number
  signOnAnnualized: number
  firstYearTotal: number
  annualAverageTotal: number
  monthlyCashAverage: number
  estimatedAfterTaxAnnual: number
  compensationScore: number
  weightedScore: number
}

export type DeadlineStatus = {
  label: string
  daysRemaining: number
  urgent: boolean
  expired: boolean
}

export type OfferCandidateApplication = {
  id: string
  company?: string
  position?: string
  city?: string
  stage?: string
  status?: string
}

export function isActiveOfferApplication(app: Pick<OfferCandidateApplication, 'stage' | 'status'> | null | undefined): boolean {
  if (!app) return false
  if (app.status === '已放弃' || app.status === '未通过' || app.status === '已拒绝') return false
  return app.stage === 'Offer' || app.status === '已通过'
}

export function findUnlinkedOfferApplications<T extends OfferCandidateApplication>(
  applications: T[],
  offers: Pick<OfferRecord, 'applicationId' | 'company' | 'position'>[],
): T[] {
  const linkedAppIds = new Set(offers.map(item => String(item.applicationId || '').trim()).filter(Boolean))
  const unlinkedSignatures = new Set<string>()
  const unlinkedCompaniesOnly = new Set<string>()
  for (const offer of offers) {
    if (String(offer.applicationId || '').trim()) continue
    const company = String(offer.company || '').trim().toLowerCase()
    const position = String(offer.position || '').trim().toLowerCase()
    if (!company) continue
    if (position) unlinkedSignatures.add(`${company}::${position}`)
    else unlinkedCompaniesOnly.add(company)
  }

  return applications.filter(app => {
    if (!isActiveOfferApplication(app)) return false
    if (linkedAppIds.has(app.id)) return false
    const company = String(app.company || '').trim().toLowerCase()
    const position = String(app.position || '').trim().toLowerCase()
    if (company && unlinkedCompaniesOnly.has(company)) return false
    if (company && position && unlinkedSignatures.has(`${company}::${position}`)) return false
    return true
  })
}

export const DEFAULT_OFFER_WEIGHTS: OfferWeights = {
  compensation: 30,
  growth: 25,
  wlb: 20,
  city: 15,
  team: 10,
}

export function createEmptyOffer(seed?: Partial<OfferRecord>): OfferRecord {
  return {
    id: seed?.id || `offer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    applicationId: seed?.applicationId || '',
    company: seed?.company || '',
    position: seed?.position || '',
    city: seed?.city || '',
    baseMonthly: seed?.baseMonthly ?? 0,
    months: seed?.months ?? 14,
    bonusAnnual: seed?.bonusAnnual ?? 0,
    signOnBonus: seed?.signOnBonus ?? 0,
    signOnYears: seed?.signOnYears ?? 1,
    equityAnnual: seed?.equityAnnual ?? 0,
    subsidyMonthly: seed?.subsidyMonthly ?? 0,
    insuranceRate: seed?.insuranceRate ?? 22,
    probationRate: seed?.probationRate ?? 100,
    workSchedule: seed?.workSchedule || '',
    deadline: seed?.deadline || '',
    decisionStatus: seed?.decisionStatus || 'considering',
    scores: {
      growth: seed?.scores?.growth ?? 7,
      wlb: seed?.scores?.wlb ?? 7,
      city: seed?.scores?.city ?? 7,
      team: seed?.scores?.team ?? 7,
    },
    pros: seed?.pros || '',
    cons: seed?.cons || '',
    notes: seed?.notes || '',
    updatedAt: seed?.updatedAt || '',
  }
}

function chineseAnnualIncomeTax(taxableIncome: number): number {
  if (taxableIncome <= 0) return 0
  if (taxableIncome <= 36_000) return taxableIncome * 0.03
  if (taxableIncome <= 144_000) return taxableIncome * 0.1 - 2_520
  if (taxableIncome <= 300_000) return taxableIncome * 0.2 - 16_920
  if (taxableIncome <= 420_000) return taxableIncome * 0.25 - 31_920
  if (taxableIncome <= 660_000) return taxableIncome * 0.3 - 52_920
  if (taxableIncome <= 960_000) return taxableIncome * 0.35 - 85_920
  return taxableIncome * 0.45 - 181_920
}

export function calculateBaseMetrics(offer: OfferRecord): Omit<OfferMetrics, 'compensationScore' | 'weightedScore'> {
  const baseMonthly = Math.max(0, Number(offer.baseMonthly) || 0)
  const months = Math.max(1, Number(offer.months) || 12)
  const bonusAnnual = Math.max(0, Number(offer.bonusAnnual) || 0)
  const signOnBonus = Math.max(0, Number(offer.signOnBonus) || 0)
  const signOnYears = Math.max(1, Math.round(Number(offer.signOnYears) || 1))
  const equityAnnual = Math.max(0, Number(offer.equityAnnual) || 0)
  const subsidyMonthly = Math.max(0, Number(offer.subsidyMonthly) || 0)
  const insuranceRate = Math.min(45, Math.max(0, Number(offer.insuranceRate) || 0))

  const fixedAnnual = baseMonthly * months
  const subsidyAnnual = subsidyMonthly * 12
  const signOnAnnualized = signOnBonus / signOnYears
  const firstYearTotal = fixedAnnual + bonusAnnual + subsidyAnnual + signOnBonus + equityAnnual
  const annualAverageTotal = fixedAnnual + bonusAnnual + subsidyAnnual + signOnAnnualized + equityAnnual
  const monthlyCashAverage = (fixedAnnual + bonusAnnual + subsidyAnnual) / 12

  // Standard simplified Chinese personal tax + employee social insurance/housing fund deduction
  const insuranceBaseAnnual = Math.min(baseMonthly, 36_000) * 12
  const employeeInsuranceAnnual = insuranceBaseAnnual * (insuranceRate / 100)
  const taxableGross = fixedAnnual + bonusAnnual + signOnAnnualized + equityAnnual
  const taxableIncome = Math.max(0, taxableGross - employeeInsuranceAnnual - 60_000)
  const tax = chineseAnnualIncomeTax(taxableIncome)
  const estimatedAfterTaxAnnual = Math.max(0, Math.round(taxableGross - employeeInsuranceAnnual - tax + subsidyAnnual))

  return {
    fixedAnnual: Math.round(fixedAnnual),
    subsidyAnnual: Math.round(subsidyAnnual),
    signOnAnnualized: Math.round(signOnAnnualized),
    firstYearTotal: Math.round(firstYearTotal),
    annualAverageTotal: Math.round(annualAverageTotal),
    monthlyCashAverage: Math.round(monthlyCashAverage),
    estimatedAfterTaxAnnual,
  }
}

export function normalizeWeights(weights: OfferWeights): OfferWeights {
  const raw = {
    compensation: Math.max(0, Number(weights.compensation) || 0),
    growth: Math.max(0, Number(weights.growth) || 0),
    wlb: Math.max(0, Number(weights.wlb) || 0),
    city: Math.max(0, Number(weights.city) || 0),
    team: Math.max(0, Number(weights.team) || 0),
  }
  const sum = raw.compensation + raw.growth + raw.wlb + raw.city + raw.team
  if (sum <= 0) return { ...DEFAULT_OFFER_WEIGHTS }
  return {
    compensation: Math.round((raw.compensation / sum) * 100),
    growth: Math.round((raw.growth / sum) * 100),
    wlb: Math.round((raw.wlb / sum) * 100),
    city: Math.round((raw.city / sum) * 100),
    team: Math.round((raw.team / sum) * 100),
  }
}

export function evaluateOffers(offers: OfferRecord[], weights: OfferWeights): Map<string, OfferMetrics> {
  const result = new Map<string, OfferMetrics>()
  if (!offers.length) return result

  const baseMap = new Map(offers.map(offer => [offer.id, calculateBaseMetrics(offer)]))
  const totals = offers.map(offer => baseMap.get(offer.id)!.annualAverageTotal)
  const maxTotal = Math.max(...totals)
  const minTotal = Math.min(...totals)

  const wComp = Math.max(0, Number(weights.compensation) || 0)
  const wGrowth = Math.max(0, Number(weights.growth) || 0)
  const wWlb = Math.max(0, Number(weights.wlb) || 0)
  const wCity = Math.max(0, Number(weights.city) || 0)
  const wTeam = Math.max(0, Number(weights.team) || 0)
  const weightSum = wComp + wGrowth + wWlb + wCity + wTeam || 100

  for (const offer of offers) {
    const base = baseMap.get(offer.id)!
    let compensationScore = 0
    if (base.annualAverageTotal > 0) {
      if (maxTotal === minTotal) {
        compensationScore = 8
      } else {
        const ratio = (base.annualAverageTotal - minTotal) / (maxTotal - minTotal)
        compensationScore = Math.round((5 + ratio * 5) * 10) / 10
      }
    }
    const weightedTen = (
      compensationScore * wComp
      + (offer.scores?.growth ?? 7) * wGrowth
      + (offer.scores?.wlb ?? 7) * wWlb
      + (offer.scores?.city ?? 7) * wCity
      + (offer.scores?.team ?? 7) * wTeam
    ) / weightSum
    const weightedScore = Math.round(weightedTen * 100) / 10

    result.set(offer.id, {
      ...base,
      compensationScore,
      weightedScore,
    })
  }
  return result
}

export function deadlineCountdown(deadline: string, todayIso?: string): DeadlineStatus | null {
  if (!deadline || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return null
  const now = todayIso ? new Date(`${todayIso}T00:00:00`) : new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const target = new Date(`${deadline}T00:00:00`)
  const daysRemaining = Math.round((target.getTime() - todayStart.getTime()) / 86_400_000)

  if (daysRemaining < 0) {
    return { label: `已过 ${Math.abs(daysRemaining)} 天`, daysRemaining, urgent: false, expired: true }
  }
  if (daysRemaining === 0) {
    return { label: '今天截止', daysRemaining: 0, urgent: true, expired: false }
  }
  return { label: `剩余 ${daysRemaining} 天`, daysRemaining, urgent: daysRemaining <= 5, expired: false }
}

export function formatWan(amount: number): string {
  if (!amount) return '¥0'
  if (amount >= 10_000) {
    return `${(amount / 10_000).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')} 万`
  }
  return `¥${Math.round(amount).toLocaleString('zh-CN')}`
}

export function formatRmb(amount: number): string {
  return `¥${Math.round(amount || 0).toLocaleString('zh-CN')}`
}

export function buildOfferComparisonMarkdown(offers: OfferRecord[], weights: OfferWeights): string {
  if (!offers.length) return ''
  const metrics = evaluateOffers(offers, weights)
  const headers = ['对比维度', ...offers.map(item => `${item.company}${item.position ? ` · ${item.position}` : ''}`)]
  const separator = headers.map(() => '---')
  const rows: string[][] = [
    ['工作城市', ...offers.map(item => item.city || '未填写')],
    ['月薪 × 月数', ...offers.map(item => `${formatRmb(item.baseMonthly)} × ${item.months}`)],
    ['固定年薪', ...offers.map(item => formatWan(metrics.get(item.id)!.fixedAnnual))],
    ['年化补贴', ...offers.map(item => formatWan(metrics.get(item.id)!.subsidyAnnual))],
    ['签字费 / 股票(年)', ...offers.map(item => `${formatWan(item.signOnBonus)} / ${formatWan(item.equityAnnual)}`)],
    ['首年总包', ...offers.map(item => `**${formatWan(metrics.get(item.id)!.firstYearTotal)}**`)],
    ['年均总包', ...offers.map(item => `**${formatWan(metrics.get(item.id)!.annualAverageTotal)}**`)],
    ['税后估算(年)', ...offers.map(item => formatWan(metrics.get(item.id)!.estimatedAfterTaxAnnual))],
    ['工作制', ...offers.map(item => item.workSchedule || '未填写')],
    ['答复截止日', ...offers.map(item => item.deadline || '未设置')],
    ['综合加权分', ...offers.map(item => `**${metrics.get(item.id)!.weightedScore.toFixed(1)}** / 100`)],
  ]
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`
  return [line(headers), line(separator), ...rows.map(line)].join('\n')
}
