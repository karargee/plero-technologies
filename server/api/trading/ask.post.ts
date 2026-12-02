import { UserError } from '../../../shared/trading/errors.js'
import { route } from '../../trading/handler.js'
import { readImages } from '../../trading/input.js'
import { spend } from '../../trading/limits.js'
import { askAbout } from '../../trading/claude.js'

export default route(async (event: any) => {
  const body = (await readBody(event)) ?? {}
  const question = String(body.question ?? '').trim().slice(0, 500)
  if (!question) throw new UserError('Type a question first.')
  const images = readImages(body.images)
  const history = (Array.isArray(body.history) ? body.history : [])
    .slice(-10)
    .map((t: any) => ({ question: String(t?.question ?? '').slice(0, 500), answer: String(t?.answer ?? '').slice(0, 5000) }))
    .filter((t: any) => t.question.trim() && t.answer.trim())
  await spend(event)
  return { text: await askAbout({ images, analysis: JSON.stringify(body.analysis ?? {}).slice(0, 60000), history, question }) }
})
