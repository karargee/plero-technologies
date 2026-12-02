import { route } from '../../trading/handler.js'
import { readImages } from '../../trading/input.js'
import { spend } from '../../trading/limits.js'
import { analyseChart } from '../../trading/claude.js'
import { candles } from '../../trading/market.js'

export default route(async (event: any) => {
  const body = (await readBody(event)) ?? {}
  const images = readImages(body.images)
  await spend(event)
  // For a live chart, send the exact prices too. The image alone still works if this fails.
  const live = body.market ? await candles(body.market.symbol, body.market.frame).catch(() => null) : null
  return analyseChart({ images, live, note: String(body.note ?? '').slice(0, 500).trim() })
})
