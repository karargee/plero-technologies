<script setup lang="ts">
// A candlestick chart that draws itself behind the hero: candles grow one by one, a glowing price line follows,
// and the last price pulses. Made in code, so it is sharp on every screen. Still for visitors who ask for less motion.
const W = 1200
const H = 360
const N = 34

// The same rising market on every visit (a seeded random walk), so the page never jumps between loads.
let seed = 7
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const raw: { o: number; c: number; h: number; l: number }[] = []
let price = 100
for (let i = 0; i < N; i++) {
  const o = price
  const c = o + (rand() - 0.38) * 6
  raw.push({ o, c, h: Math.max(o, c) + rand() * 3, l: Math.min(o, c) - rand() * 3 })
  price = c
}
const hi = Math.max(...raw.map((x) => x.h))
const lo = Math.min(...raw.map((x) => x.l))
const y = (v: number) => 30 + ((hi - v) / (hi - lo)) * (H - 60)
const step = W / N
const candles = raw.map((x, i) => ({
  x: i * step + step / 2,
  top: y(Math.max(x.o, x.c)),
  bottom: y(Math.min(x.o, x.c)),
  high: y(x.h),
  low: y(x.l),
  up: x.c >= x.o,
}))
const line = candles.map((c, i) => `${i ? 'L' : 'M'}${c.x.toFixed(1)} ${(raw[i]!.up ? c.top : c.bottom).toFixed(1)}`).join(' ')
const last = candles.at(-1)!
const lastY = raw.at(-1)!.c >= raw.at(-1)!.o ? last.top : last.bottom
</script>

<template>
  <svg class="hero-chart" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="hc-line" x1="0" x2="1">
        <stop offset="0" stop-color="#8ee0b9" stop-opacity="0" />
        <stop offset="0.5" stop-color="#8ee0b9" stop-opacity="0.7" />
        <stop offset="1" stop-color="#b9bcff" />
      </linearGradient>
      <linearGradient id="hc-fade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#8ee0b9" stop-opacity="0.18" />
        <stop offset="1" stop-color="#8ee0b9" stop-opacity="0" />
      </linearGradient>
    </defs>
    <g class="hero-chart__candles">
      <g v-for="(c, i) in candles" :key="i" class="hc-candle" :class="c.up ? 'up' : 'down'" :style="{ '--i': i, transformOrigin: `${c.x}px ${(c.top + c.bottom) / 2}px` }">
        <line :x1="c.x" :x2="c.x" :y1="c.high" :y2="c.low" />
        <rect :x="c.x - step * 0.28" :y="c.top" :width="step * 0.56" :height="Math.max(2, c.bottom - c.top)" rx="2" />
      </g>
    </g>
    <path class="hero-chart__area" :d="`${line} L${last.x} ${H} L${candles[0]!.x} ${H} Z`" fill="url(#hc-fade)" />
    <path class="hero-chart__line" :d="line" pathLength="1" fill="none" stroke="url(#hc-line)" stroke-width="3.5" />
    <g class="hero-chart__now" :transform="`translate(${last.x} ${lastY})`">
      <circle r="14" class="pulse" />
      <circle r="5" class="dot" />
    </g>
  </svg>
</template>

<style scoped>
.hero-chart {
  position: absolute;
  inset: auto 0 6% 0;
  width: 100%;
  height: 46%;
  z-index: -1;
  opacity: 0.85;
  mask-image: linear-gradient(90deg, transparent 0%, #000 30%, #000 96%, transparent 100%);
  pointer-events: none;
}
.hc-candle line {
  stroke-width: 1.5;
}
.hc-candle.up line,
.hc-candle.up rect {
  stroke: #34d399;
  fill: rgb(52 211 153 / 0.55);
}
.hc-candle.down line,
.hc-candle.down rect {
  stroke: #ff6b81;
  fill: rgb(255 107 129 / 0.45);
}
.hc-candle {
  opacity: 0;
  animation: hc-grow 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
  animation-delay: calc(0.4s + var(--i) * 60ms);
}
@keyframes hc-grow {
  from {
    opacity: 0;
    transform: scaleY(0.1);
  }
  to {
    opacity: 1;
    transform: scaleY(1);
  }
}
.hero-chart__line {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: hc-draw 2.6s ease-out 0.6s forwards;
  filter: drop-shadow(0 0 6px rgb(142 224 185 / 0.6));
}
@keyframes hc-draw {
  to {
    stroke-dashoffset: 0;
  }
}
.hero-chart__area {
  opacity: 0;
  animation: hc-in 1.2s ease 2.4s forwards;
}
.hero-chart__now {
  opacity: 0;
  animation: hc-in 0.4s ease 3s forwards;
}
@keyframes hc-in {
  to {
    opacity: 1;
  }
}
.dot {
  fill: #b9bcff;
}
.pulse {
  fill: rgb(185 188 255 / 0.35);
  transform-box: fill-box;
  transform-origin: center;
  animation: hc-pulse 2s ease-out 3.2s infinite;
}
@keyframes hc-pulse {
  from {
    transform: scale(0.4);
    opacity: 1;
  }
  to {
    transform: scale(1.8);
    opacity: 0;
  }
}
@media (max-width: 860px) {
  .hero-chart {
    /* On a phone the calculator sits under the text, so the chart goes behind the headline instead. */
    inset: 150px 0 auto 0;
    height: 300px;
    opacity: 0.5;
  }
}
@media (prefers-reduced-motion: reduce) {
  .hc-candle,
  .hero-chart__area,
  .hero-chart__now {
    animation: none;
    opacity: 1;
  }
  .hero-chart__line {
    animation: none;
    stroke-dashoffset: 0;
  }
  .pulse {
    animation: none;
  }
}
</style>
