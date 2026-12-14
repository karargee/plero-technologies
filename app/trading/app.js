// Starts the trading tools and runs the chart page. Loaded in the browser only, once, after the
// host element is on the page (the chart needs to read its colours).
import { $, host, root, go, h, svg, call, price, places, signed, tone, remember, keep } from './ui.js';
import { chartView, studies } from './chart.js';
import { readings } from '../../shared/trading/indicators.js';
import { setupLibrary } from './library.js';
import { researchReady, setupResearch } from './research.js';
import { followTrades, setupJournal, planTrade } from './journal.js';
export { connectJournal } from './journal.js';
import { strategies } from '../../shared/trading/strategies.js';
import { openFundamentals, setupFundamentals } from './fundamentals.js';
import { openWinRates } from './winrates.js';
import { showPictures } from './analysis.js';
import { setupRisk } from './risk.js';
import { openSnr, setupSnr } from './snr.js';
import { openAfo, setupAfo } from './afo.js';
import { analyseReady, analyseShot, setupAnalyse } from './analyse.js';

const starters = ['deriv:frxEURUSD', 'deriv:frxGBPUSD', 'deriv:frxUSDJPY', 'deriv:frxXAUUSD', 'deriv:R_75', 'deriv:BOOM1000', 'deriv:OTC_NDX', 'deriv:cryBTCUSD'];
host.dataset.theme = remember('theme', 'light') === 'dark' ? 'dark' : 'light';
let groups = [];
let anyShare = false;
let watch = remember('watch', starters);
const active = new Set(remember('studies', ['ema', 'rsi']));
let want = { id: null, frame: '1h', ...remember('chart', {}) }; // what the user asked for
let live = null; // the data on the chart
let space = null; // the 3D view, loaded the first time it is used
let deep = false; // whether 3D is showing
let started = false; // whether the markets have been loaded

const find = (id) => {
  for (const g of groups) for (const s of g.symbols) if (s.id === id) return { ...s, frames: g.frames };
  return null;
};
const digitsOf = (d) => places(d.candles.at(-1).close, d.digits);

/* ---------- Pages ---------- */

export function showPage(page) {
  root.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== page; });
  if (deep && page !== 'chart') setDepth(false); // stop drawing 3D nobody can see
  startLive();
  openFundamentals();
  openWinRates();
  followTrades();
  openSnr();
  openAfo();
}
// Links between the tools change page without reloading.
root.addEventListener('click', (e) => {
  const page = e.target.closest?.('a[data-go]')?.dataset.go;
  if (!page || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  go(page);
});

/* ---------- Chart ---------- */

const chart = chartView($('plot'), { onHover: showBar });
const repaint = () => {
  chart.repaint();
  if (deep && live) space.show(live, digitsOf(live), false);
};
document.fonts.ready.then(repaint);

export const isDark = () => host.dataset.theme === 'dark';
export function toggleTheme() {
  host.dataset.theme = isDark() ? 'light' : 'dark';
  keep('theme', host.dataset.theme);
  repaint();
  return isDark();
}

async function setDepth(on) {
  if (on && !live) return;
  try {
    if (on && !space) {
      const { spaceView } = await import('./space.js');
      space = spaceView($('space'), { onHover: showBar });
    }
  } catch {
    $('source').textContent = 'This browser could not start 3D graphics, so the chart stays in 2D.';
    return;
  }
  deep = on;
  $('space').hidden = !on;
  if (on) space.show(live, digitsOf(live), true);
  else space?.stop();
  [...$('depth').children].forEach((b, i) => b.setAttribute('aria-pressed', String(Boolean(i) === on)));
  showSource();
}
[...$('depth').children].forEach((b, i) => b.addEventListener('click', () => setDepth(Boolean(i))));

function showBar(bar) {
  if (!live) return;
  const b = bar ?? live.candles.at(-1);
  const d = digitsOf(live);
  $('ohlc').textContent = `O ${price(b.open, d)}  H ${price(b.high, d)}  L ${price(b.low, d)}  C ${price(b.close, d)}`;
}

function showQuote() {
  const last = live.candles.at(-1);
  const before = live.candles.at(-2);
  const move = last.close - before.close;
  const d = digitsOf(live);
  $('last').textContent = price(last.close, d);
  $('change').className = tone(move);
  $('change').textContent = `${signed(move, d)} (${signed((100 * move) / before.close, 2, '%')}) on this candle`;
  showBar(null);
}

function showSource() {
  if (!live) return;
  const notes = [`Prices from ${live.source}. Times are UTC.`];
  if (live.closed) notes.push('This market is closed now.');
  if (live.synthetic) notes.push('This index comes from a random number generator, so patterns on it have no proven edge.');
  if (deep) notes.push('Drag to turn, scroll to zoom. Read exact levels in 2D.');
  $('source').textContent = notes.join(' ');
}

function showReadings() {
  const box = $('readings');
  const r = readings(live.candles);
  const d = digitsOf(live);
  const fact = (name, value, more, cls, extra) => h('div', {}, h('dt', {}, name), h('dd', { class: cls }, value), extra, more && h('dd', { class: 'more' }, more));
  const gauge = (at, band) => h('div', { class: 'gauge' }, band && h('i', { style: `left:${band[0]}%;width:${band[1] - band[0]}%` }), h('b', { style: `left:${Math.min(100, Math.max(0, at))}%` }));
  const level = (l) => (l ? price(l.price, d) : 'None near');
  const swings = (l) => (l ? `${l.touches} ${l.touches === 1 ? 'swing' : 'swings'} at about this price` : null);
  box.replaceChildren(h('h2', {}, 'Readings'), h('dl', { class: 'facts' },
    fact('Trend', { up: '▲ Up', down: '▼ Down', mixed: 'Mixed', unknown: 'Too little data' }[r.trend],
      { up: 'Price is above EMA 20, which is above EMA 50', down: 'Price is below EMA 20, which is below EMA 50', mixed: 'Price, EMA 20 and EMA 50 are not in line', unknown: null }[r.trend],
      { up: 'up', down: 'down' }[r.trend]),
    r.rsi !== null && fact('RSI 14', r.rsi.toFixed(0), r.rsi >= 70 ? 'Above 70, stretched upward' : r.rsi <= 30 ? 'Below 30, stretched downward' : 'Between 30 and 70', '', gauge(r.rsi, [30, 70])),
    r.momentum && fact('MACD', r.momentum.above ? 'Above signal' : 'Below signal', r.momentum.growing ? 'The gap is widening' : 'The gap is narrowing'),
    r.atr && fact('Average range', price(r.atr, d), `Per candle (ATR 14), ${r.volatility > 1.25 ? 'wider than' : r.volatility < 0.8 ? 'narrower than' : 'close to'} usual for this chart`),
    fact('Resistance', level(r.resistance), swings(r.resistance)),
    fact('Support', level(r.support), swings(r.support)),
    fact('Place in 100 candle range', `${Math.round(r.position * 100)}%`, `Low ${price(r.low, d)}, high ${price(r.high, d)}`, '', gauge(r.position * 100))),
  h('p', { class: 'hint' }, 'Worked out from the candles. They describe the past and are not signals.'),
  h('button', { class: 'btn', type: 'button', onclick: () => planTrade({ market: live.symbol, entry: r.last }) }, 'Plan a trade here'));
}

function showControls() {
  const item = find(want.id);
  $('marketName').textContent = item?.name ?? want.id?.replace('deriv:', '') ?? 'Choose a market';
  $('star').setAttribute('aria-pressed', String(watch.includes(want.id)));
  $('frames').replaceChildren(...(item?.frames ?? groups.at(-1)?.frames ?? []).map((f) => h('button', {
    type: 'button', 'aria-pressed': String(f === want.frame), onclick: () => open(want.id, f),
  }, f)));
  $('studies').replaceChildren(...Object.entries(studies).map(([k, name]) => h('button', {
    type: 'button', 'aria-pressed': String(active.has(k)),
    onclick: () => {
      if (!active.delete(k)) active.add(k);
      keep('studies', [...active]);
      chart.studies(active);
      if (deep) setDepth(false);
      showControls();
    },
  }, name)));
  root.querySelectorAll('.row').forEach((r) => {
    if (r.dataset.id === want.id) r.setAttribute('aria-current', 'true');
    else r.removeAttribute('aria-current');
  });
  $('goLive').disabled = !live;
}

function showAll(fresh) {
  if (fresh) chart.show(live);
  else chart.update(live);
  if (deep) space.show(live, digitsOf(live), fresh);
  showQuote();
  showReadings();
  showSource();
}

const load = (id, frame) => call(`/api/trading/candles?${new URLSearchParams({ symbol: id, frame })}`);

async function open(id, frame = want.frame) {
  const frames = find(id)?.frames ?? groups.at(-1).frames;
  const asked = { id, frame: frames.includes(frame) ? frame : frames.includes('1h') ? '1h' : frames.at(-1) };
  want = asked;
  showControls();
  $('source').textContent = 'Loading prices.';
  try {
    const data = await load(asked.id, asked.frame);
    if (asked !== want) return; // another market was chosen meanwhile
    live = { ...data, id };
    keep('chart', want);
    showAll(true);
  } catch (err) {
    if (asked === want) $('source').textContent = `${err.message}${live ? ` The chart still shows ${live.symbol}, ${live.frame}.` : ''}`;
  }
  showControls();
}

setInterval(async () => {
  if (document.hidden || !host.isConnected || $('chart').hidden || !live || live.id !== want.id || live.frame !== want.frame) return;
  const asked = want;
  try {
    const data = await load(asked.id, asked.frame);
    if (asked !== want) return;
    live = { ...data, id: asked.id };
    showAll(false);
  } catch (err) {
    if (asked === want) $('source').textContent = `${err.message} Prices may be out of date.`;
  }
}, 15_000);

/* ---------- Watchlist ---------- */

function spark(values) {
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  return svg('svg', { viewBox: '0 0 100 22', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('polyline', {
    points: values.map((v, i) => `${(i * 100) / Math.max(1, values.length - 1)},${20 - ((v - lo) / span) * 18}`).join(' '),
    fill: 'none', stroke: 'var(--soft)', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke',
  }));
}

async function fillRow(row, id) {
  const frames = find(id)?.frames ?? ['1h'];
  try {
    const d = await load(id, frames.includes('1h') ? '1h' : frames[0]);
    const last = d.candles.at(-1);
    const day = Math.max(0, d.candles.findLastIndex((c) => c.time <= last.time - 864e5));
    const from = d.candles[day];
    const pct = (100 * (last.close - from.close)) / from.close;
    row.replaceChildren(h('b', {}, d.symbol), h('span', { class: 'num' }, price(last.close, digitsOf(d))),
      spark(d.candles.slice(day).map((c) => c.close)), h('span', { class: `num ${tone(pct)}` }, signed(pct, 2, '%')));
    row.title = `${d.symbol}, change over 24 hours`;
  } catch (err) {
    row.replaceChildren(h('b', {}, find(id)?.name ?? id.replace('deriv:', '')), h('span', { class: 'num' }, 'No price'));
    row.title = err.message;
  }
}

function showWatch() {
  $('watch').replaceChildren(...watch.map((id) => {
    const row = h('button', { class: 'row', type: 'button', 'data-id': id, onclick: () => open(id) }, h('b', {}, find(id)?.name ?? id.replace('deriv:', '')));
    fillRow(row, id);
    return row;
  }), ...(watch.length ? [] : [h('p', { class: 'hint', style: 'padding:8px 16px' }, 'Press the star beside a market to keep it here.')]));
  showControls();
}
setInterval(() => {
  if (!document.hidden && host.isConnected && !$('chart').hidden) root.querySelectorAll('.row').forEach((r) => fillRow(r, r.dataset.id));
}, 60_000);

$('star').addEventListener('click', () => {
  if (!want.id) return;
  watch = watch.includes(want.id) ? watch.filter((x) => x !== want.id) : [...watch, want.id];
  keep('watch', watch);
  showWatch();
});

/* ---------- Choosing a market ---------- */

function showPicker() {
  const q = $('pickFind').value.trim().toLowerCase();
  const pick = (id) => { $('picker').close(); open(id); };
  const found = groups.map((g) => ({ ...g, symbols: g.symbols.filter((s) => `${s.name} ${g.name}`.toLowerCase().includes(q)) })).filter((g) => g.symbols.length);
  const share = anyShare && /^[a-z0-9.\-]{1,15}$/.test(q) ? q.toUpperCase() : null;
  $('pickList').replaceChildren(
    ...found.flatMap((g) => [h('h3', {}, g.name), h('div', {}, g.symbols.map((s) => h('button', { type: 'button', onclick: () => pick(s.id) }, s.name)))]),
    ...(share ? [h('div', {}, h('button', { type: 'button', onclick: () => pick(share) }, `Look up share ${share}`))] : []),
    ...(found.length || share ? [] : [h('p', { class: 'hint', style: 'padding:16px 8px' }, 'No market matches that search.')]));
}
$('market').addEventListener('click', () => {
  $('pickFind').value = '';
  showPicker();
  $('picker').showModal();
  $('pickFind').focus();
});
$('pickFind').addEventListener('input', showPicker);
$('pickFind').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  $('pickList').querySelector('button')?.click();
});

$('goLive').addEventListener('click', () => analyseShot(chart.picture()));

/* ---------- Start ---------- */

async function loadMarkets() {
  const m = await call('/api/trading/markets');
  groups = m.groups;
  anyShare = m.anySymbol;
  if (m.problem) $('source').textContent = `${m.problem} Forex and synthetic charts are missing for now. Reload to try again.`;
}

async function startLive() {
  if (started || $('chart').hidden) return;
  started = true;
  try {
    await loadMarkets();
    showWatch();
    open(want.id ?? (find(starters[0]) ? starters[0] : groups[0].symbols[0].id));
  } catch (err) {
    started = false;
    $('source').textContent = `${err.message} Open this page again to retry.`;
  }
}

// Strategy cards tilt towards the pointer.
$('library').addEventListener('pointermove', (e) => {
  const card = e.target.closest('.card');
  if (!card || e.pointerType === 'touch') return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 12}deg`);
  card.style.setProperty('--rx', `${(0.5 - (e.clientY - r.top) / r.height) * 10}deg`);
});
$('library').addEventListener('pointerout', (e) => {
  const card = e.target.closest('.card');
  if (card && !card.contains(e.relatedTarget)) card.style.cssText = '';
});

chart.studies(active);
setupLibrary(strategies);
setupResearch();
setupJournal();
setupRisk();
setupSnr();
setupAfo();
setupFundamentals();
showPictures();
setupAnalyse();

call('/api/trading/status').then((status) => {
  const off = status.here === false ? 'This tool is not available in your country.' : 'This tool is not switched on yet. Please check back soon.';
  const limit = !status.perDay ? '' : ` Each visitor gets ${status.perDay} free requests a day, counting follow-up questions and research.`;
  analyseReady(status.ready, off);
  researchReady(status.ready, off);
  if (!status.ready) {
    $('privacy').textContent = off;
    return;
  }
  // Plero does the talking, but people are still told who else receives what they send.
  const gemini = status.ai === 'gemini';
  const more = (text) => h('details', {}, h('summary', {}, 'How Plero handles what you send'), h('p', {}, text));
  $('privacy').replaceChildren(`Crop out your name, account number and balance first. For adults aged 18 and over.${limit}`, more(gemini
    ? 'Plero does not keep your screenshots. It uses Google Gemini to read them, and Google may keep them, have people review them and use them to improve its products. Readings are made by computer and can be wrong.'
    : 'Plero does not keep your screenshots. It sends them to Claude, made by Anthropic, to be read. Readings are made by computer and can be wrong.'));
  $('askPrivacy').replaceChildren('Leave out personal details.', more(gemini
    ? 'Answers are written by computer with Google Gemini, from general knowledge and today\'s fundamentals, not a live web search. They can be out of date or wrong. Google may keep and review what you type.'
    : 'Answers are written by computer with Claude, made by Anthropic, which searches the web and lists its sources. They can be wrong.'));
}).catch(() => {
  // The server checks every request anyway, so let the visitor try.
  analyseReady(true);
  researchReady(true);
});
