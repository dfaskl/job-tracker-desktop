<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'

const props = withDefaults(defineProps<{
  label: string
  actionLabel?: string
  undoLabel?: string
  progressBar?: boolean
  windowMs: number
  pending?: boolean
  disabled?: boolean
  submitting?: boolean
}>(), { undoLabel: '撤销' })

const emit = defineEmits<{ press: []; undo: []; expire: [] }>()
let timer = 0

function stop() {
  if (!timer) return
  window.clearTimeout(timer)
  timer = 0
}

function start() {
  stop()
  if (!props.pending || props.submitting) return
  timer = window.setTimeout(() => {
    timer = 0
    emit('expire')
  }, props.windowMs)
}

watch(() => [props.pending, props.submitting] as const, start, { immediate: true })
onBeforeUnmount(stop)
</script>

<template>
  <button
    type="button"
    class="mail-fuse"
    :class="{ 'is-pending': pending }"
    :disabled="submitting || (!pending && disabled)"
    :aria-label="submitting ? '正在处理邮件' : pending ? undoLabel : actionLabel || label"
    :title="submitting ? '正在处理邮件' : pending ? undoLabel : actionLabel || label"
    @click="pending ? emit('undo') : emit('press')"
  >
    <span v-if="submitting">处理中…</span>
    <template v-else-if="pending">
      <span class="undo-label">{{ undoLabel }}</span>
      <span class="fuse-track" aria-hidden="true">
        <span class="fuse-fill" :style="{ animationDuration: windowMs + 'ms' }"></span>
      </span>
    </template>
    <slot v-else>{{ label }}</slot>
  </button>
</template>

<style scoped>
#app button.mail-fuse,
button.mail-fuse {
  position: relative;
  min-height: 34px;
  border-radius: var(--radius-md);
}
#app button.mail-fuse.is-pending,
button.mail-fuse.is-pending {
  min-width: 64px;
  padding: 4px 10px 8px;
  border: 1px solid color-mix(in srgb, var(--color-warning) 45%, var(--color-border));
  color: var(--color-foreground);
  background: var(--color-card);
  font-size: 12.5px;
}
.fuse-track {
  position: absolute;
  inset-inline: 8px;
  bottom: 4px;
  height: 3px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-foreground) 14%, transparent);
  pointer-events: none;
}
.fuse-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--color-warning);
  transform-origin: left center;
  animation: drain-fuse linear both;
}
.undo-label {
  font-weight: 600;
}
@keyframes drain-fuse {
  to { transform: scaleX(0); }
}
@media (prefers-reduced-motion: reduce) {
  .fuse-fill { animation-timing-function: steps(4, end); }
}
</style>
