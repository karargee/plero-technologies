<script setup lang="ts">
// Trading wisdom, one quote at a time. It turns every 8 seconds, stops while the visitor points at it or uses
// the buttons, and never moves for visitors who ask for less motion.
const quotes = [
  { text: 'Risk comes from not knowing what you are doing.', who: 'Warren Buffett' },
  { text: 'Amateurs think about how much money they can make. Professionals think about how much money they could lose.', who: 'Jack Schwager' },
  { text: 'It is not whether you are right or wrong that matters, but how much you make when you are right and how much you lose when you are wrong.', who: 'George Soros' },
  { text: 'The goal of a successful trader is to make the best trades. Money is secondary.', who: 'Alexander Elder' },
  { text: 'There is a time to go long, a time to go short and a time to go fishing.', who: 'Attributed to Jesse Livermore' },
  { text: 'The four most dangerous words in investing are: this time it is different.', who: 'Sir John Templeton' },
  { text: 'Markets can remain irrational longer than you can remain solvent.', who: 'Attributed to John Maynard Keynes' },
  { text: 'Cut your losses short and let your winners run.', who: 'Old trading rule' },
  { text: 'Plan your trade, and trade your plan.', who: 'Trading proverb' },
  { text: 'The market is a device for transferring money from the impatient to the patient.', who: 'Attributed to Warren Buffett' },
]

const at = ref(0)
const held = ref(false)
const stopped = ref(false)
let timer: ReturnType<typeof setInterval> | undefined

const go = (k: number) => {
  at.value = (k + quotes.length) % quotes.length
}
const pick = (k: number) => {
  stopped.value = true // a visitor who chooses a quote gets to read it
  go(k)
}

onMounted(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  timer = setInterval(() => {
    if (!held.value && !stopped.value && !document.hidden) go(at.value + 1)
  }, 8000)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <section class="quotes" aria-labelledby="quotes-title" @mouseenter="held = true" @mouseleave="held = false" @focusin="held = true" @focusout="held = false">
    <div class="container quotes__inner">
      <span class="eyebrow" id="quotes-title">Words from the great traders</span>
      <div class="quotes__stage">
        <svg class="quotes__mark" viewBox="0 0 48 36" aria-hidden="true"><path d="M0 36V21C0 9 6 2 18 0l2 5c-6 2-9 6-9 12h9v19H0Zm28 0V21c0-12 6-19 18-21l2 5c-6 2-9 6-9 12h9v19H28Z" fill="currentColor" /></svg>
        <Transition name="quote" mode="out-in">
          <figure :key="at" class="quotes__item">
            <blockquote>{{ quotes[at]!.text }}</blockquote>
            <figcaption>{{ quotes[at]!.who }}</figcaption>
          </figure>
        </Transition>
      </div>
      <div class="quotes__nav">
        <button type="button" class="quotes__arrow" aria-label="Previous quote" @click="pick(at - 1)">‹</button>
        <div class="quotes__dots">
          <button
            v-for="(q, k) in quotes"
            :key="k"
            type="button"
            :class="{ on: k === at }"
            :aria-label="`Quote ${k + 1} of ${quotes.length}`"
            :aria-current="k === at ? 'true' : undefined"
            @click="pick(k)"
          />
        </div>
        <button type="button" class="quotes__arrow" aria-label="Next quote" @click="pick(at + 1)">›</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.quotes {
  position: relative;
  overflow: hidden;
  color: #fff;
  padding-block: clamp(64px, 9vw, 110px);
  background:
    radial-gradient(60% 80% at 85% 10%, rgb(108 112 209 / 0.35), transparent 70%),
    radial-gradient(50% 70% at 10% 100%, rgb(18 128 92 / 0.25), transparent 70%),
    linear-gradient(135deg, var(--navy-950), var(--navy-800));
}
.quotes__inner {
  display: grid;
  justify-items: center;
  text-align: center;
  gap: 22px;
}
.quotes .eyebrow {
  color: #8ee0b9;
}
.quotes__stage {
  position: relative;
  display: grid;
  place-items: center;
  max-width: 880px;
  min-height: clamp(190px, 22vw, 230px);
}
.quotes__mark {
  position: absolute;
  top: -6px;
  left: 50%;
  width: 64px;
  transform: translateX(-50%);
  color: rgb(255 255 255 / 0.08);
}
.quotes__item {
  margin: 0;
  display: grid;
  gap: 18px;
}
blockquote {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(22px, 3.2vw, 36px);
  line-height: 1.3;
  letter-spacing: -0.01em;
  text-wrap: balance;
}
figcaption {
  font-size: 15px;
  font-weight: 600;
  color: rgb(255 255 255 / 0.66);
}
figcaption::before {
  content: '— ';
}
.quotes__nav {
  display: flex;
  align-items: center;
  gap: 14px;
}
.quotes__arrow {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 1px solid rgb(255 255 255 / 0.2);
  background: rgb(255 255 255 / 0.06);
  color: #fff;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.2s;
}
.quotes__arrow:hover {
  background: rgb(255 255 255 / 0.16);
}
.quotes__dots {
  display: flex;
  gap: 4px;
}
.quotes__dots button {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  display: grid;
  place-items: center;
}
.quotes__dots button::after {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 99px;
  background: rgb(255 255 255 / 0.3);
  transition: width 0.3s, background 0.3s;
}
.quotes__dots button.on::after {
  width: 20px;
  background: #8ee0b9;
}
.quotes__arrow:focus-visible,
.quotes__dots button:focus-visible {
  outline: 2px solid #8ee0b9;
  outline-offset: 2px;
}
.quote-enter-active,
.quote-leave-active {
  transition: opacity 0.45s ease, transform 0.45s ease;
}
.quote-enter-from {
  opacity: 0;
  transform: translateY(12px);
}
.quote-leave-to {
  opacity: 0;
  transform: translateY(-12px);
}
@media (max-width: 480px) {
  .quotes__nav {
    gap: 8px;
  }
  .quotes__dots {
    gap: 0;
  }
  .quotes__dots button {
    width: 20px;
  }
  .quotes__dots button.on::after {
    width: 14px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .quote-enter-active,
  .quote-leave-active {
    transition: none;
  }
}
</style>
