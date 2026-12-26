<script setup lang="ts">
// Money moving between the visitor's bank, Plero and Deriv. Coins run along the paths: to Deriv for a deposit,
// back to the bank for a withdrawal. Still for visitors who ask for less motion.
const props = defineProps<{ flow: 'deposit' | 'withdraw' }>()
const back = computed(() => props.flow === 'withdraw')
const coins = [0, 1, 2]
// The two links, drawn as gentle curves. A withdrawal runs them backwards.
const left = 'M150 110 C 230 40, 330 40, 410 110'
const right = 'M490 110 C 570 40, 670 40, 750 110'
const leftBack = 'M410 110 C 330 180, 230 180, 150 110'
const rightBack = 'M750 110 C 670 180, 570 180, 490 110'
</script>

<template>
  <figure class="flow" :aria-label="back ? 'Withdrawal: from your Deriv account, through Plero, to your Nigerian bank in Naira' : 'Deposit: from your Nigerian bank in Naira, through Plero, to your Deriv account'">
    <svg viewBox="0 0 900 220" role="img" aria-hidden="true">
      <defs>
        <linearGradient id="mf-path" x1="0" x2="1">
          <stop offset="0" stop-color="#6c70d1" />
          <stop offset="1" stop-color="#8ee0b9" />
        </linearGradient>
        <radialGradient id="mf-glow">
          <stop offset="0" stop-color="#b9bcff" stop-opacity="0.45" />
          <stop offset="1" stop-color="#b9bcff" stop-opacity="0" />
        </radialGradient>
      </defs>

      <path :d="back ? leftBack : left" class="track" />
      <path :d="back ? rightBack : right" class="track" />
      <path :d="back ? leftBack : left" class="track track--live" />
      <path :d="back ? rightBack : right" class="track track--live" />

      <!-- Coins along each link, staggered. -->
      <g v-for="k in coins" :key="`${flow}-${k}`" class="coin">
        <circle r="9" fill="#fbbf24" stroke="#fff3c4" stroke-width="2">
          <animateMotion :dur="'2.4s'" :begin="`${k * 0.8}s`" repeatCount="indefinite" :path="back ? rightBack : left" />
        </circle>
        <circle r="9" fill="#34d399" stroke="#d1fae5" stroke-width="2">
          <animateMotion :dur="'2.4s'" :begin="`${k * 0.8 + 0.4}s`" repeatCount="indefinite" :path="back ? leftBack : right" />
        </circle>
      </g>

      <!-- The three stops. -->
      <g v-for="(n, i) in [
        { x: 110, label: 'Your bank', sub: 'Naira ₦', sign: '₦' },
        { x: 450, label: 'Plero', sub: 'Deriv payment agent', sign: 'P' },
        { x: 790, label: 'Deriv', sub: 'Your account $', sign: '$' },
      ]" :key="n.label" class="node" :class="{ 'node--mid': i === 1 }" :transform="`translate(${n.x} 110)`">
        <circle r="62" fill="url(#mf-glow)" class="halo" />
        <circle r="40" class="disc" />
        <text class="sign" text-anchor="middle" dy="0.36em">{{ n.sign }}</text>
        <text class="label" text-anchor="middle" y="68">{{ n.label }}</text>
        <text class="sub" text-anchor="middle" y="88">{{ n.sub }}</text>
      </g>
    </svg>
    <figcaption>{{ back ? 'Withdraw: Deriv → Plero → your bank, in Naira' : 'Deposit: your bank → Plero → Deriv, in minutes' }}</figcaption>
  </figure>
</template>

<style scoped>
.flow {
  margin: 0 0 clamp(28px, 4vw, 44px);
  padding: 18px 12px 14px;
  border-radius: var(--radius-lg);
  background: rgb(255 255 255 / 0.04);
  border: 1px solid rgb(255 255 255 / 0.1);
}
svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
.track {
  fill: none;
  stroke: rgb(255 255 255 / 0.12);
  stroke-width: 3;
}
.track--live {
  stroke: url(#mf-path);
  stroke-dasharray: 10 14;
  animation: mf-dash 1.2s linear infinite;
}
@keyframes mf-dash {
  to {
    stroke-dashoffset: -24;
  }
}
.disc {
  fill: var(--navy-800);
  stroke: rgb(255 255 255 / 0.25);
  stroke-width: 2;
}
.node--mid .disc {
  fill: var(--indigo-600);
  stroke: #b9bcff;
}
.halo {
  transform-box: fill-box;
  transform-origin: center;
  animation: mf-breathe 3s ease-in-out infinite;
}
.node--mid .halo {
  animation-duration: 2s;
}
@keyframes mf-breathe {
  50% {
    transform: scale(1.15);
    opacity: 0.6;
  }
}
.sign {
  fill: #fff;
  font: 700 30px var(--font-display);
}
.label {
  fill: #fff;
  font: 600 17px var(--font-display);
}
.sub {
  fill: rgb(255 255 255 / 0.6);
  font: 500 13px var(--font-body, Inter, sans-serif);
}
figcaption {
  margin-top: 6px;
  text-align: center;
  font-size: 14px;
  color: rgb(255 255 255 / 0.7);
}
@media (prefers-reduced-motion: reduce) {
  .coin {
    display: none;
  }
  .track--live,
  .halo {
    animation: none;
  }
}
</style>
