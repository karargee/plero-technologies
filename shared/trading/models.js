// The entry methods, each written as exact rules that look only at finished candles.
// Every rule is written once, for a buy. A sell is the same rule on the chart turned upside down, so
// both sides are always treated alike.
import { atr, ema } from './indicators.js';
import { poolAbove, smcNames, smcRules, smcWaiting } from './smc.js';

const REACH = 3;

/** The chart turned upside down. */
export const flip = (c) => c.map((x) => ({ time: x.time, open: -x.open, high: -x.low, low: -x.high, close: -x.close }));

/** Everything the rules need, worked out once for a list of candles. */
export function prepare(c) {
  const closes = c.map((x) => x.close);
  const highs = [];
  const lows = [];
  for (let i = REACH; i < c.length - REACH; i++) {
    let high = true;
    let low = true;
    for (let k = i - REACH; k <= i + REACH; k++) {
      if (c[k].high > c[i].high || (k < i && c[k].high === c[i].high)) high = false;
      if (c[k].low < c[i].low || (k < i && c[k].low === c[i].low)) low = false;
    }
    if (high) highs.push({ i, price: c[i].high });
    if (low) lows.push({ i, price: c[i].low });
  }
  return { c, range: atr(c), fast: ema(closes, 20), slow: ema(closes, 50), highs, lows };
}

// Turning points that were already known at candle i, newest first, no older than `back`.
function known(list, i, back) {
  const out = [];
  let from = 0; // the first one that was not known yet
  for (let to = list.length; from < to;) {
    const mid = (from + to) >> 1;
    if (list[mid].i <= i - REACH) from = mid + 1;
    else to = mid;
  }
  for (let k = from - 1; k >= 0 && list[k].i >= i - back; k--) out.push(list[k]);
  return out;
}

const strong = (x) => x.close > x.open && x.close >= x.low + (x.high - x.low) * 0.6;
const lowest = (c, from, to) => {
  let v = Infinity;
  for (let k = Math.max(0, from); k <= to; k++) v = Math.min(v, c[k].low);
  return v;
};

// Fresh body levels under the price at candle `to`, newest first.
export function bodyLevels(c, range, to) {
  const out = [];
  const floor = new Float64Array(to + 2); // the lowest wick from each candle up to `to`
  floor[to + 1] = Infinity;
  for (let k = to; k >= Math.max(1, to - 160); k--) floor[k] = Math.min(floor[k + 1], c[k].low);
  for (let k = to - 4; k > Math.max(20, to - 150); k--) {
    const price = c[k].close;
    const a = range[k];
    if (!a || price >= c[to].close) continue;
    const [b, n] = [c[k - 1].close, c[k + 1].close];
    // Support: the close line makes a V, and price left with strength.
    const v = price < b && price <= n && Math.max(n, c[k + 2].close, c[k + 3].close) - price > a * 1.2;
    if (v) {
      if (floor[k + 4] > price && Math.min(c[k + 1].low, c[k + 2].low, c[k + 3].low) > price - a * 0.5) out.push({ i: k, price, kind: 'v' });
      continue;
    }
    // Resistance that became support: the close line made an A, and a later candle closed above it.
    if (price > b && price >= n && price - Math.min(n, c[k + 2].close, c[k + 3].close) > a * 0.8) {
      let broke = -1;
      for (let j = k + 4; j <= to; j++) if (c[j].close > price + a * 0.3) { broke = j; break; }
      if (broke > 0 && broke < to - 1 && floor[broke + 1] > price) out.push({ i: k, price, kind: 'flip' });
    }
  }
  return out;
}

// Each returns null, or { stop, level, line } for a buy at the close of candle i.
const rules = {
  // An old high is broken, price comes back to it for the first time, and buyers step in.
  retest({ c, range, highs }, i) {
    const a = range[i];
    if (!strong(c[i])) return null;
    for (const h of known(highs, i, 90)) {
      let broke = -1;
      for (let k = h.i + REACH + 1; k < i - 1; k++) {
        if (c[k].close > h.price + a * 0.15) { broke = k; break; }
      }
      if (broke < 0 || broke - h.i < 8 || i - broke > 24) continue;
      let clean = true;
      for (let k = broke + 1; k < i - 1; k++) if (c[k].low <= h.price + a * 0.2 || c[k].close < h.price) clean = false;
      if (!clean) continue;
      const low = lowest(c, i - 1, i);
      if (low > h.price + a * 0.25 || low < h.price - a * 0.6 || c[i].close < h.price + a * 0.1) continue;
      return { stop: low - a * 0.3, level: h.price, line: [[h.i, h.price], [i, h.price]] };
    }
    return null;
  },

  // Price comes back to a rising line through two lows and turns up from it.
  trendline({ c, range, lows }, i) {
    const a = range[i];
    if (!strong(c[i])) return null;
    const pts = known(lows, i, 120);
    for (let q = 0; q < Math.min(3, pts.length); q++) {
      for (let p = q + 1; p < Math.min(q + 4, pts.length); p++) {
        const [one, two] = [pts[p], pts[q]];
        const slope = (two.price - one.price) / (two.i - one.i);
        if (slope <= a * 0.02 || two.i - one.i < 8 || i - two.i < 5) continue;
        const at = (k) => two.price + slope * (k - two.i);
        let held = true;
        for (let k = one.i; k < i && held; k++) if (c[k].close < at(k) - a * 0.15) held = false;
        const low = lowest(c, i - 1, i);
        if (!held || low > at(i) + a * 0.2 || low < at(i) - a * 0.5 || c[i].close < at(i) + a * 0.15) continue;
        return { stop: low - a * 0.3, level: at(i), line: [[one.i, one.price], [i, at(i)]] };
      }
    }
    return null;
  },

  // A falling line through two highs is broken (the counter-trendline), then price comes back and holds.
  counterline({ c, range, highs }, i) {
    const a = range[i];
    if (!strong(c[i])) return null;
    const pts = known(highs, i, 120);
    for (let q = 0; q < Math.min(3, pts.length); q++) {
      for (let p = q + 1; p < Math.min(q + 4, pts.length); p++) {
        const [one, two] = [pts[p], pts[q]];
        const slope = (two.price - one.price) / (two.i - one.i);
        if (slope >= -a * 0.02 || two.i - one.i < 8) continue;
        const at = (k) => two.price + slope * (k - two.i);
        let broke = -1;
        for (let k = one.i + 1; k < i - 1; k++) {
          if (c[k].close > at(k) + a * 0.2) { broke = k; break; }
        }
        if (broke < two.i + 2 || i - broke > 14) continue;
        const low = lowest(c, i - 1, i);
        const top = Math.max(...c.slice(broke, i).map((x) => x.high));
        // A real pullback after the break, that did not give it all back.
        if (top - low < a * 0.8 || low < lowest(c, two.i, broke) || c[i].close < at(i)) continue;
        return { stop: low - a * 0.3, level: at(broke), line: [[one.i, one.price], [broke, at(broke)]] };
      }
    }
    return null;
  },

  // The last falling candle before a strong rise is visited again and holds.
  zone({ c, range }, i) {
    const a = range[i];
    if (!strong(c[i])) return null;
    for (let k = i - 6; k > Math.max(15, i - 150); k--) {
      if (c[k].close >= c[k].open || !range[k]) continue;
      if (Math.max(c[k + 1].close, c[k + 2].close, c[k + 3].close) - c[k].high < range[k] * 1.5) continue;
      const near = c[k].open;
      const end = Math.min(c[k].low, c[k + 1].low);
      if (near - end > a * 2.5 || near - end < a * 0.2) continue;
      let fresh = true;
      for (let j = k + 4; j < i - 1; j++) if (c[j].low <= near) fresh = false;
      const low = lowest(c, i - 1, i);
      if (!fresh || low > near || low < end - a * 0.2 || c[i].close < near) continue;
      return { stop: Math.min(low, end) - a * 0.2, level: near, zone: [near, end, k] };
    }
    return null;
  },

  // Price dips under an old low, takes the stops there, and closes back above it.
  sweep({ c, range, lows }, i) {
    const a = range[i];
    if (!strong(c[i])) return null;
    for (const l of known(lows, i, 60)) {
      if (i - l.i < 8 || lowest(c, l.i + 1, i - 2) < l.price) continue;
      const low = lowest(c, i - 1, i);
      if (low >= l.price - a * 0.05 || low < l.price - a * 1.2 || c[i].close < l.price + a * 0.1) continue;
      return { stop: low - a * 0.2, level: l.price, line: [[l.i, l.price], [i, l.price]] };
    }
    return null;
  },

  // Body levels (the Malaysian support and resistance method): a level is the close where the line chart
  // turned, not the tip of a wick. It is fresh until a wick touches it, and only its first touch counts.
  // An old top that was closed through and is touched from above works the same way.
  level({ c, range }, i) {
    const a = range[i];
    if (!strong(c[i])) return null;
    const low = lowest(c, i - 1, i);
    for (const l of bodyLevels(c, range, i - 2)) {
      // A wick may pass the level, but no candle may close through it.
      if (low > l.price || low < l.price - a * 0.9 || c[i - 1].close < l.price || c[i].close < l.price + a * 0.1) continue;
      return { stop: low - a * 0.25, level: l.price, line: [[l.i, l.price], [i, l.price]] };
    }
    return null;
  },

  // In a trend, price rests back to its 20 average and carries on.
  pullback({ c, range, fast, slow }, i) {
    const a = range[i];
    if (!strong(c[i]) || slow[i] === null || slow[i - 10] === null) return null;
    if (fast[i] < slow[i] + a * 0.5 || slow[i] <= slow[i - 10]) return null;
    const low = lowest(c, i - 2, i);
    if (low > fast[i] || low < slow[i] - a * 0.3 || c[i].close < fast[i] || c[i - 1].close > c[i].close) return null;
    return { stop: low - a * 0.3, level: fast[i] };
  },

  // A quiet range breaks with a strong candle.
  breakout({ c, range }, i) {
    const a = range[i];
    if (!strong(c[i])) return null;
    let top = -Infinity;
    let low = Infinity;
    for (let k = i - 20; k < i; k++) {
      top = Math.max(top, c[k].high);
      low = Math.min(low, c[k].low);
    }
    if (top - low > a * 5 || c[i].close < top + a * 0.1 || c[i].close - c[i].open < a * 0.6) return null;
    return { stop: Math.max(low, c[i].low - a * 0.3), level: top, line: [[i - 20, top], [i, top]] };
  },
};

export const modelNames = {
  level: 'Fresh body level',
  retest: 'Breakout and retest', trendline: 'Trendline bounce', counterline: 'Counter-trendline break', zone: 'Supply and demand zone',
  sweep: 'Liquidity sweep', pullback: 'Pullback to the average', breakout: 'Range breakout',
  ...smcNames,
};
// Some names say which side of the chart they use.
const sellNames = { eqsweep: 'Equal highs sweep', pdl: 'Previous day high sweep' };

/** The buys the rules see at the close of candle i. Give it prepare(flip(candles)) for sells. */
export function entriesAt(ready, i) {
  const a = ready.range[i];
  if (!a || i < 60) return [];
  const entry = ready.c[i].close;
  return Object.entries({ ...rules, ...smcRules }).flatMap(([model, rule]) => {
    const hit = rule(ready, i);
    const risk = hit && entry - hit.stop;
    // A stop inside normal noise, or too far to be worth it, is not a precise entry.
    return hit && risk >= a * 0.5 && risk <= a * 2.5 ? [{ model, i, entry, risk, ...hit }] : [];
  });
}

// Which method speaks first when several are close. None has a proven edge, so these are only a tidy order.
const quality = { level: 10, zone: 24, retest: 12, counterline: 11, sweep: 7, breakout: 7, trendline: 6, pullback: 5, orderblock: 14, inducement: 14, breaker: 12, fvg: 9, choch: 9, ote: 9, eqsweep: 8, pdl: 8, asian: 6 };

// Buys that have not happened yet: where price must come back to first. near: the price to wait for.
// cancel: a close below it ends the idea.
function waitingAt(p, i) {
  const { c, range, highs, lows } = p;
  const a = range[i];
  const last = c[i].close;
  const found = [];
  const add = (model, near, cancel, stop, more) => found.push({ model, near, cancel, stop, ...more });

  for (let k = i - 5; k > Math.max(15, i - 150); k--) {
    if (c[k].close >= c[k].open || !range[k]) continue;
    if (Math.max(c[k + 1].close, c[k + 2].close, c[k + 3].close) - c[k].high < range[k] * 1.5) continue;
    const near = c[k].open;
    const end = Math.min(c[k].low, c[k + 1].low);
    if (near - end > a * 2.5 || near - end < a * 0.2 || lowest(c, k + 4, i) <= near) continue;
    add('zone', near, end, end - a * 0.2, { zone: [near, end, k] });
  }
  for (const l of bodyLevels(c, range, i)) add('level', l.price, l.price - a * 0.3, l.price - a * 0.9, { line: [[l.i, l.price], [i, l.price]] });
  for (const h of known(highs, i, 90)) {
    let broke = -1;
    for (let k = h.i + REACH + 1; k <= i; k++) if (c[k].close > h.price + a * 0.15) { broke = k; break; }
    if (broke < 0 || broke - h.i < 8 || i - broke > 22) continue;
    if (broke < i && lowest(c, broke + 1, i) <= h.price + a * 0.2) continue;
    add('retest', h.price, h.price - a * 0.6, h.price - a * 0.9, { line: [[h.i, h.price], [i, h.price]] });
  }
  const pairs = (pts) => pts.slice(0, 3).flatMap((two, q) => pts.slice(q + 1, q + 4).map((one) => ({ one, two, slope: (two.price - one.price) / (two.i - one.i) }))).filter((x) => x.two.i - x.one.i >= 8);
  for (const { one, two, slope } of pairs(known(lows, i, 120))) {
    if (slope <= a * 0.02) continue;
    const at = (k) => two.price + slope * (k - two.i);
    let held = true;
    for (let k = one.i; k <= i && held; k++) if (c[k].close < at(k) - a * 0.15) held = false;
    if (held) add('trendline', at(i + 1), at(i + 1) - a * 0.5, at(i + 1) - a * 0.8, { line: [[one.i, one.price], [i, at(i)]] });
  }
  for (const { one, two, slope } of pairs(known(highs, i, 120))) {
    if (slope >= -a * 0.02) continue;
    const at = (k) => two.price + slope * (k - two.i);
    let broke = -1;
    for (let k = one.i + 1; k <= i; k++) if (c[k].close > at(k) + a * 0.2) { broke = k; break; }
    if (broke < two.i + 2 || i - broke > 12) continue;
    const base = lowest(c, two.i, broke);
    add('counterline', at(broke), base, Math.max(base, at(broke) - a * 1.6) - a * 0.3, { line: [[one.i, one.price], [broke, at(broke)]] });
  }
  for (const l of known(lows, i, 60)) {
    if (i - l.i >= 6 && lowest(c, l.i + 1, i) > l.price) add('sweep', l.price, l.price - a * 1.2, l.price - a * 0.9, { line: [[l.i, l.price], [i, l.price]] });
  }
  smcWaiting(p, i, add);
  return found.filter((f) => {
    const away = (last - f.near) / a;
    const risk = (f.near - f.stop) / a;
    return away >= 0.1 && away <= 4 && risk >= 0.5 && risk <= 2.8;
  }).map((f) => ({ ...f, away: (last - f.near) / a }));
}

const bigger = { '15m': '4h', '1h': '4h', '4h': '1D' };

// 1 up, -1 down, 0 neither, from finished candles of the larger timeframe.
function trendOf(c) {
  if (!c || c.length < 56) return 0;
  const done = c.slice(0, -1).map((x) => x.close);
  const [fast, slow] = [ema(done, 20).at(-1), ema(done, 50).at(-1)];
  return done.at(-1) > fast && fast > slow ? 1 : done.at(-1) < fast && fast < slow ? -1 : 0;
}

/**
 * Looks for every method on every timeframe, both ways, and puts the best first.
 * byFrame: candles for 15m, 1h, 4h and 1D. The last candle of each is still forming, so only the ones
 * before it can give a signal. spread: what the market normally costs to trade, if known.
 */
export function findTrades(byFrame, digits, spread = 0, grade = () => ({ grade: 'C' })) {
  const tidy = (n) => (digits === undefined ? Number(n.toPrecision(7)) : Number(n.toFixed(digits)));
  const all = [];
  for (const frame of ['15m', '1h', '4h']) {
    const c = byFrame[frame];
    if (!c || c.length < 80) continue;
    const way = trendOf(byFrame[bigger[frame]]);
    for (const sign of [1, -1]) {
      const x = sign > 0 ? c : flip(c);
      const p = prepare(x.slice(0, -1));
      const i = p.c.length - 1;
      const now = x.at(-1).close;
      const make = (t, ready, entry) => {
        const risk = entry - t.stop;
        const real = (n) => tidy(n * sign);
        // Where the spread is over a tenth of the stop, it costs more than any method makes.
        const costly = spread > risk * 0.1;
        const trend = way * sign;
        // Stops resting at equal highs (or lows, for a sell): price is often drawn to them.
        const pool = poolAbove(p, i, entry);
        const marked = grade({ ...t, ready, trend, frame }, { p, i, flipped: sign < 0 });
        all.push({
          id: `${frame}-${t.model}-${sign > 0 ? 'buy' : 'sell'}-${real(entry)}`, side: sign > 0 ? 'buy' : 'sell', direction: sign > 0 ? 'long' : 'short',
          frame, bigger: bigger[frame], model: t.model, name: (sign < 0 && sellNames[t.model]) || modelNames[t.model], ready, costly, trend, away: ready ? 0 : t.away, reached: ready || Boolean(t.reached),
          entry: real(entry), stop: real(t.stop), targets: [1, 2].map((r) => ({ r, price: real(entry + risk * r) })), maxSpread: tidy(risk * 0.1),
          near: real(t.near ?? t.level), cancel: real(t.cancel ?? t.stop), ...marked, pool: pool === null ? null : real(pool),
          line: t.line?.map(([k, v]) => [k, v * sign]), zone: t.zone && { near: t.zone[0] * sign, end: t.zone[1] * sign, i: t.zone[2] },
          score: (ready ? 40 : 0) + way * sign * 30 + quality[t.model] - (ready ? 0 : t.away * 8) - (costly ? 100 : 0) + ({ A: 60, B: 15 }[marked.grade] ?? 0),
        });
      };
      for (const e of entriesAt(p, i)) {
        // The moment has passed if price has already run, or has already hit the stop.
        if (now > e.stop + e.risk * 0.4 && now < e.entry + e.risk * 0.4) make(e, true, now);
      }
      for (const found of waitingAt(p, i)) {
        // Past its stop loss an idea is over, so it can never be dropped later than that.
        const w = { ...found, cancel: Math.max(found.cancel, found.stop) };
        // The newest candle is still open, but it may already have reached the place, or gone through it.
        if (now <= w.cancel) continue;
        const reached = Math.min(now, x.at(-1).low) <= w.near;
        make({ ...w, reached, away: Math.max(0, (now - w.near) / p.range[i]) }, false, w.near);
      }
    }
  }
  all.sort((a, b) => b.score - a.score);
  // Several rules often point at the same place. The best one speaks for it.
  return all.filter((t, k) => !all.slice(0, k).some((o) => o.side === t.side && Math.abs(o.entry - t.entry) < Math.abs(t.entry - t.stop) * 0.6));
}

/** Checks a trade the visitor already has against the same facts. */
export function checkPosition({ direction, entry, stop, target }, { last, range, frame, trend, trades }) {
  const sign = direction === 'long' ? 1 : -1;
  const side = sign > 0 ? 'buy' : 'sell';
  const notes = [];
  const note = (ok, text) => notes.push({ ok, text });
  note(trend * sign > 0, trend * sign > 0 ? 'It goes with the bigger trend.' : trend ? 'It goes against the bigger trend.' : 'The bigger trend is not clear.');
  const risk = stop > 0 ? (entry - stop) * sign : 0;
  if (!(stop > 0)) note(false, 'No stop loss can be seen. Without one, a single bad move can take the whole account.');
  else if (risk <= 0) note(true, 'The stop loss is already past the entry, so it protects some profit.');
  else note(risk >= range * 0.8, risk >= range * 0.8 ? 'The stop loss is outside the normal movement of one candle.' : `The stop loss is tighter than one normal ${frame} candle, so ordinary movement can hit it.`);
  if (target > 0 && risk > 0) {
    const r = ((target - entry) * sign) / risk;
    note(r >= 1.5, `The take profit can win ${r.toFixed(1)} for every 1 risked.${r < 1.5 ? ' Aim for at least 1.5.' : ''}`);
  } else if (!(target > 0)) note(false, 'No take profit can be seen.');
  const same = trades.filter((t) => t.side === side).sort((a, b) => Math.abs(a.near - entry) - Math.abs(b.near - entry))[0];
  const gap = same ? Math.abs(same.near - entry) / range : Infinity;
  note(gap <= 0.8, gap <= 0.8 ? `The entry is at a ${same.name.toLowerCase()} on the ${same.frame} chart.` : 'The entry is not at any of the places Plero looks for, so it was probably early or late.');
  return { direction, entry, stop: stop || null, target: target || null, inProfit: (last - entry) * sign > 0, now: risk > 0 ? ((last - entry) * sign) / risk : null, closer: gap > 0.8 && same ? same.near : null, notes };
}
