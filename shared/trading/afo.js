// The AirForexOne idea as fixed rules, on its own: the daily and 4 hour trends agree, a 1 hour candle closes past the
// last swing, price pulls back to the 0.618 Fibonacci of that move, and a 15 minute candle confirms the entry there.
// The rules are built from AirForexOne's public posts. Their ebooks were not read, and their own trading adds judgement.
import { atr, ema } from './indicators.js';
import { entry15 } from './entry15.js';

const H = 3_600_000;
export const AFO = {
  fib: 0.618, // the entry level
  least: 1.5, // the smallest move worth measuring, in normal 1 hour candles
  hours: 48, // how long a breakout stays worth a pullback
  reach: 2, // candles each side of a swing point
};

// Played over 24 markets, March to December 2026, spread paid (see the test notes in the commit).
export const AFO_PAST = {
  markets: 24, from: 'March', to: 'December 2026',
  plain: { n: 1428, won: 27, average: 0 }, // a limit order at 0.618, stop past the swing, 3 to 1
  tight: { n: 1428, won: 26, average: -0.07 }, // the same with the stop past 0.786
  confirmed: { n: 500, won: 36, average: -0.03 }, // a 15 minute confirmation at 0.618, TP1 1x then stop to entry, TP2 1.5x
};

/** 1 up, -1 down, 0 neither: the last finished candle against its 20 and 50 averages. */
export function trendOf(c) {
  const done = c.slice(0, -1);
  if (done.length < 56) return 0;
  const closes = done.map((x) => x.close);
  const fast = ema(closes, 20).at(-1);
  const slow = ema(closes, 50).at(-1);
  const last = closes.at(-1);
  return last > fast && fast > slow ? 1 : last < fast && fast < slow ? -1 : 0;
}

/** The newest 1 hour breakout in the trend's direction and its pullback, as of the last finished 1 hour candle. */
export function findSetup(c, s) {
  const k = AFO.reach;
  const isTop = (i) => i >= k && i + k < c.length && c.slice(i - k, i + k + 1).every((x) => (s > 0 ? x.high <= c[i].high : x.low >= c[i].low));
  const isBottom = (i) => i >= k && i + k < c.length && c.slice(i - k, i + k + 1).every((x) => (s > 0 ? x.low >= c[i].low : x.high <= c[i].high));
  const known = (f, i) => { for (let j = i - k; j > i - 60 && j >= 0; j--) if (f(j)) return j; return -1; };
  const range = atr(c);
  let setup = null;
  for (let i = Math.max(60, c.length - 200); i < c.length; i++) {
    if (!setup) {
      const top = known(isTop, i);
      const bottom = known(isBottom, i);
      if (top < 0 || bottom < 0) continue;
      const level = s > 0 ? c[top].high : c[top].low;
      if ((c[i].close - level) * s > 0 && (c[i - 1].close - level) * s <= 0) {
        const part = c.slice(bottom, i + 1);
        setup = { from: i, broke: level, base: s > 0 ? Math.min(...part.map((x) => x.low)) : Math.max(...part.map((x) => x.high)), peak: s > 0 ? c[i].high : c[i].low, time: c[i].time };
      }
      continue;
    }
    if ((c[i].close - setup.base) * s < 0 || i - setup.from > AFO.hours) { setup = null; continue; }
    const fib = setup.peak + AFO.fib * (setup.base - setup.peak);
    // Once price has reached the 0.618 the move is fixed: later highs belong to a new move.
    if (setup.touched === undefined && (s > 0 ? c[i].low <= fib : c[i].high >= fib) && (setup.peak - setup.base) * s >= AFO.least * range[i]) setup.touched = c[i].time;
    if (setup.touched === undefined) setup.peak = s > 0 ? Math.max(setup.peak, c[i].high) : Math.min(setup.peak, c[i].low);
  }
  if (!setup) return null;
  const size = (setup.peak - setup.base) * s;
  const at = (r) => setup.peak + r * (setup.base - setup.peak);
  return { ...setup, size: size / range.at(-1), big: size >= AFO.least * range.at(-1), levels: { 0: at(0), 0.5: at(0.5), 0.618: at(0.618), 0.786: at(0.786), 1: at(1) } };
}

/**
 * Where things stand now. byFrame: 1D, 4h, 1h and 15m candles, oldest first, the last of each still forming.
 * States: 'no trend', 'no breakout', 'pullback' (wait for 0.618), then the 15 minute entry's own states.
 */
export function afoRead(byFrame, { spread = 0 } = {}) {
  const day = byFrame['1D'];
  const h4 = byFrame['4h'];
  const h1 = byFrame['1h'];
  const low = byFrame['15m'];
  if (!day || !h4 || !h1 || !low || h1.length < 80 || low.length < 60) return null;
  const d = trendOf(day);
  const f = trendOf(h4);
  const trend = { day: d, h4: f };
  if (!d || d !== f) return { state: 'no trend', trend, now: low.at(-1).close };
  const s = d;
  const side = s > 0 ? 'buy' : 'sell';
  const done = h1.slice(0, -1);
  const setup = findSetup(done, s);
  const now = low.at(-1).close;
  if (!setup) return { state: 'no breakout', side, trend, now };
  const base = { side, trend, now, setup };
  if (!setup.big) return { ...base, state: 'no breakout', small: true };
  const near = setup.levels[0.618];
  if (setup.touched === undefined) {
    // The forming hour may already be there.
    const reached = s > 0 ? h1.at(-1).low <= near : h1.at(-1).high >= near;
    if (!reached) return { ...base, state: 'pullback' };
  }
  const e = entry15({ side, ready: false, near, cancel: setup.base, entry: near }, low, { spread });
  if (!e || e.state === 'wait') {
    // Reached on the 1 hour chart long ago, with no 15 minute confirmation since: it is over.
    return setup.touched !== undefined && setup.touched < low.at(-1).time - 6 * H ? { ...base, state: 'expired' } : { ...base, state: 'pullback' };
  }
  return { ...base, ...e, level: near };
}
