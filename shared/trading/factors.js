// What a careful trader checks around an entry. Written for a buy; a sell uses the chart turned upside
// down. Only finished candles are looked at.
import { prepare } from './models.js';
import { ema } from './indicators.js';

const DAY = 86_400_000;

/** Puts candles together into larger ones. key: which larger candle a time belongs to. */
export function group(c, key) {
  const out = [];
  let last = null;
  for (const x of c) {
    const k = key(x.time);
    if (k !== last) out.push({ ...x });
    else {
      const g = out.at(-1);
      g.high = Math.max(g.high, x.high);
      g.low = Math.min(g.low, x.low);
      g.close = x.close;
    }
    last = k;
  }
  return out;
}
export const weekOf = (t) => Math.floor((t / DAY + 3) / 7); // weeks start on Monday

/** Prices where the daily chart has turned at least three times. */
export function areas(day) {
  const p = day.ready ?? prepare(day);
  const range = p.range.at(-1);
  if (!range) return [];
  const turns = [...p.highs, ...p.lows].filter((t) => t.i > p.c.length - 250).map((t) => t.price).sort((a, b) => a - b);
  const found = [];
  for (let i = 0; i < turns.length;) {
    let j = i;
    while (j + 1 < turns.length && turns[j + 1] - turns[i] <= range * 0.7) j++;
    if (j - i >= 2) found.push({ price: (turns[i] + turns[j]) / 2, low: turns[i], high: turns[j], touches: j - i + 1 });
    i = j + 1;
  }
  return found;
}

// The round number step people watch: about 1% of the price, such as 0.01 on EUR/USD and 50 on gold.
function roundStep(price) {
  const raw = Math.abs(price) * 0.01;
  const ten = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * ten).reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a));
}

/** The larger picture, worked out once per day: finished daily candles only. */
export function background(day) {
  if (day.length < 60) return null;
  const closes = day.map((x) => x.close);
  const [fast, slow] = [ema(closes, 20).at(-1), ema(closes, 50).at(-1)];
  const week = group(day, (t) => weekOf(t)).map((x) => x.close);
  const w = ema(week, 10);
  const last = closes.at(-1);
  const seen = day.slice(-20);
  return {
    week: w.length > 12 && w.at(-1) !== null && w.at(-3) !== null ? (week.at(-1) > w.at(-1) && w.at(-1) > w.at(-3) ? 1 : week.at(-1) < w.at(-1) && w.at(-1) < w.at(-3) ? -1 : 0) : 0,
    day: last > fast && fast > slow ? 1 : last < fast && fast < slow ? -1 : 0,
    slow, areas: areas(day), low: Math.min(...seen.map((x) => x.low)), high: Math.max(...seen.map((x) => x.high)),
  };
}

// Two lows at about the same price with the peak between them broken, or three with the middle one lowest.
function bottom(p, i) {
  const a = p.range[i];
  const lows = p.lows.filter((l) => l.i <= i - 3 && l.i > i - 70).slice(-3);
  const peak = (from, to) => Math.max(...p.c.slice(from, to).map((x) => x.high));
  const [x, y] = lows.slice(-2);
  if (y && y.i - x.i >= 6 && Math.abs(x.price - y.price) < a * 0.6 && p.c[i].close > peak(x.i, y.i) && i - y.i < 25) return true;
  const [l, head, r] = lows;
  return Boolean(r && head.price < l.price - a * 0.5 && head.price < r.price - a * 0.5 && Math.abs(l.price - r.price) < a * 1.5 && p.c[i].close > peak(head.i, r.i) && i - r.i < 25);
}

/** Each check as true or false, for a buy at candle i. back: background() for the same side. */
export function factorsAt(p, i, back, { trend, synthetic }) {
  const x = p.c[i];
  const before = p.c[i - 1];
  const a = p.range[i];
  const low = Math.min(x.low, before.low, p.c[i - 2].low);
  const at = x.close;
  const step = roundStep(at);
  const size = Math.abs(x.close - x.open);
  const hour = new Date(x.time).getUTCHours();
  return {
    trend: trend > 0,
    day: back?.day > 0,
    week: back?.week > 0,
    area: Boolean(back?.areas.some((z) => low <= z.high + a * 0.3 && at >= z.low && low >= z.low - a * 1.2)),
    average: p.slow[i] !== null && low <= p.slow[i] + a * 0.2 && at > p.slow[i],
    round: Math.abs(low - Math.round(low / step) * step) < a * 0.35,
    engulf: x.close > before.high && before.close < before.open && x.close > x.open,
    tail: Math.min(x.open, x.close) - x.low > size && x.close > (x.high + x.low) / 2,
    pattern: bottom(p, i),
    session: !synthetic && hour >= 7 && hour < 17,
    cheap: back ? at < (back.low + back.high) / 2 : false,
  };
}
