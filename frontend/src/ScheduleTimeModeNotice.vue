<script setup lang="ts">
import AppIcon from './AppIcon.vue'

defineProps<{ mode: 'point' | 'range'; detected?: boolean; selectable?: boolean }>()
const emit = defineEmits<{ select: [mode: 'point' | 'range'] }>()
</script>

<template>
  <aside class="time-mode-notice" :class="`is-${mode}`" role="note" aria-live="polite">
    <span class="notice-icon" aria-hidden="true">
      <AppIcon name="alert-triangle" :size="17" />
    </span>
    <div class="notice-copy">
      <strong>{{ detected ? '请核对 AI 识别的时间类型' : '请先区分时间点与时间段' }}</strong>
      <p>选错会影响小组时间轴和后续自动安排，请根据通知原文确认。</p>
      <div class="mode-examples" :role="selectable ? 'group' : undefined" :aria-label="selectable ? '选择日程时间类型' : undefined">
        <button v-if="selectable" type="button" :class="{ active: mode === 'point' }" :aria-pressed="mode === 'point'" @click="emit('select', 'point')">
          <b>时间点</b>
          <small>明确在某一时刻发生，例如“9 月 25 日 14:00 面试”；会进入小组时间轴。</small>
        </button>
        <span v-else :class="{ active: mode === 'point' }">
          <b>时间点</b>
          <small>明确在某一时刻发生，例如“9 月 25 日 14:00 面试”；会进入小组时间轴。</small>
        </span>
        <button v-if="selectable" type="button" :class="{ active: mode === 'range' }" :aria-pressed="mode === 'range'" @click="emit('select', 'range')">
          <b>时间段</b>
          <small>在截止前任选时间完成，例如“9 月 25–27 日完成测评”；用于后续安排，不作为固定时间点。</small>
        </button>
        <span v-else :class="{ active: mode === 'range' }">
          <b>时间段</b>
          <small>在截止前任选时间完成，例如“9 月 25–27 日完成测评”；用于后续安排，不作为固定时间点。</small>
        </span>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.time-mode-notice {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr);
  gap: 12px;
  padding: 13px 14px;
  border: 1px solid color-mix(in srgb, var(--color-warning) 32%, var(--color-border));
  border-left: 3px solid var(--color-warning);
  border-radius: var(--radius-md);
  color: var(--color-foreground);
  background: color-mix(in srgb, var(--color-warning) 7%, var(--color-card));
}
.notice-icon {
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  border-radius: var(--radius-sm);
  color: var(--color-warning);
  background: color-mix(in srgb, var(--color-warning) 14%, var(--color-card));
}
.notice-copy {
  display: grid;
  min-width: 0;
  gap: 4px;
}
.notice-copy > strong {
  font-size: 13px;
  font-weight: 650;
  color: var(--color-foreground);
}
.notice-copy > p {
  margin: 0;
  color: var(--color-muted-foreground);
  font-size: 12px;
  line-height: 1.5;
}
.mode-examples {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 6px;
}
.mode-examples > :is(span, button) {
  display: grid;
  min-width: 0;
  gap: 3px;
  padding: 9px 11px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  color: var(--color-foreground);
  background: var(--color-card);
  font: inherit;
  text-align: left;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.mode-examples > button {
  cursor: pointer;
}
.mode-examples > button:hover {
  border-color: var(--color-border-strong);
  background: var(--color-surface-subtle);
}
.mode-examples > button:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.mode-examples > .active {
  border-color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 7%, var(--color-card));
  box-shadow: inset 3px 0 0 var(--color-primary);
}
.mode-examples b {
  font-size: 12px;
  font-weight: 650;
}
.mode-examples > .active b {
  color: var(--color-primary);
}
.mode-examples small {
  color: var(--color-muted-foreground);
  font-size: 11px;
  font-weight: 400;
  line-height: 1.45;
}
@media (max-width: 620px) {
  .time-mode-notice {
    grid-template-columns: 1fr;
  }
  .notice-icon {
    width: 28px;
    height: 28px;
  }
  .mode-examples {
    grid-template-columns: 1fr;
  }
}
</style>
