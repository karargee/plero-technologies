# Plero Technologies — website

Nuxt 4 site for a Deriv payment agent: Home, Deposit & Withdraw (`/deriv`), Live charts (`/markets`),
Tools (`/tools`), Guides (`/guides`), Gift cards, About, Support. Also serves `/sitemap.xml` and `/robots.txt`.

Add or edit guide articles in `app/data/guides.ts` — no page code needed.

**Plero Pay** (`/plero-pay`, `/plero-pay/usdt`, `/plero-pay/airtm`, `/plero-pay/china`): rates, limits,
networks, payment methods, steps and FAQs all live in `app/data/pay.ts`.

Live charts stream from Deriv's public WebSocket feed
(`wss://api.derivws.com/trading/v1/options/ws/public`) — no API key needed. Logic is in
`app/composables/useDeriv.ts`; the chart is `app/components/deriv/DerivChart.vue`.

## Trading tools (`/trading`)

Check my trade, Strategies, Fundamentals, Research, Journal and Advanced chart. The browser code is in `app/trading/`,
the strategy library in `shared/trading/strategies.js`, and the server code in `server/trading/` and
`server/api/trading/`. Journals and research are saved in each visitor's own browser.

Strategies, fundamentals, the journal and the chart need no setup. Fundamentals come from the Forex Factory
weekly calendar, the Bank for International Settlements and Deriv (`server/trading/fundamentals.js`). Check my trade and Research use an AI service,
so they stay off until all three of these are in place:

1. Run `supabase/003_ai_usage.sql` in the Supabase SQL Editor (it counts requests for the daily limits).
2. `NUXT_SUPABASE_SERVICE_KEY` in Vercel.
3. One AI key in Vercel, then redeploy:
   - `GEMINI_API_KEY` from https://aistudio.google.com/apikey. The free plan has daily limits, no web search,
     and lets Google use what visitors send. Its terms do not allow visitors in the UK, EEA or Switzerland,
     so the AI tools are closed there. Busy models are skipped for the next one in `server/trading/gemini.js`.
   - or `ANTHROPIC_API_KEY` from https://platform.claude.com (paid, with web search). It is used if both are set.

`/api/trading/status` says which step is missing. With Gemini the site sets no limit of its own. With Claude,
which is paid, the limits are 6 requests a day per visitor and 40 for the whole site. Change them with `NUXT_AI_PER_VISITOR` and `NUXT_AI_PER_SITE`.

`npm run build` then `npm test` tests it all against stand-ins, with no keys and no cost.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
```

## Edit content

All copy, rates, contacts, stats, testimonials and FAQs live in `app/data/site.ts`.
The `deriv` block there holds your affiliate sign-up link, payment agent ID/email, deposit and
withdrawal rates, limits and Deriv app id.
Items marked `TODO` are placeholders — replace them before launch.
Emptying the `stats` or `testimonials` arrays hides those sections.

## Admin = full CMS

`/admin` (works on phone and desktop; installable to the home screen):

- **Overview** — pending reviews, unread messages, live rates, quick actions
- **Rates / Gift cards** — every price and limit
- **Content** — every text on the site (hero, section headings, page headers, About, features, stats,
  steps, FAQs, guides, Plero Pay text, business/contact details, Deriv agent details, announcement
  banner) and **photos** (upload to Supabase Storage)
- **Reviews** — visitors submit, you approve / reject / feature / edit; you can also write them
- **Messages** — contact-form inbox

Database setup: run `supabase/schema.sql`, then `supabase/002_content_testimonials.sql`.
Defaults for all content live in `app/data/*.ts`; admin edits override them.

## Admin page (Supabase)

`/admin` lets you edit all rates (Deriv, USDT, Airtm, China), gift cards, and read contact-form
messages. Changes appear on the public site within ~30 seconds — no redeploy.

One-time setup:

1. **Create tables:** Supabase Dashboard → SQL Editor → paste `supabase/schema.sql` → Run.
2. **Create your login:** Authentication → Users → Add user (email + password).
3. **Make it an admin:** SQL Editor → `insert into public.admins (email) values ('YOUR EMAIL');`
4. **Add env vars in Vercel** (Settings → Environment Variables), from Supabase → Project Settings → API:
   - `NUXT_PUBLIC_SUPABASE_URL` — Project URL
   - `NUXT_PUBLIC_SUPABASE_ANON_KEY` — `anon` `public` key
   - `NUXT_SUPABASE_SERVICE_KEY` — `service_role` key (secret; saves contact messages)
5. Redeploy, then open `/admin`.

Security: Row Level Security only lets emails in `admins` change data. If Supabase isn't configured
or is down, the site falls back to the built-in rates in `app/data/site.ts` and `app/data/pay.ts`.

## Deploy (Vercel)

1. Push this folder to GitHub.
2. In Vercel: **Add New → Project → import the repo**. Framework is auto-detected as Nuxt; keep the defaults.
   If the repo root is the parent folder, set **Root Directory** to `plero-site`.
3. Add environment variables (Project → Settings → Environment Variables) for the Support form:

| Variable | Value |
| --- | --- |
| `NUXT_RESEND_API_KEY` | API key from https://resend.com |
| `NUXT_CONTACT_TO` | Inbox that receives messages |
| `NUXT_CONTACT_FROM` | e.g. `Plero <hello@yourdomain.com>` (domain verified in Resend) |

Without these, the form still works by opening the visitor's email app.
