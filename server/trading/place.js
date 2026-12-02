// Turns the AI's ideas into something that can be placed: finds the market, gets its real prices,
// checks each idea against them, and supplies the candles for the picture.
import { orderFor, stateOf, tooFar, watchPlan } from '../../shared/trading/plan.js';
import { atr, swingLevels } from '../../app/trading/indicators.js';
import { candles, markets } from './market.js';
import { newsFor } from './fundamentals.js';

const plain = (s) => String(s ?? '').toLowerCase().replace(/\b(index|indices|spot|cfd|deriv)\b/g, '').replace(/[^a-z0-9]/g, '');
const also = { xauusd: 'goldusd', gold: 'goldusd', xagusd: 'silverusd', silver: 'silverusd', bitcoin: 'btcusd', btcusdt: 'btcusd', ethereum: 'ethusd', ethusdt: 'ethusd', step: 'step100', nas100: 'ustech100', nasdaq100: 'ustech100', us100: 'ustech100', us30: 'wallstreet30', vix75: 'volatility75', v75: 'volatility75' };

// Brokers add letters to a pair, such as EURUSDm, XAUUSD.r or GBPJPYpro.
const bare = (n) => /^([a-z]{6})[a-z]{0,4}$/.exec(n)?.[1];

/** Finds the site's own market for a name printed on a chart. Apart from broker endings, it must match exactly. */
export function findMarket(groups, name) {
  // Charts print things like "EURUSD, H1" or "Gold/USD (XAUUSD)", so each part is tried too.
  const parts = [name, ...String(name ?? '').split(/[,(:|]/), ...String(name ?? '').split(/[\s.#_]/)].map(plain).filter(Boolean);
  const tries = [...parts, ...parts.map(bare).filter(Boolean)].map((n) => also[n] ?? n);
  for (const t of tries) {
    for (const g of groups) {
      const hit = g.symbols.find((s) => plain(s.name) === t || plain(s.id.replace('deriv:frx', '').replace('deriv:', '')) === t);
      if (hit) return { ...hit, frames: g.frames };
    }
  }
  return null;
}

const near = { '2h': '1h', '1W': '1D', '1M': '1D', '3m': '5m', '45m': '30m' };
export function frameFor(printed, frames) {
  const t = String(printed ?? '').trim();
  // MetaTrader prints M15, H1 and D1 where most others print 15m, 1h and 1D.
  const mt = /^(M|H|D|W|MN)(\d{1,2})$/.exec(t);
  const word = /^(\d{1,2})\s*(min|minute|hour|hr|day|week|m|h|d|w)[a-z]*$/i.exec(t);
  const unit = { M: 'm', H: 'h', D: 'D', W: 'W', MN: 'M' };
  const f = mt ? `${mt[2]}${unit[mt[1]]}` : word ? `${word[1]}${{ m: 'm', h: 'h', d: 'D', w: 'W' }[word[2][0].toLowerCase()]}` : /^daily$/i.test(t) ? '1D' : t;
  const use = near[f] ?? f;
  return frames.includes(use) ? use : frames.includes('1h') ? '1h' : frames.at(-1);
}

const currenciesIn = (name) => {
  const pair = /^([A-Z]{3})\/([A-Z]{3})$/.exec(name);
  return pair ? [pair[1], pair[2]] : ['USD'];
};

export async function place(analysis, { market, images, news }) {
  if (!analysis.is_chart) return analysis;
  let live = null;
  let today = null; // the market now, even if the screenshot is old
  let why = null;
  try {
    const { groups } = await markets();
    const found = market ? { id: market.symbol } : findMarket(groups, analysis.instrument);
    if (!found) why = 'This market is not one the site has live prices for.';
    else {
      const first = analysis.setups[0]?.image ?? 0;
      const frame = market?.frame ?? frameFor(images[first]?.timeframe || analysis.readings[first]?.timeframe, found.frames);
      const data = await candles(found.id, frame);
      const last = data.candles.at(-1).close;
      const range = atr(data.candles).at(-1);
      // An old screenshot, or a misread axis, must not be drawn over today's prices.
      const read = Number(String(analysis.last_price).replace(/[^\d.]/g, ''));
      today = { id: found.id, symbol: data.symbol, frame, source: data.source, digits: data.digits, synthetic: Boolean(data.synthetic), closed: Boolean(data.closed), last, range, candles: data.candles.slice(-70), levels: swingLevels(data.candles).map((l) => l.price) };
      if (!market && read && Math.abs(read - last) > Math.max(12 * range, last * 0.004)) why = `The screenshot shows ${analysis.last_price}, but the price now is ${last}. It may be an old screenshot.`;
      else live = today;
    }
  } catch (err) {
    console.warn('[trading] no live prices for the picture:', String(err));
    why = 'Live prices did not load, so the picture has no candles.';
  }

  const setups = analysis.setups.flatMap((s) => {
    if (!live || !s.plan) return [s];
    // Prices many candles' worth of movement away are a misreading, not a plan.
    if (tooFar(s.plan, live.last, live.range)) return [];
    const pro = [...s.pro];
    if (!live.synthetic && news) {
      pro.push({ ok: !newsFor(news, currenciesIn(live.symbol), 4).length, text: 'No major news in the next 4 hours' });
    }
    const order = orderFor(s.direction, s.plan.entry, live.last, live.range);
    // A buy stop sits above the price, so its stop loss may be above the price too.
    return [{ ...s, pro, order, state: order === 'stop' ? 'waiting' : stateOf(s.direction, s.plan, live.last) }];
  });
  if (setups.some((s) => s.plan)) return { ...analysis, setups, live, why, watch: null };

  // Nothing to place now, so show what would start a trade instead.
  let watch = null;
  if (today) {
    const plan = watchPlan(today);
    watch = plan && { ...plan, live: today };
  } else {
    // No live prices: use the ones read from the screenshot.
    const last = Number(String(analysis.last_price).replace(/[^\d.]/g, ''));
    const levels = analysis.levels.map((l) => l.price);
    const above = Math.min(...levels.filter((x) => x > last));
    const below = Math.max(...levels.filter((x) => x < last && x > 0));
    if (last && Number.isFinite(above) && Number.isFinite(below)) {
      const plan = watchPlan({ last, levels, range: (above - below) / 4 });
      watch = plan && { ...plan, live: null, last };
    }
  }
  return { ...analysis, setups, live, why, watch };
}
