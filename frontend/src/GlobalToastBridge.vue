<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'

const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>()
let observer: MutationObserver | null = null

function isToast(element: Element): element is HTMLElement {
  return element instanceof HTMLElement
    && !['true', 'pending'].includes(element.dataset.globalToast || '')
    && element.matches('p.success, p.danger, .feedback')
}

function supportsPopover(element: HTMLElement): element is HTMLElement & {
  showPopover: () => void
  hidePopover: () => void
} {
  return typeof element.showPopover === 'function' && typeof element.hidePopover === 'function'
}

function openToast(element: HTMLElement) {
  element.style.removeProperty('display')
  if (!supportsPopover(element)) return
  element.setAttribute('popover', 'manual')
  if (!element.matches(':popover-open')) element.showPopover()
}

function closeToast(element: HTMLElement) {
  if (supportsPopover(element) && element.isConnected && element.matches(':popover-open')) {
    element.hidePopover()
    return
  }
  element.style.setProperty('display', 'none', 'important')
}

function isErrorToast(element: HTMLElement) {
  return element.classList.contains('danger') || element.classList.contains('error')
}

function showToast(element: HTMLElement) {
  if (!element.textContent?.trim()) return
  const previous = timers.get(element)
  if (previous) clearTimeout(previous)
  element.dataset.globalToast = 'true'
  const destructive = isErrorToast(element)
  element.setAttribute('role', destructive ? 'alert' : 'status')
  element.setAttribute('aria-live', destructive ? 'assertive' : 'polite')
  element.classList.add('global-operation-toast')
  openToast(element)
  timers.set(element, setTimeout(() => {
    closeToast(element)
    element.dataset.globalToast = 'false'
    element.classList.remove('global-operation-toast')
    timers.delete(element)
  }, 3200))
}

function inspect(node: Node) {
  if (node instanceof Element) {
    if (isToast(node)) showToast(node)
    node.querySelectorAll('p.success, p.danger, .feedback').forEach(item => {
      if (isToast(item)) showToast(item)
    })
  }
  const parent = node.parentElement
  if (parent && parent.dataset.globalToast === 'true') {
    parent.dataset.globalToast = 'false'
    showToast(parent)
  }
}

onMounted(() => {
  document.querySelectorAll('p.success, p.danger, .feedback').forEach(item => {
    if (isToast(item)) showToast(item)
  })
  observer = new MutationObserver(records => records.forEach(record => inspect(record.target)))
  observer.observe(document.body, { childList: true, subtree: true, characterData: true })
})

onBeforeUnmount(() => {
  observer?.disconnect()
})
</script>

<template></template>

<style>
.global-operation-toast {
  position: fixed !important;
  top: 20px !important;
  left: 50% !important;
  right: auto !important;
  bottom: auto !important;
  z-index: 10000 !important;
  width: max-content !important;
  max-width: min(520px, calc(100vw - 32px)) !important;
  margin: 0 !important;
  padding: 10px 16px !important;
  transform: translateX(-50%) !important;
  border: 1px solid color-mix(in srgb, var(--color-success) 34%, var(--color-border)) !important;
  border-radius: var(--radius-md, 8px) !important;
  color: var(--color-success) !important;
  background: color-mix(in srgb, var(--color-success) 9%, var(--color-card)) !important;
  box-shadow: var(--shadow-lg) !important;
  font-size: 13px !important;
  font-weight: 500 !important;
  text-align: center !important;
}
.global-operation-toast.danger,
.global-operation-toast.error,
.global-operation-toast.feedback.danger,
.global-operation-toast.feedback.error {
  border-color: color-mix(in srgb, var(--color-destructive) 36%, var(--color-border)) !important;
  color: var(--color-destructive) !important;
  background: color-mix(in srgb, var(--color-destructive) 9%, var(--color-card)) !important;
}
.global-operation-toast button {
  margin-left: 10px !important;
}
</style>
