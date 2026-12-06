<script setup lang="ts">
// Every customer order. Plero moves each one along and can leave a note the customer sees.
import type { SupabaseClient } from '@supabase/supabase-js'
import { serviceNames, statusNames, type Order } from '~/composables/useAccount'

const props = defineProps<{ sb: SupabaseClient }>()
const emit = defineEmits<{ toast: [msg: string, kind?: 'ok' | 'err']; pending: [n: number] }>()

type Row = Order & { user_id: string; profiles: { full_name: string; phone: string; deriv_id: string; email: string } | null }

const rows = ref<Row[]>([])
const loading = ref(true)
const problem = ref('')
const filter = ref<'open' | Order['status'] | 'all'>('open')
const search = ref('')
const open = ref<string | null>(null)
const notes = reactive<Record<string, string>>({})

async function load() {
  loading.value = true
  const { data, error } = await props.sb.from('orders').select('*, profiles(full_name, phone, deriv_id, email)').order('created_at', { ascending: false }).limit(500)
  loading.value = false
  if (error) {
    problem.value = /relation|does not exist|schema cache/i.test(error.message)
      ? 'The orders table is not in Supabase yet. Run supabase/004_accounts.sql in the SQL Editor once.'
      : error.message
    return
  }
  problem.value = ''
  rows.value = (data ?? []) as Row[]
  for (const r of rows.value) notes[r.id] = r.admin_note
  emit('pending', rows.value.filter((r) => r.status === 'pending').length)
}

const shown = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r) => {
    const want = filter.value === 'all' || (filter.value === 'open' ? r.status === 'pending' || r.status === 'processing' : r.status === filter.value)
    if (!want) return false
    if (!q) return true
    return [r.reference, r.profiles?.full_name, r.profiles?.email, r.profiles?.phone, r.profiles?.deriv_id, serviceNames[r.service]].some((x) => String(x ?? '').toLowerCase().includes(q))
  })
})
const count = (f: typeof filter.value) => rows.value.filter((r) => f === 'all' || (f === 'open' ? r.status === 'pending' || r.status === 'processing' : r.status === f)).length

const today = computed(() => {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const t = rows.value.filter((r) => new Date(r.created_at) >= start)
  return { n: t.length, done: rows.value.filter((r) => r.status === 'completed' && new Date(r.updated_at) >= start).reduce((s, r) => s + Number(r.naira), 0) }
})
const customers = computed(() => new Set(rows.value.map((r) => r.user_id)).size)

async function setStatus(r: Row, status: Order['status']) {
  const admin_note = (notes[r.id] ?? '').trim().slice(0, 500)
  const { error } = await props.sb.from('orders').update({ status, admin_note }).eq('id', r.id)
  if (error) return emit('toast', `Could not update ${r.reference}: ${error.message}`, 'err')
  Object.assign(r, { status, admin_note, updated_at: new Date().toISOString() })
  notes[r.id] = admin_note
  emit('pending', rows.value.filter((x) => x.status === 'pending').length)
  emit('toast', `${r.reference} is now ${statusNames[status].toLowerCase()}.`)
}

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`
const when = (s: string) => new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
const amountOf = (o: Order) => `${o.unit === 'CNY' ? '¥' : o.unit === 'USD' ? '$' : ''}${Number(o.amount).toLocaleString('en-US')}${o.unit === 'USDT' ? ' USDT' : ''}`
const titleOf = (o: Order) => `${o.side ? `${o.side === 'buy' ? 'Buy' : 'Sell'} ` : ''}${serviceNames[o.service]}`
const chip = { pending: 'a-chip--amber', processing: 'a-chip--accent', completed: 'a-chip--green', cancelled: '' }
const wa = (phone: string, r: Row) => {
  let d = phone.replace(/\D/g, '')
  if (/^0\d{10}$/.test(d)) d = `234${d.slice(1)}`
  return d ? `https://wa.me/${d}?text=${encodeURIComponent(`Hello ${r.profiles?.full_name ?? ''}, this is Plero about your order ${r.reference}.`)}` : ''
}

onMounted(load)
</script>

<template>
  <div>
    <div class="a-head">
      <div>
        <h1>Orders</h1>
        <p>Orders customers placed while signed in. Change the status as you work, and they see it in their account.</p>
      </div>
      <div class="a-actions"><button class="a-btn a-btn--sm" type="button" @click="load">Refresh</button></div>
    </div>

    <div class="sum">
      <div class="a-card a-card--pad"><small>Waiting</small><b>{{ count('pending') }}</b></div>
      <div class="a-card a-card--pad"><small>Orders today</small><b>{{ today.n }}</b></div>
      <div class="a-card a-card--pad"><small>Completed today</small><b>{{ naira(today.done) }}</b></div>
      <div class="a-card a-card--pad"><small>Customers with orders</small><b>{{ customers }}</b></div>
    </div>

    <div class="bar">
      <div class="a-seg">
        <button v-for="f in (['open', 'pending', 'processing', 'completed', 'cancelled', 'all'] as const)" :key="f" type="button" :class="{ on: filter === f }" @click="filter = f">
          {{ f === 'open' ? 'To do' : f === 'all' ? 'All' : statusNames[f] }} <span class="a-count">{{ count(f) }}</span>
        </button>
      </div>
      <input v-model="search" class="a-input find" type="search" placeholder="Search reference, name, email, phone or Deriv ID" aria-label="Search orders" />
    </div>

    <p v-if="problem" class="a-note">{{ problem }}</p>
    <div v-else-if="loading" class="list"><div v-for="n in 3" :key="n" class="a-skel" style="height: 80px" /></div>
    <div v-else-if="!shown.length" class="a-card a-empty">{{ rows.length ? 'No orders like that.' : 'No orders yet. They appear here when signed-in customers press Continue on WhatsApp.' }}</div>

    <ul v-else class="list">
      <li v-for="r in shown" :key="r.id" class="a-card ord" :class="{ open: open === r.id }">
        <button type="button" class="ord__head" :aria-expanded="open === r.id" @click="open = open === r.id ? null : r.id">
          <span class="ref">{{ r.reference }}</span>
          <span class="who"><b>{{ r.profiles?.full_name || r.profiles?.email || 'Customer' }}</b><small>{{ titleOf(r) }} · {{ amountOf(r) }}</small></span>
          <span class="money">{{ naira(Number(r.naira)) }}</span>
          <span class="a-chip" :class="chip[r.status]">{{ statusNames[r.status] }}</span>
          <span class="date">{{ when(r.created_at) }}</span>
        </button>
        <div v-if="open === r.id" class="ord__body">
          <dl>
            <div><dt>Customer</dt><dd>{{ r.profiles?.full_name || 'No name given' }}</dd></div>
            <div><dt>Email</dt><dd>{{ r.profiles?.email || 'Not known' }}</dd></div>
            <div><dt>Phone</dt><dd>{{ r.profiles?.phone || 'Not given' }}</dd></div>
            <div><dt>Deriv ID</dt><dd>{{ r.profiles?.deriv_id || 'Not given' }}</dd></div>
            <div><dt>Order</dt><dd>{{ titleOf(r) }}, {{ amountOf(r) }}</dd></div>
            <div><dt>Naira</dt><dd>{{ naira(Number(r.naira)) }} at {{ naira(Number(r.rate)) }}</dd></div>
            <div v-if="r.details"><dt>Details</dt><dd>{{ r.details }}</dd></div>
            <div><dt>Last change</dt><dd>{{ when(r.updated_at) }}</dd></div>
          </dl>
          <label class="a-label">Note for the customer (they see it)
            <textarea v-model="notes[r.id]" class="a-input" rows="2" maxlength="500" placeholder="For example: Paid. Check your Deriv account." />
          </label>
          <div class="a-actions">
            <button v-if="r.status !== 'processing'" type="button" class="a-btn a-btn--sm" @click="setStatus(r, 'processing')">Processing</button>
            <button v-if="r.status !== 'completed'" type="button" class="a-btn a-btn--sm a-btn--green" @click="setStatus(r, 'completed')">Completed</button>
            <button v-if="r.status !== 'cancelled'" type="button" class="a-btn a-btn--sm a-btn--danger" @click="setStatus(r, 'cancelled')">Cancel</button>
            <button v-if="notes[r.id] !== r.admin_note" type="button" class="a-btn a-btn--sm a-btn--primary" @click="setStatus(r, r.status)">Save note</button>
            <a v-if="r.profiles?.phone && wa(r.profiles.phone, r)" :href="wa(r.profiles.phone, r)" target="_blank" rel="noopener" class="a-btn a-btn--sm">WhatsApp the customer</a>
            <a v-if="r.profiles?.email" :href="`mailto:${r.profiles.email}?subject=${encodeURIComponent(`Your Plero order ${r.reference}`)}`" class="a-btn a-btn--sm">Email</a>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.sum {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}
.sum div {
  display: grid;
  gap: 4px;
}
.sum small {
  color: var(--a-mute);
}
.sum b {
  font-size: 24px;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin-bottom: 14px;
}
.find {
  flex: 1;
  min-width: 220px;
}
.list {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.ord__head {
  width: 100%;
  display: grid;
  grid-template-columns: 92px minmax(0, 1.4fr) auto auto auto;
  gap: 14px;
  align-items: center;
  padding: 14px 16px;
  border: 0;
  background: transparent;
  color: var(--a-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.ref {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 700;
  letter-spacing: 0.04em;
}
.who {
  display: grid;
  min-width: 0;
}
.who b,
.who small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.who small,
.date {
  color: var(--a-mute);
  font-size: 13px;
}
.money {
  font-weight: 700;
}
.ord__body {
  display: grid;
  gap: 14px;
  padding: 0 16px 16px;
}
dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 10px 16px;
  margin: 0;
}
dt {
  font-size: 12.5px;
  color: var(--a-mute);
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
@media (max-width: 760px) {
  .sum {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .ord__head {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .ref {
    grid-column: 1 / -1;
  }
  .date {
    grid-column: 1 / -1;
  }
}
</style>
