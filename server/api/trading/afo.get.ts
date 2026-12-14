import { UserError } from '../../../shared/trading/errors.js'
import { afoRead } from '../../../shared/trading/afo.js'
import { route, share } from '../../trading/handler.js'
import { candles, markets } from '../../trading/market.js'
import { spreadOf } from '../../trading/place.js'

// The AirForexOne page: that method on its own, on live prices. No screenshot and no AI.
const frames = ['1D', '4h', '1h', '15m'] as const
export default route(async (event: any) => {
  const symbol = String(getQuery(event).symbol ?? '')
  const { groups } = await markets()
  const group = groups.find((g: any) => g.symbols.some((s: any) => s.id === symbol))
  if (!group || !frames.every((f) => group.frames.includes(f))) throw new UserError('Choose a market from the list.', 404)
  const got = await Promise.all(frames.map((f) => candles(symbol, f)))
  const byFrame: Record<string, any[]> = Object.fromEntries(frames.map((f, i) => [f, got[i].candles]))
  const info = got[2]
  const read = afoRead(byFrame, { spread: spreadOf(info.symbol) })
  if (!read) throw new UserError('There is not enough price history for this market.', 404)
  share(event, 30)
  return {
    symbol, name: info.symbol, source: info.source, digits: info.digits, synthetic: Boolean(info.synthetic), closed: Boolean(info.closed),
    last: byFrame['15m'].at(-1).close, plan: read,
    bars: byFrame['1h'].slice(-52).map((c: any) => [c.open, c.high, c.low, c.close]),
    bars15: byFrame['15m'].slice(-52).map((c: any) => [c.open, c.high, c.low, c.close]),
  }
})
