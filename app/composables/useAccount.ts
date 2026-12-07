// The signed-in customer, shared by the header, the account page, the order buttons and the trading journal.
import type { Session } from '@supabase/supabase-js'

export interface Profile {
  id: string
  full_name: string
  phone: string
  deriv_id: string
  country: string
  created_at: string
}

export interface Order {
  id: string
  reference: string
  service: 'deriv_deposit' | 'deriv_withdraw' | 'usdt' | 'airtm' | 'china' | 'giftcard'
  side: '' | 'buy' | 'sell'
  amount: number
  unit: string
  naira: number
  rate: number
  details: string
  status: 'pending' | 'processing' | 'completed' | 'cancelled'
  admin_note: string
  created_at: string
  updated_at: string
}

export type NewOrder = Pick<Order, 'service' | 'side' | 'amount' | 'unit' | 'naira' | 'rate' | 'details'>

// Kept for the whole visit. Only ever filled in the browser.
const session = shallowRef<Session | null>(null)
const profile = ref<Profile | null>(null)
const ready = ref(false)
const recovering = ref(false) // opened from a "reset your password" email
const google = ref(false)
let started = false

export const serviceNames: Record<Order['service'], string> = {
  deriv_deposit: 'Deriv deposit', deriv_withdraw: 'Deriv withdrawal', usdt: 'USDT', airtm: 'Airtm USD', china: 'China supplier payment', giftcard: 'Gift card',
}
export const statusNames: Record<Order['status'], string> = { pending: 'Pending', processing: 'Processing', completed: 'Completed', cancelled: 'Cancelled' }

// Supabase's messages, in plain words.
export function plainAuthError(message: string) {
  if (/invalid login/i.test(message)) return 'Wrong email or password.'
  if (/not confirmed/i.test(message)) return 'Please confirm your email first. Open the link we sent you, then sign in. No email? Press "Send the email again" below.'
  if (/already registered|already exists/i.test(message)) return 'An account with this email already exists. Sign in instead, or reset your password.'
  if (/rate limit|too many/i.test(message)) return 'Too many tries for now. Please wait a few minutes and try again.'
  if (/password should be|at least/i.test(message)) return 'Use a password of at least 8 characters.'
  if (/fetch|network/i.test(message)) return 'Could not reach the server. Check your internet and try again.'
  return message
}

export function useAccount() {
  const sb = useSupabase()

  async function loadProfile() {
    const id = session.value?.user.id
    if (!sb || !id) return (profile.value = null)
    const { data } = await sb.from('profiles').select('id,full_name,phone,deriv_id,country,created_at').eq('id', id).maybeSingle()
    profile.value = data as Profile | null
  }

  if (import.meta.client && !started) {
    started = true
    if (!sb) ready.value = true
    else {
      sb.auth.getSession().then(({ data }) => {
        session.value = data.session
        ready.value = true
        loadProfile()
      })
      sb.auth.onAuthStateChange((event, s) => {
        if (event === 'PASSWORD_RECOVERY') recovering.value = true
        const changed = s?.user.id !== session.value?.user.id
        session.value = s
        ready.value = true
        if (changed) loadProfile()
      })
      // Google sign-in only shows once it is switched on in Supabase.
      const { supabaseUrl, supabaseAnonKey } = useRuntimeConfig().public
      fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: String(supabaseAnonKey) } })
        .then((r) => r.json())
        .then((s) => (google.value = Boolean(s?.external?.google)))
        .catch(() => {})
    }
  }

  const user = computed(() => session.value?.user ?? null)
  const name = computed(() => profile.value?.full_name || String(user.value?.user_metadata?.full_name ?? '') || (user.value?.email ?? '').split('@')[0] || '')
  const back = () => `${location.origin}/account`

  async function signIn(email: string, password: string) {
    const { error } = await sb!.auth.signInWithPassword({ email: email.trim(), password })
    if (error) throw new Error(plainAuthError(error.message))
  }

  /** Returns true when the account is ready at once, false when the email must be confirmed first. */
  async function signUp(fullName: string, email: string, password: string) {
    const { data, error } = await sb!.auth.signUp({ email: email.trim(), password, options: { data: { full_name: fullName.trim() }, emailRedirectTo: back() } })
    if (error) throw new Error(plainAuthError(error.message))
    // Supabase answers like this, without an error, when the email already has an account.
    if (data.user && !data.user.identities?.length) throw new Error(plainAuthError('already registered'))
    return Boolean(data.session)
  }

  async function signInWithGoogle() {
    const { error } = await sb!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back() } })
    if (error) throw new Error(plainAuthError(error.message))
  }

  /** Sends the "confirm your email" message again. */
  async function resendConfirm(email: string) {
    const { error } = await sb!.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: back() } })
    if (error) throw new Error(plainAuthError(error.message))
  }

  async function sendReset(email: string) {
    const { error } = await sb!.auth.resetPasswordForEmail(email.trim(), { redirectTo: back() })
    if (error) throw new Error(plainAuthError(error.message))
  }

  async function setPassword(password: string) {
    const { error } = await sb!.auth.updateUser({ password })
    if (error) throw new Error(plainAuthError(error.message))
    recovering.value = false
  }

  async function signOut() {
    await sb?.auth.signOut()
    profile.value = null
  }

  async function saveProfile(change: Partial<Pick<Profile, 'full_name' | 'phone' | 'deriv_id' | 'country'>>) {
    const { data, error } = await sb!.from('profiles').update(change).eq('id', user.value!.id).select('id,full_name,phone,deriv_id,country,created_at').single()
    if (error) throw new Error(error.message)
    profile.value = data as Profile
  }

  /** Records an order for the signed-in customer and returns its reference, or null when nobody is signed in. */
  async function placeOrder(order: NewOrder, reference = newReference()) {
    if (!sb || !user.value) return null
    const { data, error } = await sb.from('orders').insert({ ...order, reference, user_id: user.value.id }).select('reference').single()
    if (error) throw new Error(error.message)
    return data.reference as string
  }

  return { sb, session, user, profile, name, ready, recovering, google, loadProfile, signIn, signUp, signInWithGoogle, resendConfirm, sendReset, setPassword, signOut, saveProfile, placeOrder }
}

// Easy to read out and type: no 0, O, 1 or I.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function newReference() {
  const pick = crypto.getRandomValues(new Uint8Array(6))
  return `PL-${[...pick].map((n) => LETTERS[n % LETTERS.length]).join('')}`
}

/** The order that was just saved, shown in a box with its reference and the message to send. */
export const orderNotice = ref<{ reference: string; message: string; href: string; state: 'saving' | 'saved' | 'failed'; copied: boolean; problem?: string } | null>(null)

/**
 * For the "Continue on WhatsApp" buttons. A signed-in customer's order is saved with a reference, and a box shows
 * the reference and the message, already copied, before they go to WhatsApp. Business links (wa.me/message/...)
 * cannot carry a typed message, so the copy is what lets the reference reach Plero. Anyone else simply goes to
 * WhatsApp, as before.
 */
export function useOrderButton() {
  const { user, placeOrder } = useAccount()
  function open(e: MouseEvent, base: string, text: string, order: NewOrder | null) {
    if (!user.value || !order || !(order.amount > 0)) return
    e.preventDefault()
    const reference = newReference()
    const message = `${text} My Plero order reference is ${reference}.`
    const notice = { reference, message, href: whatsappLink(base, message), state: 'saving' as const, copied: false }
    orderNotice.value = notice
    // Copied now, while the tap still counts, because some phones only allow it then.
    navigator.clipboard?.writeText(message).then(() => { if (orderNotice.value?.reference === reference) orderNotice.value = { ...orderNotice.value, copied: true } }, () => {})
    placeOrder(order, reference).then(
      () => { if (orderNotice.value?.reference === reference) orderNotice.value = { ...orderNotice.value, state: 'saved' } },
      (err: Error) => { if (orderNotice.value?.reference === reference) orderNotice.value = { ...orderNotice.value, state: 'failed', problem: err.message } },
    )
  }
  return { user, open }
}
