export function createConsecutiveClickTrigger(requiredClicks = 10, maxIntervalMs = 1500) {
  let count = 0
  let lastClickAt = 0

  return {
    recordClick(now = Date.now()): boolean {
      if (lastClickAt > 0 && now - lastClickAt > maxIntervalMs) {
        count = 0
      }
      lastClickAt = now
      count += 1
      if (count >= requiredClicks) {
        count = 0
        lastClickAt = 0
        return true
      }
      return false
    },
    reset() {
      count = 0
      lastClickAt = 0
    },
  }
}
