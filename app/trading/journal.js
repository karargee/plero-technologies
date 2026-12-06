// The trade journal: write a trade down, say how it ended, keep a copy on the phone.
import { $, go, call, host, h, svg, price, tone, size, keep, remember, position, deleteButton, download, kv } from './ui.js';
import { tradeCard } from './tradecard.js';
import { newTrade, closeTrade, follow, insights, summary, toCsv, fromCsv, merge } from '../../shared/trading/journal.js';
import { changesBetween, pullJournal, pushChanges } from '../../shared/trading/sync.js';

let trades = remember('journal', []);
let shown = 'all';
const lives = new Map(); // how each open trade is doing, from live prices
let account = null; // { sb, id, email } while someone is signed in

/** Called by the page when someone signs in or out. Their journal then lives in their Plero account too. */
export async function connectJournal(sb, user) {
  account = user ? { sb, id: user.id, email: user.email } : null;
  showSafety();
  if (!account) return;
  try {
    trades = await pullJournal(sb, user.id, remember('journal', trades));
    keep('journal-copied', true);
    render();
  } catch (err) {
    say('j-status', `Your account could not be reached, so the journal is only in this browser for now. ${err.message}`, true);
  }
}

function showSafety() {
  const box = $('j-safe');
  if (!box) return;
  box.textContent = account
    ? `Your trades are saved to your Plero account (${account.email}), so they are on every phone and computer you sign in on. You can still save a copy to your phone.`
    : 'Your trades are saved in this browser, on this device only. Clearing your browser deletes them, and an iPhone can clear them after a week without a visit. Sign in to keep them in your Plero account on every device, or save a copy often.';
}

// Another tab may have saved since, so each change starts from what is stored.
function change(fn) {
  const before = remember('journal', trades);
  const next = fn(before);
  if (!keep('journal', next) && !account) throw new Error('This browser is blocking storage, so it could not be saved.');
  if (account) {
    const { put, gone } = changesBetween(before, next);
    pushChanges(account.sb, account.id, put, gone).catch((err) => say('j-status', `Saved in this browser, but not yet in your account: ${err.message}`, true));
  }
  trades = next;
  keep('journal-copied', false);
  navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear it
  render();
}

const num = (id) => Number($(id).value);
const chosen = (name) => $('plan').elements[name].value;
const say = (id, text, bad) => { $(id).className = bad ? 'hint error' : 'hint'; $(id).textContent = text; };
const money = (n, currency) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${currency}${Math.abs(n).toLocaleString('en-US', Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ---------- The optional trade size helper ---------- */

function plan() {
  const [entry, stop, target] = ['p-entry', 'p-stop', 'p-target'].map(num);
  const buy = chosen('side') === 'long';
  const risk = (entry - stop) * (buy ? 1 : -1);
  const gain = (target - entry) * (buy ? 1 : -1);
  if (!(entry > 0 && stop > 0 && target > 0)) return { wait: 'Fill in the three prices to see your trade size.' };
  if (risk <= 0 || gain <= 0) return { wait: buy ? 'When you buy, the stop loss goes below your entry and the take profit above it.' : 'When you sell, the stop loss goes above your entry and the take profit below it.' };
  return { r: gain / risk, at: position($('p-market').value.trim().toUpperCase(), risk) };
}

function showPlan() {
  $('p-money').hidden = chosen('outcome') === 'open';
  $('p-amount-label').textContent = chosen('outcome') === 'lost' ? 'How much did you lose?' : 'How much did you win?';
  const p = plan();
  if (p.wait) return $('p-out').replaceChildren(h('p', { class: 'hint' }, p.wait));
  const cash = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  $('p-out').replaceChildren(p.at ? kv([
    ['If it loses', `−${cash(p.at.cash)}`, 'down'],
    ['If it wins', `+${cash(p.at.cash * p.r)}`, 'up'],
    ['Trade size', p.at.text],
  ]) : h('p', { class: 'hint' }, 'Fill in your account size and risk to see your trade size.'),
  h('p', { class: 'hint' }, `${p.at?.currency ? `This assumes your account is in ${p.at.currency}.` : 'This assumes your account is in the same currency as the price.'} Check the size on your broker before you trade.`));
}

/* ---------- Results ---------- */

// The running total, one step for each finished trade.
function curve(closed) {
  const currency = closed[0].currency;
  const W = Math.max(240, ($('stats').clientWidth || 840) - 42); // real width, so the text keeps its size
  const H = 150, left = 8, right = 8, top = 12, bottom = 24;
  let sum = 0;
  const values = [0, ...closed.map((t) => (sum += t.money))];
  const hi = Math.max(...values);
  const span = hi - Math.min(...values) || 1;
  const x = (i) => left + (i * (W - left - right)) / (values.length - 1);
  const y = (v) => top + ((hi - v) / span) * (H - top - bottom);
  const label = (X, t, anchor) => svg('text', { x: X, y: H - 5, fill: 'var(--soft)', 'font-size': 13, 'text-anchor': anchor }, t);
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Running total, now ${money(sum, currency)}` },
    svg('line', { x1: left, x2: W - right, y1: y(0), y2: y(0), stroke: 'var(--line)', 'stroke-width': 1 }),
    svg('polyline', { points: values.map((v, i) => `${x(i)},${y(v)}`).join(' '), fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }),
    svg('circle', { cx: x(values.length - 1), cy: y(sum), r: 5, fill: 'var(--accent)' }),
    label(left, 'First trade', 'start'), label(W - right, 'Latest', 'end'));
}

const states = {
  won: ['Take profit reached', 'won'], lost: ['Stop loss reached', 'lost'], running: ['Open now', 'running'], waiting: ['Waiting for the entry price', 'waiting'],
};

function ending(t) {
  const live = lives.get(t.id);
  const over = live?.state === 'won' || live?.state === 'lost';
  // A fair guess at the money, from the risk set in the trade size helper. The trader can change it.
  const guess = over && size.account * size.risk > 0 ? ((size.account * size.risk) / 100) * Math.abs(live.r) : '';
  const input = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: guess && Number(guess.toFixed(2)), placeholder: `Amount in ${t.currency}`, 'aria-label': `How much you won or lost on ${t.market}` });
  const problem = h('p', { class: 'hint error', role: 'alert' });
  const end = (outcome) => {
    try {
      change((all) => all.map((x) => (x.id === t.id ? closeTrade(x, outcome, input.value) : x)));
    } catch (err) {
      problem.textContent = err.message;
      input.focus();
    }
  };
  return h('div', { class: 'ending' }, h('p', {}, over ? `Price reached your ${live.state === 'won' ? 'take profit' : 'stop loss'}. Check the amount, then press ${live.state === 'won' ? 'Won' : 'Lost'}.` : 'Finished? Type the amount, then press Won or Lost.'),
    h('div', {}, input,
      h('button', { class: 'btn won', type: 'button', onclick: () => end('won') }, 'Won'),
      h('button', { class: 'btn lost', type: 'button', onclick: () => end('lost') }, 'Lost')), problem);
}

// Where the live price is between the stop loss and the take profit.
function track(t, live) {
  const at = (p) => Math.min(100, Math.max(0, (100 * (p - t.stop)) / (t.target - t.stop)));
  return h('div', { class: 'track3', role: 'img', 'aria-label': `Price ${price(live.last)}, between the stop loss ${price(t.stop)} and the take profit ${price(t.target)}` },
    h('i', { style: `width:${at(t.entry)}%` }), h('b', { style: `left:${at(live.last)}%` }), h('span', {}, `SL ${price(t.stop)}`), h('span', {}, `Now ${price(live.last)}`), h('span', {}, `TP ${price(t.target)}`));
}

function item(t) {
  const live = !t.closed && lives.get(t.id);
  const view = remember('journal-pictures', {})[t.id];
  const prices = [['Entry', t.entry], ['Stop loss', t.stop], ['Take profit', t.target]].filter(([, p]) => p).map(([k, p]) => `${k} ${price(p)}`).join(', ');
  const picture = h('div', {});
  return h('li', { class: `panel trade ${t.closed ? (t.money > 0 ? 'good' : 'poor') : 'open'}` },
    h('div', { class: 'trade-top' },
      h('div', {}, h('b', {}, t.market), h('span', { class: `badge ${t.side}` }, t.side === 'long' ? 'Buy' : 'Sell'), t.grade && h('span', { class: 'badge' }, `Grade ${t.grade}`)),
      t.closed ? h('strong', { class: tone(t.money) }, money(t.money, t.currency)) : h('span', { class: `badge now ${live?.state ?? ''}` }, live ? states[live.state][0] : 'Still open')),
    h('p', { class: 'hint' }, new Date(t.date).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }), (t.method || t.frame) && `. ${[t.method, t.frame].filter(Boolean).join(', ')}`, prices && `. ${prices}`),
    live && [track(t, live), live.state === 'running' && h('p', { class: tone(live.r) }, `${live.r >= 0 ? 'Ahead' : 'Behind'} by ${Math.abs(live.r).toFixed(1)} times what you risk.`)],
    t.note && h('p', {}, t.note),
    view && h('details', { ontoggle: (e) => { if (e.target.open && !picture.childElementCount) { try { picture.append(tradeCard(view, { quiet: true })); } catch { picture.textContent = 'This picture could not be drawn.'; } } } }, h('summary', {}, 'See the picture'), picture),
    !t.closed && ending(t),
    deleteButton(() => { change((all) => all.filter((x) => x.id !== t.id)); forget(t.id); }));
}

// The last five weeks, one square for each day.
function calendar(days, currency) {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7) - 28);
  const most = Math.max(...[...days.values()].map(Math.abs), 1);
  return h('div', { class: 'cal' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('small', {}, d)), Array.from({ length: 35 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const v = days.get(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    const name = d.toLocaleDateString([], { day: 'numeric', month: 'short' });
    return h('div', { class: `${v > 0 ? 'gain' : v < 0 ? 'loss' : ''} ${d > today ? 'later' : ''}`, style: v ? `--v:${(25 + (60 * Math.abs(v)) / most).toFixed(0)}%` : undefined, title: v === undefined ? name : `${name}: ${money(v, currency)}` }, h('span', {}, d.getDate()), v !== undefined && h('b', {}, money(v, currency)));
  }));
}

function board(a) {
  const open = trades.filter((t) => !t.closed).length;
  if (!a) return [h('section', { class: 'panel' }, h('h2', {}, open ? `${open} open ${open === 1 ? 'trade' : 'trades'}` : 'Your results will show here'), h('p', { class: 'hint' }, open ? 'When one ends, press Won or Lost under it. Your win rate, total and best markets will show here.' : 'Save a trade from Check my trade with one tap, or add one yourself. Then you will see your win rate, your total and what works for you.'))];
  const tile = (k, v, more, cls) => h('div', {}, h('dt', {}, k), h('dd', { class: cls }, v), h('small', {}, more));
  const { totals, closed } = summary(trades);
  return [
    h('section', { class: 'panel' }, h('h2', {}, 'Your results'),
      h('dl', { class: 'tiles' },
        tile('Total', money(a.total, a.currency), totals.length > 1 ? `Also ${totals.filter(([c]) => c !== a.currency).map(([c, n]) => money(n, c)).join(', ')}` : `${a.n} finished ${a.n === 1 ? 'trade' : 'trades'}`, tone(a.total)),
        tile('Win rate', `${Math.round(a.rate)}%`, a.need ? `You need ${Math.round(a.need)}% with your average win and loss` : 'Needs at least one win and one loss to compare', a.need ? (a.rate >= a.need ? 'up' : 'down') : ''),
        tile('Average win', a.win ? money(a.win, a.currency) : 'None yet', a.loss ? `Average loss ${money(-a.loss, a.currency)}` : 'No losses yet', ''),
        tile(a.streak > 0 ? 'Wins in a row' : 'Losses in a row', Math.abs(a.streak), a.streak <= -3 ? 'A good time to stop for today' : `${open} still open`, a.streak > 0 ? 'up' : 'down')),
      a.n > 1 && closed.every((t) => t.currency === a.currency) && curve(closed),
      a.n < 30 && h('p', { class: 'hint' }, `${a.n} finished ${a.n === 1 ? 'trade is' : 'trades are'} too few to judge by. Aim for at least 30 done the same way.`)),
  ];
}

function habits(a) {
  const table = (title, rows) => h('section', {}, h('h3', {}, title), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'sr' }, 'Name')), ['Trades', 'Won', 'Total'].map((x) => h('th', { class: 'n' }, x)))),
    h('tbody', {}, rows.slice(0, 8).map((g) => h('tr', {}, h('td', {}, g.name), h('td', { class: 'n' }, g.n), h('td', { class: 'n' }, `${Math.round((100 * g.won) / g.n)}%`), h('td', { class: `n ${tone(g.total)}` }, money(g.total, a.currency))))))));
  return [
    h('section', { class: 'panel' }, h('h2', {}, 'Last five weeks'), calendar(a.days, a.currency)),
    h('section', { class: 'panel what' }, table('What works for you', a.methods), table('By market', a.markets)),
  ];
}

function render() {
  const a = insights(trades);
  $('stats').replaceChildren(...board(a));
  $('habits').replaceChildren(...(a ? habits(a) : []));
  const want = { all: () => true, open: (t) => !t.closed, won: (t) => t.closed && t.money > 0, lost: (t) => t.closed && t.money < 0 }[shown];
  const list = trades.filter(want);
  for (const b of $('j-show').children) {
    b.setAttribute('aria-pressed', String(b.value === shown));
    b.textContent = `${{ all: 'All', open: 'Open', won: 'Won', lost: 'Lost' }[b.value]} ${trades.filter({ all: () => true, open: (t) => !t.closed, won: (t) => t.closed && t.money > 0, lost: (t) => t.closed && t.money < 0 }[b.value]).length}`;
  }
  $('j-show').hidden = !trades.length;
  $('trades').replaceChildren(...(list.length ? list.map(item) : [h('li', { class: 'panel' }, h('p', { class: 'hint' }, trades.length ? 'No trades like that.' : 'No trades yet.'))]));
  $('j-save').disabled = $('j-share').disabled = !trades.length;
  if (!account) say('j-status', trades.length && !remember('journal-copied', false) ? 'You have changes that are not in a saved copy yet.' : '');
  // The page shows how many are open beside the word Journal.
  window.dispatchEvent(new CustomEvent('plero-journal', { detail: trades.filter((t) => !t.closed).length }));
}

/* ---------- Following open trades on live prices ---------- */

const spans = { '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000 };

export async function followTrades() {
  if ($('journal').hidden || !host.isConnected || document.hidden) return;
  const open = trades.filter((t) => !t.closed && t.symbol && t.entry && t.stop && t.target).slice(0, 12);
  let changed = false;
  await Promise.all(open.map(async (t) => {
    const age = Date.now() - Date.parse(t.date);
    // The finest candles that reach back to the start of the trade.
    const frame = age < 3 * 86_400_000 ? '15m' : age < 12 * 86_400_000 ? '1h' : '4h';
    try {
      const d = await call(`/api/trading/candles?${new URLSearchParams({ symbol: t.symbol, frame })}`);
      const now = follow(t, d.candles, spans[frame]);
      const old = lives.get(t.id);
      if (now && (old?.state !== now.state || old.last !== now.last)) {
        lives.set(t.id, now);
        changed = true;
      }
    } catch { /* it keeps what it last knew, and tries again in a minute */ }
  }));
  // Never redraw while someone is typing an amount.
  if (changed && !$('trades').querySelector('input:focus')) render();
}

/* ---------- Saving from a picture, in one tap ---------- */

const forget = (id) => {
  const all = remember('journal-pictures', {});
  delete all[id];
  keep('journal-pictures', all);
};

export function saveTrade(t, view) {
  const trade = newTrade({ ...t, outcome: 'open', currency: remember('currency', '$') });
  change((all) => [trade, ...all]);
  if (view) {
    // Pictures take room, so only the newest are kept. The trades themselves are never dropped.
    const all = { [trade.id]: view, ...remember('journal-pictures', {}) };
    if (!keep('journal-pictures', Object.fromEntries(Object.entries(all).slice(0, 25)))) keep('journal-pictures', { [trade.id]: view });
  }
  return trade;
}

/** A button that saves at once, then leads to the journal. */
export function saveButton(make, view) {
  let saved = false;
  const b = h('button', {
    class: 'btn main', type: 'button',
    onclick: () => {
      if (saved) {
        go('journal');
        return;
      }
      try {
        saveTrade(make(), view);
        saved = true;
        b.textContent = 'Saved. Open my journal';
        b.classList.add('done');
      } catch (err) {
        b.textContent = err.message;
      }
    },
  }, 'Save to my journal');
  return b;
}

/* ---------- A copy on the phone ---------- */

const copy = () => new File([toCsv(trades)], `plero-journal-${new Date().toISOString().slice(0, 10)}.csv`, { type: 'text/csv' });
const copied = (text) => { keep('journal-copied', true); say('j-status', text); };

function save() {
  const file = copy();
  download(file);
  copied(`Saved as ${file.name}. Look in Downloads or Files. It opens in Excel and Google Sheets.`);
}

async function share() {
  try {
    await navigator.share({ files: [copy()], title: 'My trade journal' });
    copied('Shared. Keep that file, because you can load it again here.');
  } catch (err) {
    if (err.name !== 'AbortError') say('j-status', 'This browser could not share it. Press Save to my phone instead.', true);
  }
}

async function load(e) {
  const [file] = e.target.files;
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 3_000_000) throw new Error('That file is too large to be a journal.');
    const loaded = fromCsv(await file.text());
    const before = trades.length;
    change((all) => merge(all, loaded));
    const added = trades.length - before;
    say('j-status', added ? `Loaded ${added} ${added === 1 ? 'trade' : 'trades'}.` : 'Those trades are already here.');
  } catch (err) {
    say('j-status', err.message, true);
  }
}

/* ---------- Start ---------- */

// Opens the journal with whatever is already known about the trade.
export function planTrade({ market, side = 'long', entry = '', stop = '', target = '', note = '' }) {
  $('p-market').value = market;
  $(side === 'short' ? 'p-short' : 'p-long').checked = true;
  $('p-open').checked = true;
  $('p-entry').value = entry;
  $('p-stop').value = stop;
  $('p-target').value = target;
  $('p-note').value = note;
  $('p-more').open = true;
  $('j-add').open = true;
  say('p-status', '');
  go('journal');
  showPlan();
}

export function setupJournal() {
  new ResizeObserver(() => requestAnimationFrame(() => {
    // Only the line is redrawn, so a half-typed amount is kept.
    const old = $('stats').querySelector('svg');
    if (old && !$('journal').hidden) old.replaceWith(curve(summary(trades).closed));
  })).observe($('journal'));
  $('p-account').value = size.account;
  $('p-risk').value = size.risk;
  $('p-currency').value = remember('currency', '$');
  $('plan').addEventListener('input', () => {
    size.account = num('p-account') || 0;
    size.risk = num('p-risk') || 0;
    keep('size', size);
    keep('currency', $('p-currency').value);
    showPlan();
  });
  $('plan').addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      const value = (id) => $(id).value;
      const t = newTrade({
        market: value('p-market'), side: chosen('side'), outcome: chosen('outcome'), amount: value('p-amount'), currency: value('p-currency'),
        note: value('p-note'), entry: value('p-entry'), stop: value('p-stop'), target: value('p-target'), units: plan().at?.units,
      });
      change((all) => [t, ...all]);
      for (const id of ['p-market', 'p-amount', 'p-entry', 'p-stop', 'p-target', 'p-note']) $(id).value = '';
      $('p-open').checked = true;
      $('p-more').open = false;
      $('j-add').open = false;
      $('trades').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      showPlan();
      say('p-status', 'Added to your journal.');
    } catch (err) {
      say('p-status', err.message, true);
    }
  });
  $('j-save').addEventListener('click', save);
  $('j-share').addEventListener('click', share);
  $('j-load').addEventListener('change', load);
  $('j-share').hidden = !navigator.canShare?.({ files: [new File(['x'], 'x.csv', { type: 'text/csv' })] });
  if (!matchMedia('(pointer: coarse)').matches) $('j-save').textContent = 'Save to my computer';
  for (const b of $('j-show').children) b.addEventListener('click', () => { shown = b.value; render(); });
  $('j-add').open = !trades.length;
  setInterval(followTrades, 60_000);
  showPlan();
  render();
}
