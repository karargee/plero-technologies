export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  components: [{ path: '~/components', pathPrefix: false }],
  // Old URLs keep working.
  routeRules: {
    '/rates': { redirect: { to: '/gift-cards', statusCode: 301 } },
    '/how-it-works': { redirect: { to: '/deriv', statusCode: 301 } },
    // These two tabs were folded into Check my trade's top-down engine.
    '/trading/snr': { redirect: { to: '/trading', statusCode: 301 } },
    '/trading/airforexone': { redirect: { to: '/trading', statusCode: 301 } },
    // Admin runs only in the browser and is hidden from search engines.
    '/admin/**': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow' } },
    '/admin': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow' } },
    // Each customer's own page runs only in the browser.
    '/account': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow' } },
  },
  // Reading a chart can take a couple of minutes.
  nitro: { vercel: { functions: { maxDuration: 300 } } },
  // Server-only secrets come from env vars (NUXT_*). Public values (NUXT_PUBLIC_*) are sent to browsers.
  runtimeConfig: {
    resendApiKey: '',
    contactTo: '',
    contactFrom: 'Plero Website <onboarding@resend.dev>',
    /** Supabase service-role key, server only, never exposed. Used to save contact messages. */
    supabaseServiceKey: '',
    /** AI requests allowed per day on /trading, for each visitor and for the whole site. */
    aiPerVisitor: 6,
    aiPerSite: 40,
    public: {
      // Public by design (Row Level Security protects the data). Env vars
      // NUXT_PUBLIC_SUPABASE_URL / NUXT_PUBLIC_SUPABASE_ANON_KEY override these if set.
      /** Project URL, e.g. https://abcd1234.supabase.co */
      supabaseUrl: 'https://mafwwnirwperxtbotlgq.supabase.co',
      /** Supabase publishable key (project: plerotechnologies). */
      supabaseAnonKey: 'sb_publishable__ce14Txy13KWHcpDej6KEg_0MPkvu63',
    },
  },
  app: {
    pageTransition: { name: 'page', mode: 'out-in' },
    head: {
      htmlAttrs: { lang: 'en' },
      titleTemplate: '%s · Plero Technologies',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#1b1a4a' },
        {
          name: 'description',
          content:
            'Plero Technologies: Deriv payment agent and Plero Pay. Buy & sell USDT and Airtm USD, pay Chinese suppliers, all in Naira. Live Deriv charts.',
        },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Sora:wght@600;700;800&display=swap',
        },
      ],
    },
  },
})
