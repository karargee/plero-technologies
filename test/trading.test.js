// Tests for the trading tools. Run "npm run build" first, then "npm test".
// They start the built site against local stand-ins for Claude and Supabase, so they need no keys
// and cost nothing.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { strategies, strategyIds, marketNames, marketsFor } from '../shared/trading/strategies.js';
import { buildPlan, finishAnalysis, orderFor, stateOf, watchPlan } from '../shared/trading/plan.js';
import { newTrade, closeTrade, follow, insights, summary, toCsv, fromCsv, merge } from '../shared/trading/journal.js';
import { fromDeriv, fromTwelveData, groupDeriv } from '../server/trading/market.js';
import { candleTable } from '../server/trading/claude.js';
import pastYears from '../shared/trading/history.js';
import { breakEven, pastOf, winRate } from '../shared/trading/winrate.js';
import { grader } from '../shared/trading/grade.js';
import { trendOf, findSetup, afoRead } from '../shared/trading/afo.js';
import { background, factorsAt, group } from '../shared/trading/factors.js';
import { fundamentalView, reportMarkets } from '../shared/trading/view.js';
import { brief, newsFor, readBis, readCalendar, readFeed, readPositions, readYields } from '../server/trading/fundamentals.js';
import { findMarket, frameFor } from '../server/trading/place.js';
import { randomTest, sessions, spikeChance, spikeStats, strengthOf, testBot, usualMove } from '../shared/trading/numbers.js';
import * as gemini from '../server/trading/gemini.js';
import { bestTimeframe, findSwings, lastBreak, readAction, structureOf } from '../shared/trading/action.js';
import { checkPosition, entriesAt, findTrades, flip, modelNames, prepare } from '../shared/trading/models.js';
import { atr, bollinger, ema, macd, readings, rsi, swingLevels } from '../shared/trading/indicators.js';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const answer = {
  is_chart: true, instrument: 'BTCUSD', plain_words: 'p', together: 't', fundamentals: 'f', scenarios: [], lessons: [],
  readings: [{ image: 1, timeframe: '1h', trend: 'down', says: 's' }], last_price: '100', bias: 'bearish', position: { shown: false, direction: 'long', entry: 0, stop: 0, target: 0 }, confidence: 'low',
  headline: 'h', structure: 's', observations: [], levels: [], cannot_see: [],
  setups: [{ strategy_id: 'flag', fit: 'partial', image: 1, order: 'stop', mistake: 'm', rules_say: 'rs', direction: 'short', why: 'w', trigger: 't', entry: 100, stop: 110, targets: [70, 90, 105], invalidation: 'i' }],
};

let claude, supabase, site, base, reply;
let allow = 'ok'; // what the daily limit answers
const seen = [];
const counted = [];
const shot = (timeframe = '') => ({ data: png, width: 200, height: 100, timeframe });
const msg = (content, stop_reason = 'end_turn') => ({ status: 200, body: { id: 'm', type: 'message', role: 'assistant', model: 'x', content, stop_reason, usage: { input_tokens: 1, output_tokens: 1 } } });
const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
const send = (url, body, headers) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const read = async (req) => { let raw = ''; for await (const c of req) raw += c; return raw ? JSON.parse(raw) : null; };

before(async () => {
  claude = http.createServer(async (req, res) => {
    seen.push({ headers: req.headers, body: await read(req) });
    const r = typeof reply === 'function' ? reply() : reply;
    res.writeHead(r.status, { 'content-type': 'application/json', 'x-should-retry': 'false' }).end(JSON.stringify(r.body));
  });
  supabase = http.createServer(async (req, res) => {
    const body = await read(req);
    if (!req.url.endsWith('/rpc/use_ai')) return res.writeHead(404).end('{}');
    counted.push({ body, key: req.headers.apikey });
    if (allow === 'broken') return res.writeHead(404).end('{"message":"no such function"}');
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body.p_site_max <= 0 ? 'site' : allow));
  });
  const spare = http.createServer();
  const port = await listen(spare);
  await new Promise((ok) => spare.close(ok));
  base = `http://127.0.0.1:${port}`;
  site = spawn(process.execPath, ['.output/server/index.mjs'], {
    stdio: ['ignore', 'ignore', 'ignore'],
    env: {
      ...process.env, PORT: String(port), HOST: '127.0.0.1', TWELVEDATA_API_KEY: '', GEMINI_API_KEY: '', TRADING_OFFLINE: '1', GEMINI_PAUSE_MS: '50',
      ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: `http://127.0.0.1:${await listen(claude)}`,
      NUXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${await listen(supabase)}`, NUXT_SUPABASE_SERVICE_KEY: 'sb_secret_test',
    },
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${base}/robots.txt`).then((r) => r.ok, () => false)) return;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  throw new Error('The built site did not start. Run "npm run build" first.');
});
after(() => {
  site.kill();
  for (const s of [claude, supabase]) { s.close(); s.closeAllConnections(); }
});

test('every library diagram has its stop and target on the correct sides', () => {
  assert.equal(new Set(strategyIds).size, strategies.length);
  for (const { id, diagram: d } of strategies) {
    assert.ok(buildPlan(d.side, d.e, d.s, [d.t]), id);
    assert.ok(marketsFor(id).length && marketsFor(id).every((m) => marketNames[m]), id);
  }
});

test('risk and reward are computed, and impossible plans are rejected', () => {
  assert.deepEqual(buildPlan('long', 100, 95, [120, 110, 90]).targets, [{ price: 110, r: 2 }, { price: 120, r: 4 }]);
  assert.equal(buildPlan('long', 100, 105, [110]), null);
  assert.equal(buildPlan('short', 100, 95, [90]), null);
  assert.equal(buildPlan('long', 0, 0, []), null);
});

test('trades are added and finished once', () => {
  assert.throws(() => newTrade({ market: ' ', side: 'long' }), /what you traded/);
  assert.throws(() => newTrade({ market: 'X', side: 'long', outcome: 'won', amount: '' }), /how much you won/);
  assert.throws(() => newTrade({ market: 'X', side: 'long', entry: 100, stop: 105, target: 120 }), /stop loss goes below/);
  const t = newTrade({ market: 'Gold', side: 'short', outcome: 'open', entry: 100 });
  assert.deepEqual([t.money, t.closed, t.entry, t.stop], [null, null, 100, null]);
  const done = closeTrade(t, 'lost', '12.5');
  assert.equal(done.money, -12.5);
  assert.throws(() => closeTrade(done, 'won', 5), /already finished/);
  const s = summary([done, newTrade({ market: 'A', side: 'long', outcome: 'won', amount: 20 }), newTrade({ market: 'B', side: 'long', outcome: 'won', amount: 5, currency: '₦' }), t]);
  assert.deepEqual([s.closed.length, s.won, s.totals], [3, 2, [['$', 7.5], ['₦', 5]]]);
});

test('a saved copy loads back exactly, and loading twice adds nothing', () => {
  const all = [
    newTrade({ market: 'Gold', side: 'long', outcome: 'lost', amount: 3, currency: '₦', note: '=SUM(A1), "quoted"\nnext line', entry: 1.5, stop: 1, target: 3, units: 2, symbol: 'deriv:frxXAUUSD', method: 'Trendline bounce', frame: '1h', grade: 'A' }),
    newTrade({ market: '+EUR', side: 'short', outcome: 'open', note: "'-x" }),
  ];
  const csv = toCsv(all);
  assert.doesNotMatch(csv, /(^|,|")[=+@]/m);
  assert.deepEqual(fromCsv(csv), all);
  assert.equal(merge(all, fromCsv(csv)).length, 2);
  assert.equal(merge([], fromCsv(csv)).length, 2);
  // A copy where the open trade has since been finished brings the result with it.
  assert.equal(merge(all, [closeTrade(all[1], 'won', 9)]).find((t) => t.id === all[1].id).money, 9);
  assert.throws(() => fromCsv('a,b\n1,2'), /not a journal file/);
  assert.equal(fromCsv('Market,Buy or Sell\r\nGold,Sell\r\n')[0].side, 'short');
});

test('every trading page opens, and unknown ones do not', async () => {
  for (const p of ['', '/strategies', '/fundamentals', '/research', '/journal', '/chart']) {
    const res = await fetch(`${base}/trading${p}`);
    assert.equal(res.status, 200, p);
    assert.match(await res.text(), /Check my trade/);
  }
  assert.equal((await fetch(`${base}/trading/nope`)).status, 404);
});

test('a chart goes through to the API and back, and is counted', async () => {
  reply = msg([{ type: 'text', text: JSON.stringify(answer) }]);
  const n = counted.length;
  const res = await send('/api/trading/analyse', { images: [shot('1h'), shot('<x>')], note: 'swing' });
  const out = await res.json();
  assert.equal(res.status, 200, JSON.stringify(out));
  assert.deepEqual(out.setups[0].plan.targets, [{ price: 90, r: 1 }, { price: 70, r: 3 }]);
  assert.equal(counted.length, n + 1);
  assert.equal(counted.at(-1).key, 'sb_secret_test');
  assert.match(counted.at(-1).body.p_visitor, /^[0-9a-f]{32}$/);
  assert.equal(counted.at(-1).body.p_visitor_max, 6);
  assert.equal(counted.at(-1).body.p_site_max, 40);
  const { body, headers } = seen.at(-1);
  const parts = body.messages[0].content;
  assert.deepEqual(parts.map((p) => p.type), ['text', 'image', 'text', 'image', 'text']);
  assert.match(parts[0].text, /Screenshot 1, 200 by 100 pixels.*1h timeframe/);
  assert.doesNotMatch(parts[2].text, /<x>/);
  assert.match(parts[4].text, /swing/);
  assert.equal(out.live, null); // no prices in the tests, and the answer still comes
  assert.match(out.why, /did not load/);
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.match(headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
});

test('nothing is sent to Claude past the limit, or when counting fails', async () => {
  const n = seen.length;
  for (const [state, status, text] of [['visitor', 429, /your 6 requests/], ['site', 429, /limit for today/], ['broken', 503, /not switched on/]]) {
    allow = state;
    for (const [url, body] of [['analyse', { images: [shot()] }], ['ask', { images: [shot()], question: 'Q' }], ['research', { question: 'Turtles' }]]) {
      const res = await send(`/api/trading/${url}`, body);
      assert.equal(res.status, status);
      assert.match((await res.json()).error, text);
    }
  }
  allow = 'ok';
  assert.equal(seen.length, n);
});

test('bad input is neither counted nor sent', async () => {
  const n = [seen.length, counted.length];
  assert.equal((await send('/api/trading/analyse', {})).status, 400);
  assert.equal((await send('/api/trading/analyse', { images: [{ ...shot(), data: Buffer.from('<svg>').toString('base64') }] })).status, 415);
  assert.equal((await send('/api/trading/analyse', { images: Array(5).fill(shot()) })).status, 400);
  assert.equal((await send('/api/trading/ask', { images: [shot()], question: ' ' })).status, 400);
  assert.equal((await send('/api/trading/research', { question: 'x' })).status, 400);
  assert.deepEqual([seen.length, counted.length], n);
});

test('the status says when the AI is ready and never shows a key', async () => {
  const text = await fetch(`${base}/api/trading/status`).then((r) => r.text());
  assert.deepEqual(JSON.parse(text), { ready: true, ai: 'claude', here: true, perDay: 6, missing: [] });
});

test('follow-up questions carry the conversation', async () => {
  reply = msg([{ type: 'text', text: 'Because of the swing low.' }]);
  const res = await send('/api/trading/ask', { images: [shot('4h')], analysis: { headline: 'H' }, history: [{ question: 'Q1', answer: 'A1' }], question: 'Q2' });
  assert.deepEqual(await res.json(), { text: 'Because of the swing low.' });
  const { messages } = seen.at(-1).body;
  assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.equal(messages[0].content.at(-1).text, 'Q1');
  assert.equal(messages[2].content, 'Q2');
});

test('API failures become readable messages', async () => {
  reply = { status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'no' } } };
  const images = [shot()];
  const res = await send('/api/trading/analyse', { images });
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /not set up correctly/);
  reply = msg([], 'refusal');
  assert.equal((await send('/api/trading/analyse', { images })).status, 422);
  reply = msg([{ type: 'text', text: '{"is_chart":' }], 'max_tokens');
  const cut = await send('/api/trading/analyse', { images });
  assert.equal(cut.status, 502);
  assert.match((await cut.json()).error, /incomplete/);
});

test('research resumes after a pause and cites its sources', async () => {
  const replies = [
    msg([{ type: 'text', text: 'Let me look.' }, { type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }], 'pause_turn'),
    msg([
      { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://a.test', title: 'A', encrypted_content: '' }] },
      { type: 'text', text: '## Rules\n' },
      { type: 'text', text: 'They used 2N stops.', citations: [{ type: 'web_search_result_location', url: 'https://a.test', title: 'A', cited_text: '', encrypted_index: '' }] },
    ]),
  ];
  reply = () => replies.shift();
  const out = await (await send('/api/trading/research', { question: 'Turtle Traders' })).json();
  assert.equal(out.text, '## Rules\nThey used 2N stops.[[1]]');
  assert.deepEqual(out.sources, [{ url: 'https://a.test', title: 'A' }]);
  assert.equal(seen.at(-1).body.messages.length, 2);
});

test('bad market requests are refused without calling a provider', async () => {
  const get = (q) => fetch(`${base}/api/trading/candles?${q}`).then((r) => r.status);
  assert.equal(await get('symbol=%3Cx%3E&frame=4h'), 400);
  assert.equal(await get('symbol=BTC/USD&frame=1W'), 400);
  assert.equal(await get('symbol=MSFT&frame=1D'), 403);
  assert.equal(await get('symbol=deriv:R_75&frame=9h'), 400);
});

test('market data is put in time order and errors are explained', () => {
  const out = fromTwelveData({ values: [
    { datetime: '2026-12-01 08:00:00', open: '2', high: '3', low: '1', close: '2.5' },
    { datetime: '2026-12-01 04:00:00', open: '1', high: '2', low: '1', close: '2', volume: '9' },
  ] });
  assert.deepEqual(out.map((c) => c.close), [2, 2.5]);
  assert.equal(out[0].time, Date.UTC(2026, 11, 1, 4));
  assert.throws(() => fromTwelveData({ code: 400 }), /no chart/);
});

test('Deriv markets are grouped once each and candles are converted', () => {
  const s = (underlying_symbol, market, submarket) => ({ underlying_symbol, underlying_symbol_name: underlying_symbol, market, submarket });
  const groups = groupDeriv([s('R_75', 'synthetic_index', 'random_index'), s('frxEURUSD', 'forex', 'major_pairs'), s('R_9', 'synthetic_index', 'random_index'), s('NEW', 'synthetic_index', 'new_kind')]);
  assert.deepEqual(groups.map((g) => [g.name, g.symbols.map((x) => x.id)]), [
    ['Forex major pairs', ['deriv:frxEURUSD']],
    ['Deriv Volatility indices', ['deriv:R_9', 'deriv:R_75']],
    ['Deriv other synthetics', ['deriv:NEW']],
  ]);
  assert.deepEqual(fromDeriv([{ epoch: 60, open: '1', high: 2, low: 1, close: 1.5 }]), [{ time: 60000, open: 1, high: 2, low: 1, close: 1.5 }]);
});

test('indicators match hand-worked values', () => {
  const up = Array.from({ length: 60 }, (_, i) => i + 1);
  assert.deepEqual(ema([1, 2, 3, 5], 3), [null, null, 2, 3.5]);
  assert.equal(rsi(up).at(-1), 100);
  assert.equal(rsi(Array(20).fill(5)).at(-1), 50);
  assert.deepEqual(rsi([1, 2, 1, 2], 2), [null, null, 50, 75]);
  const b = bollinger([1, 3], 2);
  assert.deepEqual([b.lower[1], b.mid[1], b.upper[1]], [0, 2, 4]);
  assert.ok(Math.abs(macd(up).line.at(-1) - 7) < 1e-9);
  assert.equal(atr([{ high: 2, low: 1, close: 1 }, { high: 5, low: 4, close: 5 }], 2)[1], 2.5);
});

test('readings find the trend and the nearest levels', () => {
  const wave = Array.from({ length: 160 }, (_, i) => {
    const mid = 100 + 10 * Math.sin(i / 8);
    return { open: mid, close: mid, high: mid + 0.5, low: mid - 0.5 };
  });
  const r = readings(wave);
  assert.ok(Math.abs(r.support.price - 89.5) < 0.5 && Math.abs(r.resistance.price - 110.5) < 0.5);
  assert.ok(swingLevels(wave).length < 5);
});

test('the candle table gives exact prices', () => {
  const t = candleTable({ symbol: 'EUR/USD', frame: '1h', digits: 5, candles: [{ time: 0, open: 1.1, high: 1.2, low: 1, close: 1.15 }] });
  assert.match(t, /1970-01-01T00:00,1.10000,1.20000,1.00000,1.15000$/);
});

test('Gemini: a busy or muddled model is skipped', async () => {
  const asked = [];
  const done = (text) => [200, { status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text }] }] }];
  let replies;
  const google = http.createServer(async (req, res) => {
    asked.push({ key: req.headers['x-goog-api-key'], body: await read(req) });
    const [status, body] = replies.shift();
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  process.env.GEMINI_BASE_URL = `http://127.0.0.1:${await listen(google)}`;
  process.env.GEMINI_API_KEY = 'g';
  const images = [{ data: png, mediaType: 'image/png', width: 200, height: 100, timeframe: '1h' }];
  const good = { ...answer, headline: 'a \u2014 b' };
  try {
    replies = [[503, { error: { code: 'service_unavailable' } }], done('{"is_chart":'), done(JSON.stringify(good))];
    const out = await gemini.analyseChart({ images, note: 'n' });
    assert.equal(new Set(asked.map((a) => a.body.model)).size, 3);
    assert.equal(asked[0].key, 'g');
    assert.equal(asked[0].body.store, false);
    assert.equal(out.headline, 'a, b');
    assert.deepEqual(out.setups[0].plan.targets, [{ price: 90, r: 1 }, { price: 70, r: 3 }]);
    replies = [done(JSON.stringify({ is_chart: true, instrument: 'EURUSD', last_price: '1.08', bias: 'bearish', timeframe: 'H1', position: { shown: false, direction: 'long', entry: 0, stop: 0, target: 0 } }))];
    assert.equal((await gemini.glance({ images })).instrument, 'EURUSD');
    assert.match(asked.at(-1).body.model, /lite/);
    replies = [[429, {}], [503, {}], [429, {}], [429, {}], done('Second time lucky')];
    assert.equal((await gemini.research('Turtles')).text, 'Second time lucky');
    replies = Array(4).fill([429, {}]);
    await assert.rejects(gemini.research('Turtles'), /very busy/);
    replies = [[400, { error: { message: 'API key not valid.' } }]];
    await assert.rejects(gemini.research('Turtles'), /not set up correctly/);
    replies = [done('Answer')];
    assert.equal(await gemini.askAbout({ images, analysis: '{}', history: [{ question: 'Q1', answer: 'A1' }], question: 'Q2' }), 'Answer');
    assert.match(JSON.stringify(asked.at(-1).body.input), /Q1.*A1.*Q2/);
  } finally {
    google.close();
    google.closeAllConnections();
  }
  assert.ok(gemini.closedIn('GB') && gemini.closedIn('de') && !gemini.closedIn('NG') && !gemini.closedIn(undefined));
});

test('ideas that pay too little are dropped, and the checks are worked out from the analysis', () => {
  const [setup] = answer.setups;
  const poor = { ...setup, targets: [90] }; // wins 10 for a risk of 10
  const out = finishAnalysis({ ...answer, confidence: 'high', setups: [poor, setup] }, 1);
  assert.equal(out.setups.length, 1);
  // With the trend, not a strong fit, 3 to 1, only one timeframe, clear chart.
  assert.deepEqual(out.setups[0].pro.map((c) => c.ok), [true, false, true, false, true]);
});

test('the kind of order and its state follow from the price now', () => {
  assert.equal(orderFor('long', 95, 100, 2), 'limit');
  assert.equal(orderFor('long', 105, 100, 2), 'stop');
  assert.equal(orderFor('short', 105, 100, 2), 'limit');
  assert.equal(orderFor('short', 95, 100, 2), 'stop');
  assert.equal(orderFor('short', 100.2, 100, 2), 'market');
  const plan = buildPlan('long', 95, 90, [105, 110]);
  assert.deepEqual([89, 97, 106].map((p) => stateOf('long', plan, p)), ['stopped', 'waiting', 'reached']);
});

test('a market printed on a chart is matched exactly or not at all', () => {
  const groups = [{ frames: ['1m', '5m', '15m', '30m', '1h', '4h', '1D'], symbols: [{ id: 'deriv:frxEURUSD', name: 'EUR/USD' }, { id: 'deriv:frxXAUUSD', name: 'Gold/USD' }, { id: 'deriv:R_75', name: 'Volatility 75 Index' }, { id: 'deriv:1HZ75V', name: 'Volatility 75 (1s) Index' }] }];
  const name = (n) => findMarket(groups, n)?.name;
  assert.deepEqual(['EURUSD, H1', 'XAUUSD', 'GOLD', 'Volatility 75', 'Volatility 75 (1s) Index', 'Not shown', 'EURUSDm', 'XAUUSD.r', 'EURUSD H1', 'EURCHF', 'EURUSDLONGER'].map(name),
    ['EUR/USD', 'Gold/USD', 'Gold/USD', 'Volatility 75 Index', 'Volatility 75 (1s) Index', undefined, 'EUR/USD', 'Gold/USD', 'EUR/USD', undefined, undefined]);
  assert.deepEqual(['H1', 'M15', '15m', '1 hour', 'Daily', '2h', 'Not shown'].map((f) => frameFor(f, groups[0].frames)), ['1h', '15m', '15m', '1h', '1D', '1h', '1h']);
});

test('fundamentals are read correctly and gaps are left as gaps', () => {
  const bis = readBis('FREQ,REF_AREA,TITLE,TIME_PERIOD,OBS_VALUE\nM,US,"a, b",2026-09,3.7\nM,US,x,2026-10,NaN\nM,XM,x,2026-10,4.0\nM,XM,x,2026-09,3.9\nM,ZZ,x,2026-10,9\n');
  assert.deepEqual(bis, { USD: { value: 3.7, date: '2026-09' }, EUR: { value: 4, date: '2026-10' } });
  const now = Date.UTC(2026, 11, 4, 12);
  const news = readCalendar([{ title: 'Jobs', country: 'USD', date: '2026-12-04T08:30:00-05:00', impact: 'High' }, { title: 'bad', country: 'USD', date: 'x' }]);
  assert.equal(news[0].time, Date.UTC(2026, 11, 4, 13, 30));
  assert.equal(newsFor(news, ['EUR', 'USD'], 4, now).length, 1);
  assert.equal(newsFor(news, ['EUR', 'USD'], 1, now).length, 0);
  assert.equal(newsFor(news, ['JPY', 'CHF'], 4, now).length, 0);
  assert.match(brief({ news, rates: bis }, now), /USD 3.7.*2026-12-04T13:30 USD Jobs/s);
  assert.equal(brief({}, now), '');
  const strong = strengthOf({ USD: 0, EUR: 1, JPY: -4 });
  assert.deepEqual(strong.map((x) => [x.currency, x.value]), [['EUR', 2], ['USD', 1], ['JPY', -3]]);
});

test('spikes, usual moves and sessions are worked out correctly', () => {
  const prices = [100, 99.99, 99.98, 101, 100.99, 100.98, 100.97, 102];
  const s = spikeStats({ prices, times: prices.map((_, i) => i) }, 1);
  assert.deepEqual([s.spikes.map((x) => x.tick), s.since, s.longest, s.secondsPerTick], [[3, 7], 0, 4, 1]);
  assert.equal(spikeStats({ prices: prices.map((p) => 200 - p), times: prices }, -1).spikes.length, 2);
  assert.ok(Math.abs(spikeChance(1000, 1000) - 0.6323) < 0.0001);
  assert.equal(spikeChance(1000, 0), 0);
  assert.ok(Math.abs(usualMove(1000, 100, 525600) - 1000) < 1e-9); // a year at 100% volatility
  const at = (iso) => Object.fromEntries(sessions(Date.parse(iso)).map((x) => [x.name, x]));
  const winter = at('2026-12-02T14:00:00Z');
  assert.deepEqual([winter.London.open, winter['New York'].open, winter.Tokyo.open], [true, true, false]);
  assert.equal(new Date(winter.London.next).toISOString(), '2026-12-02T17:00:00.000Z');
  assert.equal(new Date(at('2026-07-01T14:00:00Z').London.next).toISOString(), '2026-07-01T16:00:00.000Z'); // summer time
  assert.ok(sessions(Date.parse('2026-12-05T14:00:00Z')).every((x) => !x.open)); // Saturday
});

test('with no good trade, the picture shows what would start one', () => {
  const w = watchPlan({ last: 100, range: 2, levels: [90, 96, 100.2, 104, 130], digits: 2 });
  assert.deepEqual(w, { buy: { entry: 104.4, stop: 101.4, target: 110.4 }, sell: { entry: 95.6, stop: 98.6, target: 89.6 } });
  for (const [plan, side] of [[w.buy, 'long'], [w.sell, 'short']]) assert.ok(Math.abs(buildPlan(side, plan.entry, plan.stop, [plan.target]).targets[0].r - 2) < 1e-9);
  const none = watchPlan({ last: 100, range: 2, levels: [], digits: 1 });
  assert.ok(none.buy.entry > 100 && none.sell.entry < 100);
  assert.equal(watchPlan({ last: 0, range: 2, levels: [] }), null);
});

test('an answer with no trade still comes with prices for a picture', async () => {
  const quiet = { ...answer, setups: [], last_price: '100', levels: [{ price: 110, kind: 'resistance', note: '' }, { price: 90, kind: 'support', note: '' }] };
  reply = msg([{ type: 'text', text: JSON.stringify(quiet) }]);
  const out = await (await send('/api/trading/analyse', { images: [shot('1h')] })).json();
  assert.ok(out.watch.buy.entry > 110 && out.watch.sell.entry < 90);
  assert.equal(out.watch.last, 100);
});

// A path through the given prices, with a few candles between each.
const walk = (points, between = 5) => {
  const out = [];
  for (let k = 1; k < points.length; k++) {
    for (let j = 0; j < between; j++) {
      const at = (n) => points[k - 1] + ((points[k] - points[k - 1]) * n) / between;
      const [open, close] = [at(j), at(j + 1)];
      out.push({ open, close, high: Math.max(open, close) + 0.1, low: Math.min(open, close) - 0.1 });
    }
  }
  return out;
};
const rising = [100, 106, 103, 110, 107, 115, 111, 119, 115, 124, 120, 129, 125, 134, 130];
const falling = rising.map((v) => 240 - v);

test('structure, breaks and the two plans are read from candles', () => {
  const up = walk(rising);
  assert.equal(structureOf(findSwings(up)), 1);
  assert.equal(structureOf(findSwings(walk(falling))), -1);
  assert.deepEqual([lastBreak(up).way, lastBreak(up).label], [1, 'BOS']);
  // Rising, then a fall through the last low: the character changes.
  const turned = walk([...rising, 137, 118]);
  assert.deepEqual([lastBreak(turned).way], [-1]);
  for (const [path, way] of [[rising, 'buy'], [falling, 'sell']]) {
    const a = readAction({ candles: walk(path), digits: 2 });
    assert.equal(a.better, way);
    for (const s of ['buy', 'sell']) {
      const p = a[s];
      const built = buildPlan(p.direction, p.entry, p.stop, p.targets.map((t) => t.price));
      assert.equal(built.targets.length, 2, s); // the stop and both targets are on the right sides
      assert.ok(p.targets[0].r >= 1 && p.targets[1].r >= 2);
      assert.ok(p.order === 'market' || (a.last - p.entry) * (s === 'buy' ? 1 : -1) > 0);
    }
  }
  assert.equal(readAction({ candles: up.slice(0, 40) }), null);
});

test('the rules are the same for both sides: an upside-down chart gives the mirror answer', () => {
  const flip = (c) => c.map((x) => ({ open: 300 - x.open, close: 300 - x.close, high: 300 - x.low, low: 300 - x.high }));
  for (const path of [rising, falling, [100, 108, 102, 107, 101, 109, 103, 106, 100, 108, 102, 107, 103, 105]]) {
    const c = walk(path);
    const [a, b] = [readAction({ candles: c, digits: 4 }), readAction({ candles: flip(c), digits: 4 })];
    assert.deepEqual([a.points.buy, a.points.sell], [b.points.sell, b.points.buy]);
    assert.ok(Math.abs(a.buy.entry - (300 - b.sell.entry)) < 0.001 && Math.abs(a.buy.stop - (300 - b.sell.stop)) < 0.001);
  }
});

test('an entry needs the zone to be reached and a finished candle to turn from it', () => {
  // Rise, strong push from a falling candle (demand), drift back to it.
  const base = walk([100, 104, 101, 107, 103, 110, 106, 113, 109, 116, 112, 112]);
  const candle = (open, close, low = Math.min(open, close) - 0.1, high = Math.max(open, close) + 0.1) => ({ open, close, low, high });
  const push = [candle(112, 111), candle(111, 114), candle(114, 117), candle(117, 119), candle(119, 118.5), candle(118.5, 118.8)];
  const far = readAction({ candles: [...base, ...push], digits: 2 });
  assert.equal(far.zones.demand.kind, 'Demand');
  assert.deepEqual(far.buy.when, { touched: false, turned: false });
  const back = [candle(118.8, 117), candle(117, 116), candle(116, 113.5), candle(113.5, 112.2, 111.8)];
  assert.deepEqual(readAction({ candles: [...base, ...push, ...back, candle(112.2, 112.3)], digits: 2 }).buy.when, { touched: true, turned: false });
  const turn = candle(112.2, 113.9, 111.6);
  const ready = readAction({ candles: [...base, ...push, ...back, turn, candle(113.9, 114)], digits: 2 });
  assert.deepEqual(ready.buy.when, { touched: true, turned: true });
  assert.equal(ready.buy.order, 'market');
  // The same turning candle does not count while it is still forming.
  assert.equal(readAction({ candles: [...base, ...push, ...back, turn], digits: 2 }).buy.when.turned, false);
});

test('the best timeframe must agree with the larger ones', () => {
  const up = walk(rising), down = walk(falling);
  const all = bestTimeframe({ '15m': up, '1h': up, '4h': up, '1D': up });
  assert.ok(['15m', '1h', '4h'].includes(all.best) && all.direction && all.trigger);
  assert.equal(bestTimeframe({ '15m': down, '4h': up, '1D': up }).best, '4h');
  assert.equal(bestTimeframe({ '15m': up, '1h': up, '4h': down, '1D': up }).best, null);
  assert.equal(bestTimeframe({}).best, null);
});

// A repeatable random market, so every rule meets many different shapes.
const market = (seed, n) => {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let price = 1000;
  let drift = 0;
  return Array.from({ length: n }, (_, i) => {
    if (i % 40 === 0) drift = (rnd() - 0.5) * 1.6;
    const open = price;
    let high = open;
    let low = open;
    for (let k = 0; k < 8; k++) { price += drift / 8 + (rnd() - 0.5) * 2; high = Math.max(high, price); low = Math.min(low, price); }
    return { time: i, open, high, low, close: price };
  });
};

test('every entry method finds trades, and none of them can see the future', () => {
  const seen = new Set();
  for (const seed of [7, 99, 1234]) {
    const c = market(seed, 900);
    const whole = prepare(c);
    for (let i = 100; i < 900; i++) {
      const hits = entriesAt(whole, i);
      if (!hits.length) continue;
      hits.forEach((h) => { seen.add(h.model); assert.ok(h.stop < h.entry); });
      // The same candles, with everything after them cut off, must give the same answer.
      if (i % 5 === 0) assert.deepEqual(entriesAt(prepare(c.slice(0, i + 1)), i).map((h) => [h.model, h.stop]), hits.map((h) => [h.model, h.stop]));
    }
  }
  // The session methods need real hours, so they have a test of their own below.
  assert.deepEqual([...seen].sort(), Object.keys(modelNames).filter((m) => m !== 'pdl' && m !== 'asian').sort());
});

test('the session sweeps fire on real hours, and only then', async () => {
  const { smcRules } = await import('../shared/trading/smc.js');
  const H = 3_600_000;
  const day0 = Date.UTC(2026, 10, 2);
  // Yesterday's low is about 99.6 and Asia's is 99.7. At 08:00 London dips to 99.5, under both, and closes back up.
  const c = [];
  for (let i = 0; i < 48; i++) {
    const t = day0 + i * H;
    const today = i >= 24;
    const base = today ? 100 : 100.2 + 0.3 * Math.sin(i / 3);
    c.push({ time: t, open: base, high: base + 0.3, low: base - 0.3, close: base + 0.05 });
  }
  const at = 24 + 9; // 09:00 UTC today
  c[at - 1] = { ...c[at - 1], low: 99.5, close: 100.1 };
  c[at] = { time: c[at].time, open: 100.1, high: 101.0, low: 100.0, close: 100.95 };
  const p = { c, range: c.map(() => 0.6), highs: [], lows: [] };
  const pdl = smcRules.pdl(p, at);
  const asian = smcRules.asian(p, at);
  assert.ok(pdl && pdl.stop < 99.5 && pdl.level === Math.min(...c.slice(0, 24).map((x) => x.low)), JSON.stringify(pdl));
  assert.ok(asian && asian.level === Math.min(...c.slice(24, 31).map((x) => x.low)), JSON.stringify(asian));
  // The same candles four hours apart are not a session chart.
  const slow = { ...p, c: c.map((x, i) => ({ ...x, time: day0 + i * 4 * 3_600_000 })) };
  assert.equal(smcRules.asian(slow, at), null);
});

test('the search gives valid trades for both sides, and an upside-down market gives the mirror', () => {
  let count = 0;
  for (const seed of [5, 42, 77, 301, 888]) {
    const f = { '15m': market(seed, 300), '1h': market(seed + 1, 300), '4h': market(seed + 2, 300), '1D': market(seed + 3, 300) };
    const trades = findTrades(f, 2);
    count += trades.length;
    for (const t of trades) {
      const built = buildPlan(t.direction, t.entry, t.stop, t.targets.map((x) => x.price));
      assert.equal(built?.targets.length, 2, t.id);
      const last = f[t.frame].at(-1).close;
      const sign = t.side === 'buy' ? 1 : -1;
      // Either price has still to come to it, or it is marked as reached. It is never already cancelled.
      if (!t.ready) assert.ok(((last - t.near) * sign > 0 || t.reached) && (last - t.cancel) * sign > 0, t.id);
      assert.ok(t.maxSpread > 0);
    }
    const mirror = findTrades(Object.fromEntries(Object.entries(f).map(([k, c]) => [k, flip(c)])), 2);
    assert.deepEqual(mirror.map((t) => [t.model, t.frame, t.side === 'buy' ? 'sell' : 'buy', -t.entry]).sort(), trades.map((t) => [t.model, t.frame, t.side, t.entry]).sort());
  }
  assert.ok(count > 10);
  const f = { '15m': market(5, 300), '1h': market(6, 300), '4h': market(7, 300), '1D': market(8, 300) };
  const dear = findTrades(f, 2, 1e6);
  assert.ok(dear.length && dear.every((t) => t.costly));
  assert.ok(findTrades(f, 2, 0).every((t) => !t.costly));
  assert.deepEqual(findTrades({}, 2), []);
});

test("the visitor's own trade is checked against the same facts", () => {
  const ctx = { last: 110, range: 4, frame: '1h', trend: 1, trades: [{ side: 'buy', near: 100.5, name: 'Breakout and retest', frame: '1h' }] };
  const good = checkPosition({ direction: 'long', entry: 100, stop: 95, target: 112 }, ctx);
  assert.ok(good.notes.every((n) => n.ok));
  assert.deepEqual([good.now, good.inProfit, good.closer], [2, true, null]);
  const bad = checkPosition({ direction: 'short', entry: 108, stop: 0, target: 0 }, ctx);
  assert.ok(bad.notes.every((n) => !n.ok) && bad.now === null && !bad.inProfit);
  assert.equal(checkPosition({ direction: 'long', entry: 106, stop: 104, target: 107 }, ctx).closer, 100.5);
});

test('yields, big funds and headlines are read from their sources', () => {
  const y = readYields('Date,"2 Yr","10 Yr"\n12/03/2026,4.86,5.08\n12/02/2026,4.8,5.0\n12/01/2026,4.8,5.0\n11/30/2026,4.8,5.0\n11/27/2026,4.8,5.0\n11/25/2026,4.7,5.2\n', { two: '2 Yr', ten: '10 Yr', none: '9 Yr' });
  assert.equal(y.two.value, 4.86);
  assert.ok(Math.abs(y.two.change - 0.16) < 1e-9 && Math.abs(y.ten.change + 0.12) < 1e-9 && !y.none);
  const money = '"EURO FX - CME",261124,2026-11-24,099741,CME ,00,099 , 1000, 1, 2, 3, 300, 100, 5, 50, 150, 6\n"OTHER",261124,2026-11-24,999999,CME ,00,0 , 10, 1, 2, 3, 3, 1, 5, 5, 1, 6\n';
  const goods = '"GOLD - COMEX",261124,2026-11-24,088691,CMX ,01,088 , 1000, 1, 2, 3, 4, 5, 400, 100, 6\n';
  assert.deepEqual(readPositions(money, goods), { list: { EUR: 10, Gold: 30 }, date: '2026-11-24' });
  const feed = readFeed('X', '<rss><item><title><![CDATA[Gold &amp; the Fed&#39;s <b>plan</b>]]></title><link>https://a.test/1</link><pubDate>Thu, 03 Dec 2026 10:00:00 GMT</pubDate></item><item><title>Bad</title><link>javascript:alert(1)</link><pubDate>Thu, 03 Dec 2026 10:00:00 GMT</pubDate></item></rss>');
  assert.deepEqual(feed, [{ source: 'X', title: "Gold & the Fed's plan", link: 'https://a.test/1', time: Date.UTC(2026, 11, 3, 10) }]);
});

test('the fundamental view leans the right way, and says nothing about synthetics', () => {
  const now = Date.UTC(2026, 11, 4, 12);
  const month = [{ currency: 'USD', value: 2 }, { currency: 'EUR', value: -1.5 }, { currency: 'JPY', value: 0 }];
  const d = {
    rates: { USD: { value: 4 }, EUR: { value: 2 } }, inflation: { USD: { value: 3 }, EUR: { value: 3 } }, month, strength: month, positions: { list: { EUR: -20, Gold: 30 } },
    yields: { real: { value: 2.9, change: 0.2 }, ten: { value: 5, change: 0.3 } }, fear: { value: 18, change: 5 },
    news: [{ time: now + 3_600_000, impact: 'High', currency: 'USD', title: 'Jobs' }],
  };
  const eur = fundamentalView('EUR/USD', d, now);
  assert.equal(eur.lean, 'sell');
  assert.ok(eur.urgent && eur.news.length === 1 && eur.lines.every((l) => l.way === -1));
  assert.equal(fundamentalView('USD/EUR', d, now).lean, 'buy');
  const gold = fundamentalView('Gold/USD', d, now);
  assert.deepEqual(gold.lines.map((l) => l.way), [-1, -1, 1, 0]); // real rates up, dollar up, funds long, normal fear
  assert.equal(fundamentalView('US Tech 100', d, now).lean, 'sell');
  for (const m of reportMarkets) assert.ok(fundamentalView(m, d, now), m);
  for (const m of ['Volatility 75 Index', 'Boom 1000 Index', 'Step Index 100', 'Jump 10 Index']) assert.equal(fundamentalView(m, d, now), null, m);
  assert.equal(fundamentalView('EUR/USD', {}, now).enough, false);
});

test('grades follow the tested combinations and use finished days only', () => {
  const days = walk(rising.concat(rising.map((v) => v + 30)), 5).map((x, i) => ({ ...x, time: i * 86_400_000 }));
  const back = background(days);
  assert.equal(back.day, 1);
  assert.equal(background(flip(days)).day, -1);
  assert.equal(group(days, (t) => Math.floor(t / 604_800_000)).at(-1).close, days.at(-1).close);
  let found = 0;
  for (const seed of [5, 42, 77, 301, 888, 1500, 2222]) {
    const at = (c, ms) => c.map((x, i) => ({ ...x, time: i * ms }));
    const f = { '15m': at(market(seed, 300), 9e5), '1h': at(market(seed + 1, 300), 36e5), '4h': at(market(seed + 2, 300), 144e5), '1D': at(market(seed + 3, 300), 864e5) };
    const list = findTrades(f, 2, 0, grader(f));
    for (const t of list) {
      assert.ok('ABC'.includes(t.grade));
      if (t.grade === 'A') { found += 1; assert.ok(t.trend > 0 || t.agree >= 2, t.id); }
    }
    // A different candle for today, which is still forming, must not change any grade.
    const g = { ...f, '1D': [...f['1D'].slice(0, -1), { ...f['1D'].at(-1), close: 1, low: 1 }] };
    if (f['1D'].length) assert.deepEqual(findTrades(f, 2, 0, grader(g)).map((t) => [t.id, t.grade]), list.map((t) => [t.id, t.grade]));
  }
  assert.ok(found > 0);
  assert.equal(factorsAt(prepare(days), 100, null, { trend: 1 }).trend, true);
});

test('win rates are counted correctly from the past', () => {
  const small = { entries: 300, cost: 0.05, markets: {
    'Gold/USD': { '1h': { zone: { with: { 2015: [100, 40, 1500], 2016: [100, 30, -1500] }, other: { 2015: [50, 10, -2000] } }, A: { with: { 2015: [20, 10, 900] } } } },
    'EUR/USD': { '1h': { zone: { with: { 2015: [50, 20, 500] } } } },
  } };
  assert.equal(breakEven(small), 35);
  const gold = winRate(small, { market: 'Gold/USD', model: 'zone', trend: 'with' });
  assert.deepEqual([gold.n, gold.won, gold.average, gold.good, gold.byYear.length], [200, 35, 0, 1, 2]);
  assert.equal(winRate(small).n, 300); // grade A trades are already counted under their own method
  assert.equal(winRate(small, { model: 'A' }).n, 20);
  assert.equal(winRate(small, { market: 'X' }), null);
  assert.equal(pastOf(small, { frame: '1h', model: 'zone', trend: 1, grade: 'B' }, 'Gold/USD').scope, 'Gold/USD');
  const few = pastOf(small, { frame: '15m', model: 'zone', trend: 1, grade: 'B' }, 'EUR/USD'); // 50 is too few
  assert.deepEqual([few.scope, few.n, few.same], ['all 12 markets', 250, false]);
  assert.equal(pastOf(small, { frame: '4h', model: 'sweep', trend: 1, grade: 'C' }, 'EUR/USD'), null);
});

test('the real history covers every method, and no method is shown as better than it was', () => {
  const real = pastYears;
  assert.equal(winRate(real).n, real.entries);
  assert.equal(Object.keys(real.markets).length, 12);
  for (const model of Object.keys(modelNames)) {
    const r = winRate(real, { model });
    assert.ok(r.n > 800 && r.won > 28 && r.won < 38 && r.average < 0.05, model);
  }
});

const dice = (seed) => { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

test('the pattern test passes pure chance and catches a real pattern', () => {
  const rnd = dice(11);
  const make = (next) => { const p = [1000]; let last = 1; for (let i = 0; i < 9999; i++) { last = next(last); p.push(+(p.at(-1) + last * (0.1 + rnd())).toFixed(2)); } return p; };
  assert.equal(randomTest(make(() => (rnd() < 0.5 ? 1 : -1)), 2).odd, 0);
  // Here the next move copies the last one 60% of the time, which is a pattern.
  assert.ok(randomTest(make((l) => (rnd() < 0.6 ? l : -l)), 2).odd >= 3);
  const digits = Array.from({ length: 5000 }, (_, i) => 100 + Math.floor(rnd() * 50) + (i % 3 ? Math.floor(rnd() * 10) / 10 : 0.7));
  assert.ok(randomTest(digits, 1).tests.at(-1).odd);
});

test('the bot tester gives the results the arithmetic says it must', () => {
  const base = { account: 1000, stake: 1, plan: 'same', chance: 50, payout: 95, trades: 200 };
  const flat = testBot(base, 4000, dice(5));
  assert.ok(Math.abs(flat.edge + 0.025) < 1e-9 && Math.abs(flat.need - 51.282) < 0.001);
  assert.ok(Math.abs(flat.average - 995) < 1, String(flat.average)); // 200 trades at -2.5% of 1
  assert.equal(flat.broke, 0);
  const double = testBot({ ...base, account: 100, plan: 'martingale', trades: 300 }, 3000, dice(6));
  assert.ok(double.broke > 50 && double.biggest > 20 && double.average < 100);
  const safe = testBot({ ...base, stopLoss: 5 }, 500, dice(7));
  assert.ok(safe.worst >= 994 && safe.stopped > 50);
  assert.ok(testBot({ ...base, chance: 60 }, 500, dice(8)).ahead > 95);
});

test('when one model is slow, the next is asked too and the first answer wins', async () => {
  const asked = [];
  const slow = http.createServer(async (req, res) => {
    const { model } = await read(req);
    asked.push(model);
    const wait = asked.length === 1 ? 30_000 : 50;
    const t = setTimeout(() => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: `from ${model}` }] }] })), wait);
    res.on('close', () => clearTimeout(t));
  });
  const before = process.env.GEMINI_BASE_URL;
  process.env.GEMINI_BASE_URL = `http://127.0.0.1:${await listen(slow)}`;
  process.env.GEMINI_API_KEY = 'g';
  const began = Date.now();
  try {
    const text = await gemini.askAbout({ images: [], analysis: '{}', history: [], question: 'Q' });
    assert.equal(asked.length, 2);
    assert.equal(text, `from ${asked[1]}`);
    assert.ok(Date.now() - began < 15_000);
  } finally {
    process.env.GEMINI_BASE_URL = before ?? '';
    slow.close();
    slow.closeAllConnections();
  }
});

test('the first look and the scan answer clearly when live prices are missing', async () => {
  reply = msg([{ type: 'text', text: JSON.stringify({ is_chart: true, instrument: 'EURUSD', last_price: '1.08', bias: 'bearish', timeframe: 'H1', position: { shown: false, direction: 'long', entry: 0, stop: 0, target: 0 } }) }]);
  const q = await (await send('/api/trading/quick', { images: [shot()] })).json();
  assert.equal(q.instrument, 'EURUSD');
  assert.match(q.why, /did not load/);
  assert.equal((await send('/api/trading/quick', {})).status, 400);
  assert.equal((await fetch(`${base}/api/trading/scan?symbol=nope`)).status, 404);
});

test('an open trade is followed on real candles', () => {
  const start = Date.UTC(2026, 11, 1, 10);
  const trade = { ...newTrade({ market: 'Gold', side: 'long', outcome: 'open', entry: 100, stop: 95, target: 110 }), date: new Date(start).toISOString() };
  const bars = (list) => [[99, 99, 99, 99], ...list].map(([open, high, low, close], i) => ({ time: start + (i - 1) * 3_600_000, open, high, low, close }));
  const go = (list, t = trade) => follow(t, bars(list), 3_600_000);
  assert.equal(go([[103, 104, 102, 103]]).state, 'waiting');
  assert.deepEqual([go([[101, 102, 99, 101], [101, 106, 100, 105]]).state, go([[101, 102, 99, 101], [101, 106, 100, 105]]).r], ['running', 1]);
  assert.deepEqual([go([[101, 102, 99, 101], [101, 111, 100, 110]]).state, go([[101, 102, 99, 101], [101, 111, 100, 110]]).r], ['won', 2]);
  assert.equal(go([[101, 102, 99, 101], [101, 112, 94, 110]]).state, 'lost'); // both in one candle: the stop counts
  assert.equal(go([[101, 111, 99, 101]]).state, 'running'); // the high may have come before the entry
  const short = { ...trade, side: 'short', entry: 100, stop: 105, target: 90 };
  assert.equal(go([[99, 101, 98, 99], [99, 99, 89, 90]], short).state, 'won');
  assert.equal(follow(trade, bars([]).map((b) => ({ ...b, time: b.time + 9e7 })), 3_600_000), null);
  assert.equal(follow({ ...trade, stop: null }, bars([]), 3_600_000), null);
});

test('the journal works out what the trader needs to know', () => {
  assert.equal(insights([]), null);
  const t = (money, currency = '$', more = {}) => ({ ...newTrade({ market: 'Gold', side: 'long', outcome: money > 0 ? 'won' : 'lost', amount: Math.abs(money), currency, ...more }) });
  const list = [t(20), t(-10), t(-10, '$', { market: 'EUR/USD', method: 'Trendline bounce' }), t(5000, '₦')].map((x, i) => ({ ...x, closed: new Date(Date.UTC(2026, 11, 1 + i, 12)).toISOString() }));
  const a = insights(list);
  assert.deepEqual([a.currency, a.n, a.total, a.win, a.loss, a.streak], ['$', 3, 0, 20, 10, -2]);
  assert.ok(Math.abs(a.need - 33.333) < 0.01 && Math.abs(a.rate - 33.333) < 0.01);
  assert.deepEqual(a.markets.map((m) => [m.name, m.n, m.total]), [['Gold', 2, 10], ['EUR/USD', 1, -10]]);
  assert.deepEqual(a.methods.map((m) => m.name), ['My own idea', 'Trendline bounce']);
  assert.equal(a.days.size, 3);
});

test('strict mode passes a trade only when every check does', async () => {
  const { strictChecks, strictExtras, strictMarkets, strictState } = await import('../shared/trading/strict.js');
  const trade = { grade: 'B', agree: 3, area: true, frame: '4h', side: 'buy', costly: false, ready: true };
  const market = { synthetic: false, closed: false, news: [], better: 'buy', against: false };
  const state = (t, m) => strictState({ strict: strictChecks({ ...trade, ...t }, { ...market, ...m }) });
  assert.equal(state(), 'pass');
  assert.equal(state({ grade: 'A' }, { better: null }), 'pass');
  for (const t of [{ grade: 'C' }, { agree: 2 }, { agree: undefined }, { area: false }, { area: undefined }, { frame: '15m' }, { costly: true }, { side: 'sell' }]) assert.equal(state(t), 'no', JSON.stringify(t));
  assert.equal(state({}, { better: null, against: true }), 'no');
  // Before the signal, price comes to the level by moving the other way.
  assert.equal(state({ ready: false }, { better: 'sell' }), 'pass');
  // These only need time. News that did not load is not the same as no news.
  for (const m of [{ closed: true }, { news: null }, { news: [{}] }]) assert.equal(state({}, m), 'later', JSON.stringify(m));
  assert.equal(state({ grade: 'C' }, { news: [{}] }), 'no');
  assert.equal(state({}, { synthetic: true, news: null }), 'pass');
  assert.equal(strictState({}), 'no');
  const votes = { ma200: 1, macd: -1, adx: 0, cloud: 1, supertrend: 1, rsi: 1, divergence: -1 };
  const extras = strictExtras(trade, { tools: { votes: { '4h': votes } }, view: { lean: 'buy' }, times: { best: null, frames: [] }, better: 'buy' });
  assert.deepEqual([extras.length, extras.filter((x) => x.ok).length], [11, 6]);
  assert.equal(strictExtras(trade, {}).length, 2);
  assert.equal(new Set(strictMarkets.map(([id]) => id)).size, strictMarkets.length);
});

test('every chart tool votes on finished candles and never looks ahead', async () => {
  const { toolList, toolTable, toolVotes } = await import('../shared/trading/tools.js');
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const make = (drift) => { let p = 100; return Array.from({ length: 1500 }, (_, i) => { const open = p; p += (random() - 0.5) * 0.6 + drift; return { time: i * 3_600_000, open, close: p, high: Math.max(open, p) + random() * 0.2, low: Math.min(open, p) - random() * 0.2 }; }); };
  const c = make(0);
  const all = toolVotes(c);
  assert.deepEqual(Object.keys(all).sort(), toolList.map((t) => t.id).sort());
  for (const [id, v] of Object.entries(all)) {
    assert.equal(v.length, c.length, id);
    assert.ok(v.every((x) => x === 1 || x === 0 || x === -1), id);
    assert.ok(v.some((x) => x === 1) && v.some((x) => x === -1), `${id} votes both ways`);
  }
  // Cutting the future off must not change a vote.
  for (const n of [280, 651, 1400]) {
    const cut = toolVotes(c.slice(0, n));
    for (const id of Object.keys(all)) assert.equal(cut[id].at(-1), all[id][n - 1], `${id} at ${n}`);
  }
  const up = toolVotes(make(0.3));
  for (const id of ['ma200', 'averages', 'cloud', 'supertrend', 'adx', 'rsi']) assert.equal(up[id].at(-1), 1, id);
  const table = toolTable({ '1h': c, '4h': c.slice(0, 50) });
  assert.deepEqual(table.frames, ['1h']);
  assert.ok(table.buy + table.sell <= table.total && table.total === toolList.length);
  assert.equal(toolTable({}), null);
});

test('every trade is explained from its own numbers', async () => {
  const { explainTrade, moneyFor } = await import('../shared/trading/explain.js');
  const { modelNames } = await import('../shared/trading/models.js');
  const base = { side: 'sell', frame: '4h', bigger: '1D', trend: 1, ready: false, reached: false, touches: 3, near: 105, cancel: 107, entry: 105, stop: 108, targets: [{ price: 102 }, { price: 99 }], past: { won: 34, need: 35 } };
  const about = { f: String, range: 2, ready: false, better: 'sell', against: false, best: '4h', view: { lean: 'sell', news: [], urgent: false } };
  for (const model of [...Object.keys(modelNames), 'near']) {
    for (const side of ['buy', 'sell']) {
      const { short, parts } = explainTrade({ ...base, model, side }, { ...about, better: side });
      assert.equal(parts.length, 7);
      const all = [short, ...parts.flat()].join(' ');
      assert.ok(all.includes('108') && all.includes('102') && all.includes('99') && parts.every(([, x]) => x.length > 60), model);
      assert.doesNotMatch(all, /undefined|NaN|null|false|\u2014/);
    }
  }
  const say = (t, m) => explainTrade({ ...base, model: 'zone', ...t }, { ...about, ...m }).short;
  assert.match(say(), /^Do not sell yet. Wait for price to reach 105/);
  assert.match(say({ ready: true }, { ready: true }), /signal is complete/);
  // A warning always comes before a signal.
  assert.match(say({ ready: true }, { ready: true, view: { urgent: true, news: [{}] } }), /^Wait. Major news/);
  assert.match(say({ ready: true, costly: true }), /^Skip/);
  assert.match(say({}, { better: 'buy' }), /leave this one/);
  assert.deepEqual(moneyFor(200, 1), { lose: 2, one: 2, two: 4, left: 198 });
  assert.equal(moneyFor(0, 1), null);
});

test('the bot feed is plain lines, and a market without prices says so', async () => {
  const { botSignals } = await import('../server/trading/scan.js');
  process.env.TRADING_OFFLINE = '1';
  const text = await botSignals(['deriv:frxEURUSD', 'not:a-market', 'deriv:R_75'], { news: [] }).finally(() => delete process.env.TRADING_OFFLINE);
  const lines = text.split('\n');
  assert.match(lines[0], /^OK\|\d{10}$/);
  // Unknown names are dropped, and each known one that could not be read gets an E line.
  assert.deepEqual(lines.slice(1).map((l) => l.split('|').slice(0, 2).join('|')), ['E|deriv:frxEURUSD', 'E|deriv:R_75']);
});

test('the risk numbers are right', async () => {
  const { afterLosses, breakEvenRate, expectancy, likelyStreak, lotsFor, recovery, simulate, streakChance } = await import('../shared/trading/risk.js');
  assert.deepEqual([recovery(50), recovery(20), recovery(100)], [100, 25, Infinity]);
  assert.deepEqual([breakEvenRate(1), breakEvenRate(2), breakEvenRate(3)], [50, 100 / 3, 25]);
  assert.ok(Math.abs(expectancy(35, 2) - 0.05) < 1e-9 && expectancy(50, 1) === 0);
  assert.ok(Math.abs(afterLosses(1, 10) - 90.438) < 0.01);
  // Two trades that each lose half the time: a run of two losses comes 1 time in 4.
  assert.ok(Math.abs(streakChance(50, 2, 2) - 25) < 1e-9 && Math.abs(streakChance(50, 2, 3) - 37.5) < 1e-9);
  assert.equal(streakChance(50, 4, 3), 0);
  assert.ok(likelyStreak(35, 260) >= 8 && likelyStreak(35, 260) <= 12);
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const small = simulate({ rate: 40, reward: 2, risk: 1, trades: 260 }, 500, random);
  const big = simulate({ rate: 40, reward: 2, risk: 10, trades: 260 }, 500, random);
  assert.ok(small.halved < 5 && big.halved > 30 && small.bad > big.bad, JSON.stringify([small, big]));
  assert.deepEqual(lotsFor('EUR/USD', 10, 0.003), { units: 10 / 0.003, lots: 10 / 0.003 / 100000, size: 100000 });
  assert.equal(lotsFor('Gold/USD', 10, 5).lots, 0.02);
  assert.equal(lotsFor('Volatility 75 Index', 10, 5).lots, null);
  assert.equal(lotsFor('EUR/USD', 10, 0), null);
});

test('the crowd, the order flow and the news mood are read correctly', async () => {
  const { readOutlook, readFlow, wordMood, crowdLine } = await import('../shared/trading/flow.js');
  const outlook = readOutlook({ error: false, symbols: [{ name: 'EURUSD', longPercentage: 72, shortPercentage: 28, totalPositions: 9000 }, { name: 'bad', longPercentage: 50, shortPercentage: 50 }, { name: 'XAUUSD', longPercentage: 40, shortPercentage: 60 }] });
  assert.deepEqual(outlook, { EURUSD: { long: 72, short: 28, positions: 9000 }, XAUUSD: { long: 40, short: 60, positions: 0 } });
  assert.equal(readOutlook({ error: true }), null);
  // Most are buying, so the line leans the other way. Under 65% it says nothing either way.
  assert.equal(crowdLine('EUR/USD', outlook).way, -1);
  assert.equal(crowdLine('Gold/USD', outlook).way, 0);
  assert.equal(crowdLine('GBP/USD', outlook), null);
  const f = readFlow(
    { asks: [['101', '1', 0], ['103', '50', 0]], bids: [['99', '3', 0], ['90', '100', 0]] },
    [['100', '2', 1700000000, 'b'], ['100', '1', 1700000001, 's'], ['100', '1', 1700000002, 'b']],
  );
  // Within 1% of 100: bids 99 x 3 = 297, asks 101 x 1 = 101.
  assert.ok(Math.abs(f.bookBuy - (100 * 297) / 398) < 1e-9 && f.tradeBuy === 75 && f.trades === 3 && f.big[0].value === 200);
  assert.equal(readFlow({ asks: [], bids: [] }, []), null);
  const m = wordMood([{ title: 'Fed signals rate hike as US inflation surges' }, { title: 'Yen slumps after BOJ keeps policy easy' }, { title: 'Gold climbs to record' }]);
  assert.ok(m.USD.mood > 0 && m.JPY.mood < 0 && m.Gold.mood > 0 && !m.EUR);
});

test('late evening and Friday afternoon entries wait', async () => {
  const { lateHours, strictChecks, strictState } = await import('../shared/trading/strict.js');
  const at = (day, hour) => Date.UTC(2026, 10, 30 + day, hour); // 30 November 2026 is a Monday
  assert.deepEqual([at(0, 20), at(0, 21), at(0, 23), at(4, 15), at(4, 16), at(1, 3)].map(lateHours), [false, true, true, false, true, false]);
  const trade = { grade: 'A', agree: 3, area: true, frame: '4h', side: 'buy', costly: false, ready: true };
  const market = { synthetic: false, closed: false, news: [], better: null, against: false };
  assert.equal(strictState({ strict: strictChecks(trade, { ...market, now: at(0, 22) }) }), 'later');
  assert.equal(strictState({ strict: strictChecks(trade, { ...market, now: at(0, 10) }) }), 'pass');
  // A trade still waiting for its price, and synthetics, are not held back by the hour.
  assert.equal(strictState({ strict: strictChecks({ ...trade, ready: false }, { ...market, now: at(0, 22) }) }), 'pass');
  assert.equal(strictState({ strict: strictChecks(trade, { ...market, synthetic: true, now: at(0, 22) }) }), 'pass');
});

test('the SNR page finds fresh body levels on both sides and reads the storyline', async () => {
  const { levelsOf, snrMap, withStory } = await import('../shared/trading/snr.js');
  const f = { '1D': market(21, 300), '4h': market(22, 300), '1h': market(23, 300), '15m': market(24, 300) };
  const m = snrMap(f);
  assert.ok(m.story && ['up', 'down', 'sideways'].includes(m.story.week));
  let both = 0;
  for (const [frame, l] of Object.entries(m.levels)) {
    assert.ok(l, frame);
    for (const s of l.support) assert.ok(s.price < l.last && ['v', 'flip'].includes(s.kind) && s.away >= 0, frame);
    for (const r of l.resistance) assert.ok(r.price > l.last && ['v', 'flip'].includes(r.kind), frame);
    // Nearest first.
    assert.deepEqual(l.support.map((s) => s.price), [...l.support.map((s) => s.price)].sort((a, b) => b - a));
    if (l.support.length && l.resistance.length) both += 1;
  }
  assert.ok(both >= 1);
  assert.equal(levelsOf(market(25, 40)), null);
  assert.deepEqual(['buy', 'sell'].map((s) => withStory({ week: 'up', day: 'up' }, s)), ['with', 'against']);
  assert.equal(withStory({ week: 'up', day: 'sideways' }, 'buy'), 'mixed');
  assert.equal(withStory(null, 'buy'), 'unknown');
});

test('the MSNR routine marks levels by its rules, and its trades look only backwards', async () => {
  const { tracker, storyline, playRoutine, planNow } = await import('../shared/trading/msnr.js');
  const bar = (open, close, high = Math.max(open, close) + 0.1, low = Math.min(open, close) - 0.1, time = 0) => ({ open, close, high, low, time });
  // Rising then falling: an A level at 101. Falling then rising: a V level at 99.5.
  const c = [bar(100, 101), bar(101, 100.2), bar(100.2, 99.5), bar(99.5, 100.4), bar(100.4, 100.6, 100.9, 100.3)];
  const t = tracker(c);
  for (let k = 1; k < c.length; k++) t.add(k);
  assert.deepEqual(t.live.map((l) => [l.kind, l.role, l.price, l.fresh]), [['A', 'resistance', 101, true], ['V', 'support', 99.5, true]]);
  // A wick reaches the A level: it is no longer fresh. A close above it: it becomes fresh support.
  c.push(bar(100.6, 100.8, 101.05, 100.5)); t.add(5);
  assert.equal(t.live[0].fresh, false);
  c.push(bar(100.8, 101.4)); t.add(6);
  assert.deepEqual([t.live[0].role, t.live[0].fresh, t.live[0].kind], ['support', true, 'A-flip']);
  // A daily bounce from fresh support makes the storyline up.
  const day = [bar(100, 99), bar(99, 100), bar(100, 100.5), bar(100.5, 100.2), bar(100.2, 100.6, 100.7, 98.9)];
  assert.equal(storyline(day).way, 'up');
  // The trades on random candles never use a later price: cutting the future off keeps every earlier trade.
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let p = 100;
  const low = Array.from({ length: 3000 }, (_, i) => { const o = p; p += (rnd() - 0.5) * 0.4; return { time: i * 3_600_000, open: o, close: p, high: Math.max(o, p) + rnd() * 0.1, low: Math.min(o, p) - rnd() * 0.1 }; });
  const groupBy = (n) => { const out = []; for (let i = 0; i + n <= low.length; i += n) { const g = low.slice(i, i + n); out.push({ time: g[0].time, open: g[0].open, close: g.at(-1).close, high: Math.max(...g.map((x) => x.high)), low: Math.min(...g.map((x) => x.low)) }); } return out; };
  const all = playRoutine({ day: groupBy(24), h4: groupBy(4), low, lowSpan: 3_600_000 });
  assert.ok(all.length > 3 && all.every((x) => x.rr >= 1.5 && (x.side === 'buy' ? x.stop < x.entry && x.target > x.entry : x.stop > x.entry && x.target < x.entry)));
  const cutAt = all[Math.floor(all.length / 2)].time + 300 * 3_600_000;
  const cut = (list, span) => list.filter((x) => x.time + span <= cutAt);
  const early = playRoutine({ day: cut(groupBy(24), 86_400_000), h4: cut(groupBy(4), 14_400_000), low: cut(low, 3_600_000), lowSpan: 3_600_000 });
  const before = all.filter((x) => x.time < cutAt - 210 * 3_600_000);
  assert.deepEqual(early.slice(0, before.length).map((x) => [x.time, x.entry]), before.map((x) => [x.time, x.entry]));
  assert.deepEqual(planNow({ story: { way: 'none' } }), { state: 'no story' });
});

test('the strict 15 minute entry waits for price, then for a close past the last 3 highs, and looks only backwards', async () => {
  const { entry15, ENTRY15 } = await import('../shared/trading/entry15.js');
  const M = 900_000;
  const bar = (k, open, close, high = Math.max(open, close) + 0.05, low = Math.min(open, close) - 0.05) => ({ time: k * M, open, close, high, low });
  // 40 quiet candles around 101, then a dip to the level at 100, then a strong close up.
  const c = Array.from({ length: 40 }, (_, k) => bar(k, 101 + (k % 2 ? 0.1 : -0.1), 101 + (k % 2 ? -0.1 : 0.1)));
  const t = { side: 'buy', ready: false, near: 100, cancel: 99.5, entry: 100 };
  const forming = (list) => [...list, bar(list.length, list.at(-1).close, list.at(-1).close)];
  assert.equal(entry15(t, forming(c)).state, 'wait');
  c.push(bar(40, 101, 100.2, 101.05, 99.95), bar(41, 100.2, 100.1), bar(42, 100.1, 100.15));
  const watching = entry15(t, forming(c));
  assert.equal(watching.state, 'watching');
  assert.ok(Math.abs(watching.trigger - 101.05) < 1e-9);
  c.push(bar(43, 100.15, 101.3));
  const e = entry15(t, forming(c));
  assert.equal(e.state, 'confirmed');
  assert.equal(e.entry, 101.3);
  assert.ok(e.stop < 99.95 && Math.abs(e.target - (e.entry + ENTRY15.target * (e.entry - e.stop))) < 1e-9);
  assert.ok(e.checks.filter((x) => x.ok).length >= ENTRY15.needs);
  // The same break with a long upper wick and far from the level is a weak confirmation: skip it.
  const w = c.slice(0, 43);
  w.push(bar(43, 100.15, 101.3, 102.6, 100.1));
  const weak = entry15(t, forming(w));
  assert.equal(weak.state, 'weak');
  assert.ok(weak.checks.filter((x) => x.ok).length < ENTRY15.needs);
  // Later candles decide the result, and never change the entry.
  c.push(bar(44, 101.3, e.target + 0.1));
  const later = entry15(t, forming(c));
  assert.deepEqual([later.state, later.entry], ['won', 101.3]);
  // A close through the level cancels it. A spread over a tenth of the stop skips it.
  const d = c.slice(0, 43);
  d.push(bar(43, 100.15, 99.3));
  assert.equal(entry15(t, forming(d)).state, 'cancelled');
  assert.equal(entry15(t, forming(c.slice(0, 44)), { spread: 1 }).state, 'costly');
  // A sell is the mirror image.
  const flipC = c.slice(0, 44).map((x) => ({ time: x.time, open: -x.open, close: -x.close, high: -x.low, low: -x.high }));
  const s = entry15({ side: 'sell', ready: false, near: -100, cancel: -99.5, entry: -100 }, forming(flipC));
  assert.deepEqual([s.state, s.entry], ['confirmed', -101.3]);
});

test('AirForexOne: trend, breakout and the 0.618 pullback', () => {
  const bars = (path, step) => path.map((p, i) => { const o = i ? path[i - 1] : p; return { time: i * step, open: o, close: p, high: Math.max(o, p) + 0.1, low: Math.min(o, p) - 0.1 }; });
  const up = Array.from({ length: 80 }, (_, i) => 100 + i);
  assert.equal(trendOf(bars(up, 864e5)), 1);
  assert.equal(trendOf(bars(up.map((x) => -x), 864e5)), -1);
  assert.equal(trendOf(bars(up.slice(0, 30), 864e5)), 0); // too little history
  const p = [];
  for (let i = 0; i < 90; i++) p.push(100 + (i % 6 < 3 ? i % 6 : 6 - (i % 6)) * 0.3);
  p.push(100.5, 101.2, 102.5, 104, 106);
  const s = findSetup(bars(p, 36e5), 1);
  assert.deepEqual([s.broke, s.base, s.peak, s.big], [101, 100.2, 106.1, true]);
  assert.ok(Math.abs(s.levels[0.618] - 102.4538) < 1e-9);
  // A sell is the mirror image: the Fibonacci runs from the high down to the low.
  const m = findSetup(bars(p.map((x) => -x), 36e5), -1);
  assert.deepEqual([m.broke, m.base, m.peak, m.big], [-101, -100.2, -106.1, true]);
  assert.ok(Math.abs(m.levels[0.618] + 102.4538) < 1e-9 && m.levels[1] > m.levels[0]);
  // The daily and 4 hour disagree: no trade.
  const r = afoRead({ '1D': bars(up, 864e5), '4h': bars(up.map((x) => -x), 144e5), '1h': bars(p, 36e5), '15m': bars(p, 9e5) });
  assert.equal(r.state, 'no trend');
});

test('Check my trade rules at the confirmation: best hours, the day already moved, trendlines and equal highs', async () => {
  const { entryRules } = await import('../shared/trading/entry15.js');
  const { strictChecks } = await import('../shared/trading/strict.js');
  const D = 86_400_000;
  const noon = Date.UTC(2026, 5, 10, 12, 0);
  const evening = Date.UTC(2026, 5, 10, 19, 0);
  const e = (at) => ({ state: 'confirmed', at, entry: 1, stop: 0.9, target: 1.15, tp1: 1.1 });
  // Forex, gold and BTC only in London and London-New York hours; synthetics at any hour.
  assert.equal(entryRules(e(evening), { synthetic: false }).state, 'offhours');
  assert.equal(entryRules(e(noon), { synthetic: false }).state, 'confirmed');
  assert.equal(entryRules(e(evening), { synthetic: true }).state, 'confirmed');
  // 14 days that each moved 1; today has already moved 1.2 before the confirmation.
  const day = Array.from({ length: 15 }, (_, k) => ({ time: Date.UTC(2026, 5, 10) - (14 - k) * D, open: 10, high: 10.5, low: 9.5, close: 10 }));
  const quiet = [{ time: noon - 3_600_000, open: 10, high: 10.3, low: 9.9, close: 10.2 }];
  const busy = [{ time: noon - 3_600_000, open: 10, high: 10.7, low: 9.5, close: 10.6 }];
  assert.equal(entryRules(e(noon), { low: quiet, day, synthetic: false }).state, 'confirmed');
  assert.equal(entryRules(e(noon), { low: busy, day, synthetic: false }).state, 'tired');
  // Waiting trades are left alone.
  assert.equal(entryRules({ state: 'watching' }, { synthetic: false }).state, 'watching');
  const about = { synthetic: true, closed: false, news: [] };
  const base = { side: 'buy', grade: 'A', agree: 3, area: true, frame: '4h', costly: false, ready: false, model: 'zone', pool: null };
  const failed = (t) => strictChecks(t, about).filter((c) => !c.ok).map((c) => c.text);
  assert.deepEqual(failed(base), []);
  assert.match(failed({ ...base, model: 'trendline' })[0], /trendline/);
  assert.match(failed({ ...base, pool: 1.2 })[0], /equal highs/);
});

test('top-down: trend on the daily and 4 hour charts, zones that have held, and no trade without both', async () => {
  const { trendOf, zonesOf, topdownRead } = await import('../shared/trading/topdown.js');
  const H4 = 14_400_000;
  // A rising zigzag: three up, two down, ending with a forming candle.
  const path = [];
  for (let i = 0; i < 120; i++) path.push(100 + i * 0.4 + [0, 1, 2, 1.2, 0.4][i % 5]);
  const bars = (p, step) => p.map((x, i) => { const o = i ? p[i - 1] : x; return { time: i * step, open: o, close: x, high: Math.max(o, x) + 0.2, low: Math.min(o, x) - 0.2 }; });
  const up = bars(path, H4);
  assert.equal(trendOf(up), 1);
  assert.equal(trendOf(bars(path.map((x) => -x), H4)), -1);
  const zones = zonesOf(up, 1);
  assert.ok(zones.length > 0);
  const now = up.at(-2).close;
  assert.ok(zones.every((z) => z.near < now && z.far < z.near), 'demand zones sit under the price');
  // The daily goes down while the 4 hour goes up: no trade.
  const r = topdownRead({ '15m': bars(path, 900_000), '4h': up, '1D': bars(path.map((x) => -x), 86_400_000) });
  assert.equal(r.state, 'no trend');
});
