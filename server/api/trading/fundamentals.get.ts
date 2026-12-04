import { route, share } from '../../trading/handler.js'
import { overview } from '../../trading/fundamentals.js'

export default route(async (event: any) => {
  const data = await overview()
  if (Object.values(data).every(Boolean)) share(event, 300)
  return data
})
