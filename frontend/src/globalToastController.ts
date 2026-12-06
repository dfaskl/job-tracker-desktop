export const TOAST_SELECTOR = 'p.success, p.danger, .feedback'

export const TOAST_DURATION_MS = {
  normal: 2200,
  error: 3800,
  action: 4500,
} as const

export function isErrorToastElement(element: HTMLElement): boolean {
  return element.classList.contains('danger') || element.classList.contains('error')
}

export function toastDurationFor(element: HTMLElement): number {
  if (element.querySelector('button, a')) return TOAST_DURATION_MS.action
  if (isErrorToastElement(element)) return TOAST_DURATION_MS.error
  return TOAST_DURATION_MS.normal
}

export function toastSignatureFor(element: HTMLElement): string {
  const text = (element.textContent || '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  const tone = isErrorToastElement(element) ? 'error' : 'normal'
  const hasAction = element.querySelector('button, a') ? 'action' : 'plain'
  return `${tone}|${hasAction}|${text}`
}

function supportsPopover(element: HTMLElement): element is HTMLElement & {
  showPopover: () => void
  hidePopover: () => void
} {
  return typeof element.showPopover === 'function' && typeof element.hidePopover === 'function'
}

export function createGlobalToastController(root: ParentNode = document.body) {
  const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>()
  const shownSignatures = new WeakMap<HTMLElement, string>()
  const boundClick = new WeakSet<HTMLElement>()
  let observer: MutationObserver | null = null

  function openPopover(element: HTMLElement) {
    element.style.removeProperty('display')
    if (!supportsPopover(element)) return
    if (element.getAttribute('popover') !== 'manual') {
      element.setAttribute('popover', 'manual')
    }
    try {
      if (!element.matches(':popover-open')) element.showPopover()
    } catch {
      // Ignore if element is detached or browser rejects top-layer show.
    }
  }

  function closePopover(element: HTMLElement) {
    if (supportsPopover(element) && element.isConnected) {
      try {
        if (element.matches(':popover-open')) element.hidePopover()
      } catch {
        // Ignore if already closed.
      }
    }
    element.style.setProperty('display', 'none', 'important')
  }

  function dismissToast(element: HTMLElement) {
    const previous = timers.get(element)
    if (previous) {
      clearTimeout(previous)
      timers.delete(element)
    }
    element.dataset.globalToast = 'closed'
    closePopover(element)
  }

  function bindClickDismiss(element: HTMLElement) {
    if (boundClick.has(element)) return
    boundClick.add(element)
    element.addEventListener('click', event => {
      const target = typeof Element !== 'undefined' && event.target instanceof Element ? event.target : null
      if (target?.closest('button, a')) return
      dismissToast(element)
    })
  }

  function processToast(element: HTMLElement) {
    const signature = toastSignatureFor(element)
    if (!signature) {
      if (element.dataset.globalToast === 'open') dismissToast(element)
      shownSignatures.delete(element)
      return
    }
    // Never resurrect a toast that was already shown and dismissed for the same message.
    if (shownSignatures.get(element) === signature) {
      if (element.dataset.globalToast === 'closed') {
        closePopover(element)
      }
      return
    }

    shownSignatures.set(element, signature)
    const previous = timers.get(element)
    if (previous) clearTimeout(previous)

    const destructive = isErrorToastElement(element)
    element.dataset.globalToast = 'open'
    element.dataset.globalToastTone = destructive ? 'danger' : 'success'
    element.setAttribute('role', destructive ? 'alert' : 'status')
    element.setAttribute('aria-live', destructive ? 'assertive' : 'polite')
    bindClickDismiss(element)
    openPopover(element)

    const duration = toastDurationFor(element)
    timers.set(element, setTimeout(() => {
      dismissToast(element)
    }, duration))
  }

  function inspectNode(node: Node) {
    if (node instanceof HTMLElement) {
      if (node.matches(TOAST_SELECTOR)) processToast(node)
      node.querySelectorAll<HTMLElement>(TOAST_SELECTOR).forEach(processToast)
      return
    }
    const parentToast = node.parentElement?.closest<HTMLElement>(TOAST_SELECTOR)
    if (parentToast) processToast(parentToast)
  }

  function handleMutations(records: MutationRecord[]) {
    for (const record of records) {
      if (record.type === 'characterData') {
        inspectNode(record.target)
        continue
      }
      if (record.type === 'childList') {
        record.addedNodes.forEach(inspectNode)
        if (record.target instanceof HTMLElement) {
          const toast = record.target.closest<HTMLElement>(TOAST_SELECTOR)
          if (toast) processToast(toast)
        }
      }
    }
  }

  function start() {
    root.querySelectorAll<HTMLElement>(TOAST_SELECTOR).forEach(processToast)
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(handleMutations)
      observer.observe(root, { childList: true, subtree: true, characterData: true })
    }
  }

  function stop() {
    observer?.disconnect()
    observer = null
  }

  return { start, stop, processToast, dismissToast, handleMutations }
}
