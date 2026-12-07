// Malaysian support and resistance (MSNR), as its published rules describe it. Pure functions, used live and in
// tests of past years.
//
// Levels are single prices made from candle closes, never wicks:
//   A level: a rising candle followed by a falling one. The rising candle's close is resistance.
//   V level: a falling candle followed by a rising one. The falling candle's close is support.
//   Gap level: two candles of the same colour where the second opens away from the first one's close. That close
//     is support after a gap up, resistance after a gap down.
// A level is fresh until a wick reaches it. If a candle closes through it, it changes side (resistance becomes
// support, or support becomes resistance) and is fresh again.
//
// The routine:
//   Storyline: the last time a daily candle touched a fresh daily level and closed back away from it. A bounce
//     from support makes the storyline up, a drop from resistance makes it down.
//   Setup: a 4 hour candle touches a fresh 4 hour level on the storyline's side and does not close through it.
//   Entry: a candle on the lower chart (15 minutes live) then closes above its nearest fresh resistance (below its
//     nearest support, for a sell).
//   Stop loss: past the lowest low since the touch, plus a tenth of a normal lower-chart candle.
//   Take profit: the nearest fresh 4 hour level beyond the entry, else a daily one. Skipped when that is less
//     than 1.5 times the risk.

import { atr } from './indicators.js';

const up = (x) => x.close > x.open;
const down = (x) => x.close < x.open;

/** Follows every level through the candles. Call add(k) for k = 1, 2, 3 ... in order. */
export function tracker(c, keep = 400) {
  const live = []; // { price, role: 'support' | 'resistance', kind, born, fresh }
  function add(k) {
    const x = c[k];
    // What this candle does to the levels that were there before it.
    for (const l of live) {
      if (l.role === 'resistance') {
        if (x.close > l.price) Object.assign(l, { role: 'support', fresh: true, kind: `${l.kind}-flip`, born: k });
        else if (x.high >= l.price) l.fresh = false;
      } else if (x.close < l.price) Object.assign(l, { role: 'resistance', fresh: true, kind: `${l.kind}-flip`, born: k });
      else if (x.low <= l.price) l.fresh = false;
    }
    // The level this candle completes.
    const b = c[k - 1];
    if (up(b) && down(x)) live.push({ price: b.close, role: 'resistance', kind: 'A', born: k, fresh: true });
    else if (down(b) && up(x)) live.push({ price: b.close, role: 'support', kind: 'V', born: k, fresh: true });
    else if (up(b) && up(x) && x.open > b.close) live.push({ price: b.close, role: 'support', kind: 'gap', born: k, fresh: true });
    else if (down(b) && down(x) && x.open < b.close) live.push({ price: b.close, role: 'resistance', kind: 'gap', born: k, fresh: true });
    // Old levels far in the past are dropped, so the work stays small.
    while (live.length && live[0].born < k - keep) live.shift();
  }
  // The nearest fresh level on one side of a price.
  const nearest = (role, from) => {
    let best = null;
    for (const l of live) {
      if (!l.fresh || l.role !== role) continue;
      if (role === 'support' ? l.price < from && (!best || l.price > best.price) : l.price > from && (!best || l.price < best.price)) best = l;
    }
    return best;
  };
  const fresh = () => live.filter((l) => l.fresh);
  return { add, nearest, fresh, live };
}

/** The storyline from finished daily candles: 'up', 'down' or 'none', and the reaction that set it. */
export function storyline(day) {
  const t = tracker(day);
  let story = { way: 'none', at: null, price: null };
  for (let k = 1; k < day.length; k++) {
    const x = day[k];
    // Reactions are judged against the levels as they were before this candle.
    for (const l of t.live) {
      if (!l.fresh) continue;
      if (l.role === 'support' && x.low <= l.price && x.close > l.price) story = { way: 'up', at: k, price: l.price };
      if (l.role === 'resistance' && x.high >= l.price && x.close < l.price) story = { way: 'down', at: k, price: l.price };
    }
    t.add(k);
  }
  return story;
}

/**
 * Plays the routine over past candles and returns every trade with its result in units of risk.
 * h4, low and day: candles, oldest first, all ending at the same time. lowSpan: one lower candle in ms.
 * cost: the spread, in price. The trade is closed after 200 lower candles if it has not ended.
 */
export function playRoutine({ day, h4, low, lowSpan, cost = 0 }) {
  const out = [];
  const d = tracker(day);
  const f = tracker(h4);
  const l = tracker(low);
  const lowRange = atr(low);
  let di = 0;
  let hi = 0;
  let story = 'none';
  let armed = null; // { side, level, from (lower index), until (lower index) }
  let busyUntil = -1;
  let cancelled = null; // the last setup that price closed through
  for (let k = 1; k < low.length - 1; k++) {
    const x = low[k];
    const end = x.time + lowSpan;
    // Bring the daily and 4 hour charts up to the end of this lower candle, finished candles only.
    while (di + 1 < day.length && day[di + 1].time + 86_400_000 <= end) {
      di += 1;
      const y = day[di];
      for (const v of d.live) {
        if (!v.fresh) continue;
        if (v.role === 'support' && y.low <= v.price && y.close > v.price) story = 'up';
        if (v.role === 'resistance' && y.high >= v.price && y.close < v.price) story = 'down';
      }
      d.add(di);
    }
    while (hi + 1 < h4.length && h4[hi + 1].time + 14_400_000 <= end) {
      hi += 1;
      const y = h4[hi];
      if (story !== 'none' && k > busyUntil) {
        const role = story === 'up' ? 'support' : 'resistance';
        const touched = f.live.filter((v) => v.fresh && v.role === role && (role === 'support' ? y.low <= v.price && y.close > v.price : y.high >= v.price && y.close < v.price));
        if (touched.length) armed = { side: story === 'up' ? 'buy' : 'sell', level: touched[0].price, from: k - Math.round(14_400_000 / lowSpan) + 1, until: k + Math.round(28_800_000 / lowSpan) };
      }
      f.add(hi);
    }
    if (armed && k > armed.until) armed = null;
    if (armed && k > busyUntil) {
      const buy = armed.side === 'buy';
      const near = l.nearest(buy ? 'resistance' : 'support', buy ? x.open : x.open);
      const broke = near && (buy ? x.close > near.price : x.close < near.price);
      const through = buy ? x.close < armed.level : x.close > armed.level;
      if (through) {
        cancelled = { ...armed, at: k };
        armed = null;
      }
      else if (broke && lowRange[k]) {
        const from = Math.max(0, armed.from);
        let ext = buy ? Infinity : -Infinity;
        for (let q = from; q <= k; q++) ext = buy ? Math.min(ext, low[q].low) : Math.max(ext, low[q].high);
        const entry = low[k + 1].open;
        const stop = buy ? ext - 0.1 * lowRange[k] : ext + 0.1 * lowRange[k];
        const risk = buy ? entry - stop : stop - entry;
        const goal = f.nearest(buy ? 'resistance' : 'support', entry) ?? d.nearest(buy ? 'resistance' : 'support', entry);
        const reward = goal && (buy ? goal.price - entry : entry - goal.price);
        if (risk > 0 && reward >= 1.5 * risk) {
          let result = null;
          let q = k + 1;
          for (; q < Math.min(low.length, k + 201); q++) {
            const z = low[q];
            if (buy ? z.low <= stop : z.high >= stop) { result = -1; break; }
            if (buy ? z.high >= goal.price : z.low <= goal.price) { result = reward / risk; break; }
          }
          if (result === null) result = ((buy ? 1 : -1) * (low[Math.min(low.length - 1, q - 1)].close - entry)) / risk;
          out.push({ time: x.time, side: armed.side, entry, stop, target: goal.price, rr: reward / risk, result: result - cost / risk, cost: cost / risk });
          busyUntil = q;
        }
        armed = null;
      }
    }
    l.add(k);
  }
  // What was still going on at the end, for the live page.
  Object.assign(out, { armed, cancelled, story, trackers: { d, f, l }, lowRange });
  return out;
}

/**
 * The routine on live candles. byFrame holds 1D, 4h and 15m candles, newest last; the last of each is still
 * forming and is not used. Returns the storyline, the fresh 4 hour levels and what to do now for each side.
 */
export function readNow(byFrame) {
  const day = byFrame['1D']?.slice(0, -1);
  const h4 = byFrame['4h']?.slice(0, -1);
  const low = byFrame['15m']?.slice(0, -1);
  if (!day?.length || !h4?.length || !low?.length || h4.length < 60 || low.length < 60) return null;
  const story = storyline(day);
  const f = tracker(h4);
  for (let k = 1; k < h4.length - 1; k++) f.add(k); // the last finished 4 hour candle is judged below
  const lastH4 = h4.at(-1);
  const role = story.way === 'up' ? 'support' : story.way === 'down' ? 'resistance' : null;
  const touchedNow = role ? f.live.filter((v) => v.fresh && v.role === role && (role === 'support' ? lastH4.low <= v.price && lastH4.close > v.price : lastH4.high >= v.price && lastH4.close < v.price)) : [];
  f.add(h4.length - 1);
  const d = tracker(day);
  for (let k = 1; k < day.length; k++) d.add(k);
  const l = tracker(low);
  for (let k = 1; k < low.length; k++) l.add(k);
  const now = low.at(-1).close;
  const lr = atr(low).at(-1);
  const pick = (role2) => f.nearest(role2, now);
  return {
    story,
    now,
    levels: { support: f.fresh().filter((v) => v.role === 'support' && v.price < now).sort((a, b) => b.price - a.price).slice(0, 5), resistance: f.fresh().filter((v) => v.role === 'resistance' && v.price > now).sort((a, b) => a.price - b.price).slice(0, 5) },
    touched: touchedNow[0] ?? null,
    nextLevel: role ? pick(role) : null,
    trigger: role ? l.nearest(role === 'support' ? 'resistance' : 'support', now) : null,
    target: role ? (f.nearest(role === 'support' ? 'resistance' : 'support', now) ?? d.nearest(role === 'support' ? 'resistance' : 'support', now)) : null,
    lowRange: lr,
    h4Range: atr(h4).at(-1),
    lowLow: Math.min(...low.slice(-8).map((x) => x.low)),
    lowHigh: Math.max(...low.slice(-8).map((x) => x.high)),
  };
}

/** The fresh levels nearest the price on one chart, from the same rules: up to n each side. */
export function levelsNear(candles, n = 4) {
  const c = candles.slice(0, -1);
  if (c.length < 60) return null;
  const t = tracker(c);
  for (let k = 1; k < c.length; k++) t.add(k);
  const now = c.at(-1).close;
  const range = atr(c).at(-1);
  const pick = (role) => t.fresh().filter((l) => l.role === role && (role === 'support' ? l.price < now : l.price > now))
    .sort((a, b) => (role === 'support' ? b.price - a.price : a.price - b.price))
    // Levels a fifth of a candle apart are the same place on the chart, so the nearest one stands for them.
    .filter((l, i, all) => !all.slice(0, i).some((o) => Math.abs(o.price - l.price) < range * 0.2))
    .slice(0, n)
    .map((l) => ({ price: l.price, kind: l.kind, away: Math.abs(now - l.price) / range }));
  return { last: now, support: pick('support'), resistance: pick('resistance') };
}

/**
 * What the routine says to do now, from readNow(). state: 'no story' (stay out), 'wait' (for price to reach the
 * next fresh 4 hour level), 'touched' (wait for the 15 minute close past `trigger`) or 'skip' (target too close).
 */
export function planNow(r) {
  if (!r) return null;
  if (r.story.way === 'none') return { state: 'no story' };
  const buy = r.story.way === 'up';
  const sign = buy ? 1 : -1;
  if (r.touched) {
    const stop = buy ? r.lowLow - 0.1 * r.lowRange : r.lowHigh + 0.1 * r.lowRange;
    const entry = r.trigger?.price ?? r.now;
    const risk = (entry - stop) * sign;
    const reward = r.target ? (r.target.price - entry) * sign : 0;
    const rr = risk > 0 ? reward / risk : 0;
    return { state: rr >= 1.5 ? 'touched' : 'skip', side: buy ? 'buy' : 'sell', level: r.touched.price, entry, stop, target: r.target?.price ?? null, rr, trigger: r.trigger?.price ?? null };
  }
  if (!r.nextLevel) return { state: 'no level', side: buy ? 'buy' : 'sell' };
  // Before the touch the stop can only be estimated: just past the level, by half a normal 4 hour candle.
  const level = r.nextLevel.price;
  const stop = level - sign * 0.5 * r.h4Range;
  const goal = r.target && (r.target.price - level) * sign > 0 ? r.target.price : null;
  const rr = goal ? ((goal - level) * sign) / ((level - stop) * sign) : 0;
  return { state: 'wait', side: buy ? 'buy' : 'sell', level, entry: level, stop, target: goal, rr, estimate: true, tooClose: rr < 1.5 };
}

/**
 * The routine on live candles, exactly as it is played over past years: 1D, 4h and 15m candles, newest last, the
 * last of each still forming. Says where things stand now:
 *   'confirmed'  a 15 minute candle has closed past its level after the touch: the trade is on
 *   'touched'    a 4 hour candle touched a fresh level: wait for the 15 minute close past `trigger`
 *   'cancelled'  price closed through the level after the touch: the setup is gone
 *   'wait'       wait for price to reach the next fresh 4 hour level on the storyline's side
 *   'no story' / 'no level'
 */
export function liveRead(byFrame) {
  const day = byFrame['1D'];
  const h4 = byFrame['4h'];
  const low = byFrame['15m'];
  if (!day?.length || !h4 || !low || h4.length < 60 || low.length < 60) return null;
  const span = 900_000;
  const trades = playRoutine({ day, h4, low, lowSpan: span });
  const { armed, cancelled, story, trackers, lowRange } = trades;
  const { f, l, d } = trackers;
  const last = low.at(-1);
  const now = last.close;
  const range = lowRange.at(-2) ?? lowRange.at(-1);
  const time = (k) => low[Math.max(0, Math.min(low.length - 1, k))].time;
  const base = { story, now, at: last.time };
  if (story === 'none') return { ...base, state: 'no story' };
  const buy = story === 'up';
  const sign = buy ? 1 : -1;
  const side = buy ? 'buy' : 'sell';
  // A trade confirmed in the last 4 hours that has not yet reached its stop or its target.
  const recent = trades.at(-1);
  if (recent && recent.time >= last.time - 16 * span) {
    const after = low.filter((x) => x.time > recent.time);
    const hitStop = after.some((x) => (recent.side === 'buy' ? x.low <= recent.stop : x.high >= recent.stop));
    const hitGoal = after.some((x) => (recent.side === 'buy' ? x.high >= recent.target : x.low <= recent.target));
    if (!hitStop && !hitGoal) return { ...base, state: 'confirmed', side: recent.side, entry: recent.entry, stop: recent.stop, target: recent.target, rr: recent.rr, confirmedAt: recent.time + span };
  }
  if (armed) {
    const trigger = l.nearest(buy ? 'resistance' : 'support', now);
    let ext = buy ? Infinity : -Infinity;
    for (let q = Math.max(0, armed.from); q < low.length; q++) ext = buy ? Math.min(ext, low[q].low) : Math.max(ext, low[q].high);
    const stop = ext - sign * 0.1 * range;
    const entry = trigger?.price ?? now;
    const goal = f.nearest(buy ? 'resistance' : 'support', entry) ?? d.nearest(buy ? 'resistance' : 'support', entry);
    const rr = goal && (entry - stop) * sign > 0 ? ((goal.price - entry) * sign) / ((entry - stop) * sign) : 0;
    return { ...base, state: rr >= 1.5 ? 'touched' : 'skip', side, level: armed.level, trigger: trigger?.price ?? null, entry, stop, target: goal?.price ?? null, rr, touchedAt: time(armed.from), until: time(armed.until) };
  }
  if (cancelled && cancelled.at >= low.length - 16) return { ...base, state: 'cancelled', side: cancelled.side, level: cancelled.level, cancelledAt: time(cancelled.at) };
  const next = f.nearest(buy ? 'support' : 'resistance', now);
  if (!next) return { ...base, state: 'no level', side };
  const h4Range = atr(h4.slice(0, -1)).at(-1);
  const stop = next.price - sign * 0.5 * h4Range;
  const goal = f.nearest(buy ? 'resistance' : 'support', now) ?? d.nearest(buy ? 'resistance' : 'support', now);
  const rr = goal ? ((goal.price - next.price) * sign) / ((next.price - stop) * sign) : 0;
  return { ...base, state: 'wait', side, level: next.price, entry: next.price, stop, target: goal?.price ?? null, rr, estimate: true, tooClose: rr < 1.5 };
}
