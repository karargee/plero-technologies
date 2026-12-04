// The standard chart tools, each read by one fixed rule. Every tool gives one vote for each candle:
// 1 towards buyers, -1 towards sellers, 0 for neither. A vote only uses candles up to its own.
import { atr, bollinger, ema, macd, rsi, sma } from './indicators.js';

const DAY = 86_400_000;
const top = (c, i, n) => { let m = -Infinity; for (let k = Math.max(0, i - n + 1); k <= i; k++) m = Math.max(m, c[k].high); return m; };
const bottom = (c, i, n) => { let m = Infinity; for (let k = Math.max(0, i - n + 1); k <= i; k++) m = Math.min(m, c[k].low); return m; };

function adx(c, n = 14) {
  const out = Array(c.length).fill(0);
  let [range, up, down, strength] = [0, 0, 0, 0];
  for (let i = 1; i < c.length; i++) {
    const [u, d] = [c[i].high - c[i - 1].high, c[i - 1].low - c[i].low];
    const part = (old, v) => old + (v - old) / n;
    range = part(range, Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close)));
    up = part(up, u > d && u > 0 ? u : 0);
    down = part(down, d > u && d > 0 ? d : 0);
    const sum = up + down;
    strength = part(strength, sum ? (100 * Math.abs(up - down)) / sum : 0);
    if (i > n * 3 && strength > 20 && range) out[i] = Math.sign(up - down);
  }
  return out;
}

function supertrend(c, n = 10, k = 3) {
  const ranges = atr(c, n);
  let way = 1;
  let line = null;
  return c.map((x, i) => {
    if (ranges[i] === null) return 0;
    const mid = (x.high + x.low) / 2;
    const [low, high] = [mid - k * ranges[i], mid + k * ranges[i]];
    if (line === null) line = low;
    else if (way > 0) {
      if (x.close < line) [way, line] = [-1, high];
      else line = Math.max(line, low);
    } else if (x.close > line) [way, line] = [1, low];
    else line = Math.min(line, high);
    return way;
  });
}

function parabolic(c) {
  let way = 1;
  let [stop, far, speed] = [c[0].low, c[0].high, 0.02];
  return c.map((x, i) => {
    if (!i) return 0;
    stop += speed * (far - stop);
    if (way > 0 ? x.low < stop : x.high > stop) {
      way = -way;
      [stop, far, speed] = [far, way > 0 ? x.high : x.low, 0.02];
    } else if (way > 0 ? x.high > far : x.low < far) {
      far = way > 0 ? x.high : x.low;
      speed = Math.min(0.2, speed + 0.02);
    }
    return i < 20 ? 0 : way;
  });
}

// Price makes a new low but the RSI does not (or the other way round for a high).
function divergence(c, closes) {
  const r = rsi(closes);
  const R = 3;
  const turns = { low: [], high: [] };
  return c.map((x, i) => {
    const k = i - R; // a turn is only known this many candles later
    if (k >= R) {
      if (c[k].low <= Math.min(bottom(c, k - 1, R), bottom(c, i, R))) turns.low.push(k);
      if (c[k].high >= Math.max(top(c, k - 1, R), top(c, i, R))) turns.high.push(k);
    }
    const test = (list, way) => {
      const [a, b] = list.slice(-2);
      if (b === undefined || i - b > 12 || b - a > 60 || r[a] === null) return false;
      return way > 0 ? c[b].low < c[a].low && r[b] > r[a] + 2 && r[a] < 45 : c[b].high > c[a].high && r[b] < r[a] - 2 && r[a] > 55;
    };
    return Number(test(turns.low, 1)) - Number(test(turns.high, -1));
  });
}

function candlePattern(c, i) {
  if (i < 3) return 0;
  const [z, y, x] = [c[i - 2], c[i - 1], c[i]];
  const size = (k) => Math.abs(k.close - k.open);
  const full = x.high - x.low;
  if (!full) return 0;
  const tail = { 1: Math.min(x.open, x.close) - x.low, [-1]: x.high - Math.max(x.open, x.close) };
  for (const way of [1, -1]) {
    const goes = (k) => (k.close - k.open) * way > 0;
    const engulf = goes(x) && !goes(y) && size(x) > size(y) && (x.close - y.open) * way > 0;
    const pin = tail[way] > full * 0.6 && tail[-way] < full * 0.2;
    const star = goes(x) && !goes(z) && size(z) > size(y) * 2.5 && (x.close - (z.open + z.close) / 2) * way > 0;
    if (engulf || pin || star) return way;
  }
  return 0;
}

// Yesterday's middle price. On daily candles, last week's.
function pivots(c) {
  const step = c.length > 1 ? Math.min(...c.slice(-20).slice(1).map((x, i) => x.time - c.slice(-20)[i].time)) : DAY;
  const key = (t) => (step >= DAY ? Math.floor((t / DAY + 3) / 7) : Math.floor(t / DAY));
  let [now, pivot, high, low] = [null, null, 0, 0];
  return c.map((x, i) => {
    if (key(x.time) !== now) {
      if (now !== null) pivot = (high + low + c[i - 1].close) / 3;
      [now, high, low] = [key(x.time), x.high, x.low];
    } else [high, low] = [Math.max(high, x.high), Math.min(low, x.low)];
    return pivot === null ? 0 : Math.sign(x.close - pivot);
  });
}

export const toolList = [
  ['ma200', 'Trend', '200 moving average', 'Above it is a long uptrend, below it a long downtrend.'],
  ['averages', 'Trend', '20 and 50 moving averages', 'Price and both averages in order show a trend.'],
  ['macd', 'Trend', 'MACD', 'Shows if the push is growing up or down.'],
  ['adx', 'Trend', 'ADX', 'Votes only when the trend is strong.'],
  ['cloud', 'Trend', 'Ichimoku cloud', 'Above the cloud favours buyers, below it sellers.'],
  ['supertrend', 'Trend', 'Supertrend', 'A line that follows the trend and flips when it breaks.'],
  ['sar', 'Trend', 'Parabolic SAR', 'Dots that follow price and flip at a turn.'],
  ['rsi', 'Momentum', 'RSI', 'Above 55 favours buyers, below 45 sellers.'],
  ['stochastic', 'Momentum', 'Stochastic', 'Under 20 is stretched down, over 80 is stretched up.'],
  ['cci', 'Momentum', 'CCI', 'Votes when a move is unusually strong.'],
  ['divergence', 'Momentum', 'RSI divergence', 'Price makes a new high or low but momentum does not.'],
  ['bands', 'Place', 'Bollinger Bands', 'Outside a band, price is stretched and may come back.'],
  ['fib', 'Place', 'Fibonacci', 'Votes when a pullback reaches the 50% to 78.6% area.'],
  ['pivot', 'Place', 'Pivot point', 'Above the last day\'s middle price favours buyers.'],
  ['channel', 'Place', 'Donchian channel', 'Votes when price breaks its 20 candle high or low.'],
  ['candle', 'Candles', 'Candle patterns', 'Engulfing candles, pin bars, and morning or evening stars.'],
].map(([id, group, name, what]) => ({ id, group, name, what }));

/** Every tool's vote for every candle. */
export function toolVotes(c) {
  const closes = c.map((x) => x.close);
  const [e20, e50, e200] = [20, 50, 200].map((n) => ema(closes, n));
  const hist = macd(closes).hist;
  const bands = bollinger(closes);
  const strength = rsi(closes);
  const raw = c.map((x, i) => {
    const [h, l] = [top(c, i, 14), bottom(c, i, 14)];
    return h > l ? (100 * (x.close - l)) / (h - l) : 50;
  });
  const slow = sma(sma(raw, 3).map((v) => v ?? 50), 3);
  const typical = c.map((x) => (x.high + x.low + x.close) / 3);
  const mean = sma(typical, 20);
  const middle = (i, n) => (top(c, i, n) + bottom(c, i, n)) / 2;
  const each = (fn) => c.map((x, i) => fn(x, i) || 0);
  return {
    ma200: each((x, i) => e200[i] !== null && Math.sign(x.close - e200[i])),
    averages: each((x, i) => e50[i] !== null && (x.close > e20[i] && e20[i] > e50[i] ? 1 : x.close < e20[i] && e20[i] < e50[i] ? -1 : 0)),
    macd: each((_, i) => hist[i] !== null && Math.sign(hist[i])),
    adx: adx(c),
    cloud: each((x, i) => {
      if (i < 78) return 0;
      const k = i - 26; // the cloud is drawn 26 candles ahead
      const [a, b] = [(middle(k, 9) + middle(k, 26)) / 2, middle(k, 52)];
      return x.close > Math.max(a, b) ? 1 : x.close < Math.min(a, b) ? -1 : 0;
    }),
    supertrend: supertrend(c),
    sar: parabolic(c),
    rsi: each((_, i) => strength[i] !== null && (strength[i] > 55 ? 1 : strength[i] < 45 ? -1 : 0)),
    stochastic: each((_, i) => slow[i] !== null && (slow[i] < 20 ? 1 : slow[i] > 80 ? -1 : 0)),
    cci: each((_, i) => {
      if (mean[i] === null) return 0;
      let off = 0;
      for (let k = i - 19; k <= i; k++) off += Math.abs(typical[k] - mean[i]);
      const v = off ? (typical[i] - mean[i]) / (0.015 * (off / 20)) : 0;
      return v > 100 ? 1 : v < -100 ? -1 : 0;
    }),
    divergence: divergence(c, closes),
    bands: each((x, i) => bands.mid[i] !== null && (x.close < bands.lower[i] ? 1 : x.close > bands.upper[i] ? -1 : 0)),
    fib: each((x, i) => {
      if (i < 60) return 0;
      let [hi, lo] = [i - 59, i - 59];
      for (let k = i - 59; k <= i; k++) {
        if (c[k].high > c[hi].high) hi = k;
        if (c[k].low < c[lo].low) lo = k;
      }
      const size = c[hi].high - c[lo].low;
      if (!size || Math.abs(hi - lo) < 8) return 0;
      // The pullback is measured against the last big move.
      const back = hi > lo ? (c[hi].high - x.close) / size : (x.close - c[lo].low) / size;
      return back >= 0.5 && back <= 0.786 ? (hi > lo ? 1 : -1) : 0;
    }),
    pivot: pivots(c),
    channel: each((x, i) => i > 20 && (x.close > top(c, i - 1, 20) ? 1 : x.close < bottom(c, i - 1, 20) ? -1 : 0)),
    candle: each((_, i) => candlePattern(c, i)),
  };
}

/** The votes now, on finished candles only, for each timeframe that has enough of them. */
export function toolTable(byFrame) {
  const frames = ['15m', '1h', '4h', '1D'].filter((f) => byFrame[f]?.length >= 100);
  if (!frames.length) return null;
  const votes = {};
  for (const f of frames) {
    const all = toolVotes(byFrame[f].slice(0, -1));
    votes[f] = Object.fromEntries(toolList.map(({ id }) => [id, all[id].at(-1)]));
  }
  const count = (way) => frames.reduce((s, f) => s + Object.values(votes[f]).filter((v) => v === way).length, 0);
  return { frames, votes, buy: count(1), sell: count(-1), total: frames.length * toolList.length };
}
