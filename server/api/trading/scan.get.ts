import { UserError } from '../../../shared/trading/errors.js'
import { route, share } from '../../trading/handler.js'
import { facts } from '../../trading/fundamentals.js'
import { markets } from '../../trading/market.js'
import { place } from '../../trading/place.js'

// The next buy and sell for a chosen market, from live prices and fixed rules. No screenshot and no AI.
export default route(async (event: any) => {
  const symbol = String(getQuery(event).symbol ?? '')
  const [{ groups }, today]: any[] = await Promise.all([markets(), facts(getRequestURL(event).origin, 5000)])
  const group = groups.find((g: any) => g.symbols.some((s: any) => s.id === symbol))
  if (!group) throw new UserError('Choose a market from the list.', 404)
  const name = group.symbols.find((s: any) => s.id === symbol).name
  const frame = group.frames.includes('1h') ? '1h' : group.frames.at(-1)
  const none = { shown: false, direction: 'long', entry: 0, stop: 0, target: 0 }
  const answer: any = await place(
    { is_chart: true, instrument: name, last_price: 'Not shown', bias: 'neutral', position: none, readings: [{ timeframe: frame }], setups: [], levels: [] },
    { market: { symbol, frame }, images: [{ timeframe: frame }], news: today.news, today },
  )
  if (!answer.action) throw new UserError('Live prices for this market did not load. Please try again in a moment.', 502)
  share(event, 20)
  return answer
})
