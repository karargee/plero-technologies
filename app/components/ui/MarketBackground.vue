<script setup lang="ts">
// Moving background: candles drift past with a glowing price line and floating lights.
// Decoration only. It pauses when off screen, and stands still for people who prefer less motion.
const canvas = ref<HTMLCanvasElement>()
let stop = () => {}

onMounted(() => {
  const el = canvas.value!
  const g = el.getContext('2d')
  if (!g) return
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let w = 0
  let h = 0
  let raf = 0
  let shown = false
  let shift = 0
  let before = 0
  const GAP = 26

  // A smooth made-up price, so the picture never repeats or jumps.
  const price = (i: number) =>
    0.5 + 0.2 * Math.sin(i * 0.11) + 0.12 * Math.sin(i * 0.31 + 1.3) + 0.06 * Math.sin(i * 0.83 + 0.6) + 0.04 * Math.sin(i * 1.9)
  const lights = Array.from({ length: 26 }, (_, i) => ({ x: (i * 0.618) % 1, y: (i * 0.377) % 1, r: 1 + (i % 3), s: 0.2 + (i % 5) * 0.12 }))

  function draw(now: number) {
    g!.clearRect(0, 0, w, h)
    const first = Math.floor(shift / GAP)
    const y = (v: number) => h * (0.92 - v * 0.8)
    const x = (i: number) => i * GAP - shift
    for (let i = first; i <= first + w / GAP + 1; i++) {
      const a = price(i)
      const b = price(i + 1)
      const up = b >= a
      const wick = 0.03 + 0.02 * Math.abs(Math.sin(i * 2.7))
      const fade = 0.1 + 0.45 * Math.min(1, Math.max(0, x(i) / w))
      g!.fillStyle = up ? `rgba(142,224,185,${fade})` : `rgba(201,155,242,${fade * 0.8})`
      g!.fillRect(x(i) + 6, y(Math.max(a, b) + wick), 1.5, y(Math.min(a, b) - wick) - y(Math.max(a, b) + wick))
      g!.fillRect(x(i), y(Math.max(a, b)), 13, Math.max(3, Math.abs(y(a) - y(b))))
    }
    g!.beginPath()
    for (let px = 0; px <= w + 8; px += 8) {
      const i = (px + shift) / GAP
      const v = (price(i - 2) + price(i) + price(i + 2)) / 3 + 0.13
      if (px) g!.lineTo(px, y(v))
      else g!.moveTo(px, y(v))
    }
    g!.strokeStyle = 'rgba(169,172,255,.75)'
    g!.lineWidth = 2
    g!.shadowColor = '#8f93ff'
    g!.shadowBlur = 14
    g!.stroke()
    g!.shadowBlur = 0
    for (const l of lights) {
      const ly = (((l.y - (now / 60000) * l.s) % 1) + 1) % 1
      g!.globalAlpha = 0.25 + 0.25 * Math.sin(now / 900 + l.x * 20)
      g!.fillStyle = '#fff'
      g!.beginPath()
      g!.arc(l.x * w, ly * h, l.r, 0, 7)
      g!.fill()
    }
    g!.globalAlpha = 1
  }

  function frame(now: number) {
    raf = 0
    if (!shown || document.hidden) return
    shift += Math.min(50, now - before) * 0.018
    before = now
    draw(now)
    raf = requestAnimationFrame(frame)
  }
  function run() {
    if (still.matches) draw(0)
    else if (!raf) {
      before = performance.now()
      raf = requestAnimationFrame(frame)
    }
  }
  function size() {
    const ratio = Math.min(devicePixelRatio, 2)
    w = el.clientWidth
    h = el.clientHeight
    el.width = w * ratio
    el.height = h * ratio
    g!.setTransform(ratio, 0, 0, ratio, 0, 0)
    draw(performance.now())
  }

  const resize = new ResizeObserver(size)
  resize.observe(el)
  const seen = new IntersectionObserver(([e]) => {
    shown = e!.isIntersecting
    if (shown) run()
  })
  seen.observe(el)
  document.addEventListener('visibilitychange', run)
  stop = () => {
    cancelAnimationFrame(raf)
    shown = false
    resize.disconnect()
    seen.disconnect()
    document.removeEventListener('visibilitychange', run)
  }
})
onBeforeUnmount(() => stop())
</script>

<template>
  <canvas ref="canvas" class="market-bg" aria-hidden="true" />
</template>

<style scoped>
.market-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  -webkit-mask-image: linear-gradient(90deg, transparent 42%, #000 82%);
  mask-image: linear-gradient(90deg, transparent 42%, #000 82%);
}
@media (max-width: 700px) {
  .market-bg {
    opacity: 0.5;
    -webkit-mask-image: none;
    mask-image: none;
  }
}
</style>
