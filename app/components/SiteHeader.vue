<script setup lang="ts">
import { nav } from '~/data/site'
const { deriv } = useRates()
const { user, name } = useAccount()
const initials = computed(() => (name.value || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())

const open = ref(false)
const scrolled = ref(false)
const route = useRoute()

// Dropdowns: one open at a time. They open on click or tap, and on hover with a mouse.
const menu = ref('')
const headerEl = ref<HTMLElement>()
const inside = (item: (typeof nav)[number]) => item.children?.some((c) => c.to === route.path) ?? false
let hovered = '' // the menu a mouse is over: clicking it must not close what hovering opened
function toggleMenu(label: string) {
  menu.value = menu.value === label && hovered !== label ? '' : label
}
function hover(e: PointerEvent, label: string) {
  if (e.pointerType !== 'mouse') return
  hovered = label
  menu.value = label
}
function toggleOpen() {
  open.value = !open.value
  menu.value = open.value ? (nav.find(inside)?.label ?? '') : ''
}
function onOutside(e: Event) {
  if (!headerEl.value?.contains(e.target as Node)) menu.value = ''
}
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !menu.value) return
  headerEl.value?.querySelector<HTMLElement>('.header__nav [aria-expanded="true"]')?.focus()
  menu.value = ''
}

watch(() => route.fullPath, () => {
  open.value = false
  menu.value = ''
})

function onScroll() {
  scrolled.value = window.scrollY > 8
}
onMounted(() => {
  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('pointerdown', onOutside)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  document.removeEventListener('pointerdown', onOutside)
  document.removeEventListener('keydown', onKey)
})
</script>

<template>
  <header ref="headerEl" class="header" :class="{ 'is-scrolled': scrolled || open }">
    <div class="container header__inner">
      <BrandLogo />

      <nav class="header__nav" aria-label="Main">
        <template v-for="item in nav" :key="item.label">
          <NuxtLink v-if="item.to" :to="item.to" class="header__link">{{ item.label }}</NuxtLink>
          <div v-else class="menu" @pointerenter="hover($event, item.label)" @pointerleave="hover($event, '')">
            <button
              type="button"
              class="header__link menu__btn"
              :class="{ 'is-active': inside(item) }"
              :aria-expanded="menu === item.label"
              @click="toggleMenu(item.label)"
            >
              {{ item.label }} <AppIcon name="down" :size="16" />
            </button>
            <Transition name="drop">
              <div v-if="menu === item.label" class="menu__panel">
                <NuxtLink v-for="c in item.children" :key="c.to" :to="c.to" class="menu__link">
                  <strong>{{ c.label }}</strong>
                  <small>{{ c.hint }}</small>
                </NuxtLink>
              </div>
            </Transition>
          </div>
        </template>
      </nav>

      <div class="header__actions">
        <!-- Plero's own accounts. Opening a Deriv account is on the Deriv page. -->
        <ClientOnly>
          <NuxtLink v-if="user" to="/account" class="header__me" :title="`My account: ${name}`"><span>{{ initials }}</span><b>My account</b></NuxtLink>
          <template v-else>
            <NuxtLink to="/account" class="header__signin">Sign in</NuxtLink>
            <NuxtLink to="/account?mode=signup" class="btn btn--primary header__cta">Sign up</NuxtLink>
          </template>
          <template #fallback>
            <NuxtLink to="/account" class="header__signin">Sign in</NuxtLink>
            <NuxtLink to="/account?mode=signup" class="btn btn--primary header__cta">Sign up</NuxtLink>
          </template>
        </ClientOnly>
        <button
          class="header__toggle"
          type="button"
          :aria-expanded="open"
          aria-controls="mobile-nav"
          @click="toggleOpen"
        >
          <span class="sr-only">{{ open ? 'Close menu' : 'Open menu' }}</span>
          <AppIcon :name="open ? 'close' : 'menu'" />
        </button>
      </div>
    </div>

    <Transition name="drop">
      <nav v-if="open" id="mobile-nav" class="mobile-nav" aria-label="Mobile">
        <div class="container">
          <template v-for="item in nav" :key="item.label">
            <NuxtLink v-if="item.to" :to="item.to" class="mobile-nav__link">{{ item.label }}</NuxtLink>
            <template v-else>
              <button type="button" class="mobile-nav__link mobile-nav__btn" :aria-expanded="menu === item.label" @click="toggleMenu(item.label)">
                {{ item.label }} <AppIcon name="down" :size="20" />
              </button>
              <div v-if="menu === item.label" class="mobile-nav__sub">
                <NuxtLink v-for="c in item.children" :key="c.to" :to="c.to" class="mobile-nav__link">{{ c.label }}</NuxtLink>
              </div>
            </template>
          </template>
          <ClientOnly>
            <NuxtLink v-if="user" to="/account" class="btn btn--primary btn--block">My account</NuxtLink>
            <template v-else>
              <NuxtLink to="/account?mode=signup" class="btn btn--primary btn--block">Create a free Plero account</NuxtLink>
              <NuxtLink to="/account" class="btn btn--ghost btn--block">Sign in</NuxtLink>
            </template>
          </ClientOnly>
          <a :href="deriv.signupUrl" target="_blank" rel="noopener" class="mobile-nav__link">Open a Deriv account</a>
        </div>
      </nav>
    </Transition>
  </header>
</template>

<style scoped>
.header {
  position: sticky;
  top: 0;
  z-index: 50;
  background: rgb(255 255 255 / 0.85);
  backdrop-filter: saturate(160%) blur(12px);
  -webkit-backdrop-filter: saturate(160%) blur(12px);
  border-bottom: 1px solid transparent;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.header__signin {
  padding: 8px 14px;
  border-radius: 999px;
  color: var(--ink);
  font-size: 15px;
  font-weight: 600;
}
.header__signin:hover {
  background: var(--indigo-50);
}
.header__me {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 12px 4px 4px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--ink);
  font-size: 14px;
}
.header__me span {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--indigo-500), var(--indigo-400));
  color: #fff;
  font-size: 13px;
  font-weight: 700;
}
.header__me:hover {
  border-color: var(--indigo-200);
  background: var(--indigo-50);
}
@media (max-width: 640px) {
  .header__signin {
    padding: 6px 8px;
    font-size: 14px;
  }
  .header__me {
    padding: 0;
    border: 0;
  }
  .header__me b {
    display: none;
  }
}
.header.is-scrolled {
  border-bottom-color: var(--line);
  box-shadow: 0 6px 24px -18px rgb(20 20 43 / 0.4);
}
.header__inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  height: 72px;
}
.header__nav {
  display: flex;
  gap: 4px;
}
.header__link {
  padding: 8px 14px;
  border-radius: 999px;
  font-size: 15px;
  font-weight: 500;
  color: var(--ink-soft);
  transition: color 0.15s ease, background-color 0.15s ease;
}
.header__link:hover {
  color: var(--ink);
  background: var(--surface-alt);
}
.menu {
  position: relative;
}
.menu__btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 0;
  background: none;
  line-height: inherit;
  cursor: pointer;
}
.menu__btn svg,
.mobile-nav__btn svg {
  transition: transform 0.18s ease;
}
[aria-expanded='true'] > svg {
  transform: rotate(180deg);
}
.menu__panel {
  position: absolute;
  top: 100%;
  left: 50%;
  width: 540px;
  margin-left: -270px;
  padding: 10px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow-lg);
}
.menu__link {
  display: grid;
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  line-height: 1.4;
}
.menu__link strong {
  font-size: 15px;
  font-weight: 600;
}
.menu__link small {
  font-size: 13px;
  color: var(--ink-soft);
}
.menu__link:hover,
.menu__link.router-link-exact-active {
  background: var(--indigo-50);
}
.menu__link.router-link-exact-active strong {
  color: var(--indigo-600);
}
.header__link.is-active,
.header__link.router-link-exact-active {
  color: var(--indigo-600);
  background: var(--indigo-50);
}
.header__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.header__cta {
  height: 42px;
  padding: 0 18px;
}
.header__toggle {
  display: none;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #fff;
  cursor: pointer;
}
.mobile-nav {
  border-top: 1px solid var(--line);
  background: #fff;
  padding-block: 12px 20px;
  max-height: calc(100dvh - 72px);
  overflow-y: auto;
}
.mobile-nav .container {
  display: grid;
  gap: 4px;
}
.mobile-nav__link {
  padding: 12px 4px;
  font-weight: 500;
  border-bottom: 1px solid var(--line);
}
.mobile-nav__btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  border: 0;
  border-bottom: 1px solid var(--line);
  background: none;
  text-align: left;
  cursor: pointer;
}
.mobile-nav__sub {
  display: grid;
  padding-left: 16px;
}
.mobile-nav__link.router-link-exact-active {
  color: var(--indigo-600);
}
.mobile-nav .btn {
  margin-top: 12px;
}
.drop-enter-active,
.drop-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.drop-enter-from,
.drop-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

@media (max-width: 1100px) {
  .header__nav {
    display: none;
  }
  .header__toggle {
    display: grid;
  }
}
@media (max-width: 560px) {
  .header__cta {
    display: none;
  }
}
</style>
