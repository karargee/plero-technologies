// The 15 minute entry for a strict trade. The strict checks pick the place on the 1 hour or 4 hour chart. Then,
// once price is there, a 15 minute candle has to close past the highs of the 3 before it (the lows, for a sell).
// That close is the entry. The stop goes past the extreme since price reached the place, and the target is near.
import { atr } from './indicators.js';

export const ENTRY15 = {
  look: 3, // the candles whose highs the confirmation must close above
  window: 16, // 15 minute candles to wait after price reaches the place: 4 hours
  room: 0.3, // extra room past the extreme, in normal 15 minute candles (0.15 was hit more often by small spikes)
  least: 1, // the smallest stop, in normal 15 minute candles, so normal noise does not take it out (0.6 did worse in every quarter)
  strong: 0.7, // a strong close: in the top 30% of its candle (the bottom 30%, for a sell)
  wick: 0.5, // a rejection: a wick at least half a normal candle long, in the 6 candles up to the confirmation
  near: 1.5, // close to the level: the confirmation closes within 1.5 normal candles of it
  needs: 2, // how many of those 3 checks must pass
  first: 1, // take profit 1, in times the risk: there the stop moves to the entry
  target: 1.5, // take profit 2, in times the risk
};

// Check my trade replayed every 15 minutes over 24 markets, March to December 2026 (one year of Deriv's 15 minute
// candles, the first 75 days used to warm up), with the site's own strict checks, this entry and the spread paid. For
// synthetics Deriv gives no spread, so about 8% of a normal 15 minute candle was used. With the four rules (best hours,
// the day's move, no trendlines, no equal highs in the way) on. 'all' is the same replay without them.
export const ENTRY15_PAST = {
  n: 509, from: 'March', to: 'December 2026', markets: 24, first: 53, second: 38, average: 0.09, margin: 0.05, monthsAhead: 8, months: 10,
  all: { n: 1122, first: 48, average: -0.01 },
  groups: { forex: [96, 59, 0.27], volatility: [234, 50, -0.02], stepJump: [42, 60, 0.29], boomCrash: [116, 55, 0.15], btc: [11, 36, -0.55], gold: [10, 40, -0.06] },
};

// The same replay, by strategy: [trades, % that reached TP1, average per 1 risked]. Trendline is from the replay
// without the new rules, since they now skip it.
export const STRATEGY_PAST = {
  fvg: [78, 55, 0.15], retest: [53, 51, -0.05], counterline: [150, 54, 0.07], trendline: [142, 41, -0.19], pullback: [31, 45, 0], level: [75, 60, 0.17],
  sweep: [16, 75, 0.65], zone: [32, 47, 0.12], breaker: [13, 54, 0.31], eqsweep: [2, 0, -1.01], breakout: [32, 53, 0.17], pdl: [17, 35, -0.23], ote: [10, 30, -0.58], orderblock: [7, 43, -0.39],
};

// Forex, gold and BTC: confirmations from 07:00 to 16:00 UTC (08:00 to 17:00 in Nigeria), when London trades,
// alone and then with New York. Outside those hours they lost in the test.
export const BEST_HOURS = [7, 16];
export const inBestHours = (time) => { const h = new Date(time).getUTCHours(); return h >= BEST_HOURS[0] && h < BEST_HOURS[1]; };

/**
 * The rules that apply at the moment of the confirmation. e: what entry15 returned. low: 15 minute candles. day:
 * daily candles, the last one forming. A confirmation outside the best hours becomes 'offhours'; one that came after
 * the market had already moved its normal daily range (the average of the last 14 days) becomes 'tired'.
 */
export function entryRules(e, { low, day, synthetic }) {
  if (!e?.at || !['confirmed', 'won', 'lost'].includes(e.state)) return e;
  if (!synthetic && !inBestHours(e.at)) return { ...e, state: 'offhours' };
  const start = Math.floor(e.at / 86_400_000) * 86_400_000;
  const past = (day ?? []).filter((d) => d.time < start).slice(-14);
  if (past.length >= 10 && low) {
    const adr = past.reduce((z, d) => z + d.high - d.low, 0) / past.length;
    const today = low.filter((x) => x.time >= start && x.time < e.at);
    const range = Math.max(...today.map((x) => x.high)) - Math.min(...today.map((x) => x.low));
    if (today.length && range >= adr) return { ...e, state: 'tired', used: range / adr };
  }
  return e;
}

const SPAN = 900_000;

/**
 * t: a strict trade (side, ready, near, cancel, entry). low: 15 minute candles, oldest first, the last one still forming.
 * since: when the signal candle of t's own chart opened, for a trade whose signal is there now. after: when that
 * candle closed. Only 15 minute candles that close after it can confirm.
 * Returns where things stand: 'wait' (price has not reached the place), 'watching' (wait for a 15 minute close past
 * `trigger`), 'confirmed' (enter now), 'weak' (the confirmation candle passed fewer than 2 of the 3 quality checks),
 * 'costly', 'cancelled', 'expired', 'won' or 'lost'.
 */
export function entry15(t, low, { spread = 0, since = 0, after = 0, aim = null } = {}) {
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
  // Before the confirmation the prices are only an estimate, so the picture can still show the zones.
  const about = (entry, stop) => {
    const a = range.at(-1);
    if ((entry - stop) * s < ENTRY15.least * a) stop = entry - s * ENTRY15.least * a;
    const risk = (entry - stop) * s;
    return { entry, stop, tp1: entry + s * ENTRY15.first * risk, target: entry + s * ENTRY15.target * risk };
  };
  if (touch < 0) return { state: 'wait', level: t.near, about: about(t.near, t.near - s * (ENTRY15.room + 0.5) * range.at(-1)) };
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
      // aim: an optional take profit from the bigger chart, given the entry and stop. null means there is no room.
      const aimed = aim ? aim(entry, stop) : undefined;
      if (aimed === null) return { state: 'noroom', at: x.time + SPAN, entry, stop, level: t.near };
      const target = aimed ?? entry + s * ENTRY15.target * risk;
      const tp1 = entry + s * ENTRY15.first * risk;
      const at = x.time + SPAN;
      // The quality of the confirmation. Over the test, trades with at least 2 of these did clearly better.
      const span = x.high - x.low || a;
      const wickOf = (y) => (s > 0 ? Math.min(y.open, y.close) - y.low : y.high - Math.max(y.open, y.close));
      const checks = [
        { id: 'strong', ok: (s > 0 ? x.close - x.low : x.high - x.close) / span >= ENTRY15.strong },
        { id: 'wick', ok: Math.max(...done.slice(Math.max(0, q - 5), q + 1).map(wickOf)) >= ENTRY15.wick * a },
        { id: 'near', ok: ((x.close - t.near) * s) / a < ENTRY15.near },
      ];
      if (checks.filter((c) => c.ok).length < ENTRY15.needs) return { state: 'weak', at, entry, stop, target, tp1, checks };
      if (spread > risk * 0.1) return { state: 'costly', at, entry, stop, target, tp1, checks, risk };
      // What has happened since the confirmation.
      for (let z = q + 1; z < low.length; z++) {
        const y = low[z];
        if ((s > 0 ? y.low <= stop : y.high >= stop)) return { state: 'lost', at, entry, stop, target, tp1, checks };
        if ((s > 0 ? y.high >= target : y.low <= target)) return { state: 'won', at, entry, stop, target, tp1, checks };
      }
      // Too far from the entry to chase: past half the way to the target.
      const now = low.at(-1).close;
      const chase = (now - entry) * s > 0.5 * (target - entry) * s;
      return { state: 'confirmed', at, entry, stop, target, tp1, rr: Math.round((((target - entry) * s) / risk) * 100) / 100, chase, checks };
    }
    if (q - Math.max(touch, done.findIndex((y) => y.time >= after)) >= ENTRY15.window) return { state: 'expired', at: x.time + SPAN, level: t.near };
  }
  // Still waiting for the 15 minute close.
  const a = range.at(-1);
  const level = trigger(n);
  const stop = extreme(n - 1) - s * ENTRY15.room * a;
  return { state: 'watching', trigger: level, stop, until, level: t.near, about: about(level, stop) };
}
