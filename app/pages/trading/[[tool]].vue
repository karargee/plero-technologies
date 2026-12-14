<script setup lang="ts">
import { tradingNav } from '~/data/site'

definePageMeta({
  key: 'trading', // one page for every tool, so switching keeps screenshots and results
  validate: (route) => !route.params.tool || ['strategies', 'fundamentals', 'research', 'snr', 'airforexone', 'journal', 'risk', 'chart'].includes(String(route.params.tool)),
  // Between tools the page scrolls itself (see below).
  scrollToTop: (_to, from) => !/^\/trading(\/|$)/.test(from.path),
})

const route = useRoute()
const router = useRouter()
const { pages, images, bg } = useContent()

// Keeps the last tool while the page is leaving for another part of the site.
const find = (path: string) => tradingNav.find((t) => t.to === path.replace(/(.)\/$/, '$1'))
const tool = ref(find(route.path) ?? tradingNav[0])
const heading = computed(() => pages.value[tool.value.page])

useSeoMeta({
  title: () => heading.value.title.replace(/\.$/, ''),
  description: () => heading.value.text,
})

const bar = ref<HTMLElement>()
const slotEl = ref<HTMLElement>()
const state = ref<'loading' | 'ready' | 'failed'>('loading')
const dark = ref(false)
const openTrades = ref(0)
const { sb: accountSb, user: accountUser, ready: accountReady } = useAccount()
let stopSync: (() => void) | undefined
// These tools are for people with a Plero account. The rest stay open to everyone.
const forMembers: Record<string, string> = { analyse: 'Check my trade', snr: 'Malaysian SNR', afo: 'AirForexOne', journal: 'the trade journal' }
const locked = computed(() => tool.value.view in forMembers && (!accountReady.value || !accountUser.value))
const countOpen = (e: Event) => (openTrades.value = (e as CustomEvent<number>).detail)
let app: any
let host: HTMLElement | undefined
let gone = false

// On a phone the tabs scroll sideways, so keep the current one in sight.
function showTab() {
  const tabs = bar.value?.querySelector('nav')
  const tab = tabs?.querySelector<HTMLElement>('.router-link-exact-active')
  if (tabs && tab) tabs.scrollLeft = tab.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - tab.clientWidth) / 2
}

onMounted(async () => {
  window.addEventListener('plero-journal', countOpen)
  try {
    const ui: any = await import('~/trading/ui.js')
    if (gone) return
    host = ui.host as HTMLElement
    slotEl.value!.append(host) // before app.js, which reads colours from the page
    ui.onNavigate((view: string) => router.push(tradingNav.find((t) => t.view === view)!.to))
    app = await import('~/trading/app.js')
    if (gone) return
    app.showPage(tool.value.view)
    // The journal follows whoever is signed in.
    stopSync = watch([accountReady, () => accountUser.value?.id], () => { if (accountReady.value) app.connectJournal(accountSb, accountUser.value) }, { immediate: true })
    dark.value = app.isDark()
    state.value = 'ready'
    await nextTick()
    showTab()
  } catch (err) {
    console.error(err)
    state.value = 'failed'
  }
})
onBeforeUnmount(() => {
  stopSync?.()
  window.removeEventListener('plero-journal', countOpen)
  gone = true
  app?.showPage('')
  host?.remove()
})

watch(() => route.path, async (path) => {
  const next = find(path)
  if (!next) return
  tool.value = next
  app?.showPage(next.view)
  await nextTick()
  showTab()
  // Bring the tool into view if the visitor had scrolled past its top.
  if (bar.value && bar.value.getBoundingClientRect().top < 72) bar.value.scrollIntoView({ behavior: 'instant' })
})
</script>

<template>
  <div>
    <section class="page-hero page-hero--photo trading-hero" :style="{ '--hero-img': bg(images.marketsHeader) }">
      <MarketBackground />
      <div class="container">
        <span class="eyebrow" style="color: var(--indigo-200)">{{ heading.eyebrow }}</span>
        <h1>{{ heading.title }}</h1>
        <p>{{ heading.text }}</p>
      </div>
    </section>

    <div ref="bar" class="bar">
      <div class="bar__inner">
        <nav aria-label="Trading tools">
          <NuxtLink v-for="t in tradingNav" :key="t.to" :to="t.to">{{ t.label }}<span v-if="t.view === 'journal' && openTrades" class="count">{{ openTrades }}<span class="sr-only"> open</span></span></NuxtLink>
        </nav>
        <button v-if="state === 'ready'" type="button" @click="dark = app.toggleTheme()">
          {{ dark ? 'Light' : 'Dark' }}<span class="sr-only"> colours for the trading tools</span>
        </button>
      </div>
    </div>

    <section v-if="locked" class="gate">
      <div v-if="accountReady" class="gate__card">
        <span class="gate__icon"><AppIcon name="shield" :size="28" /></span>
        <h2>Sign in to use {{ forMembers[tool.view] }}</h2>
        <p>{{ tool.view === 'journal' ? 'Your trade journal is kept in your Plero account, so it is on every phone and computer you use.' : 'Live buy and sell pictures, strict trades and the SNR routine are for Plero members. An account is free.' }}</p>
        <ul>
          <li><AppIcon name="check" :size="18" /> Buy and sell pictures for any market, with stop loss and take profit</li>
          <li><AppIcon name="check" :size="18" /> Strict mode and the Malaysian SNR routine</li>
          <li><AppIcon name="check" :size="18" /> Your trade journal and your Plero orders in one place</li>
        </ul>
        <div class="gate__actions">
          <NuxtLink :to="{ path: '/account', query: { mode: 'signup', next: tool.to } }" class="btn btn--primary">Create a free account</NuxtLink>
          <NuxtLink :to="{ path: '/account', query: { next: tool.to } }" class="btn btn--ghost">Sign in</NuxtLink>
        </div>
        <small>Strategies, Fundamentals, Research, Risk and the Advanced chart stay open without an account.</small>
      </div>
      <p v-else class="note" role="status">Checking your account.</p>
    </section>
    <div ref="slotEl" class="slot" :class="{ 'is-ready': state === 'ready', 'is-locked': locked }" />
    <p v-if="state === 'loading' && !locked" class="note" role="status">Loading the trading tools.</p>
    <p v-else-if="state === 'failed'" class="note" role="alert">
      The trading tools could not load. Check your connection, then reload this page.
    </p>
  </div>
</template>

<style scoped>
.trading-hero {
  padding-block: clamp(40px, 5vw, 60px) clamp(32px, 4vw, 48px);
}
.trading-hero h1 {
  font-size: clamp(30px, 4vw, 44px);
}
.bar {
  background: #fff;
  border-bottom: 1px solid var(--line);
  scroll-margin-top: 72px;
}
.bar__inner {
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: 1320px;
  margin-inline: auto;
  padding-inline: var(--gutter);
}
.bar nav {
  display: flex;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.bar a {
  flex: none;
  padding: 16px 14px 14px;
  font-size: 15px;
  font-weight: 500;
  color: var(--ink-soft);
  border-bottom: 2px solid transparent;
}
.count {
  /* Keeps its hidden word inside the scrolling bar, or a phone page becomes wider than the screen. */
  position: relative;
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 10px;
  background: var(--indigo-500);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
}
.bar a:hover {
  color: var(--ink);
}
.bar a:focus-visible {
  outline-offset: -3px;
}
.bar a.router-link-exact-active {
  color: var(--indigo-600);
  border-color: var(--indigo-500);
}
.bar button {
  flex: none;
  min-height: 36px;
  padding: 4px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: #fff;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
}
.bar button:hover {
  background: var(--indigo-50);
}
.gate {
  padding: clamp(32px, 6vw, 72px) var(--gutter);
  background: var(--surface-alt);
}
.gate__card {
  display: grid;
  gap: 14px;
  justify-items: center;
  max-width: 560px;
  margin: 0 auto;
  padding: clamp(24px, 4vw, 40px);
  border-radius: var(--radius-lg);
  background: #fff;
  border: 1px solid var(--line);
  box-shadow: var(--shadow);
  text-align: center;
}
.gate__icon {
  display: grid;
  place-items: center;
  width: 60px;
  height: 60px;
  border-radius: 18px;
  background: linear-gradient(135deg, var(--indigo-500), var(--indigo-400));
  color: #fff;
}
.gate__card h2 {
  font-size: clamp(22px, 3vw, 28px);
}
.gate__card p,
.gate__card small {
  color: var(--ink-soft);
}
.gate__card ul {
  display: grid;
  gap: 8px;
  margin: 4px 0;
  padding: 0;
  list-style: none;
  text-align: left;
}
.gate__card li {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}
.gate__card li :first-child {
  flex: none;
  color: var(--success);
  margin-top: 3px;
}
.gate__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  justify-content: center;
}
.slot.is-locked {
  display: none;
}
.slot:not(.is-ready) {
  visibility: hidden;
  height: 0;
  overflow: hidden;
}
.note {
  padding: 80px var(--gutter);
  min-height: 420px;
  text-align: center;
  color: var(--ink-soft);
  background: var(--surface-alt);
}
@media (max-width: 600px) {
  .bar a {
    padding-inline: 10px;
  }
}
</style>
