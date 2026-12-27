<script setup lang="ts">
// Plero's customers on a world map. Only approved reviews put a city on it: each one draws a glowing line from
// Plero in Jos to the reviewer's city, with a pulsing pin. With no reviews yet, only Plero's own pin shows.
import { worldDots } from '~/data/worldDots'
import { cities, placeOf } from '~/data/cities'

const props = defineProps<{ reviews: { location?: string | null; name: string }[] }>()

const CELL = 10
const { step, top, rows } = worldDots
const W = rows[0]!.length * CELL
const H = rows.length * CELL
const at = ([lat, lon]: [number, number]) => ({ x: ((lon + 180) / step) * CELL, y: ((top - lat) / step) * CELL })

const dots = rows.flatMap((row, r) => [...row].map((c, k) => (c === '1' ? { x: k * CELL + CELL / 2, y: r * CELL + CELL / 2 } : null)).filter(Boolean)) as { x: number; y: number }[]
const home = at(cities.jos!)

// One pin per city, however many reviews come from it.
const places = computed(() => {
  const seen = new Map<string, { name: string; x: number; y: number; count: number }>()
  for (const r of props.reviews) {
    const p = placeOf(r.location)
    if (!p) continue
    const old = seen.get(p.name)
    if (old) old.count++
    else seen.set(p.name, { name: p.name, ...at(p.at), count: 1 })
  }
  return [...seen.values()]
})
// A curved line from Jos to each city, bowing upwards.
const arc = (p: { x: number; y: number }) => {
  const mx = (home.x + p.x) / 2
  const lift = Math.min(160, Math.hypot(p.x - home.x, p.y - home.y) * 0.35)
  return `M${home.x} ${home.y} Q${mx} ${Math.min(home.y, p.y) - lift} ${p.x} ${p.y}`
}
const countries = computed(() => places.value.length)
</script>

<template>
  <figure class="map">
    <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="places.length ? `World map with Plero customers in ${places.map((p) => p.name).join(', ')}` : 'World map with Plero in Jos, Nigeria'">
      <defs>
        <linearGradient id="cm-arc" x1="0" x2="1">
          <stop offset="0" stop-color="#8ee0b9" />
          <stop offset="1" stop-color="#b9bcff" />
        </linearGradient>
      </defs>
      <g class="land">
        <circle v-for="(d, i) in dots" :key="i" :cx="d.x" :cy="d.y" r="2.4" />
      </g>
      <g v-for="(p, i) in places" :key="p.name" class="route" :style="{ '--i': i }">
        <path :d="arc(p)" pathLength="1" class="route__line" />
        <path :d="arc(p)" pathLength="1" class="route__spark" />
        <g :transform="`translate(${p.x} ${p.y})`" class="pin">
          <circle r="16" class="pin__pulse" />
          <circle r="6" class="pin__dot" />
          <text y="-14" text-anchor="middle" class="pin__name">{{ p.name }}</text>
        </g>
      </g>
      <g :transform="`translate(${home.x} ${home.y})`" class="pin pin--home">
        <circle r="22" class="pin__pulse" />
        <circle r="8" class="pin__dot" />
        <text y="30" text-anchor="middle" class="pin__name">Plero · Jos, Nigeria</text>
      </g>
    </svg>
    <figcaption v-if="places.length">
      <b>{{ reviews.length }}</b> happy {{ reviews.length === 1 ? 'customer' : 'customers' }} in <b>{{ countries }}</b> {{ countries === 1 ? 'place' : 'places' }}, from real reviews.
    </figcaption>
    <figcaption v-else>Every approved review puts its city on this map. Traded with Plero? Write a review and put yours on it.</figcaption>
  </figure>
</template>

<style scoped>
.map {
  margin: 0 0 clamp(28px, 4vw, 44px);
  padding: clamp(14px, 2.5vw, 26px);
  border-radius: var(--radius-lg);
  background: radial-gradient(70% 90% at 50% 30%, var(--navy-800), var(--navy-950));
  color: #fff;
  overflow: hidden;
}
svg {
  display: block;
  width: 100%;
  height: auto;
}
.land circle {
  fill: rgb(201 203 242 / 0.28);
}
.route__line {
  fill: none;
  stroke: url(#cm-arc);
  stroke-width: 2.5;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: cm-draw 1.6s ease-out forwards;
  animation-delay: calc(0.3s + var(--i) * 0.25s);
  opacity: 0.85;
}
.route__spark {
  fill: none;
  stroke: #fff;
  stroke-width: 4;
  stroke-linecap: round;
  stroke-dasharray: 0.03 0.97;
  stroke-dashoffset: 1;
  animation: cm-spark 2.6s linear infinite;
  animation-delay: calc(2s + var(--i) * 0.4s);
  filter: drop-shadow(0 0 6px #8ee0b9);
}
@keyframes cm-draw {
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes cm-spark {
  to {
    stroke-dashoffset: 0;
  }
}
.pin__dot {
  fill: #8ee0b9;
  stroke: #fff;
  stroke-width: 2;
}
.pin--home .pin__dot {
  fill: #b9bcff;
}
.pin__pulse {
  fill: rgb(142 224 185 / 0.35);
  transform-box: fill-box;
  transform-origin: center;
  animation: cm-pulse 2.2s ease-out infinite;
}
.pin--home .pin__pulse {
  fill: rgb(185 188 255 / 0.4);
}
@keyframes cm-pulse {
  from {
    transform: scale(0.4);
    opacity: 1;
  }
  to {
    transform: scale(2);
    opacity: 0;
  }
}
.pin__name {
  fill: #fff;
  font: 600 15px var(--font-display);
  paint-order: stroke;
  stroke: var(--navy-950);
  stroke-width: 4px;
}
figcaption {
  margin-top: 10px;
  text-align: center;
  font-size: 15px;
  color: rgb(255 255 255 / 0.78);
}
figcaption b {
  color: #8ee0b9;
}
@media (max-width: 600px) {
  .pin__name {
    font-size: 26px;
    stroke-width: 6px;
  }
  .land circle {
    r: 3;
  }
}
@media (prefers-reduced-motion: reduce) {
  .route__line {
    animation: none;
    stroke-dashoffset: 0;
  }
  .route__spark,
  .pin__pulse {
    animation: none;
    display: none;
  }
}
</style>
