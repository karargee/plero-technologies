import { route, share } from '../../trading/handler.js'
import { pattern } from '../../trading/fundamentals.js'

export default route(async (event: any) => {
  const data = await pattern(String(getQuery(event).symbol ?? ''))
  share(event, 60)
  return data
})
