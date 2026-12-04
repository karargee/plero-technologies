import { route, share } from '../../trading/handler.js'
import { overview } from '../../trading/fundamentals.js'

export default route(async (event: any) => {
  const data = await overview()
  // If a source was down, look again sooner.
  if (data.rates || data.news) share(event, Object.values(data).every(Boolean) ? 300 : 60, 1800)
  return data
})
