<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { createGlobalToastController } from './globalToastController'

let controller: ReturnType<typeof createGlobalToastController> | null = null

onMounted(() => {
  controller = createGlobalToastController(document.body)
  controller.start()
})

onBeforeUnmount(() => {
  controller?.stop()
  controller = null
})
</script>

<template></template>

<style>
[data-global-toast="open"],
[data-global-toast="open"]:popover-open {
  position: fixed !important;
  inset: auto !important;
  top: 20px !important;
  left: 50% !important;
  right: auto !important;
  bottom: auto !important;
  z-index: 10000 !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 10px !important;
  width: max-content !important;
  max-width: min(520px, calc(100vw - 32px)) !important;
  margin: 0 !important;
  padding: 10px 16px !important;
  transform: translateX(-50%) !important;
  border: 1px solid color-mix(in srgb, var(--color-success) 34%, var(--color-border)) !important;
  border-left: 3px solid var(--color-success) !important;
  border-radius: var(--radius-md, 8px) !important;
  color: var(--color-success) !important;
  background: color-mix(in srgb, var(--color-success) 10%, var(--color-card)) !important;
  box-shadow: var(--shadow-lg) !important;
  font-size: 13px !important;
  font-weight: 500 !important;
  line-height: 1.4 !important;
  text-align: center !important;
  cursor: pointer !important;
  animation: global-toast-enter 160ms ease-out !important;
}

[data-global-toast="open"][data-global-toast-tone="danger"],
[data-global-toast="open"][data-global-toast-tone="danger"]:popover-open {
  border-color: color-mix(in srgb, var(--color-destructive) 36%, var(--color-border)) !important;
  border-left-color: var(--color-destructive) !important;
  color: var(--color-destructive) !important;
  background: color-mix(in srgb, var(--color-destructive) 10%, var(--color-card)) !important;
}

[data-global-toast="open"] button {
  margin-left: 4px !important;
}

[data-global-toast="closed"],
[data-global-toast="closed"]:popover-open {
  display: none !important;
}

@keyframes global-toast-enter {
  from {
    opacity: 0;
    transform: translate(-50%, -8px);
  }
  to {
    opacity: 1;
    transform: translate(-50%, 0);
  }
}
</style>
