<script setup lang="ts">
// Each customer's own page: their orders with Plero, their trade journal and their details.
import { insights, summary } from '~~/shared/trading/journal.js'
import { pullJournal } from '~~/shared/trading/sync.js'
import { serviceNames, statusNames, type Order } from '~/composables/useAccount'

useSeoMeta({ title: 'My account', description: 'Your Plero orders, trade journal and details in one place.', robots: 'noindex, nofollow' })

const acc = useAccount()
const { sb, user, profile, name, ready, recovering, google } = acc
const { site } = useContent()
const route = useRoute()
const router = useRouter()

/* ---------- Signing in ---------- */

type Mode = 'in' | 'up' | 'reset'
const mode = ref<Mode>(route.query.mode === 'signup' ? 'up' : 'in')
// The header's Sign up and Sign in buttons can be pressed while this page is open.
watch(() => route.query.mode, (m) => { if (!user.value) mode.value = m === 'signup' ? 'up' : 'in' })
const form = reactive({ name: '', email: '', password: '', password2: '' })
const showPw = ref(false)
const busy = ref(false)
const problem = ref('')
const notice = ref('')
const waiting = ref('') // the email that still has to be confirmed
const resent = ref(false)
async function sendAgain() {
  problem.value = ''
  try {
    await acc.resendConfirm(waiting.value || form.email)
    resent.value = true
    notice.value = `We sent the link again to ${(waiting.value || form.email).trim()}. It can take a few minutes. Check your spam or promotions folder too.`
  } catch (err) {
    problem.value = (err as Error).message
  }
}

async function submitAuth() {
  problem.value = ''
  notice.value = ''
  if (mode.value === 'up' && form.password.length < 8) return (problem.value = 'Use a password of at least 8 characters.')
  if (mode.value === 'up' && !form.name.trim()) return (problem.value = 'Type your full name.')
  busy.value = true
  try {
    if (mode.value === 'in') await acc.signIn(form.email, form.password)
    else if (mode.value === 'up') {
      const now = await acc.signUp(form.name, form.email, form.password)
      if (!now) {
        waiting.value = form.email.trim()
        resent.value = false
        notice.value = `Almost done. We sent a link to ${form.email.trim()}. Open it to confirm your email, and you are in. Check your spam or promotions folder if it is not there in a few minutes.`
      }
    } else {
      await acc.sendReset(form.email)
      notice.value = `If ${form.email.trim()} has an account, a link to choose a new password is on its way.`
    }
    form.password = ''
  } catch (err) {
    problem.value = (err as Error).message
    if (/confirm your email/i.test(problem.value)) waiting.value = form.email.trim()
  }
  busy.value = false
}

async function withGoogle() {
  problem.value = ''
  try {
    await acc.signInWithGoogle()
  } catch (err) {
    problem.value = (err as Error).message
  }
}

async function newPassword() {
  problem.value = ''
  if (form.password.length < 8) return (problem.value = 'Use a password of at least 8 characters.')
  if (form.password !== form.password2) return (problem.value = 'The two passwords are not the same.')
  busy.value = true
  try {
    await acc.setPassword(form.password)
    form.password = form.password2 = ''
    flash('Your new password is saved.')
  } catch (err) {
    problem.value = (err as Error).message
  }
  busy.value = false
}

/* ---------- The dashboard ---------- */

type Tab = 'overview' | 'orders' | 'journal' | 'profile'
const tabs: { id: Tab; label: string; icon: string }[] = [
  { id: 'overview', label: 'Overview', icon: 'home' },
  { id: 'orders', label: 'Orders', icon: 'swap' },
  { id: 'journal', label: 'Trade journal', icon: 'chart' },
  { id: 'profile', label: 'My details', icon: 'edit' },
]
const tab = computed<Tab>(() => (tabs.some((t) => t.id === route.query.tab) ? (route.query.tab as Tab) : 'overview'))
const open = (t: Tab) => router.push({ query: { tab: t } })

const toast = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined
function flash(text: string) {
  toast.value = text
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.value = ''), 4000)
}

const orders = ref<Order[]>([])
const ordersLoading = ref(true)
const ordersProblem = ref('')
async function loadOrders() {
  if (!sb || !user.value) return
  ordersLoading.value = true
  const { data, error } = await sb.from('orders').select('*').order('created_at', { ascending: false }).limit(300)
  ordersLoading.value = false
  ordersProblem.value = error ? (/relation|does not exist|schema cache/i.test(error.message) ? 'Orders are not switched on yet. Plero is finishing the setup.' : error.message) : ''
  orders.value = (data ?? []) as Order[]
}

const trades = ref<any[]>([])
const journalLoading = ref(true)
const journalProblem = ref('')
async function loadJournal() {
  if (!sb || !user.value) return
  journalLoading.value = true
  try {
    trades.value = await pullJournal(sb, user.value.id)
    journalProblem.value = ''
  } catch (err) {
    journalProblem.value = /relation|does not exist|schema cache/i.test((err as Error).message) ? 'The online journal is not switched on yet. Plero is finishing the setup.' : (err as Error).message
  }
  journalLoading.value = false
}

// Arriving from a link in a Plero email. The emails link straight to pleropay.com with a one-time code, and the
// code is checked here, so the person never sees another web address.
const checking = ref(false)
onMounted(async () => {
  const hash = typeof route.query.token_hash === 'string' ? route.query.token_hash : ''
  const kind = String(route.query.type ?? '')
  if (hash && sb && ['email', 'signup', 'recovery', 'email_change'].includes(kind)) {
    checking.value = true
    const { error } = await sb.auth.verifyOtp({ token_hash: hash, type: kind as 'email' | 'signup' | 'recovery' | 'email_change' })
    checking.value = false
    await router.replace({ query: kind === 'recovery' ? {} : { tab: 'overview' } })
    if (error) problem.value = /expired|invalid/i.test(error.message) ? 'That link has expired or was already used. Sign in, or ask for a new link below.' : error.message
    else if (kind === 'recovery') recovering.value = true
    else flash('Your email is confirmed. Welcome to Plero.')
    return
  }
  if (/type=signup|type=email/.test(location.hash) || route.query.confirmed) flash('Your email is confirmed. Welcome to Plero.')
})

watch(() => user.value?.id, (id) => {
  if (!id) return
  // Back to the tool that asked them to sign in.
  const next = String(route.query.next ?? '')
  if (/^\/trading(\/[a-z]+)?$/.test(next)) return router.replace(next)
  loadOrders()
  loadJournal()
}, { immediate: true })

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`
const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const day = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const amountOf = (o: Order) => `${o.unit === 'CNY' ? '¥' : o.unit === 'USD' ? '$' : ''}${Number(o.amount).toLocaleString('en-US')}${o.unit === 'USDT' ? ' USDT' : ''}`
const titleOf = (o: Order) => `${o.side ? `${o.side === 'buy' ? 'Buy' : 'Sell'} ` : ''}${serviceNames[o.service]}`

const done = computed(() => orders.value.filter((o) => o.status === 'completed'))
const stats = computed(() => ({
  orders: orders.value.length,
  volume: done.value.reduce((s, o) => s + Number(o.naira), 0),
  pending: orders.value.filter((o) => o.status === 'pending' || o.status === 'processing').length,
  thisMonth: done.value.filter((o) => new Date(o.created_at).getMonth() === new Date().getMonth() && new Date(o.created_at).getFullYear() === new Date().getFullYear()).reduce((s, o) => s + Number(o.naira), 0),
}))
const journal = computed(() => insights(trades.value))
const openTrades = computed(() => trades.value.filter((t) => !t.closed).length)
const totals = computed(() => summary(trades.value).totals)
const money = (n: number, c: string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${c}${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`

// Six months of completed orders, in Naira.
const months = computed(() => {
  const now = new Date()
  return Array.from({ length: 6 }, (_, k) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + k, 1)
    const total = done.value.filter((o) => { const t = new Date(o.created_at); return t.getFullYear() === d.getFullYear() && t.getMonth() === d.getMonth() }).reduce((s, o) => s + Number(o.naira), 0)
    return { label: d.toLocaleDateString('en-GB', { month: 'short' }), total }
  })
})
const tallest = computed(() => Math.max(1, ...months.value.map((m) => m.total)))

const filter = ref<'all' | Order['status']>('all')
const shownOrders = computed(() => (filter.value === 'all' ? orders.value : orders.value.filter((o) => o.status === filter.value)))
const countOf = (s: 'all' | Order['status']) => (s === 'all' ? orders.value.length : orders.value.filter((o) => o.status === s).length)

async function cancel(o: Order) {
  if (!confirm(`Cancel order ${o.reference}?`)) return
  const { error } = await sb!.from('orders').update({ status: 'cancelled' }).eq('id', o.id)
  if (error) return flash(`Could not cancel it: ${error.message}`)
  o.status = 'cancelled'
  flash(`Order ${o.reference} is cancelled.`)
}
const chatAbout = (o: Order) => whatsappLink(site.value.contact.whatsapp, `Hi Plero, I am asking about my order ${o.reference} (${titleOf(o)}, ${amountOf(o)}).`)

const actions = [
  { label: 'Deposit to Deriv', hint: 'Naira to your Deriv account', to: '/deriv', icon: 'wallet' },
  { label: 'Withdraw from Deriv', hint: 'Get paid in Naira', to: '/deriv', icon: 'bank' },
  { label: 'Buy or sell USDT', hint: 'TRC20, BEP20 and more', to: '/plero-pay/usdt', icon: 'coin' },
  { label: 'Airtm USD', hint: 'Buy or sell Airtm dollars', to: '/plero-pay/airtm', icon: 'globe' },
  { label: 'Pay a China supplier', hint: 'Alipay, WeChat or bank', to: '/plero-pay/china', icon: 'cards' },
  { label: 'Check a trade', hint: 'Buy and sell pictures', to: '/trading', icon: 'chart' },
]

/* ---------- My details ---------- */

const details = reactive({ full_name: '', phone: '', deriv_id: '', country: 'Nigeria' })
watch(profile, (p) => { if (p) Object.assign(details, { full_name: p.full_name, phone: p.phone, deriv_id: p.deriv_id, country: p.country || 'Nigeria' }) }, { immediate: true })
const saving = ref(false)
const detailsProblem = ref('')
async function saveDetails() {
  detailsProblem.value = ''
  const deriv = details.deriv_id.trim().toUpperCase()
  if (deriv && !/^(CR|VRTC|MF|MX)\d{4,12}$/.test(deriv)) return (detailsProblem.value = 'A Deriv ID looks like CR1234567. You find it at the top of your Deriv account.')
  saving.value = true
  try {
    await acc.saveProfile({ full_name: details.full_name.trim().slice(0, 100), phone: details.phone.trim().slice(0, 30), deriv_id: deriv, country: details.country.trim().slice(0, 60) })
    flash('Your details are saved.')
  } catch (err) {
    detailsProblem.value = /relation|does not exist|schema cache/i.test((err as Error).message) ? 'Saving details is not switched on yet. Plero is finishing the setup.' : (err as Error).message
  }
  saving.value = false
}
const missing = computed(() => profile.value && (!profile.value.phone || !profile.value.deriv_id))

const hello = computed(() => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
})
const initials = computed(() => (name.value || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())

async function leave() {
  await acc.signOut()
  router.push({ query: {} })
}
</script>

<template>
  <div class="acc">
    <!-- Loading -->
    <div v-if="!ready || checking" class="acc__wait"><span class="spin" aria-label="Loading" /></div>

    <!-- Not set up -->
    <section v-else-if="!sb" class="container acc__center">
      <div class="card box"><h1>Accounts are not available yet</h1><p>Please try again later, or chat with Plero on WhatsApp.</p></div>
    </section>

    <!-- Choosing a new password, from the email link -->
    <section v-else-if="recovering && user" class="container acc__center">
      <form class="card box" @submit.prevent="newPassword">
        <LogoMark :size="44" />
        <h1>Choose a new password</h1>
        <div class="field"><label for="np1">New password</label><input id="np1" v-model="form.password" class="input" type="password" autocomplete="new-password" minlength="8" required /></div>
        <div class="field"><label for="np2">Type it again</label><input id="np2" v-model="form.password2" class="input" type="password" autocomplete="new-password" minlength="8" required /></div>
        <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
        <button class="btn btn--primary btn--block" :disabled="busy">{{ busy ? 'Saving' : 'Save my new password' }}</button>
      </form>
    </section>

    <!-- Sign in or create an account -->
    <section v-else-if="!user" class="auth">
      <div class="auth__art" aria-hidden="true">
        <div class="glow g1" />
        <div class="glow g2" />
        <div class="auth__copy">
          <span class="eyebrow">Your Plero account</span>
          <h2>Everything you do with Plero, in one place.</h2>
          <ul>
            <li><AppIcon name="swap" :size="20" /><span><b>Track every order.</b> Deriv deposits and withdrawals, USDT, Airtm and China payments, with their status.</span></li>
            <li><AppIcon name="chart" :size="20" /><span><b>Your trade journal online.</b> Win rate, results and every trade, on any phone you sign in on.</span></li>
            <li><AppIcon name="bolt" :size="20" /><span><b>Faster orders.</b> Your Deriv ID is filled in for you, and each order gets a reference.</span></li>
            <li><AppIcon name="shield" :size="20" /><span><b>Private.</b> Only you and the Plero team can see your orders. Your journal is yours alone.</span></li>
          </ul>
        </div>
      </div>

      <div class="auth__form">
        <form class="card box" @submit.prevent="submitAuth">
          <LogoMark :size="44" />
          <template v-if="mode !== 'reset'">
            <div class="seg" role="tablist" aria-label="Sign in or create an account">
              <button type="button" role="tab" :aria-selected="mode === 'in'" :class="{ on: mode === 'in' }" @click="(mode = 'in'), (problem = notice = '')">Sign in</button>
              <button type="button" role="tab" :aria-selected="mode === 'up'" :class="{ on: mode === 'up' }" @click="(mode = 'up'), (problem = notice = '')">Create account</button>
            </div>
            <h1>{{ mode === 'in' ? 'Welcome back' : 'Create your free account' }}</h1>
          </template>
          <template v-else>
            <h1>Reset your password</h1>
            <p class="soft">Type your email and we will send you a link to choose a new password.</p>
          </template>

          <button v-if="google && mode !== 'reset'" type="button" class="btn btn--ghost btn--block google" @click="withGoogle">
            <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
            Continue with Google
          </button>
          <p v-if="google && mode !== 'reset'" class="or"><span>or with your email</span></p>

          <div v-if="mode === 'up'" class="field"><label for="a-name">Full name</label><input id="a-name" v-model="form.name" class="input" autocomplete="name" maxlength="100" required /></div>
          <div class="field"><label for="a-mail">Email</label><input id="a-mail" v-model="form.email" class="input" type="email" autocomplete="email" inputmode="email" required /></div>
          <div v-if="mode !== 'reset'" class="field">
            <label for="a-pw">Password</label>
            <span class="pw">
              <input id="a-pw" v-model="form.password" class="input" :type="showPw ? 'text' : 'password'" :autocomplete="mode === 'up' ? 'new-password' : 'current-password'" :minlength="mode === 'up' ? 8 : undefined" required />
              <button type="button" :aria-label="showPw ? 'Hide password' : 'Show password'" @click="showPw = !showPw">{{ showPw ? 'Hide' : 'Show' }}</button>
            </span>
            <small v-if="mode === 'up'" class="soft">At least 8 characters.</small>
          </div>

          <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
          <p v-if="notice" class="good" role="status">{{ notice }}</p>
          <button v-if="waiting && mode !== 'reset'" type="button" class="btn btn--ghost btn--block" :disabled="resent" @click="sendAgain">{{ resent ? 'Sent again' : 'Send the email again' }}</button>
          <button class="btn btn--primary btn--block" :disabled="busy">
            {{ busy ? 'Please wait' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create my account' : 'Send the link' }}
          </button>
          <button v-if="mode === 'in'" type="button" class="link" @click="(mode = 'reset'), (problem = notice = '')">Forgot your password?</button>
          <button v-if="mode === 'reset'" type="button" class="link" @click="(mode = 'in'), (problem = notice = '')">Back to sign in</button>
          <p v-if="mode === 'up'" class="fine">By creating an account you agree that Plero keeps your orders and details to serve you. Trading carries risk.</p>
        </form>
      </div>
    </section>

    <!-- The dashboard -->
    <div v-else class="dash container">
      <aside class="dash__side">
        <div class="me">
          <span class="av">{{ initials }}</span>
          <span class="me__t"><b>{{ name }}</b><small>{{ user.email }}</small></span>
        </div>
        <nav aria-label="My account">
          <button v-for="t in tabs" :key="t.id" type="button" :class="{ on: tab === t.id }" :aria-current="tab === t.id ? 'page' : undefined" @click="open(t.id)">
            <AppIcon :name="t.icon" :size="19" /> {{ t.label }}
            <b v-if="t.id === 'orders' && stats.pending" class="count">{{ stats.pending }}</b>
            <b v-if="t.id === 'journal' && openTrades" class="count">{{ openTrades }}</b>
          </button>
          <button type="button" class="out" @click="leave"><AppIcon name="logout" :size="19" /> Sign out</button>
        </nav>
      </aside>

      <main class="dash__main">
        <!-- Overview -->
        <template v-if="tab === 'overview'">
          <header class="dash__head">
            <div><h1>{{ hello }}, {{ name.split(' ')[0] }}</h1><p class="soft">Here is everything you have done with Plero.</p></div>
            <NuxtLink to="/deriv" class="btn btn--primary">New order <AppIcon name="arrow" :size="18" /></NuxtLink>
          </header>

          <button v-if="missing" type="button" class="nudge" @click="open('profile')">
            <AppIcon name="bolt" :size="20" />
            <span><b>Finish your details.</b> Add your phone number and Deriv ID so your deposits are faster.</span>
            <AppIcon name="arrow" :size="18" />
          </button>

          <div class="kpis">
            <div class="kpi"><span>Completed this month</span><b>{{ naira(stats.thisMonth) }}</b><small>{{ naira(stats.volume) }} in total</small></div>
            <div class="kpi"><span>Orders</span><b>{{ stats.orders }}</b><small>{{ done.length }} completed</small></div>
            <div class="kpi"><span>In progress</span><b>{{ stats.pending }}</b><small>{{ stats.pending ? 'Plero is on it' : 'Nothing waiting' }}</small></div>
            <div class="kpi"><span>Trade win rate</span><b>{{ journal ? `${Math.round(journal.rate)}%` : '–' }}</b><small>{{ journal ? `${journal.n} finished trades` : 'No finished trades yet' }}</small></div>
          </div>

          <div class="grid2">
            <section class="card panel">
              <div class="panel__h"><h2>Money moved</h2><small class="soft">Completed orders, last 6 months</small></div>
              <div class="bars" role="img" :aria-label="months.map((m) => `${m.label} ${naira(m.total)}`).join(', ')">
                <div v-for="m in months" :key="m.label" class="bar">
                  <i :style="{ height: `${Math.max(3, (100 * m.total) / tallest)}%` }" />
                  <small>{{ m.label }}</small>
                </div>
              </div>
            </section>
            <section class="card panel">
              <div class="panel__h"><h2>Quick actions</h2></div>
              <div class="quick">
                <NuxtLink v-for="a in actions" :key="a.label" :to="a.to" class="q">
                  <AppIcon :name="a.icon" :size="20" />
                  <span><b>{{ a.label }}</b><small>{{ a.hint }}</small></span>
                </NuxtLink>
              </div>
            </section>
          </div>

          <section class="card panel">
            <div class="panel__h"><h2>Recent orders</h2><button type="button" class="link" @click="open('orders')">See all</button></div>
            <p v-if="ordersProblem" class="bad">{{ ordersProblem }}</p>
            <div v-else-if="ordersLoading" class="skel" />
            <div v-else-if="!orders.length" class="empty">
              <AppIcon name="swap" :size="28" />
              <p>No orders yet. When you order on the Deriv or Plero Pay pages while signed in, they show here.</p>
            </div>
            <ul v-else class="olist">
              <li v-for="o in orders.slice(0, 5)" :key="o.id">
                <span class="ic" :class="o.service"><AppIcon :name="o.service.startsWith('deriv') ? 'wallet' : o.service === 'usdt' ? 'coin' : o.service === 'china' ? 'cards' : 'globe'" :size="18" /></span>
                <span class="o__t"><b>{{ titleOf(o) }}</b><small>{{ o.reference }} · {{ day(o.created_at) }}</small></span>
                <span class="o__m"><b>{{ amountOf(o) }}</b><small>{{ naira(Number(o.naira)) }}</small></span>
                <span class="st" :class="o.status">{{ statusNames[o.status] }}</span>
              </li>
            </ul>
          </section>

          <section class="card panel">
            <div class="panel__h"><h2>Trading</h2><button type="button" class="link" @click="open('journal')">Open journal</button></div>
            <div v-if="journal" class="tstats">
              <div><span>Total</span><b :class="journal.total >= 0 ? 'up' : 'down'">{{ money(journal.total, journal.currency) }}</b></div>
              <div><span>Win rate</span><b>{{ Math.round(journal.rate) }}%</b><small v-if="journal.need">You need {{ Math.round(journal.need) }}%</small></div>
              <div><span>Open trades</span><b>{{ openTrades }}</b></div>
              <div><span>Best market</span><b>{{ journal.markets[0]?.name ?? '–' }}</b></div>
            </div>
            <div v-else class="empty">
              <AppIcon name="chart" :size="28" />
              <p>Save trades from <NuxtLink to="/trading">Check my trade</NuxtLink> or add them in the <NuxtLink to="/trading/journal">journal</NuxtLink>. Your results show here.</p>
            </div>
          </section>
        </template>

        <!-- Orders -->
        <template v-else-if="tab === 'orders'">
          <header class="dash__head">
            <div><h1>Orders</h1><p class="soft">Every order you made while signed in, with what Plero has done.</p></div>
            <button type="button" class="btn btn--ghost" @click="loadOrders">Refresh</button>
          </header>
          <div class="chips" role="group" aria-label="Show">
            <button v-for="s in (['all', 'pending', 'processing', 'completed', 'cancelled'] as const)" :key="s" type="button" :class="{ on: filter === s }" :aria-pressed="filter === s" @click="filter = s">
              {{ s === 'all' ? 'All' : statusNames[s] }} <small>{{ countOf(s) }}</small>
            </button>
          </div>
          <p v-if="ordersProblem" class="bad">{{ ordersProblem }}</p>
          <div v-else-if="ordersLoading" class="skel" />
          <div v-else-if="!shownOrders.length" class="card empty">
            <AppIcon name="swap" :size="28" />
            <p>{{ orders.length ? 'No orders like that.' : 'No orders yet.' }}</p>
            <div class="row"><NuxtLink to="/deriv" class="btn btn--primary">Deriv deposit or withdrawal</NuxtLink><NuxtLink to="/plero-pay" class="btn btn--ghost">Plero Pay</NuxtLink></div>
          </div>
          <ul v-else class="ocards">
            <li v-for="o in shownOrders" :key="o.id" class="card ocard">
              <div class="ocard__top">
                <span class="ic" :class="o.service"><AppIcon :name="o.service.startsWith('deriv') ? 'wallet' : o.service === 'usdt' ? 'coin' : o.service === 'china' ? 'cards' : 'globe'" :size="20" /></span>
                <span class="o__t"><b>{{ titleOf(o) }}</b><small>{{ when(o.created_at) }}</small></span>
                <span class="st" :class="o.status">{{ statusNames[o.status] }}</span>
              </div>
              <dl class="ocard__dl">
                <div><dt>Reference</dt><dd class="mono">{{ o.reference }}</dd></div>
                <div><dt>Amount</dt><dd>{{ amountOf(o) }}</dd></div>
                <div><dt>{{ o.service === 'deriv_withdraw' || o.side === 'sell' ? 'You receive' : 'You pay' }}</dt><dd>{{ naira(Number(o.naira)) }}</dd></div>
                <div><dt>Rate</dt><dd>{{ naira(Number(o.rate)) }}</dd></div>
                <div v-if="o.details"><dt>Details</dt><dd>{{ o.details }}</dd></div>
              </dl>
              <ol class="steps" :aria-label="`Progress: ${statusNames[o.status]}`">
                <li :class="{ on: true }">Placed</li>
                <li :class="{ on: o.status === 'processing' || o.status === 'completed' }">Processing</li>
                <li :class="{ on: o.status === 'completed', no: o.status === 'cancelled' }">{{ o.status === 'cancelled' ? 'Cancelled' : 'Completed' }}</li>
              </ol>
              <p v-if="o.admin_note" class="note"><b>From Plero:</b> {{ o.admin_note }}</p>
              <div class="row">
                <a :href="chatAbout(o)" target="_blank" rel="noopener" class="btn btn--ghost"><AppIcon name="chat" :size="18" /> Ask about it</a>
                <button v-if="o.status === 'pending'" type="button" class="btn btn--ghost danger" @click="cancel(o)">Cancel</button>
              </div>
            </li>
          </ul>
        </template>

        <!-- Journal -->
        <template v-else-if="tab === 'journal'">
          <header class="dash__head">
            <div><h1>Trade journal</h1><p class="soft">Saved to your account, so it is on every device you sign in on.</p></div>
            <NuxtLink to="/trading/journal" class="btn btn--primary">Open the full journal <AppIcon name="arrow" :size="18" /></NuxtLink>
          </header>
          <p v-if="journalProblem" class="bad">{{ journalProblem }}</p>
          <div v-else-if="journalLoading" class="skel" />
          <template v-else-if="journal">
            <div class="kpis">
              <div class="kpi"><span>Total</span><b :class="journal.total >= 0 ? 'up' : 'down'">{{ money(journal.total, journal.currency) }}</b><small>{{ totals.length > 1 ? 'Main currency only' : `${journal.n} finished trades` }}</small></div>
              <div class="kpi"><span>Win rate</span><b>{{ Math.round(journal.rate) }}%</b><small>{{ journal.need ? `You need ${Math.round(journal.need)}%` : 'Needs a win and a loss to compare' }}</small></div>
              <div class="kpi"><span>Average win</span><b>{{ journal.win ? money(journal.win, journal.currency) : '–' }}</b><small>{{ journal.loss ? `Average loss ${money(-journal.loss, journal.currency)}` : 'No losses yet' }}</small></div>
              <div class="kpi"><span>Open trades</span><b>{{ openTrades }}</b><small>{{ journal.streak > 0 ? `${journal.streak} wins in a row` : `${-journal.streak} losses in a row` }}</small></div>
            </div>
            <section class="card panel">
              <div class="panel__h"><h2>What works for you</h2></div>
              <table class="tbl">
                <thead><tr><th>Method</th><th class="n">Trades</th><th class="n">Won</th><th class="n">Total</th></tr></thead>
                <tbody><tr v-for="m in journal.methods.slice(0, 8)" :key="m.name"><td>{{ m.name }}</td><td class="n">{{ m.n }}</td><td class="n">{{ Math.round((100 * m.won) / m.n) }}%</td><td class="n" :class="m.total >= 0 ? 'up' : 'down'">{{ money(m.total, journal.currency) }}</td></tr></tbody>
              </table>
            </section>
          </template>
          <section class="card panel">
            <div class="panel__h"><h2>Latest trades</h2></div>
            <div v-if="!trades.length" class="empty"><AppIcon name="chart" :size="28" /><p>No trades yet. Save one from <NuxtLink to="/trading">Check my trade</NuxtLink>, or add one in the <NuxtLink to="/trading/journal">journal</NuxtLink>.</p></div>
            <ul v-else class="olist">
              <li v-for="t in trades.slice(0, 12)" :key="t.id">
                <span class="ic" :class="t.side === 'long' ? 'buy' : 'sell'"><AppIcon :name="t.side === 'long' ? 'up' : 'down'" :size="18" /></span>
                <span class="o__t"><b>{{ t.market }}</b><small>{{ t.side === 'long' ? 'Buy' : 'Sell' }}{{ t.method ? ` · ${t.method}` : '' }} · {{ day(t.date) }}</small></span>
                <span class="o__m"><b v-if="t.closed" :class="t.money >= 0 ? 'up' : 'down'">{{ money(t.money, t.currency) }}</b></span>
                <span class="st" :class="t.closed ? (t.money > 0 ? 'completed' : 'cancelled') : 'processing'">{{ t.closed ? (t.money > 0 ? 'Won' : 'Lost') : 'Open' }}</span>
              </li>
            </ul>
          </section>
        </template>

        <!-- My details -->
        <template v-else>
          <header class="dash__head"><div><h1>My details</h1><p class="soft">Used to fill in your orders. Only you and the Plero team can see them.</p></div></header>
          <form class="card panel form" @submit.prevent="saveDetails">
            <div class="field"><label for="d-name">Full name</label><input id="d-name" v-model="details.full_name" class="input" autocomplete="name" maxlength="100" /></div>
            <div class="field"><label for="d-mail">Email</label><input id="d-mail" class="input" :value="user.email" disabled /></div>
            <div class="field"><label for="d-phone">Phone or WhatsApp number</label><input id="d-phone" v-model="details.phone" class="input" type="tel" autocomplete="tel" inputmode="tel" maxlength="30" placeholder="0803 000 0000" /></div>
            <div class="field"><label for="d-deriv">Deriv ID</label><input id="d-deriv" v-model="details.deriv_id" class="input" maxlength="20" placeholder="CR1234567" autocapitalize="characters" /><small class="soft">It is at the top of your Deriv account. We add it to your deposit orders.</small></div>
            <div class="field"><label for="d-country">Country</label><input id="d-country" v-model="details.country" class="input" autocomplete="country-name" maxlength="60" /></div>
            <p v-if="detailsProblem" class="bad" role="alert">{{ detailsProblem }}</p>
            <div class="row"><button class="btn btn--primary" :disabled="saving">{{ saving ? 'Saving' : 'Save my details' }}</button></div>
          </form>

          <form class="card panel form" @submit.prevent="newPassword">
            <h2>Change password</h2>
            <div class="field"><label for="c-pw1">New password</label><input id="c-pw1" v-model="form.password" class="input" type="password" autocomplete="new-password" minlength="8" /></div>
            <div class="field"><label for="c-pw2">Type it again</label><input id="c-pw2" v-model="form.password2" class="input" type="password" autocomplete="new-password" minlength="8" /></div>
            <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
            <div class="row"><button class="btn btn--ghost" :disabled="busy">Change password</button></div>
          </form>

          <section class="card panel">
            <h2>Your data</h2>
            <p class="soft">To delete your account and everything in it, message Plero and we will do it within 2 working days.</p>
            <div class="row">
              <a :href="whatsappLink(site.contact.whatsapp, `Hi Plero, please delete my account (${user.email}).`)" target="_blank" rel="noopener" class="btn btn--ghost">Ask to delete my account</a>
              <button type="button" class="btn btn--ghost" @click="leave"><AppIcon name="logout" :size="18" /> Sign out</button>
            </div>
          </section>
        </template>
      </main>

      <!-- Phone: tabs at the bottom -->
      <nav class="dash__tabs" aria-label="My account">
        <button v-for="t in tabs" :key="t.id" type="button" :class="{ on: tab === t.id }" :aria-current="tab === t.id ? 'page' : undefined" @click="open(t.id)">
          <AppIcon :name="t.icon" :size="20" /><span>{{ t.id === 'journal' ? 'Journal' : t.id === 'profile' ? 'Details' : t.label }}</span>
        </button>
      </nav>
    </div>

    <Transition name="fade"><div v-if="toast" class="toast" role="status">{{ toast }}</div></Transition>
  </div>
</template>

<style scoped>
.acc {
  min-height: 70vh;
  background: var(--surface-alt);
}
.acc__wait,
.acc__center {
  display: grid;
  place-items: center;
  min-height: 60vh;
  padding-block: 48px;
}
.spin {
  width: 34px;
  height: 34px;
  border: 3px solid var(--indigo-100);
  border-top-color: var(--indigo-500);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
.box {
  display: grid;
  gap: 16px;
  width: min(100%, 440px);
  padding: clamp(24px, 4vw, 36px);
}
.box h1 {
  font-size: 26px;
}
.soft {
  color: var(--ink-mute);
}
.bad {
  margin: 0;
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  background: #fdecea;
  color: #a1261b;
  font-size: 14px;
}
.good {
  margin: 0;
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  background: #e6f6ef;
  color: var(--success);
  font-size: 14px;
}
.link {
  justify-self: center;
  border: 0;
  background: none;
  color: var(--indigo-600);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.fine {
  font-size: 12.5px;
  color: var(--ink-mute);
  text-align: center;
}
.pw {
  position: relative;
  display: block;
}
.pw .input {
  width: 100%;
  padding-right: 64px;
}
.pw button {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  border: 0;
  background: none;
  color: var(--indigo-600);
  font-weight: 600;
  cursor: pointer;
  padding: 6px 8px;
}
.seg {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 4px;
  border-radius: 999px;
  background: var(--indigo-50);
}
.seg button {
  height: 40px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: var(--ink-soft);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.seg .on {
  background: #fff;
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}
.google {
  gap: 10px;
}
.or {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0;
  color: var(--ink-mute);
  font-size: 13px;
}
.or::before,
.or::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--line);
}

/* Sign-in page */
.auth {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  min-height: calc(100vh - 72px);
}
.auth__art {
  position: relative;
  overflow: hidden;
  display: grid;
  align-items: center;
  padding: clamp(32px, 6vw, 80px);
  background: linear-gradient(150deg, var(--navy-950), var(--navy-800) 60%, var(--indigo-600));
  color: #fff;
}
.glow {
  position: absolute;
  border-radius: 50%;
  filter: blur(60px);
  opacity: 0.5;
}
.g1 {
  width: 380px;
  height: 380px;
  background: var(--indigo-400);
  top: -120px;
  right: -80px;
}
.g2 {
  width: 300px;
  height: 300px;
  background: #2fc79b;
  bottom: -140px;
  left: -60px;
  opacity: 0.25;
}
.auth__copy {
  position: relative;
  max-width: 520px;
}
.auth__copy .eyebrow {
  color: var(--indigo-200);
}
.auth__copy h2 {
  font-size: clamp(28px, 3.4vw, 40px);
  color: #fff;
}
.auth__copy ul {
  display: grid;
  gap: 18px;
  margin: 32px 0 0;
  padding: 0;
  list-style: none;
}
.auth__copy li {
  display: grid;
  grid-template-columns: 40px 1fr;
  gap: 14px;
  align-items: start;
  color: rgb(255 255 255 / 0.78);
}
.auth__copy li > :first-child {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  padding: 9px;
  border-radius: 12px;
  background: rgb(255 255 255 / 0.1);
  color: #fff;
}
.auth__copy b {
  color: #fff;
}
.auth__form {
  display: grid;
  place-items: center;
  padding: clamp(24px, 5vw, 56px) var(--gutter);
}

/* Dashboard */
.dash {
  display: grid;
  grid-template-columns: 250px minmax(0, 1fr);
  gap: 28px;
  align-items: start;
  padding-block: 32px 64px;
}
.dash__side {
  position: sticky;
  top: 96px;
  display: grid;
  gap: 18px;
}
.me {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.av {
  flex: none;
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--indigo-500), var(--indigo-400));
  color: #fff;
  font-weight: 700;
}
.me__t {
  display: grid;
  min-width: 0;
}
.me__t b,
.me__t small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.me__t small {
  color: var(--ink-mute);
}
.dash__side nav {
  display: grid;
  gap: 4px;
}
.dash__side nav button {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 46px;
  padding: 0 14px;
  border: 0;
  border-radius: 12px;
  background: none;
  color: var(--ink-soft);
  font: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.dash__side nav button:hover {
  background: #fff;
}
.dash__side nav .on {
  background: #fff;
  color: var(--indigo-600);
  box-shadow: var(--shadow-sm);
}
.dash__side .out {
  margin-top: 10px;
  color: var(--ink-mute);
}
.count {
  margin-left: auto;
  min-width: 22px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--indigo-500);
  color: #fff;
  font-size: 12px;
  text-align: center;
}
.dash__main {
  display: grid;
  gap: 20px;
  min-width: 0;
}
.dash__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}
.dash__head h1 {
  font-size: clamp(24px, 3vw, 32px);
}
.nudge {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 14px 18px;
  border: 1px solid var(--indigo-200);
  border-radius: var(--radius);
  background: var(--indigo-50);
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.nudge span {
  flex: 1;
}
.kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.kpi {
  display: grid;
  gap: 2px;
  padding: 18px;
  border-radius: var(--radius);
  background: #fff;
  border: 1px solid var(--line);
}
.kpi span {
  font-size: 13px;
  color: var(--ink-mute);
}
.kpi b {
  font: 700 clamp(20px, 2.4vw, 26px) / 1.2 var(--font-display);
  overflow-wrap: anywhere;
}
.kpi small {
  font-size: 13px;
  color: var(--ink-mute);
}
.up {
  color: var(--success);
}
.down {
  color: #c0392b;
}
.grid2 {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 20px;
}
.panel {
  display: grid;
  gap: 14px;
  padding: 22px;
  align-content: start;
}
.panel h2 {
  font-size: 19px;
}
.panel__h {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}
.bars {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 10px;
  align-items: end;
  height: 180px;
}
.bar {
  display: grid;
  grid-template-rows: 1fr auto;
  height: 100%;
  gap: 6px;
  text-align: center;
}
.bar i {
  align-self: end;
  border-radius: 8px 8px 3px 3px;
  background: linear-gradient(180deg, var(--indigo-400), var(--indigo-500));
  transition: height 0.6s ease;
}
.bar small {
  color: var(--ink-mute);
  font-size: 12px;
}
.quick {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.q {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  color: var(--ink);
  transition: border-color 0.15s ease, background 0.15s ease;
}
.q:hover {
  border-color: var(--indigo-200);
  background: var(--indigo-50);
}
.q > :first-child {
  flex: none;
  color: var(--indigo-500);
  margin-top: 2px;
}
.q span {
  display: grid;
  line-height: 1.35;
}
.q small {
  color: var(--ink-mute);
  font-size: 12.5px;
}
.olist {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.olist li {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) auto auto;
  gap: 12px;
  align-items: center;
  padding: 12px 0;
  border-top: 1px solid var(--line);
}
.olist li:first-child {
  border-top: 0;
}
.ic {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--indigo-50);
  color: var(--indigo-500);
}
.ic.usdt {
  background: #e6f6ef;
  color: #1a9e72;
}
.ic.china {
  background: #fdecea;
  color: #c0392b;
}
.ic.airtm {
  background: #e8f1fd;
  color: #2563eb;
}
.ic.buy {
  background: #e6f6ef;
  color: #1a9e72;
}
.ic.sell {
  background: #fdecea;
  color: #c0392b;
}
.o__t,
.o__m {
  display: grid;
  min-width: 0;
  line-height: 1.35;
}
.o__t b,
.o__t small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.o__m {
  text-align: right;
}
.o__t small,
.o__m small {
  color: var(--ink-mute);
  font-size: 13px;
}
.st {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  background: #fff4e0;
  color: #9a5b00;
}
.st.processing {
  background: var(--indigo-50);
  color: var(--indigo-600);
}
.st.completed {
  background: #e6f6ef;
  color: var(--success);
}
.st.cancelled {
  background: #f1f1f5;
  color: var(--ink-mute);
}
.empty {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 26px 16px;
  color: var(--ink-mute);
  text-align: center;
}
.empty a {
  color: var(--indigo-600);
  font-weight: 600;
}
.skel {
  height: 120px;
  border-radius: var(--radius);
  background: linear-gradient(90deg, #ececf4, #f6f6fb, #ececf4);
  background-size: 200% 100%;
  animation: shimmer 1.2s infinite;
}
@keyframes shimmer {
  to { background-position: -200% 0; }
}
.tstats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.tstats div {
  display: grid;
}
.tstats span,
.tstats small {
  color: var(--ink-mute);
  font-size: 13px;
}
.tstats b {
  font-size: 20px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chips button {
  height: 38px;
  padding: 0 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: #fff;
  color: var(--ink-soft);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.chips .on {
  border-color: var(--indigo-500);
  background: var(--indigo-500);
  color: #fff;
}
.chips small {
  opacity: 0.75;
  margin-left: 4px;
}
.ocards {
  display: grid;
  gap: 14px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.ocard {
  display: grid;
  gap: 16px;
  padding: 20px;
}
.ocard__top {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
}
.ocard__dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
  margin: 0;
}
.ocard__dl dt {
  font-size: 12.5px;
  color: var(--ink-mute);
}
.ocard__dl dd {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.04em;
}
.steps {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: s;
}
.steps li {
  position: relative;
  padding-top: 14px;
  font-size: 13px;
  color: var(--ink-mute);
}
.steps li::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 6px;
  border-radius: 3px;
  background: var(--line);
}
.steps .on {
  color: var(--ink);
  font-weight: 600;
}
.steps .on::before {
  background: var(--indigo-500);
}
.steps .on.no::before {
  background: var(--ink-mute);
}
.note {
  margin: 0;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--indigo-50);
  font-size: 14px;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.danger {
  color: #a1261b;
}
.tbl {
  width: 100%;
  border-collapse: collapse;
  font-size: 14.5px;
}
.tbl th,
.tbl td {
  padding: 10px 6px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}
.tbl th {
  font-size: 13px;
  color: var(--ink-mute);
  font-weight: 600;
}
.n {
  text-align: right !important;
  font-variant-numeric: tabular-nums;
}
.form {
  max-width: 640px;
}
.form .input {
  width: 100%;
}
.form small {
  font-size: 13px;
}
.dash__tabs {
  display: none;
}
.toast {
  position: fixed;
  left: 50%;
  bottom: 96px;
  z-index: 60;
  transform: translateX(-50%);
  max-width: calc(100vw - 32px);
  padding: 12px 18px;
  border-radius: 12px;
  background: var(--navy-900);
  color: #fff;
  box-shadow: var(--shadow-lg);
  font-size: 14.5px;
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (max-width: 960px) {
  .auth {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
  }
  .auth__art {
    padding-block: 36px;
  }
  .auth__copy ul {
    margin-top: 20px;
    gap: 12px;
  }
  .auth__form {
    order: -1;
  }
  .dash {
    grid-template-columns: minmax(0, 1fr);
    padding-bottom: 110px;
  }
  .dash__side {
    position: static;
  }
  .dash__side nav {
    display: none;
  }
  .kpis,
  .tstats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .grid2 {
    grid-template-columns: minmax(0, 1fr);
  }
  .dash__tabs {
    position: fixed;
    inset: auto 0 0;
    z-index: 55;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    padding: 6px 6px calc(6px + env(safe-area-inset-bottom));
    background: rgb(255 255 255 / 0.96);
    backdrop-filter: blur(10px);
    border-top: 1px solid var(--line);
  }
  .dash__tabs button {
    display: grid;
    justify-items: center;
    gap: 2px;
    padding: 6px 0;
    border: 0;
    background: none;
    color: var(--ink-mute);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .dash__tabs .on {
    color: var(--indigo-600);
  }
}
@media (max-width: 520px) {
  .quick {
    grid-template-columns: minmax(0, 1fr);
  }
  .olist li {
    grid-template-columns: 40px minmax(0, 1fr) auto;
  }
  .olist .st {
    grid-column: 2 / -1;
    justify-self: start;
  }
  .ocard__top {
    grid-template-columns: 44px minmax(0, 1fr);
  }
  .ocard__top .st {
    grid-column: 2;
    justify-self: start;
  }
}
</style>
