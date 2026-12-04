// Live candles from three places:
//   Deriv: synthetic indices, forex, metals and stock indices. No key.
//   CoinGecko: crypto. No key.
//   Twelve Data: shares. Its public "demo" key covers AAPL, a free key covers the rest.
import { UserError } from '../../shared/trading/errors.js';

const DERIV = 'wss://api.derivws.com/trading/v1/options/ws/public';
const derivFrames = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1D': 86400 };
const derivGroups = [
  ['Forex major pairs', (s) => s.submarket === 'major_pairs'],
  ['Forex minor pairs', (s) => s.submarket === 'minor_pairs'],
  ['Deriv Volatility indices', (s) => s.submarket === 'random_index'],
  ['Deriv Boom and Crash', (s) => s.submarket === 'crash_index'],
  ['Deriv Jump, Step and Range Break', (s) => ['jump_index', 'step_index', 'range_index'].includes(s.submarket)],
  ['Deriv other synthetics', (s) => s.market === 'synthetic_index'],
  ['Gold and metals', (s) => s.market === 'commodities'],
  ['Stock indices', (s) => s.market === 'indices'],
  ['Crypto, all timeframes', (s) => s.market === 'cryptocurrency'],
];
const coins = {
  'BTC/USD': 'bitcoin', 'ETH/USD': 'ethereum', 'SOL/USD': 'solana', 'XRP/USD': 'ripple',
  'BNB/USD': 'binancecoin', 'DOGE/USD': 'dogecoin', 'ADA/USD': 'cardano',
};
const coinFrames = { '30m': 1, '4h': 30 }; // timeframe: days to request
const shares = ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'SPY', 'QQQ'];
const shareFrames = { '15m': '15min', '1h': '1h', '4h': '4h', '1D': '1day', '1W': '1week' };

const key = () => process.env.TWELVEDATA_API_KEY;

const cache = new Map();
export async function cached(id, ms, load) {
  const now = Date.now();
  for (const [k, v] of cache) if (v.until < now) cache.delete(k);
  const held = cache.get(id);
  if (held) return held.value;
  // The promise itself is kept, so two visitors who ask at the same moment share one answer.
  const entry = { until: now + ms, value: load() };
  cache.set(id, entry);
  entry.value.then(() => { entry.until = Date.now() + ms; }, () => { if (cache.get(id) === entry) cache.delete(id); });
  return entry.value;
}

// Twelve Data explains its errors in the body, so its calls ask to see them.
async function getJson(source, url, headers = {}, readErrors = false) {
  if (process.env.TRADING_OFFLINE) throw new UserError(`Could not reach ${source}.`, 502);
  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new UserError(`Could not reach ${source}.`, 502);
  }
  if (res.status === 429) throw new UserError(`${source} has a request limit and it was reached. Wait a minute and try again.`, 503);
  const body = await res.json().catch(() => null);
  if (!body || (!res.ok && !readErrors)) throw new UserError(`${source} returned an error (${res.status}).`, 502);
  return body;
}

// One connection to Deriv is shared by every question, because Deriv limits how many may be opened in a minute.
let line = null; // { ws, open, waiting: Map of question number to its answer, used }
let count = 0;

function connect() {
  const ws = new WebSocket(DERIV);
  const me = { ws, waiting: new Map(), used: Date.now(), idle: null };
  const lost = () => {
    if (line === me) line = null;
    clearTimeout(me.idle);
    for (const w of [...me.waiting.values()]) w.lost();
    me.waiting.clear();
    ws.close();
  };
  me.lost = lost;
  me.open = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    me.waiting.set('open', { lost: () => reject(new Error('closed')) });
  });
  me.open.then(() => me.waiting.delete('open'), () => {});
  ws.onerror = lost;
  ws.onclose = lost;
  ws.onmessage = (m) => {
    let body;
    try { body = JSON.parse(m.data); } catch { return; }
    me.used = Date.now();
    me.waiting.get(body.req_id)?.answer(body);
  };
  return me;
}

function ask(request, wait) {
  // The host can freeze a server between visitors, which leaves a connection that only looks open.
  if (line && Date.now() - line.used > 8000 && !line.waiting.size) line.lost();
  line ??= connect();
  const me = line;
  const id = ++count;
  return new Promise((resolve, reject) => {
    const finish = (fn, value) => {
      clearTimeout(timer);
      me.waiting.delete(id);
      clearTimeout(me.idle);
      if (!me.waiting.size) me.idle = setTimeout(me.lost, 4000);
      fn(value);
    };
    const timer = setTimeout(() => {
      if (line === me) line = null; // the next question starts a new one
      finish(reject, new Error('no answer'));
    }, wait);
    me.waiting.set(id, { answer: (body) => finish(resolve, body), lost: () => finish(reject, new Error('closed')) });
    me.open.then(() => me.ws.send(JSON.stringify({ ...request, req_id: id })), () => {});
  });
}

async function askDeriv(request) {
  if (process.env.TRADING_OFFLINE) throw new UserError('Could not reach Deriv.', 502); // for the tests
  const once = () => ask(request, 7000).catch(() => ask(request, 10_000)).catch(() => { throw new UserError('Could not reach Deriv.', 502); });
  let body = await once();
  // Too many questions in one minute: Deriv answers again shortly after.
  for (const pause of [2500, 6000]) {
    if (body.error?.code !== 'RateLimit') break;
    await new Promise((ok) => setTimeout(ok, pause));
    body = await once();
  }
  if (body.error) throw new UserError(`Deriv: ${body.error.message}`, 502);
  return body;
}

// The last ticks of an index, oldest first. Deriv gives 2,000 at a time, so it is asked for several pages.
export async function derivTicks(symbol, pages) {
  let times = [];
  let prices = [];
  let end = 'latest';
  for (let i = 0; i < pages; i++) {
    const { history } = await askDeriv({ ticks_history: symbol, style: 'ticks', count: 2000, end: String(end) });
    if (!history?.times?.length) break;
    times = [...history.times.map(Number), ...times];
    prices = [...history.prices.map(Number), ...prices];
    end = times[0] - 1;
  }
  if (prices.length < 500) throw new UserError('Deriv did not send enough prices. Try again in a moment.', 502);
  return { times, prices };
}

export function groupDeriv(list) {
  const left = new Set(list);
  return derivGroups.map(([name, belongs]) => {
    const items = [...left].filter(belongs);
    items.forEach((s) => left.delete(s));
    return {
      name,
      frames: Object.keys(derivFrames),
      symbols: items
        .map((s) => ({ id: `deriv:${s.underlying_symbol}`, name: s.underlying_symbol_name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
    };
  }).filter((g) => g.symbols.length);
}

export const derivList = () => cached('deriv list', 300_000, async () => (await askDeriv({ active_symbols: 'brief' })).active_symbols);

export async function markets() {
  const plain = (list) => list.map((id) => ({ id, name: id }));
  let deriv = [];
  let problem = null;
  try {
    deriv = groupDeriv(await derivList());
  } catch (err) {
    problem = err.message;
  }
  return {
    problem,
    anySymbol: Boolean(key()),
    groups: [
      ...deriv,
      { name: 'Crypto, 30m and 4h', symbols: plain(Object.keys(coins).filter((c) => !deriv.some((g) => g.symbols.some((s) => s.name === c)))), frames: Object.keys(coinFrames) },
      { name: 'Shares', symbols: plain(key() ? shares : shares.slice(0, 1)), frames: Object.keys(shareFrames) },
    ],
  };
}

export const fromDeriv = (rows) => rows.map((r) => ({
  time: r.epoch * 1000, open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close),
}));

export const fromCoinGecko = (rows) => rows.map(([time, open, high, low, close]) => ({ time, open, high, low, close }));

export function fromTwelveData(body) {
  if (body.code === 429) throw new UserError('Twelve Data has a request limit and it was reached. Wait a minute and try again.', 503);
  if (body.code === 401) throw new UserError('Twelve Data rejected the key.', 502);
  if (!Array.isArray(body.values)) throw new UserError('Twelve Data has no chart for that symbol and timeframe.', 404);
  return body.values.map((v) => ({
    time: Date.parse(`${v.datetime.replace(' ', 'T')}${v.datetime.includes(' ') ? 'Z' : 'T00:00:00Z'}`),
    open: Number(v.open), high: Number(v.high), low: Number(v.low), close: Number(v.close),
    ...(Number(v.volume) > 0 && { volume: Number(v.volume) }),
  })).reverse(); // newest first from the API
}

function pick(frames, frame) {
  if (!Object.hasOwn(frames, frame)) throw new UserError(`Choose one of these timeframes: ${Object.keys(frames).join(', ')}.`);
  return frames[frame];
}

async function load(symbol, frame) {
  if (symbol.startsWith('deriv:')) {
    const granularity = pick(derivFrames, frame);
    const info = (await derivList()).find((s) => `deriv:${s.underlying_symbol}` === symbol);
    if (!info) throw new UserError('Deriv does not list that market.', 404);
    const body = await askDeriv({ ticks_history: info.underlying_symbol, style: 'candles', granularity, count: 400, end: 'latest' });
    return {
      symbol: info.underlying_symbol_name,
      source: 'Deriv',
      digits: Math.max(0, Math.round(-Math.log10(info.pip_size))),
      synthetic: info.market === 'synthetic_index' && !info.submarket.endsWith('_basket'), // baskets follow real prices
      closed: !info.exchange_is_open,
      candles: fromDeriv(body.candles ?? []),
    };
  }
  if (Object.hasOwn(coins, symbol)) {
    const days = pick(coinFrames, frame);
    return { symbol, source: 'CoinGecko', candles: fromCoinGecko(await getJson('CoinGecko', `https://api.coingecko.com/api/v3/coins/${coins[symbol]}/ohlc?vs_currency=usd&days=${days}`)) };
  }
  const interval = pick(shareFrames, frame);
  if (!key() && symbol !== 'AAPL') throw new UserError('That share is not available here yet.', 403);
  const query = new URLSearchParams({ symbol, interval, outputsize: 400, timezone: 'UTC' });
  const body = await getJson('Twelve Data', `https://api.twelvedata.com/time_series?${query}`, { Authorization: `apikey ${key() || 'demo'}` }, true);
  return { symbol, source: 'Twelve Data', digits: 2, candles: fromTwelveData(body) };
}

export async function candles(symbol, frame) {
  symbol = String(symbol ?? '').trim();
  if (!symbol.startsWith('deriv:')) symbol = symbol.toUpperCase();
  if (!/^(deriv:)?[A-Za-z0-9_.\-/]{1,20}$/.test(symbol)) throw new UserError('Enter a symbol such as AAPL.');
  return cached(`${symbol} ${frame}`, symbol.startsWith('deriv:') ? 10_000 : 60_000, async () => {
    const data = await load(symbol, frame);
    const good = data.candles.filter((c) => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite));
    if (good.length < 20) throw new UserError('There is not enough price history for that chart.', 404);
    return { ...data, frame, candles: good };
  });
}
