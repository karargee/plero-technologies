<script setup lang="ts">
// Plero's services circling the Plero mark, drawn in code. Two rings turn opposite ways; each coin stays upright.
const inner = [
  { sign: '₦', name: 'Naira', color: '#12805c' },
  { sign: '$', name: 'Deriv', color: '#ff444f' },
  { sign: '₮', name: 'USDT', color: '#26a17b' },
]
const outer = [
  { sign: 'A', name: 'Airtm', color: '#3b82f6' },
  { sign: '¥', name: 'China payments', color: '#d6342c' },
  { sign: '🎁', name: 'Gift cards', color: '#6a3fb5' },
]
</script>

<template>
  <div class="orbit" role="img" aria-label="Plero's services: Naira, Deriv, USDT, Airtm, China payments and gift cards">
    <div class="orbit__glow" aria-hidden="true" />
    <div class="orbit__ring orbit__ring--outer" aria-hidden="true">
      <span v-for="(c, i) in outer" :key="c.name" class="coin" :style="{ '--a': `${(360 / outer.length) * i}deg`, '--c': c.color }"><b>{{ c.sign }}</b></span>
    </div>
    <div class="orbit__ring orbit__ring--inner" aria-hidden="true">
      <span v-for="(c, i) in inner" :key="c.name" class="coin" :style="{ '--a': `${(360 / inner.length) * i + 30}deg`, '--c': c.color }"><b>{{ c.sign }}</b></span>
    </div>
    <div class="orbit__core" aria-hidden="true"><LogoMark :size="64" /></div>
  </div>
</template>

<style scoped>
.orbit {
  --size: min(360px, 80vw);
  position: relative;
  width: var(--size);
  aspect-ratio: 1;
  margin: 28px auto 0;
}
.orbit__glow {
  position: absolute;
  inset: 22%;
  border-radius: 50%;
  background: radial-gradient(circle, rgb(108 112 209 / 0.35), transparent 70%);
  filter: blur(10px);
  animation: orbit-breathe 4s ease-in-out infinite;
}
@keyframes orbit-breathe {
  50% {
    transform: scale(1.12);
    opacity: 0.7;
  }
}
.orbit__ring {
  position: absolute;
  border-radius: 50%;
  border: 1.5px dashed rgb(76 79 166 / 0.3);
  animation: orbit-spin 40s linear infinite;
}
.orbit__ring--outer {
  inset: 0;
}
.orbit__ring--inner {
  inset: 22%;
  animation-duration: 28s;
  animation-direction: reverse;
}
@keyframes orbit-spin {
  to {
    transform: rotate(360deg);
  }
}
.coin {
  --r: calc(var(--size) / 2);
  position: absolute;
  top: 50%;
  left: 50%;
  width: 52px;
  height: 52px;
  margin: -26px 0 0 -26px;
  transform: rotate(var(--a)) translateY(calc(var(--r) * -1)) rotate(calc(var(--a) * -1));
}
.orbit__ring--inner .coin {
  --r: calc(var(--size) * 0.28);
  width: 44px;
  height: 44px;
  margin: -22px 0 0 -22px;
}
.coin b {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background: var(--c);
  color: #fff;
  font: 700 20px var(--font-display);
  box-shadow: 0 10px 24px -8px var(--c), inset 0 -3px 0 rgb(0 0 0 / 0.15);
  /* Turns against its ring so the sign stays upright. */
  animation: orbit-spin 40s linear infinite reverse;
}
.orbit__ring--inner .coin b {
  font-size: 17px;
  animation-duration: 28s;
  animation-direction: normal;
}
.orbit__core {
  position: absolute;
  inset: 38%;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 18px 40px -16px rgb(20 20 43 / 0.35);
}
@media (prefers-reduced-motion: reduce) {
  .orbit__ring,
  .coin b,
  .orbit__glow {
    animation: none;
  }
}
</style>
