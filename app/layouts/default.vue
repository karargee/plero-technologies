<template>
  <div class="layout">
    <ScrollProgress />
    <AnnouncementBar />
    <SiteHeader />
    <main id="main">
      <slot />
    </main>
    <SiteFooter />
    <WhatsAppFab />
    <ClientOnly><OrderSaved /></ClientOnly>
  </div>
</template>

<style scoped>
.layout {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
main {
  flex: 1;
}
</style>
