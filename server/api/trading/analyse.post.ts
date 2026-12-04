import { route } from '../../trading/handler.js'
import { readImages } from '../../trading/input.js'
import { spend } from '../../trading/limits.js'
import { analyseChart } from '../../trading/ai.js'
import { candles } from '../../trading/market.js'
import { brief, facts } from '../../trading/fundamentals.js'
import { place } from '../../trading/place.js'

export default route(async (event: any) => {
  const body = (await readBody(event)) ?? {}
  const images = readImages(body.images)
  await spend(event)
  // For a live chart, send the exact prices too. The image alone still works if this fails.
  const [live, today]: any[] = await Promise.all([
    body.market ? candles(body.market.symbol, body.market.frame).catch(() => null) : null,
    facts(getRequestURL(event).origin),
  ])
  const analysis = await analyseChart({ images, live, facts: brief(today), note: String(body.note ?? '').slice(0, 500).trim() })
  return place(analysis, { market: live ? body.market : null, images, news: today.news, today })
})
