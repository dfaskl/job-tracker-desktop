import { describe, expect, it } from 'vitest'
import { createConsecutiveClickTrigger } from './secretTrigger'

describe('createConsecutiveClickTrigger', () => {
  it('triggers only on the 10th consecutive click and then resets', () => {
    const trigger = createConsecutiveClickTrigger(10, 1500)
    let now = 1000
    for (let i = 1; i <= 9; i += 1) {
      expect(trigger.recordClick(now)).toBe(false)
      now += 200
    }
    expect(trigger.recordClick(now)).toBe(true)
    expect(trigger.recordClick(now + 200)).toBe(false)
  })

  it('resets the count when the gap between clicks exceeds the window', () => {
    const trigger = createConsecutiveClickTrigger(10, 1500)
    let now = 1000
    for (let i = 1; i <= 8; i += 1) {
      expect(trigger.recordClick(now)).toBe(false)
      now += 200
    }
    now += 2000
    for (let i = 1; i <= 9; i += 1) {
      expect(trigger.recordClick(now)).toBe(false)
      now += 200
    }
    expect(trigger.recordClick(now)).toBe(true)
  })

  it('supports manual reset', () => {
    const trigger = createConsecutiveClickTrigger(3, 1500)
    expect(trigger.recordClick(100)).toBe(false)
    expect(trigger.recordClick(200)).toBe(false)
    trigger.reset()
    expect(trigger.recordClick(300)).toBe(false)
    expect(trigger.recordClick(400)).toBe(false)
    expect(trigger.recordClick(500)).toBe(true)
  })
})
