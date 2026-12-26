<script setup lang="ts">
// A thin bar along the top of the page that fills as the visitor scrolls.
const bar = ref<HTMLElement | null>(null)
let frame = 0
function update() {
  frame = 0
  const el = document.documentElement
  const max = el.scrollHeight - el.clientHeight
  bar.value?.style.setProperty('--p', String(max > 0 ? el.scrollTop / max : 0))
}
const onScroll = () => {
  if (!frame) frame = requestAnimationFrame(update)
}
onMounted(() => {
  update()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll)
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
  cancelAnimationFrame(frame)
})
</script>

<template>
  <div ref="bar" class="progress" aria-hidden="true" />
</template>

<style scoped>
.progress {
  position: fixed;
  inset: 0 0 auto 0;
  height: 3px;
  z-index: 200;
  transform-origin: 0 50%;
  transform: scaleX(var(--p, 0));
  background: linear-gradient(90deg, #6c70d1, #8ee0b9);
  box-shadow: 0 0 8px rgb(142 224 185 / 0.6);
  pointer-events: none;
}
</style>
