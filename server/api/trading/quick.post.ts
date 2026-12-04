import { route } from '../../trading/handler.js'
import { readImages } from '../../trading/input.js'
import { spend } from '../../trading/limits.js'
import { glance } from '../../trading/ai.js'
import { facts } from '../../trading/fundamentals.js'
import { place } from '../../trading/place.js'

// The first answer: which market it is and where the next buy and sell are, while the full one is written.
export default route(async (event: any) => {
  const body = (await readBody(event)) ?? {}
  const images = readImages(body.images)
  await spend(event)
  const [seen, today]: any[] = await Promise.all([glance({ images }), facts(getRequestURL(event).origin, 5000)])
  const { timeframe, ...rest } = seen
  return place({ ...rest, readings: [{ timeframe }], setups: [], levels: [] }, { market: body.market ?? null, images, news: today.news, today })
})
