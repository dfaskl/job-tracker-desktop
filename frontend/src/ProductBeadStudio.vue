<script setup lang="ts">
const studioSrc = '/bead-studio/index.html'
</script>

<template>
  <section class="bead-studio-page" aria-label="豆格工坊">
    <iframe
      :src="studioSrc"
      class="bead-studio-frame"
      title="豆格工坊 · 拼豆图纸制作"
    ></iframe>
  </section>
</template>

<style scoped>
.bead-studio-page {
  display: flex;
  width: 100%;
  height: 100%;
  min-height: calc(100dvh - 36px);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  overflow: hidden;
  background: var(--color-card);
}

.bead-studio-frame {
  display: block;
  width: 100%;
  height: 100%;
  flex: 1;
  border: 0;
  background: #f6f4ef;
}

@media (max-width: 820px) {
  .bead-studio-page {
    min-height: calc(100dvh - 114px - env(safe-area-inset-bottom));
    height: calc(100dvh - 114px - env(safe-area-inset-bottom));
    border: 0;
    border-radius: 0;
  }
}
</style>
