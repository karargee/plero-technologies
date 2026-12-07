// One market read from live prices and fixed rules, with no screenshot and no AI.
import { UserError } from '../../shared/trading/errors.js';
import { strictMarkets, strictState } from '../../shared/trading/strict.js';
import { markets } from './market.js';
import { place } from './place.js';

export async function scanMarket(symbol, today, only = null) {
  const { groups } = await markets();
  const group = groups.find((g) => g.symbols.some((s) => s.id === symbol));
  if (!group) throw new UserError('Choose a market from the list.', 404);
  const name = group.symbols.find((s) => s.id === symbol).name;
  const frame = group.frames.includes('1h') ? '1h' : group.frames.at(-1);
  const none = { shown: false, direction: 'long', entry: 0, stop: 0, target: 0 };
  const answer = await place(
    { is_chart: true, instrument: name, last_price: 'Not shown', bias: 'neutral', position: none, readings: [{ timeframe: frame }], setups: [], levels: [] },
    { market: { symbol, frame }, images: [{ timeframe: frame }], news: today.news, today, only },
  );
  if (!answer.action) throw new UserError('Live prices for this market did not load. Please try again in a moment.', 502);
  return answer;
}

const spans = { '15m': 900, '1h': 3600, '4h': 14400, '1D': 86400 };

// Names the same market may have in MetaTrader 5. Deriv's own server uses the first one.
function mt5Names(id, name) {
  const code = id.replace('deriv:', '');
  if (code.startsWith('frx')) return [code.slice(3)];
  if (code.startsWith('cry')) return [code.slice(3)];
  const more = { OTC_NDX: ['US Tech 100', 'USTEC', 'NAS100', 'US100'], OTC_SPC: ['US 500', 'US500', 'SPX500'], OTC_DJI: ['Wall Street 30', 'US30', 'DJ30'], stpRNG: ['Step Index'] }[code] ?? [];
  return [...new Set([name, ...more])];
}

/**
 * The strict trades on the markets a bot follows, as plain lines so that any program can read them:
 *   T|id|side|entry|stop|tp1|tp2|maxSpread|grade|frame|method|validUntil|synthetic|names separated by ;
 * Only trades whose signal is complete now are listed. A market that could not be read is an E line.
 */
export async function botSignals(ids, today) {
  const lines = [`OK|${Math.floor(Date.now() / 1000)}`];
  const want = ids.filter((id) => strictMarkets.some(([m]) => m === id));
  const read = await Promise.all(want.map((id) => scanMarket(id, today).then((a) => [id, a], (err) => [id, null, err])));
  for (const [id, a, err] of read) {
    if (!a) {
      lines.push(`E|${id}|${String(err?.message ?? 'no prices').replace(/[|\n]/g, ' ')}`);
      continue;
    }
    const name = strictMarkets.find(([m]) => m === id)[1];
    for (const t of a.trades) {
      if (strictState(t) !== 'pass' || !t.ready) continue;
      const chart = a.charts[t.frame];
      // The signal belongs to the last finished candle, so it is good until the next one closes.
      const until = Math.floor(chart.candles.at(-1).time / 1000) + spans[t.frame];
      lines.push(['T', `${id}:${t.id}`, t.side, t.entry, t.stop, t.targets[0].price, t.targets[1].price, t.maxSpread, t.grade, t.frame, t.name, until, a.today.synthetic ? 1 : 0, mt5Names(id, name).join(';')].join('|'));
    }
  }
  return lines.join('\n');
}
