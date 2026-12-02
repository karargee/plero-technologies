import { route, share } from '../../trading/handler.js'
import { candles } from '../../trading/market.js'

export default route(async (event: any) => {
  const { symbol, frame } = getQuery(event)
  const data = await candles(symbol, frame)
  share(event, data.source === 'Deriv' ? 10 : 60)
  return data
})
