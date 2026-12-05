// Smart Money methods, as exact rules on finished candles. Like models.js, each is written for a buy, and a
// sell is the same rule on the chart turned upside down.
//   fvg         a fair value gap, filled for the first time
//   orderblock  the last falling candle before a move that broke structure, visited for the first time
//   inducement  the same, after price first took the stops under a small pullback low
//   breaker     a failed supply candle that price broke through, visited from above
//   choch       a change of character, then a return into the gap its move left
//   ote         the 62% to 79% pullback of a move that broke structure
//   eqsweep     equal lows (a pool of stops) taken, then a close back above
//   pdl         the previous day's low taken, then a close back above
//   asian       the Asian session low taken in the London or New York morning, then a close back above

const REACH = 3;
const DAY = 86_400_000;

function known(list, i, back) {
  const out = [];
  for (let k = list.length - 1; k >= 0; k--) {
    if (list[k].i > i - REACH) continue;
    if (list[k].i < i - back) break;
    out.push(list[k]);
  }
  return out;
}
const strong = (x) => x.close > x.open && x.close >= x.low + (x.high - x.low) * 0.6;
const lowest = (c, from, to) => {
  let v = Infinity;
  for (let k = Math.max(0, from); k <= to; k++) v = Math.min(v, c[k].low);
  return v;
};
const highest = (c, from, to) => {
  let v = -Infinity;
  for (let k = Math.max(0, from); k <= to; k++) v = Math.max(v, c[k].high);
  return v;
};
// On a chart turned upside down the times are the same, so days and sessions still work.
const hourOf = (t) => new Date(t).getUTCHours();

/** Gaps under the price: the low of candle k+1 is above the high of candle k-1, so price jumped. Untouched since. */
function gaps(c, range, i, back = 40, from = 0) {
  const out = [];
  for (let k = i - 3; k > Math.max(from, i - back, 1); k--) {
    const [top, bottom] = [c[k + 1].low, c[k - 1].high];
    const a = range[k];
    if (!a || top - bottom < a * 0.25 || top - bottom > a * 2.5 || c[k].close <= c[k].open) continue;
    if (lowest(c, k + 2, i - 2) <= top) continue; // already filled once
    out.push({ k, top, bottom });
  }
  return out;
}

// Enters at the close of candle i if the last two candles dipped into [near, end] and i closed strongly back above.
function touch(c, a, i, near, end) {
  if (!strong(c[i])) return null;
  const low = lowest(c, i - 1, i);
  if (low > near || low < end - a * 0.3 || c[i].close < near) return null;
  return { low, stop: Math.min(low, end) - a * 0.2 };
}

/** A move that broke structure: the last falling candle k before it, and the close that broke an old high. */
function breaks(p, i, back = 70) {
  const { c, range, highs } = p;
  const out = [];
  for (let k = i - 5; k > Math.max(20, i - back); k--) {
    if (c[k].close >= c[k].open || c[k + 1].close <= c[k + 1].open || !range[k]) continue;
    const old = known(highs, k, 60)[0];
    if (!old) continue;
    let j = -1;
    for (let q = k + 1; q <= Math.min(k + 8, i - 2); q++) if (c[q].close > old.price + range[k] * 0.1) { j = q; break; }
    if (j < 0 || c[j].close - c[k].low < range[k] * 2) continue;
    out.push({ k, j, near: c[k].high, end: c[k].low });
  }
  return out;
}

function orderblock(p, i, needInducement) {
  const { c, range, lows } = p;
  const a = range[i];
  for (const b of breaks(p, i)) {
    if (b.near - b.end > a * 2.5 || b.near - b.end < a * 0.15) continue;
    if (lowest(c, b.k + 2, i - 2) <= b.near) continue; // the block has been visited already
    const hit = touch(c, a, i, b.near, b.end);
    if (!hit) continue;
    // Inducement: a small low made after the break, above the block, taken on the way down to it.
    const lure = lows.filter((l) => l.i > b.j && l.i <= i - REACH && l.price > b.near + a * 0.2).at(-1);
    const taken = lure && lowest(c, lure.i + 1, i) < lure.price;
    if (needInducement && !taken) continue;
    if (!needInducement && taken) continue; // that one is told as an inducement trade instead
    return { stop: hit.stop, level: b.near, zone: [b.near, b.end, b.k], ...(lure && { line: [[lure.i, lure.price], [i, lure.price]] }) };
  }
  return null;
}

export const smcRules = {
  fvg({ c, range }, i) {
    const a = range[i];
    for (const g of gaps(c, range, i)) {
      const hit = touch(c, a, i, g.top, g.bottom);
      if (hit) return { stop: hit.stop, level: g.top, zone: [g.top, g.bottom, g.k] };
    }
    return null;
  },

  orderblock: (p, i) => orderblock(p, i, false),
  inducement: (p, i) => orderblock(p, i, true),

  breaker({ c, range, lows }, i) {
    const a = range[i];
    for (let k = i - 8; k > Math.max(20, i - 90); k--) {
      if (c[k].close <= c[k].open) continue;
      // A rising candle, then a fall to a new low under an old one.
      const old = known(lows, k, 60)[0];
      let bottom = -1;
      for (let q = k + 1; q <= Math.min(k + 12, i - 4); q++) if (old && c[q].low < old.price && c[k].low - c[q].low > range[k] * 2) { bottom = q; break; }
      if (bottom < 0) continue;
      // Later price closed above that candle, which turns it from a ceiling into a floor.
      let up = -1;
      for (let q = bottom + 1; q <= i - 2; q++) if (c[q].close > c[k].high + range[k] * 0.2) { up = q; break; }
      if (up < 0 || lowest(c, up + 1, i - 2) <= c[k].high) continue;
      const hit = touch(c, a, i, c[k].high, c[k].low);
      if (hit) return { stop: hit.stop, level: c[k].high, zone: [c[k].high, c[k].low, k] };
    }
    return null;
  },

  choch({ c, range, highs, lows }, i) {
    const a = range[i];
    const [h2, h1] = known(highs, i, 120);
    const [l2, l1] = known(lows, i, 120);
    // Lower highs and lower lows, then a close above the last lower high.
    if (!h1 || !l1 || !(h2.price < h1.price && l2.price < l1.price && l2.i > h2.i)) return null;
    let j = -1;
    for (let q = l2.i + 1; q <= i - 2; q++) if (c[q].close > h2.price + a * 0.1) { j = q; break; }
    if (j < 0 || i - j > 25) return null;
    for (const g of gaps(c, range, i, i - l2.i, l2.i)) {
      if (g.k > j + 1) continue;
      const hit = touch(c, a, i, g.top, g.bottom);
      if (hit) return { stop: hit.stop, level: g.top, zone: [g.top, g.bottom, g.k], line: [[h2.i, h2.price], [j, h2.price]] };
    }
    return null;
  },

  ote({ c, range, highs, lows }, i) {
    const a = range[i];
    const low = known(lows, i, 60).find((l) => l.i < i - 8);
    if (!low) return null;
    let top = low.i + 1;
    for (let q = low.i + 1; q <= i - 3; q++) if (c[q].high > c[top].high) top = q;
    const move = c[top].high - low.price;
    const before = known(highs, low.i, 60)[0];
    if (move < a * 3 || !before || c[top].high <= before.price) return null; // no break of structure
    const [z62, z79] = [c[top].high - move * 0.62, c[top].high - move * 0.79];
    if (lowest(c, top + 1, i - 2) <= z62) return null; // only the first visit
    const hit = touch(c, a, i, z62, z79);
    return hit && { stop: hit.stop, level: z62, line: [[low.i, low.price], [top, c[top].high]] };
  },

  eqsweep({ c, range, lows }, i) {
    const a = range[i];
    if (!strong(c[i])) return null;
    const pts = known(lows, i, 90);
    for (let x = 0; x < pts.length; x++) {
      for (let y = x + 1; y < pts.length; y++) {
        const [late, early] = [pts[x], pts[y]];
        if (late.i - early.i < 5 || Math.abs(late.price - early.price) > a * 0.15) continue;
        const floor = Math.min(late.price, early.price);
        if (lowest(c, late.i + 1, i - 2) < floor) continue; // taken before
        const low = lowest(c, i - 1, i);
        if (low >= floor || low < floor - a * 1.2 || c[i].close < floor + a * 0.1) continue;
        return { stop: low - a * 0.2, level: floor, line: [[early.i, early.price], [i, late.price]] };
      }
    }
    return null;
  },

  pdl({ c, range }, i) {
    const a = range[i];
    if (!strong(c[i]) || c[i].time - c[i - 1].time > 4 * 3_600_000) return null;
    const today = Math.floor(c[i].time / DAY);
    let start = i;
    while (start > 0 && Math.floor(c[start - 1].time / DAY) === today) start--;
    let first = start - 1;
    while (first > 0 && Math.floor(c[first - 1].time / DAY) === today - 1) first--;
    if (first < 0 || start - first < 3) return null;
    const floor = lowest(c, first, start - 1);
    if (lowest(c, start, i - 2) < floor) return null; // already taken today
    const low = lowest(c, i - 1, i);
    if (low >= floor || low < floor - a * 1.2 || c[i].close < floor + a * 0.1) return null;
    return { stop: low - a * 0.2, level: floor, line: [[first, floor], [i, floor]] };
  },

  asian({ c, range }, i) {
    const a = range[i];
    const hour = hourOf(c[i].time);
    if (!strong(c[i]) || hour < 7 || hour > 13 || c[i].time - c[i - 1].time > 3_600_000) return null;
    const today = Math.floor(c[i].time / DAY);
    let k = i;
    const asia = [];
    while (k > 0 && Math.floor(c[k - 1].time / DAY) === today) {
      k--;
      if (hourOf(c[k].time) < 7) asia.push(k);
    }
    if (asia.length < 4) return null;
    const floor = Math.min(...asia.map((q) => c[q].low));
    const top = Math.max(...asia.map((q) => c[q].high));
    if (top - floor > a * 4) return null;
    const after = asia[0] + 1; // the first candle after Asia
    if (lowest(c, after, i - 2) < floor) return null;
    const low = lowest(c, i - 1, i);
    if (low >= floor || low < floor - a * 1.2 || c[i].close < floor + a * 0.1) return null;
    return { stop: low - a * 0.2, level: floor, line: [[asia.at(-1), floor], [i, floor]] };
  },
};

/** Places to wait for: a gap, an order block, or the OTE zone, under the price now. */
export function smcWaiting(p, i, add) {
  const { c, range, highs, lows } = p;
  const a = range[i];
  for (const g of gaps(c, range, i + 2).slice(0, 2)) add('fvg', g.top, g.bottom - a * 0.1, g.bottom - a * 0.3, { zone: [g.top, g.bottom, g.k] });
  for (const b of breaks(p, i + 2).slice(0, 2)) {
    if (b.near - b.end > a * 2.5 || lowest(c, b.k + 2, i) <= b.near) continue;
    add('orderblock', b.near, b.end - a * 0.1, b.end - a * 0.3, { zone: [b.near, b.end, b.k] });
  }
  const low = known(lows, i, 60).find((l) => l.i < i - 8);
  if (low) {
    let top = low.i + 1;
    for (let q = low.i + 1; q <= i; q++) if (c[q].high > c[top].high) top = q;
    const move = c[top].high - low.price;
    const before = known(highs, low.i, 60)[0];
    if (move >= a * 3 && before && c[top].high > before.price && top < i - 1) {
      const [z62, z79] = [c[top].high - move * 0.62, c[top].high - move * 0.79];
      if (lowest(c, top + 1, i) > z62) add('ote', z62, z79 - a * 0.2, z79 - a * 0.4, { line: [[low.i, low.price], [top, c[top].high]] });
    }
  }
}

/**
 * The nearest pool of stops above `price`: two or more old highs at about the same price that have not been
 * taken. Price is often drawn to them, so they are a natural place to take profit.
 */
export function poolAbove({ c, range, highs }, i, price) {
  const a = range[i];
  if (!a) return null;
  const pts = known(highs, i, 150).filter((h) => h.price > price + a * 0.3);
  let best = null;
  for (let x = 0; x < pts.length; x++) {
    for (let y = x + 1; y < pts.length; y++) {
      const [late, early] = [pts[x], pts[y]];
      if (late.i - early.i < 5 || Math.abs(late.price - early.price) > a * 0.15) continue;
      const level = Math.max(late.price, early.price);
      if (highest(c, late.i + 1, i) >= level) continue;
      if (!best || level < best) best = level;
    }
  }
  return best;
}

export const smcNames = {
  fvg: 'Fair value gap', orderblock: 'Order block', inducement: 'Order block after inducement', breaker: 'Breaker block',
  choch: 'Change of character and gap', ote: 'Optimal trade entry (OTE)', eqsweep: 'Equal lows sweep', pdl: 'Previous day sweep', asian: 'Asian range sweep',
};
