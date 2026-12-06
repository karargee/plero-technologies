<script setup lang="ts">
// The line under an order button: saved to your account, or sign in to keep track.
const { user } = useAccount()
</script>

<template>
  <ClientOnly>
    <p class="onote">
      <template v-if="user"><AppIcon name="check" :size="15" /> This order will be saved in <NuxtLink to="/account?tab=orders">your account</NuxtLink>.</template>
      <template v-else><NuxtLink to="/account">Sign in or create an account</NuxtLink> to keep track of your orders.</template>
    </p>
  </ClientOnly>
</template>

<style scoped>
.onote {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 6px;
  margin: 0;
  font-size: 13px;
  color: var(--ink-mute);
  text-align: center;
}
.onote a {
  color: var(--indigo-600);
  font-weight: 600;
}
</style>
