<script setup lang="ts">
withDefaults(defineProps<{
  label?: string
  layout?: 'list' | 'metrics' | 'columns'
  count?: number
}>(), { label: '正在加载', layout: 'list', count: 4 })
</script>

<template>
  <div class="workspace-skeleton" :class="`layout-${layout}`" role="status" :aria-label="label" aria-live="polite" aria-busy="true">
    <span class="skeleton-label">{{ label }}…</span>
    <div v-for="item in count" :key="item" class="skeleton-item" aria-hidden="true">
      <span class="skeleton-line heading"></span>
      <span class="skeleton-line"></span>
      <span class="skeleton-line short"></span>
    </div>
  </div>
</template>

<style scoped>
.workspace-skeleton {
  display: grid;
  gap: var(--space-md);
  width: 100%;
  padding-block: var(--space-md);
}
.skeleton-label { color: var(--color-muted-foreground); font-size: 13px; }
.skeleton-item {
  display: grid;
  align-content: start;
  gap: 12px;
  min-width: 0;
  padding: var(--workspace-panel-padding);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-card);
}
.skeleton-line {
  display: block;
  width: 85%;
  height: 10px;
  border-radius: var(--radius-sm);
  background: var(--color-muted);
}
.skeleton-line.heading { width: 42%; height: 18px; margin-bottom: 4px; }
.skeleton-line.short { width: 60%; }
.layout-metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.layout-columns { grid-template-columns: repeat(2, minmax(0, 1fr)); }
:is(.layout-metrics, .layout-columns) .skeleton-label { grid-column: 1 / -1; }
.layout-columns .skeleton-item { min-height: 240px; }
@media (prefers-reduced-motion: no-preference) {
  .skeleton-line { animation: skeleton-breathe 1.5s ease-in-out infinite alternate; }
  @keyframes skeleton-breathe { to { opacity: .45; } }
}
@media (max-width: 600px) {
  .layout-metrics, .layout-columns { grid-template-columns: minmax(0, 1fr); }
  .layout-columns .skeleton-item { min-height: 120px; }
}
</style>
