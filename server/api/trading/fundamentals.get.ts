import { route, share } from '../../trading/handler.js'
import { overview } from '../../trading/fundamentals.js'

export default route(async (event: any) => {
  const data = await overview()
  if (data.news && data.rates && data.inflation && data.strength) share(event, 300)
  return data
})
