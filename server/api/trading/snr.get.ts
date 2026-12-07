import { UserError } from '../../../shared/trading/errors.js'
import { levelsNear, liveRead } from '../../../shared/trading/msnr.js'
import { route, share } from '../../trading/handler.js'
import { candles, markets } from '../../trading/market.js'

// The Malaysian SNR page: the published routine on live prices, and nothing else. No screenshot and no AI.
const frames = ['1D', '4h', '1h', '15m'] as const
export default route(async (event: any) => {
  const symbol = String(getQuery(event).symbol ?? '')
  const { groups } = await markets()
  const group = groups.find((g: any) => g.symbols.some((s: any) => s.id === symbol))
  if (!group || !frames.every((f) => group.frames.includes(f))) throw new UserError('Choose a market from the list.', 404)
  const got = await Promise.all(frames.map((f) => candles(symbol, f)))
  const byFrame: Record<string, any[]> = Object.fromEntries(frames.map((f, i) => [f, got[i].candles]))
  const read = liveRead(byFrame)
  if (!read) throw new UserError('There is not enough price history for this market.', 404)
  const info = got[1]
  share(event, 30)
  return {
    symbol, name: info.symbol, source: info.source, digits: info.digits, synthetic: Boolean(info.synthetic), closed: Boolean(info.closed),
    last: byFrame['15m'].at(-1).close,
    story: read.story, plan: read,
    levels: Object.fromEntries(['1D', '4h', '1h', '15m'].map((f) => [f, levelsNear(byFrame[f])])),
    bars: byFrame['4h'].slice(-52).map((c: any) => [c.open, c.high, c.low, c.close]),
    bars15: byFrame['15m'].slice(-52).map((c: any) => [c.open, c.high, c.low, c.close]),
  }
})
