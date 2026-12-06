import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGlobalToastController, TOAST_DURATION_MS } from './globalToastController'

function makeFakeToast(text: string, options: { classes?: string[]; hasButton?: boolean } = {}) {
  const attrs = new Map<string, string>()
  const styles = new Map<string, string>()
  const listeners = new Map<string, Array<(event: { target: unknown }) => void>>()
  let popoverOpen = false
  let classes = new Set(options.classes || ['feedback'])

  const element = {
    textContent: text,
    isConnected: true,
    dataset: {} as Record<string, string>,
    classList: {
      contains: (name: string) => classes.has(name),
    },
    setClasses(next: string[]) {
      classes = new Set(next)
    },
    querySelector: (selector: string) => (options.hasButton && selector.includes('button') ? {} : null),
    querySelectorAll: () => [],
    matches: (selector: string) => {
      if (selector === ':popover-open') return popoverOpen
      return classes.has('feedback') || classes.has('success') || classes.has('danger')
    },
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => { attrs.set(name, value) },
    style: {
      setProperty: (prop: string, value: string) => { styles.set(prop, value) },
      removeProperty: (prop: string) => { styles.delete(prop) },
      getPropertyValue: (prop: string) => styles.get(prop) ?? '',
    },
    showPopover: () => { popoverOpen = true },
    hidePopover: () => { popoverOpen = false },
    addEventListener: (type: string, fn: (event: { target: unknown }) => void) => {
      const list = listeners.get(type) || []
      list.push(fn)
      listeners.set(type, list)
    },
    triggerClick(target: unknown = null) {
      for (const fn of listeners.get('click') || []) fn({ target })
    },
    isPopoverOpen: () => popoverOpen,
  }
  return element
}

describe('createGlobalToastController', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('auto-dismisses a normal toast and never resurrects it on unrelated DOM updates', () => {
    const fakeRoot = { querySelectorAll: () => [] } as unknown as ParentNode
    const controller = createGlobalToastController(fakeRoot)
    const toast = makeFakeToast('投递已创建')

    controller.processToast(toast as unknown as HTMLElement)
    expect(toast.dataset.globalToast).toBe('open')
    expect(toast.dataset.globalToastTone).toBe('success')
    expect(toast.isPopoverOpen()).toBe(true)

    // Simulate Vue rewriting className back to 'feedback' while toast is open.
    toast.setClasses(['feedback'])
    expect(toast.dataset.globalToast).toBe('open')

    vi.advanceTimersByTime(TOAST_DURATION_MS.normal)
    expect(toast.dataset.globalToast).toBe('closed')
    expect(toast.isPopoverOpen()).toBe(false)
    expect(toast.style.getPropertyValue('display')).toBe('none')

    // Re-processing the same dismissed toast must NOT re-open it.
    controller.processToast(toast as unknown as HTMLElement)
    expect(toast.dataset.globalToast).toBe('closed')
    expect(toast.isPopoverOpen()).toBe(false)

    // Updating the toast text opens a fresh toast cleanly.
    toast.textContent = '投递已更新'
    controller.processToast(toast as unknown as HTMLElement)
    expect(toast.dataset.globalToast).toBe('open')
    expect(toast.isPopoverOpen()).toBe(true)
  })

  it('keeps action toasts open longer and dismisses on click', () => {
    const fakeRoot = { querySelectorAll: () => [] } as unknown as ParentNode
    const controller = createGlobalToastController(fakeRoot)
    const toast = makeFakeToast('投递已删除 撤销删除', { hasButton: true })

    controller.processToast(toast as unknown as HTMLElement)
    expect(toast.dataset.globalToast).toBe('open')

    vi.advanceTimersByTime(TOAST_DURATION_MS.normal + 200)
    expect(toast.dataset.globalToast).toBe('open')

    toast.triggerClick(null)
    expect(toast.dataset.globalToast).toBe('closed')
    expect(toast.isPopoverOpen()).toBe(false)
  })

  it('uses error tone and longer duration for danger toasts', () => {
    const fakeRoot = { querySelectorAll: () => [] } as unknown as ParentNode
    const controller = createGlobalToastController(fakeRoot)
    const toast = makeFakeToast('保存失败', { classes: ['feedback', 'danger'] })

    controller.processToast(toast as unknown as HTMLElement)
    expect(toast.dataset.globalToastTone).toBe('danger')

    vi.advanceTimersByTime(TOAST_DURATION_MS.normal + 100)
    expect(toast.dataset.globalToast).toBe('open')

    vi.advanceTimersByTime(TOAST_DURATION_MS.error - TOAST_DURATION_MS.normal)
    expect(toast.dataset.globalToast).toBe('closed')
  })
})
