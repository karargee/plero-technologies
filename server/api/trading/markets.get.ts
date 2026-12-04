import { route, share } from '../../trading/handler.js'
import { markets } from '../../trading/market.js'

export default route(async (event: any) => {
  const list = await markets()
  if (!list.problem) share(event, 300, 86400)
  return list
})
