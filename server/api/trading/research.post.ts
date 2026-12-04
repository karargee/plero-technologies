import { UserError } from '../../../shared/trading/errors.js'
import { route } from '../../trading/handler.js'
import { spend } from '../../trading/limits.js'
import { research } from '../../trading/ai.js'
import { brief, facts } from '../../trading/fundamentals.js'

export default route(async (event: any) => {
  const body = (await readBody(event)) ?? {}
  const question = String(body.question ?? '').trim()
  if (question.length < 3 || question.length > 300) throw new UserError('Ask a question between 3 and 300 characters.')
  await spend(event)
  // The write-up is saved in the visitor's own browser, not here.
  return { id: crypto.randomUUID(), question, date: new Date().toISOString(), ...(await research(question, brief((await facts(getRequestURL(event).origin)) as any))) }
})
