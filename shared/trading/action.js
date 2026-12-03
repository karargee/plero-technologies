// Reads price action from real candles by fixed rules: market structure, breaks of it, supply and
// demand zones, and sweeps. From those it builds one buy and one sell, and says which has more behind
// it. Nothing here comes from the AI, so the same candles always give the same marks.
import { atr, ema, rsi } from './indicators.js';

const REACH = 3; // a swing must stand out from this many candles on each side

/** Swing highs and lows in turn, each labelled against the one before it: HH, LH, HL or LL. */
export function findSwings(c) {
  const all = [];
  for (let i = REACH; i < c.length - REACH; i++) {
    const around = c.slice(i - REACH, i + REACH + 1);
    if (c[i].high === Math.max(...around.map((x) => x.high))) all.push({ i, high: true, price: c[i].high });
    if (c[i].low === Math.min(...around.map((x) => x.low))) all.push({ i, high: false, price: c[i].low });
  }
  const turns = [];
  for (const s of all) {
    const last = turns.at(-1);
    if (!last || last.high !== s.high) turns.push({ ...s });
    else if (s.high ? s.price > last.price : s.price < last.price) turns[turns.length - 1] = { ...s };
  }
  return turns.map((s, k) => {
    const before = turns[k - 2];
    return { ...s, label: !before ? '' : s.high ? (s.price > before.price ? 'HH' : 'LH') : (s.price > before.price ? 'HL' : 'LL') };
  });
}

/** 1 for rising highs and lows, -1 for falling ones, 0 when they disagree. */
export function structureOf(turns) {
  const high = turns.findLast((s) => s.high)?.label;
  const low = turns.findLast((s) => !s.high)?.label;
  return high === 'HH' && low === 'HL' ? 1 : high === 'LH' && low === 'LL' ? -1 : 0;
}

/** The last time a candle closed past a swing. BOS carries the move on, CHoCH turns it. */
export function lastBreak(c) {
  let high = null;
  let low = null;
  let found = null;
  for (let i = REACH * 2; i < c.length; i++) {
    const k = i - REACH; // a swing is only known once the candles after it have closed
    const around = c.slice(k - REACH, i + 1);
    if (c[k].high === Math.max(...around.map((x) => x.high))) high = { i: k, price: c[k].high };
    if (c[k].low === Math.min(...around.map((x) => x.low))) low = { i: k, price: c[k].low };
    const way = high && c[i].close > high.price ? 1 : low && c[i].close < low.price ? -1 : 0;
    if (!way) continue;
    const from = way > 0 ? high : low;
    found = { way, at: i, from: from.i, price: from.price, label: found && found.way !== way ? 'CHoCH' : 'BOS' };
    if (way > 0) high = null;
    else low = null;
  }
  return found;
}

// A demand zone is the last falling candle before a strong rise. A supply zone is the reverse.
// It counts until price closes through it, and stays fresh while price is on its first visit. way: 1 for demand, -1 for supply.
export function findZone(c, ranges, way) {
  const last = c.at(-1).close;
  const now = ranges.at(-1);
  const zones = [];
  for (let k = c.length - 5; k >= Math.max(15, c.length - 200); k--) {
    const size = ranges[k];
    if (!size || (c[k].close - c[k].open) * way >= 0) continue;
    const after = c.slice(k + 1, k + 4);
    const far = way > 0 ? Math.max(...after.map((x) => x.close)) - c[k].high : c[k].low - Math.min(...after.map((x) => x.close));
    if (far < size * 1.5) continue;
    const near = c[k].open;
    const end = way > 0 ? Math.min(c[k].low, c[k + 1].low) : Math.max(c[k].high, c[k + 1].high);
    if ((near - end) * way > now * 2.5 || (near - end) * way < now * 0.2) continue;
    const later = c.slice(k + 4);
    if (later.some((x) => (x.close - end) * way < 0)) continue; // closed through: no longer a zone
    const away = (last - near) * way;
    if (away < -now * 0.2 || away > now * 7) continue;
    zones.push({ i: k, near, end, fresh: !later.slice(0, -5).some((x) => (way > 0 ? x.low : x.high) * way <= near * way), away, kind: way > 0 ? 'Demand' : 'Supply' });
  }
  return zones.sort((a, b) => Number(b.fresh) - Number(a.fresh) || a.away - b.away)[0] ?? null;
}

// Without a zone, the nearest old turning point does the job.
function levelZone(c, turns, range, way) {
  const last = c.at(-1).close;
  const turn = turns.filter((s) => s.high === way < 0 && (last - s.price) * way > range * 0.2 && (last - s.price) * way < range * 8)
    .sort((a, b) => (last - a.price) * way - (last - b.price) * way)[0];
  if (turn) return { i: turn.i, near: turn.price + way * range * 0.25, end: turn.price - way * range * 0.25, fresh: false, kind: way > 0 ? 'Support' : 'Resistance' };
  const near = last - way * range;
  return { i: c.length - 1, near, end: near - way * range * 0.5, fresh: false, kind: 'Untested area' };
}

function planFor(c, turns, zones, range, way, tidy) {
  const when = timing(c, way > 0 ? zones.demand : zones.supply, way);
  const last = c.at(-1).close;
  const zone = way > 0 ? zones.demand : zones.supply;
  const other = way > 0 ? zones.supply : zones.demand;
  const touching = when.turned || (last - zone.near) * way <= range * 0.15;
  const entry = touching ? last : zone.near;
  const risk = Math.max((entry - (zone.end - way * range * 0.3)) * way, range * 0.8);
  const marks = [...turns.filter((s) => s.high === way > 0).map((s) => s.price), other.kind === 'Untested area' ? null : other.near]
    .filter((p) => p !== null).map((p) => ((p - entry) * way) / risk).filter((r) => r >= 1 && r <= 8).sort((a, b) => a - b);
  const first = marks[0] ?? 1.5;
  const second = marks.find((r) => r >= Math.max(2, first + 0.5)) ?? Math.max(2, first + 1);
  const at = (r) => tidy(entry + way * risk * r);
  return {
    direction: way > 0 ? 'long' : 'short', order: touching ? 'market' : 'limit', zone, when,
    entry: tidy(entry), stop: tidy(entry - way * risk), targets: [first, second].map((r) => ({ price: at(r), r })),
  };
}

// When to act. Price must come to the zone, and a finished candle must then turn away from it. Until
// both have happened there is nothing to do, however good the zone looks.
function timing(c, zone, way) {
  const done = c.slice(0, -1); // the last candle is still forming
  const bar = done.at(-1);
  // Only a return counts, not the candles that made the zone.
  const touched = done.slice(Math.max(zone.i + REACH + 1, done.length - 4)).some((x) => (way > 0 ? x.low - zone.near : zone.near - x.high) <= 0);
  const body = Math.abs(bar.close - bar.open);
  const tail = way > 0 ? Math.min(bar.open, bar.close) - bar.low : bar.high - Math.max(bar.open, bar.close);
  const before = done.at(-2);
  const engulfs = (bar.close - (way > 0 ? before.high : before.low)) * way > 0;
  const turned = touched && (bar.close - bar.open) * way > 0 && (bar.close - zone.near) * way > 0 && (engulfs || tail >= body);
  return { touched, turned };
}

/** Price ran past an old turning point and closed back: stops were taken, then it turned. */
function sweep(c, turns) {
  const n = c.length;
  for (let i = n - 1; i >= n - 8; i--) {
    const old = turns.filter((s) => s.i < i - REACH && s.i > n - 80);
    const low = old.findLast((s) => !s.high);
    const high = old.findLast((s) => s.high);
    if (low && c[i].low < low.price && c[i].close > low.price) return 1;
    if (high && c[i].high > high.price && c[i].close < high.price) return -1;
  }
  return 0;
}

const stack = (c) => {
  const closes = c.map((x) => x.close);
  const [fast, slow] = [ema(closes, 20).at(-1), ema(closes, 50).at(-1)];
  if (fast === null || slow === null) return 0;
  return closes.at(-1) > fast && fast > slow ? 1 : closes.at(-1) < fast && fast < slow ? -1 : 0;
};

/**
 * candles: the chart's own timeframe. higher: a larger one, if there is one.
 * extra: facts from elsewhere, as { way, points, buy, sell } with the sentence for each side.
 */
export function readAction({ candles: c, higher, higherFrame, digits, extra = [] }) {
  if (c.length < 60) return null;
  const ranges = atr(c);
  const range = ranges.at(-1);
  if (!(range > 0)) return null;
  const tidy = (n) => (digits === undefined ? Number(n.toPrecision(7)) : Number(n.toFixed(digits)));
  const turns = findSwings(c);
  const broke = lastBreak(c);
  const zones = { demand: findZone(c, ranges, 1) ?? levelZone(c, turns, range, 1), supply: findZone(c, ranges, -1) ?? levelZone(c, turns, range, -1) };
  const last = c.at(-1).close;
  const seen = c.slice(-100);
  const low = Math.min(...seen.map((x) => x.low));
  const high = Math.max(...seen.map((x) => x.high));
  const place = high > low ? (last - low) / (high - low) : 0.5;
  const strength = rsi(c.map((x) => x.close)).at(-1);

  const facts = [
    { way: structureOf(turns), points: 2, buy: 'Price is making higher highs and higher lows.', sell: 'Price is making lower highs and lower lows.' },
    { way: broke && c.length - broke.at <= 40 ? broke.way : 0, points: 2, buy: 'The last break of structure was upward: a candle closed above an old high.', sell: 'The last break of structure was downward: a candle closed below an old low.' },
    { way: higher?.length >= 55 ? stack(higher) : 0, points: 2, buy: `The ${higherFrame} trend is up.`, sell: `The ${higherFrame} trend is down.` },
    { way: stack(c), points: 1, buy: 'Price is above its 20 and 50 averages.', sell: 'Price is below its 20 and 50 averages.' },
    { way: strength > 55 ? 1 : strength < 45 ? -1 : 0, points: 1, buy: `Momentum favours buyers (RSI ${Math.round(strength)}).`, sell: `Momentum favours sellers (RSI ${Math.round(strength)}).` },
    { way: place < 0.35 ? 1 : place > 0.65 ? -1 : 0, points: 1, buy: 'Price is in the cheap part of its recent range.', sell: 'Price is in the expensive part of its recent range.' },
    { way: sweep(c, turns), points: 1, buy: 'Price dipped under an old low and came straight back.', sell: 'Price poked above an old high and came straight back.' },
    { way: Number(zones.demand.kind === 'Demand' && zones.demand.fresh) - Number(zones.supply.kind === 'Supply' && zones.supply.fresh), points: 1, buy: 'There is an untouched demand zone to buy from.', sell: 'There is an untouched supply zone to sell from.' },
    ...extra,
  ].filter((f) => f.way);
  const sum = (way) => facts.filter((f) => f.way === way).reduce((s, f) => s + f.points, 0);
  const points = { buy: sum(1), sell: sum(-1) };
  const gap = points.buy - points.sell;
  const side = (way) => ({
    ...planFor(c, turns, zones, range, way, tidy),
    good: facts.filter((f) => f.way === way).map((f) => (way > 0 ? f.buy : f.sell)),
    bad: facts.filter((f) => f.way === -way).map((f) => (way > 0 ? f.sell : f.buy)),
  });
  return { better: gap >= 3 ? 'buy' : gap <= -3 ? 'sell' : null, lean: gap > 0 ? 'buy' : gap < 0 ? 'sell' : null, points, buy: side(1), sell: side(-1), turns, broke, zones, last, range };
}

const order = ['15m', '1h', '4h', '1D'];
// Never below 15m: on 5 minute charts the spread made every method lose in our tests.
const finer = { '15m': '15m', '1h': '15m', '4h': '1h' };

/**
 * Reads each timeframe and picks the one with the clearest side that agrees with the larger ones.
 * byFrame: candles for each timeframe. Clearest means the biggest gap in points, not the most profitable.
 */
export function bestTimeframe(byFrame, digits) {
  const frames = order.filter((f) => byFrame[f]?.length >= 60).map((frame) => {
    const higherFrame = { '15m': '4h', '1h': '4h', '4h': '1D' }[frame];
    const a = readAction({ candles: byFrame[frame], higher: byFrame[higherFrame], higherFrame, digits });
    return a && { frame, buy: a.points.buy, sell: a.points.sell, better: a.better };
  }).filter(Boolean);
  const big = frames.filter((f) => f.frame === '4h' || f.frame === '1D').reduce((s, f) => s + Math.sign(f.buy - f.sell), 0);
  const best = frames.filter((f) => finer[f.frame] && f.better && (f.better === 'buy' ? 1 : -1) * big > 0)
    .sort((a, b) => Math.abs(b.buy - b.sell) - Math.abs(a.buy - a.sell))[0];
  return { frames, best: best?.frame ?? null, direction: best ? { '15m': '4h', '1h': '4h', '4h': '1D' }[best.frame] : null, trigger: best ? finer[best.frame] : null };
}
