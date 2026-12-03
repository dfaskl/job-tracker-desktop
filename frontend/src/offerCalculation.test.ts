import { describe, expect, it } from 'vitest'
import {
  buildOfferComparisonMarkdown,
  calculateBaseMetrics,
  createEmptyOffer,
  deadlineCountdown,
  evaluateOffers,
  findUnlinkedOfferApplications,
  formatWan,
  isActiveOfferApplication,
  DEFAULT_OFFER_WEIGHTS,
} from './offerCalculation'

describe('offerCalculation', () => {
  it('computes fixed annual, first-year total, annual average, and after-tax estimate accurately', () => {
    const offer = createEmptyOffer({
      id: 'o1',
      company: '星河科技',
      position: '前端开发工程师',
      baseMonthly: 25_000,
      months: 15,
      bonusAnnual: 10_000,
      signOnBonus: 40_000,
      signOnYears: 2,
      equityAnnual: 30_000,
      subsidyMonthly: 1_500,
      insuranceRate: 22,
    })

    const metrics = calculateBaseMetrics(offer)
    expect(metrics.fixedAnnual).toBe(375_000)
    expect(metrics.subsidyAnnual).toBe(18_000)
    expect(metrics.signOnAnnualized).toBe(20_000)
    expect(metrics.firstYearTotal).toBe(473_000)
    expect(metrics.annualAverageTotal).toBe(453_000)
    expect(metrics.estimatedAfterTaxAnnual).toBeGreaterThan(300_000)
    expect(metrics.estimatedAfterTaxAnnual).toBeLessThan(metrics.annualAverageTotal)
  })

  it('ranks offers with weighted scores across compensation and subjective dimensions', () => {
    const highPay = createEmptyOffer({
      id: 'high-pay',
      company: '大厂 A',
      baseMonthly: 30_000,
      months: 16,
      scores: { growth: 8, wlb: 4, city: 7, team: 7 },
    })
    const balanced = createEmptyOffer({
      id: 'balanced',
      company: '外企 B',
      baseMonthly: 24_000,
      months: 14,
      scores: { growth: 8, wlb: 10, city: 9, team: 9 },
    })

    const compHeavy = evaluateOffers([highPay, balanced], { compensation: 60, growth: 10, wlb: 10, city: 10, team: 10 })
    expect(compHeavy.get('high-pay')!.weightedScore).toBeGreaterThan(compHeavy.get('balanced')!.weightedScore)

    const wlbHeavy = evaluateOffers([highPay, balanced], { compensation: 10, growth: 15, wlb: 45, city: 15, team: 15 })
    expect(wlbHeavy.get('balanced')!.weightedScore).toBeGreaterThan(wlbHeavy.get('high-pay')!.weightedScore)
  })

  it('computes deadline countdown states and formats RMB amounts cleanly', () => {
    expect(deadlineCountdown('2026-12-05', '2026-12-02')).toEqual({
      label: '剩余 3 天',
      daysRemaining: 3,
      urgent: true,
      expired: false,
    })
    expect(deadlineCountdown('2026-12-02', '2026-12-02')?.label).toBe('今天截止')
    expect(deadlineCountdown('2026-11-30', '2026-12-02')?.expired).toBe(true)
    expect(formatWan(453_000)).toBe('45.3 万')
    expect(formatWan(400_000)).toBe('40 万')
  })

  it('exports a clean markdown comparison table', () => {
    const a = createEmptyOffer({ id: 'a', company: '星河科技', position: '前端', city: '上海', baseMonthly: 25_000, months: 15 })
    const b = createEmptyOffer({ id: 'b', company: '蓝海数据', position: '研发', city: '深圳', baseMonthly: 22_000, months: 14 })
    const markdown = buildOfferComparisonMarkdown([a, b], DEFAULT_OFFER_WEIGHTS)
    expect(markdown).toContain('| 对比维度 | 星河科技 · 前端 | 蓝海数据 · 研发 |')
    expect(markdown).toContain('首年总包')
    expect(markdown).toContain('综合加权分')
  })

  it('detects new active offer applications while excluding abandoned or already recorded offers', () => {
    const applications = [
      { id: 'app-new', company: '星河科技', position: '后端开发', stage: 'Offer', status: '等待结果' },
      { id: 'app-pass', company: '极光互动', position: '前端开发', stage: '面试', status: '已通过' },
      { id: 'app-abandoned', company: '华勤集团', position: '应用软件开发', stage: 'Offer', status: '已放弃' },
      { id: 'app-rejected', company: '蓝海数据', position: '算法', stage: 'Offer', status: '未通过' },
      { id: 'app-linked', company: '云帆科技', position: '全栈', stage: 'Offer', status: '已通过' },
      { id: 'app-manual', company: '晨曦软件', position: 'Java', stage: 'Offer', status: '已通过' },
    ]
    const offers = [
      createEmptyOffer({ id: 'o1', applicationId: 'app-linked', company: '云帆科技', position: '全栈' }),
      createEmptyOffer({ id: 'o2', applicationId: '', company: '晨曦软件', position: 'Java' }),
    ]

    expect(isActiveOfferApplication(applications[0])).toBe(true)
    expect(isActiveOfferApplication(applications[2])).toBe(false)
    expect(isActiveOfferApplication(applications[3])).toBe(false)

    const pending = findUnlinkedOfferApplications(applications, offers)
    expect(pending.map(item => item.id)).toEqual(['app-new', 'app-pass'])
  })
})
