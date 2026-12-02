// Indicator maths. Pure functions, shared by the chart, the readings panel and the tests.
// Every series is as long as its input, with null until there is enough data.

export function sma(values, n) {
  let sum = 0;
  return values.map((v, i) => {
    sum += v - (i >= n ? values[i - n] : 0);
    return i < n - 1 ? null : sum / n;
  });
}

// Seeded with a simple average. Leading nulls in the input are skipped.
export function ema(values, n) {
  const start = values.findIndex((v) => v !== null);
  let prev = null;
  return values.map((v, i) => {
    if (start < 0 || i < start + n - 1) return null;
    prev = prev === null
      ? values.slice(start, start + n).reduce((a, b) => a + b, 0) / n
      : prev + (v - prev) * (2 / (n + 1));
    return prev;
  });
}

// Wilder's smoothing, as used by RSI and ATR.
function wilder(values, n) {
  let prev = null;
  return values.map((v, i) => {
    if (i < n - 1) return null;
    prev = prev === null ? values.slice(0, n).reduce((a, b) => a + b, 0) / n : (prev * (n - 1) + v) / n;
    return prev;
  });
}

export function rsi(closes, n = 14) {
  const moves = closes.slice(1).map((c, i) => c - closes[i]);
  const up = wilder(moves.map((m) => Math.max(m, 0)), n);
  const down = wilder(moves.map((m) => Math.max(-m, 0)), n);
  return [null, ...up.map((u, i) => {
    if (u === null) return null;
    if (u + down[i] === 0) return 50;
    return (100 * u) / (u + down[i]);
  })];
}

export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const a = ema(closes, fast);
  const b = ema(closes, slow);
  const line = a.map((v, i) => (v === null || b[i] === null ? null : v - b[i]));
  const sig = ema(line, signal);
  return { line, signal: sig, hist: line.map((v, i) => (v === null || sig[i] === null ? null : v - sig[i])) };
}

export function bollinger(closes, n = 20, k = 2) {
  const mid = sma(closes, n);
  const dev = mid.map((m, i) => (m === null ? null
    : Math.sqrt(closes.slice(i - n + 1, i + 1).reduce((s, c) => s + (c - m) ** 2, 0) / n)));
  return { mid, upper: mid.map((m, i) => (m === null ? null : m + k * dev[i])), lower: mid.map((m, i) => (m === null ? null : m - k * dev[i])) };
}

export function atr(candles, n = 14) {
  return wilder(candles.map((c, i) => (i === 0 ? c.high - c.low
    : Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close)))), n);
}

// Swing highs and lows that stand out from `reach` candles on each side, with nearby
// ones merged. `touches` counts how many swings sit at about the same price.
export function swingLevels(candles, reach = 4) {
  const range = atr(candles).at(-1);
  if (!range) return [];
  const swings = [];
  for (let i = reach; i < candles.length - reach; i++) {
    const around = candles.slice(i - reach, i + reach + 1);
    if (candles[i].high === Math.max(...around.map((c) => c.high))) swings.push(candles[i].high);
    if (candles[i].low === Math.min(...around.map((c) => c.low))) swings.push(candles[i].low);
  }
  const groups = [];
  for (const p of swings.sort((a, b) => a - b)) {
    const g = groups.at(-1);
    if (g && p - g[0] <= range * 0.75) g.push(p);
    else groups.push([p]);
  }
  return groups.map((g) => ({ price: g.reduce((a, b) => a + b, 0) / g.length, touches: g.length }));
}

// Plain readings for the side panel. These describe the past; none is a signal to trade.
export function readings(candles) {
  const closes = candles.map((c) => c.close);
  const last = closes.at(-1);
  const fast = ema(closes, 20).at(-1);
  const slow = ema(closes, 50).at(-1);
  const strength = rsi(closes).at(-1);
  const hist = macd(closes).hist.filter((v) => v !== null);
  const ranges = atr(candles).filter((v) => v !== null);
  const range = ranges.at(-1) ?? null;
  const usual = [...ranges].sort((a, b) => a - b)[Math.floor(ranges.length / 2)] ?? null;
  const levels = swingLevels(candles);
  const seen = candles.slice(-100);
  const low = Math.min(...seen.map((c) => c.low));
  const high = Math.max(...seen.map((c) => c.high));

  let trend = 'mixed';
  if (fast === null || slow === null) trend = 'unknown';
  else if (last > fast && fast > slow) trend = 'up';
  else if (last < fast && fast < slow) trend = 'down';

  return {
    last, trend, fast, slow,
    rsi: strength,
    momentum: hist.length < 2 ? null : { above: hist.at(-1) > 0, growing: Math.abs(hist.at(-1)) > Math.abs(hist.at(-2)) },
    atr: range,
    volatility: range && usual ? range / usual : null,
    support: levels.filter((l) => l.price < last).at(-1) ?? null,
    resistance: levels.find((l) => l.price > last) ?? null,
    low, high,
    position: high > low ? (last - low) / (high - low) : 0.5,
  };
}
