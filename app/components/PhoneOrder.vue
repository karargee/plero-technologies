<script setup lang="ts">
// An illustration of a Deriv deposit on WhatsApp, drawn in code: the messages appear one after another and the
// chat starts again. It uses today's deposit rate. Clearly an example, not a real customer's chat.
const { deriv } = useRates()
const usd = 50
const naira = computed(() => formatMoney(deriv.value.depositRate * usd))
const messages = computed(() => [
  { me: true, text: `Hi Plero, please fund my Deriv account with $${usd}` },
  { me: false, text: `Sure! That is ${naira.value} at today's rate. Send it to our account and share the receipt.` },
  { me: true, text: 'Paid ✅ receipt attached', file: true },
  { me: false, text: `Done. $${usd} is in your Deriv account 🎉` },
])
</script>

<template>
  <figure class="phone" aria-label="Example: a Deriv deposit on WhatsApp with Plero">
    <div class="phone__body">
      <div class="phone__notch" aria-hidden="true" />
      <header class="phone__bar">
        <span class="phone__avatar" aria-hidden="true">P</span>
        <span><b>Plero Technologies</b><small>online</small></span>
      </header>
      <ol class="phone__chat">
        <li v-for="(m, i) in messages" :key="i" :class="{ me: m.me }" :style="{ '--i': i }">
          <span v-if="m.file" class="phone__file" aria-hidden="true">🧾 receipt.jpg</span>
          {{ m.text }}
          <small aria-hidden="true">{{ ['10:02', '10:03', '10:05', '10:11'][i] }}<template v-if="m.me"> ✓✓</template></small>
        </li>
      </ol>
      <div class="phone__type" aria-hidden="true"><span>Message</span><i /></div>
    </div>
    <figcaption>Example order. Real orders are on WhatsApp with a real person.</figcaption>
  </figure>
</template>

<style scoped>
.phone {
  margin: 0;
  display: grid;
  justify-items: center;
  gap: 10px;
}
.phone__body {
  position: relative;
  width: 260px;
  height: 470px;
  padding: 14px 10px 12px;
  border-radius: 38px;
  background: #0b141a;
  border: 6px solid #1f2937;
  box-shadow: 0 30px 60px -20px rgb(0 0 0 / 0.6), inset 0 0 0 2px #374151;
  display: grid;
  grid-template-rows: auto 1fr auto;
  overflow: hidden;
  animation: phone-float 6s ease-in-out infinite;
}
@keyframes phone-float {
  50% {
    transform: translateY(-10px) rotate(-1deg);
  }
}
.phone__notch {
  position: absolute;
  top: 6px;
  left: 50%;
  width: 80px;
  height: 18px;
  transform: translateX(-50%);
  border-radius: 99px;
  background: #000;
  z-index: 2;
}
.phone__bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 14px -10px 0;
  padding: 8px 12px;
  background: #1f2c34;
  color: #e9edef;
  font-size: 13px;
}
.phone__bar small {
  display: block;
  font-size: 11px;
  color: #8ee0b9;
}
.phone__avatar {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: linear-gradient(135deg, #6c70d1, #3d3f93);
  font-weight: 700;
}
.phone__chat {
  list-style: none;
  margin: 0;
  padding: 12px 2px;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 8px;
  background: radial-gradient(circle at 30% 20%, rgb(255 255 255 / 0.03), transparent 60%), #0b141a;
}
.phone__chat li {
  position: relative;
  max-width: 82%;
  padding: 7px 10px 16px;
  border-radius: 10px 10px 10px 2px;
  background: #1f2c34;
  color: #e9edef;
  font-size: 12.5px;
  line-height: 1.35;
  opacity: 0;
  animation: phone-msg-0 14s ease infinite;
}
.phone__chat li:nth-child(2) {
  animation-name: phone-msg-1;
}
.phone__chat li:nth-child(3) {
  animation-name: phone-msg-2;
}
.phone__chat li:nth-child(4) {
  animation-name: phone-msg-3;
}
.phone__chat li.me {
  align-self: flex-end;
  border-radius: 10px 10px 2px 10px;
  background: #005c4b;
}
.phone__chat small {
  position: absolute;
  right: 8px;
  bottom: 3px;
  font-size: 9.5px;
  color: rgb(233 237 239 / 0.6);
}
.phone__chat li.me small {
  color: #53bdeb;
}
.phone__file {
  display: block;
  margin-bottom: 4px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgb(0 0 0 / 0.2);
  font-size: 11.5px;
}
@keyframes phone-msg-0 {
  0%,
  4% {
    opacity: 0;
    transform: translateY(10px) scale(0.96);
  }
  7%,
  88% {
    opacity: 1;
    transform: none;
  }
  94%,
  100% {
    opacity: 0;
    transform: none;
  }
}
@keyframes phone-msg-1 {
  0%,
  20% {
    opacity: 0;
    transform: translateY(10px) scale(0.96);
  }
  23%,
  88% {
    opacity: 1;
    transform: none;
  }
  94%,
  100% {
    opacity: 0;
    transform: none;
  }
}
@keyframes phone-msg-2 {
  0%,
  36% {
    opacity: 0;
    transform: translateY(10px) scale(0.96);
  }
  39%,
  88% {
    opacity: 1;
    transform: none;
  }
  94%,
  100% {
    opacity: 0;
    transform: none;
  }
}
@keyframes phone-msg-3 {
  0%,
  52% {
    opacity: 0;
    transform: translateY(10px) scale(0.96);
  }
  55%,
  88% {
    opacity: 1;
    transform: none;
  }
  94%,
  100% {
    opacity: 0;
    transform: none;
  }
}
.phone__type {
  display: flex;
  align-items: center;
  gap: 8px;
}
.phone__type span {
  flex: 1;
  padding: 8px 12px;
  border-radius: 99px;
  background: #1f2c34;
  color: #8696a0;
  font-size: 12px;
}
.phone__type i {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #00a884;
}
figcaption {
  font-size: 12px;
  color: rgb(255 255 255 / 0.65);
  text-align: center;
}
@media (prefers-reduced-motion: reduce) {
  .phone__body {
    animation: none;
  }
  .phone__chat li {
    animation: none;
    opacity: 1;
  }
}
</style>
