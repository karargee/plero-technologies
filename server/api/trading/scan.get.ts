import { route, share } from '../../trading/handler.js'
import { facts } from '../../trading/fundamentals.js'
import { scanMarket } from '../../trading/scan.js'

// The next buy and sell for a chosen market, from live prices and fixed rules. No screenshot and no AI.
export default route(async (event: any) => {
  const answer = await scanMarket(String(getQuery(event).symbol ?? ''), await facts(getRequestURL(event).origin, 5000))
  share(event, 30)
  return answer
})
