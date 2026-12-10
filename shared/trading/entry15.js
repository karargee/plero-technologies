// The 15 minute entry for a strict trade. The strict checks pick the place on the 1 hour or 4 hour chart. Then,
// once price is there, a 15 minute candle has to close past the highs of the 3 before it (the lows, for a sell).
// That close is the entry. The stop goes past the extreme since price reached the place, and the target is near.
import { atr } from './indicators.js';

export const ENTRY15 = {
  look: 3, // the candles whose highs the confirmation must close above
  window: 16, // 15 minute candles to wait after price reaches the place: 4 hours
  room: 0.15, // extra room past the extreme, in normal 15 minute candles
  least: 0.6, // the smallest stop, in normal 15 minute candles, so normal noise does not take it out
  first: 1, // take profit 1, in times the risk: there the stop moves to the entry
  target: 1.5, // take profit 2, in times the risk
};

// The rule above, played on live-page terms over 13 markets from March to December 2026 (one year of Deriv's 15 minute
// candles, the first 100 days used to warm up), with the spread paid. 'today' is entering strict trades at once.
export const ENTRY15_PAST = {
  n: 809, from: 'March', to: 'December 2026', markets: 13, first: 52, second: 40, average: 0.04, margin: 0.08, monthsAhead: 4, months: 10, today: 34,
  groups: { forex: [380, 54, 0.12], synthetics: [235, 54, 0.1], btc: [122, 49, -0.04], gold: [72, 35, -0.43] },
};

const SPAN = 900_000;

/**
 * t: a strict trade (side, ready, near, cancel, entry). low: 15 minute candles, oldest first, the last one still forming.
 * since: when the signal candle of t's own chart opened, for a trade whose signal is there now. after: when that
 * candle closed. Only 15 minute candles that close after it can confirm.
 * Returns where things stand: 'wait' (price has not reached the place), 'watching' (wait for a 15 minute close past
 * `trigger`), 'confirmed' (enter now), 'costly', 'cancelled', 'expired', 'won' or 'lost'.
 */
export function entry15(t, low, { spread = 0, since = 0, after = 0 } = {}) {
  const done = low?.slice(0, -1) ?? [];
  if (done.length < 30) return null;
  const s = t.side === 'buy' ? 1 : -1;
  const range = atr(done);
  const n = done.length;
  const beyond = (x) => (x.close - t.cancel) * s < 0;
  const reached = (x) => (s > 0 ? x.low <= t.near : x.high >= t.near);
  // Where price reached the place: the signal candle for a trade that is ready, the first touch for one that waits.
  let touch = -1;
  if (t.ready) touch = done.findIndex((x) => x.time >= since);
  else for (let q = Math.max(0, n - ENTRY15.window - 4); q < n; q++) if (reached(done[q])) { touch = q; break; }
  if (touch < 0) return { state: 'wait', level: t.near };
  const extreme = (to) => {
    let e = s > 0 ? Infinity : -Infinity;
    for (let q = touch; q <= to; q++) e = s > 0 ? Math.min(e, done[q].low) : Math.max(e, done[q].high);
    return e;
  };
  const trigger = (q) => (s > 0 ? Math.max(...done.slice(q - ENTRY15.look, q).map((x) => x.high)) : Math.min(...done.slice(q - ENTRY15.look, q).map((x) => x.low)));
  const until = done[touch].time + (ENTRY15.window + 1) * SPAN;
  for (let q = Math.max(touch, ENTRY15.look); q < n; q++) {
    const x = done[q];
    if (beyond(x)) return { state: 'cancelled', at: x.time + SPAN, level: t.near };
    const closedPast = x.time >= after && (x.close - trigger(q)) * s > 0 && (x.close - x.open) * s > 0;
    if (closedPast) {
      const a = range[q] ?? range.at(-1);
      let stop = extreme(q) - s * ENTRY15.room * a;
      if ((x.close - stop) * s < ENTRY15.least * a) stop = x.close - s * ENTRY15.least * a;
      const entry = x.close;
      const risk = (entry - stop) * s;
      const target = entry + s * ENTRY15.target * risk;
      const tp1 = entry + s * ENTRY15.first * risk;
      const at = x.time + SPAN;
      if (spread > risk * 0.1) return { state: 'costly', at, entry, stop, target, tp1, risk };
      // What has happened since the confirmation.
      for (let z = q + 1; z < low.length; z++) {
        const y = low[z];
        if ((s > 0 ? y.low <= stop : y.high >= stop)) return { state: 'lost', at, entry, stop, target, tp1 };
        if ((s > 0 ? y.high >= target : y.low <= target)) return { state: 'won', at, entry, stop, target, tp1 };
      }
      // Too far from the entry to chase: past half the way to the target.
      const now = low.at(-1).close;
      const chase = (now - entry) * s > 0.5 * (target - entry) * s;
      return { state: 'confirmed', at, entry, stop, target, tp1, rr: ENTRY15.target, chase };
    }
    if (q - Math.max(touch, done.findIndex((y) => y.time >= after)) >= ENTRY15.window) return { state: 'expired', at: x.time + SPAN, level: t.near };
  }
  // Still waiting for the 15 minute close.
  const a = range.at(-1);
  const level = trigger(n);
  const stop = extreme(n - 1) - s * ENTRY15.room * a;
  return { state: 'watching', trigger: level, stop, until, level: t.near };
}
