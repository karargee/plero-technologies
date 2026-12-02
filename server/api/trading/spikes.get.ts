import { route, share } from '../../trading/handler.js'
import { spikes } from '../../trading/fundamentals.js'

export default route(async (event: any) => {
  const data = await spikes(String(getQuery(event).symbol ?? ''))
  share(event, 15)
  return data
})
