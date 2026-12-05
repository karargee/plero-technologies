import { UserError } from '../../../shared/trading/errors.js'
import { route, share } from '../../trading/handler.js'
import { facts } from '../../trading/fundamentals.js'
import { botSignals } from '../../trading/scan.js'

// For the MetaTrader 5 bot: strict trades whose signal is there now, as plain text lines.
export default route(async (event: any) => {
  const ids = String(getQuery(event).symbols ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 32)
  if (!ids.length) throw new UserError('Name the markets, such as symbols=deriv:frxEURUSD,deriv:frxXAUUSD.')
  const text = await botSignals(ids, await facts(getRequestURL(event).origin, 5000))
  setResponseHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  share(event, 45)
  return text
})
