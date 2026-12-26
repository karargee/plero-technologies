// Top-down trading, from the big chart to the small one:
//   1. Daily and 4 hour: the trend. Both must agree: price past its 50 average, the average sloping that way, and the
//      last swings not pointing the other way.
//   2. 4 hour and daily: the zones. A demand zone is the bottom of a 4 hour swing low (a supply zone, the top of a
//      swing high) that no candle has closed through since.
//   3. 1 hour: wait for price to pull back into the nearest zone in the trend's direction.
//   4. 15 minutes: enter on the confirmation candle (entry15), with the stop just past the low since the touch.
//   5. Take profit at the next opposing zone on the bigger chart, if it is at least 1.5 times the risk away.
import { atr, ema } from './indicators.js';
import { entry15, entryRules } from './entry15.js';

export const TOPDOWN = {
  average: 50, // the trend average
  slope: 10, // candles over which the average must slope the trend's way
  reach: 3, // candles each side of a swing point
  depth: 0.35, // a zone's depth past the swing's body, in normal 4 hour candles, when the wick is shorter
  far: 4, // the farthest zone worth waiting for, in normal 4 hour candles from the price
  least: 1.5, // the nearest take profit worth taking, in times the risk
  most: 3, // the farthest take profit, in times the risk
};

// Replayed every 15 minutes over the same 24 markets, March to December 2026, spread paid. 'both' is this engine
// together with the strict one, one trade at a time per market.
export const TOPDOWN_PAST = { n: 189, first: 53, average: 0.11, margin: 0.1, both: { n: 685, first: 53, average: 0.09, total: 59, alone: 43 } };

const closed = (c) => c?.slice(0, -1) ?? [];

function swings(c, k) {
  const highs = [];
  const lows = [];
  for (let i = k; i < c.length - k; i++) {
    const around = c.slice(i - k, i + k + 1);
    if (around.every((x) => x.high <= c[i].high)) highs.push(i);
    if (around.every((x) => x.low >= c[i].low)) lows.push(i);
  }
  return { highs, lows };
}

/** 1 up, -1 down, 0 neither, from finished candles. */
export function trendOf(candles) {
  const c = closed(candles);
  if (c.length < TOPDOWN.average + TOPDOWN.slope + 5) return 0;
  const avg = ema(c.map((x) => x.close), TOPDOWN.average);
  const now = c.at(-1).close;
  const a = avg.at(-1);
  const sloped = a - avg.at(-1 - TOPDOWN.slope);
  const { highs, lows } = swings(c, TOPDOWN.reach);
  const [h1, h2] = highs.slice(-2).map((i) => c[i].high);
  const [l1, l2] = lows.slice(-2).map((i) => c[i].low);
  const structure = h2 > h1 && l2 > l1 ? 1 : h2 < h1 && l2 < l1 ? -1 : 0;
  if (now > a && sloped > 0 && structure >= 0) return 1;
  if (now < a && sloped < 0 && structure <= 0) return -1;
  return 0;
}

/**
 * The zones on one chart, as [near, far] prices: demand under the price for s = 1, supply over it for s = -1.
 * Only zones that no later candle has closed through. Nearest first.
 */
export function zonesOf(candles, s) {
  const c = closed(candles);
  if (c.length < 30) return [];
  const range = atr(c).at(-1);
  const now = c.at(-1).close;
  const { highs, lows } = swings(c, TOPDOWN.reach);
  const out = [];
  for (const i of s > 0 ? lows : highs) {
    const x = c[i];
    const extreme = s > 0 ? x.low : x.high;
    const body = s > 0 ? Math.min(x.open, x.close) : Math.max(x.open, x.close);
    const near = s > 0 ? Math.max(body, extreme + TOPDOWN.depth * range) : Math.min(body, extreme - TOPDOWN.depth * range);
    const broken = c.slice(i + 1).some((y) => (y.close - extreme) * s < 0);
    if (broken || (now - near) * s <= 0) continue;
    out.push({ near, far: extreme, time: x.time });
  }
  return out.sort((a, b) => (b.near - a.near) * s);
}

/** The opposing zones a trade would run into, nearest first: resistance over a buy, support under a sell. */
const wallsOf = (byFrame, s) => ['4h', '1D'].flatMap((f) => zonesOf(byFrame[f], -s).map((z) => z.near)).sort((a, b) => (a - b) * s);

/**
 * The read of one market now. byFrame: 15m, 1h, 4h and 1D candles, oldest first, the last of each still forming.
 * Returns { state, side, trend, zone, ... } where state is 'no trend', 'no zone', 'wait' (for price to reach the zone)
 * or one of the 15 minute entry's states (with entry, stop, tp1 and target once it confirms).
 */
export function topdownRead(byFrame, { spread = 0, synthetic = false } = {}) {
  const low = byFrame['15m'];
  const h4 = byFrame['4h'];
  if (!low || !h4 || !byFrame['1D'] || low.length < 60 || h4.length < 80) return null;
  const trend = { day: trendOf(byFrame['1D']), h4: trendOf(h4) };
  const now = low.at(-1).close;
  if (!trend.day || trend.day !== trend.h4) return { state: 'no trend', trend, now };
  const s = trend.day;
  const side = s > 0 ? 'buy' : 'sell';
  const range = atr(closed(h4)).at(-1);
  const zone = zonesOf(h4, s).find((z) => Math.abs(now - z.near) <= TOPDOWN.far * range);
  if (!zone) return { state: 'no zone', side, trend, now };
  const walls = wallsOf(byFrame, s);
  // The take profit: the first opposing zone at least 1.5 times the risk away, but no farther than 3 times.
  const aim = (entry, stop) => {
    const risk = (entry - stop) * s;
    const wall = walls.find((w) => (w - entry) * s >= TOPDOWN.least * risk);
    if (wall === undefined) return entry + s * TOPDOWN.most * risk; // open space: no zone in the way
    const room = (wall - entry) * s;
    if (walls.some((w) => (w - entry) * s > 0 && (w - entry) * s < TOPDOWN.least * risk)) return null; // a zone in the way
    return entry + s * Math.min(room, TOPDOWN.most * risk);
  };
  const t = { side, ready: false, near: zone.near, cancel: zone.far - s * 0.25 * range, entry: zone.near };
  const e = entryRules(entry15(t, low, { spread, aim }), { low, day: byFrame['1D'], synthetic });
  const base = { side, trend, now, zone, walls: walls.slice(0, 2) };
  if (!e) return { ...base, state: 'wait' };
  return { ...base, ...e };
}
