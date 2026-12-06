<script setup lang="ts">
// The box that appears after a signed-in customer starts an order: the reference, the message, and WhatsApp.
import { orderNotice } from '~/composables/useAccount'

const box = ref<HTMLElement>()
const close = () => (orderNotice.value = null)
async function copy() {
  if (!orderNotice.value) return
  try {
    await navigator.clipboard.writeText(orderNotice.value.message)
    orderNotice.value = { ...orderNotice.value, copied: true }
  } catch {
    // Selecting the text lets the customer copy it by hand.
    const range = document.createRange()
    const p = box.value?.querySelector('.msg')
    if (p) {
      range.selectNodeContents(p)
      getSelection()?.removeAllRanges()
      getSelection()?.addRange(range)
    }
  }
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}
watch(orderNotice, (n, old) => {
  if (n && !old) nextTick(() => box.value?.querySelector<HTMLElement>('.go')?.focus())
})
onMounted(() => addEventListener('keydown', onKey))
onBeforeUnmount(() => removeEventListener('keydown', onKey))
</script>

<template>
  <Transition name="pop">
    <div v-if="orderNotice" class="veil" @click.self="close">
      <div ref="box" class="sheet" role="dialog" aria-modal="true" aria-labelledby="os-title">
        <button type="button" class="x" aria-label="Close" @click="close"><AppIcon name="close" :size="20" /></button>
        <span class="tick" :class="orderNotice.state"><AppIcon :name="orderNotice.state === 'failed' ? 'close' : 'check'" :size="26" /></span>
        <h2 id="os-title">{{ orderNotice.state === 'failed' ? 'The order could not be saved' : 'Your order is started' }}</h2>
        <p v-if="orderNotice.state === 'failed'" class="bad">{{ orderNotice.problem }} You can still send it on WhatsApp.</p>
        <p v-else class="soft">{{ orderNotice.state === 'saving' ? 'Saving it to your account…' : 'It is saved in your account, where you can follow it.' }}</p>
        <div class="ref"><small>Order reference</small><b>{{ orderNotice.reference }}</b></div>
        <div class="msgbox">
          <p class="msg">{{ orderNotice.message }}</p>
          <button type="button" class="copy" @click="copy">{{ orderNotice.copied ? 'Copied' : 'Copy' }}</button>
        </div>
        <p class="soft small">{{ orderNotice.copied ? 'The message is copied. In WhatsApp, paste it and send it.' : 'Copy the message, then paste it in WhatsApp and send it.' }}</p>
        <a :href="orderNotice.href" target="_blank" rel="noopener" class="btn btn--primary btn--block go" @click="close">
          <AppIcon name="chat" :size="18" /> Open WhatsApp
        </a>
        <NuxtLink to="/account?tab=orders" class="link" @click="close">See my orders</NuxtLink>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.veil {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(12 12 36 / 0.55);
  backdrop-filter: blur(4px);
}
.sheet {
  position: relative;
  display: grid;
  gap: 14px;
  justify-items: center;
  width: min(100%, 440px);
  max-height: calc(100vh - 32px);
  overflow: auto;
  padding: 28px 24px 22px;
  border-radius: var(--radius-lg);
  background: #fff;
  box-shadow: var(--shadow-lg);
  text-align: center;
}
.x {
  position: absolute;
  top: 12px;
  right: 12px;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 50%;
  background: var(--surface-alt);
  color: var(--ink-soft);
  cursor: pointer;
}
.tick {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: #e6f6ef;
  color: var(--success);
}
.tick.saving {
  background: var(--indigo-50);
  color: var(--indigo-500);
}
.tick.failed {
  background: #fdecea;
  color: #c0392b;
}
h2 {
  font-size: 22px;
}
.soft {
  margin: 0;
  color: var(--ink-mute);
}
.small {
  font-size: 13.5px;
}
.bad {
  margin: 0;
  color: #a1261b;
}
.ref {
  display: grid;
  gap: 2px;
  width: 100%;
  padding: 12px;
  border: 1px dashed var(--indigo-200);
  border-radius: 14px;
  background: var(--indigo-50);
}
.ref small {
  color: var(--ink-mute);
}
.ref b {
  font: 700 26px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.08em;
  color: var(--navy-800);
}
.msgbox {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  align-items: start;
  width: 100%;
  padding: 12px;
  border-radius: 14px;
  background: var(--surface-alt);
  text-align: left;
}
.msg {
  margin: 0;
  font-size: 14px;
  user-select: all;
  overflow-wrap: anywhere;
}
.copy {
  height: 34px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: #fff;
  color: var(--indigo-600);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.link {
  color: var(--indigo-600);
  font-weight: 600;
}
.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.2s ease;
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
}
</style>
