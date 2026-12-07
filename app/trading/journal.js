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
  const W = Math.max(260, ($('stats').clientWidth || 840) - 56); // real width, so the text keeps its size
  const H = 170, left = 4, right = 10, top = 14, bottom = 26;
  let sum = 0;
  const values = [0, ...closed.map((t) => (sum += t.money))];
  const hi = Math.max(...values, 0);
  const lo = Math.min(...values, 0);
  const span = hi - lo || 1;
  const x = (i) => left + (i * (W - left - right)) / (values.length - 1);
  const y = (v) => top + ((hi - v) / span) * (H - top - bottom);
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const colour = sum >= 0 ? '#5fe3bd' : '#ff8a78';
  const id = `g${Math.random().toString(36).slice(2, 8)}`;
  const label = (X, t, anchor) => svg('text', { x: X, y: H - 6, fill: 'rgb(255 255 255 / .55)', 'font-size': 12.5, 'text-anchor': anchor }, t);
  return svg('svg', { class: 'curve', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Running total, now ${money(sum, currency)}` },
    svg('defs', {}, svg('linearGradient', { id, x1: 0, x2: 0, y1: 0, y2: 1 }, svg('stop', { offset: '0%', 'stop-color': colour, 'stop-opacity': 0.42 }), svg('stop', { offset: '100%', 'stop-color': colour, 'stop-opacity': 0 }))),
    svg('line', { x1: left, x2: W - right, y1: y(0), y2: y(0), stroke: 'rgb(255 255 255 / .22)', 'stroke-width': 1, 'stroke-dasharray': '4 5' }),
    svg('polygon', { points: `${x(0)},${y(0)} ${line} ${x(values.length - 1)},${y(0)}`, fill: `url(#${id})` }),
    svg('polyline', { class: 'draw', points: line, fill: 'none', stroke: colour, 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
    values.length <= 40 && values.slice(1).map((v, k) => svg('circle', { cx: x(k + 1), cy: y(v), r: 3, fill: closed[k].money > 0 ? '#5fe3bd' : '#ff8a78' })),
    svg('circle', { cx: x(values.length - 1), cy: y(sum), r: 6, fill: colour, stroke: '#fff', 'stroke-width': 2 }),
    label(left, 'First trade', 'start'), label(W - right, 'Latest', 'end'));
}

// The win rate as a ring, with a mark where it needs to be.
function ring(rate, need) {
  const R = 46, C = 2 * Math.PI * R;
  const mark = need ? (need / 100) * 360 - 90 : null;
  return svg('svg', { class: 'ring', viewBox: '0 0 120 120', role: 'img', 'aria-label': `Win rate ${Math.round(rate)}%${need ? `, needs ${Math.round(need)}%` : ''}` },
    svg('circle', { cx: 60, cy: 60, r: R, fill: 'none', stroke: 'rgb(255 255 255 / .14)', 'stroke-width': 11 }),
    svg('circle', { class: 'arc', cx: 60, cy: 60, r: R, fill: 'none', stroke: need && rate < need ? '#ff8a78' : '#5fe3bd', 'stroke-width': 11, 'stroke-linecap': 'round', 'stroke-dasharray': `${(C * rate) / 100} ${C}`, transform: 'rotate(-90 60 60)' }),
    mark !== null && svg('line', { x1: 60 + 36 * Math.cos((mark * Math.PI) / 180), y1: 60 + 36 * Math.sin((mark * Math.PI) / 180), x2: 60 + 58 * Math.cos((mark * Math.PI) / 180), y2: 60 + 58 * Math.sin((mark * Math.PI) / 180), stroke: '#ffd479', 'stroke-width': 3, 'stroke-linecap': 'round' }),
    svg('text', { x: 60, y: 60, 'text-anchor': 'middle', fill: '#fff', 'font-size': 26, 'font-weight': 700, 'font-family': 'Sora, Inter, sans-serif' }, `${Math.round(rate)}%`),
    svg('text', { x: 60, y: 80, 'text-anchor': 'middle', fill: 'rgb(255 255 255 / .6)', 'font-size': 11 }, 'won'));
}

const initials = (name) => (String(name).match(/[A-Z0-9]/gi) ?? ['?']).slice(0, 2).join('').toUpperCase();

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
  const prices = [['Entry', t.entry], ['SL', t.stop], ['TP', t.target]].filter(([, p]) => p);
  const picture = h('div', {});
  const state = t.closed ? (t.money > 0 ? 'good' : 'poor') : 'open';
  return h('li', { class: `panel trade ${state}` },
    h('div', { class: 'trade-top' },
      h('span', { class: `mark ${t.side}` }, initials(t.market)),
      h('div', { class: 'who' },
        h('b', {}, t.market),
        h('div', { class: 'chips' },
          h('span', { class: `badge ${t.side}` }, t.side === 'long' ? '▲ Buy' : '▼ Sell'),
          t.method && h('span', { class: 'chip' }, t.method),
          t.frame && h('span', { class: 'chip' }, t.frame),
          t.grade && h('span', { class: `chip g${t.grade}` }, `Grade ${t.grade}`))),
      t.closed ? h('strong', { class: `pl ${tone(t.money)}` }, money(t.money, t.currency)) : h('span', { class: `badge now ${live?.state ?? ''}` }, live ? states[live.state][0] : 'Still open')),
    h('div', { class: 'facts' },
      h('span', {}, new Date(t.date).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })),
      prices.map(([k, p]) => h('span', {}, h('small', {}, k), ` ${price(p)}`))),
    live && [track(t, live), live.state === 'running' && h('p', { class: tone(live.r) }, `${live.r >= 0 ? 'Ahead' : 'Behind'} by ${Math.abs(live.r).toFixed(1)} times what you risk.`)],
    t.note && h('p', { class: 'note' }, t.note),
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
  if (!a) {
    return [h('section', { class: 'jhero empty' },
      h('div', {}, h('span', { class: 'eyebrow' }, 'Your trade journal'),
        h('h2', {}, open ? `${open} open ${open === 1 ? 'trade' : 'trades'}` : 'Every trade, in one place'),
        h('p', {}, open ? 'When one ends, press Won or Lost under it. Your total, win rate and best markets will appear here.' : 'Save a trade from Check my trade with one tap, or add one yourself. You will see your total, your win rate and what really works for you.'),
        h('div', { class: 'actions' }, h('a', { class: 'btn main', href: '/trading', 'data-go': 'analyse' }, 'Check a trade'), h('button', { class: 'btn ghost', type: 'button', onclick: () => { $('j-add').open = true; $('p-market').focus(); } }, 'Add a trade'))),
      svg('svg', { class: 'art', viewBox: '0 0 200 120', 'aria-hidden': 'true' },
        [[18, 70, 30], [44, 54, 46], [70, 62, 38], [96, 38, 62], [122, 46, 54], [148, 22, 78], [174, 30, 70]].map(([X, Y, ht], k) => svg('rect', { x: X, y: Y, width: 14, height: ht, rx: 4, fill: k % 3 === 2 ? 'rgb(255 138 120 / .8)' : 'rgb(95 227 189 / .85)' })),
        svg('polyline', { points: '10,96 40,80 70,86 100,58 130,64 160,36 190,28', fill: 'none', stroke: '#fff', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0.85 })))];
  }
  const { totals, closed } = summary(trades);
  const mine = closed.filter((t) => t.currency === a.currency);
  const won = mine.filter((t) => t.money > 0).reduce((s, t) => s + t.money, 0);
  const lost = -mine.filter((t) => t.money < 0).reduce((s, t) => s + t.money, 0);
  const best = mine.reduce((b, t) => (t.money > (b?.money ?? -Infinity) ? t : b), null);
  const stat = (k, v, cls = '') => h('div', {}, h('dt', {}, k), h('dd', { class: cls }, v));
  return [
    h('section', { class: 'jhero' },
      h('div', { class: 'jhero__top' },
        h('div', { class: 'big' },
          h('span', { class: 'eyebrow' }, 'Your results'),
          h('strong', { class: a.total >= 0 ? 'pos' : 'neg' }, money(a.total, a.currency)),
          h('p', {}, `${a.n} finished ${a.n === 1 ? 'trade' : 'trades'}${open ? ` · ${open} open` : ''}${totals.length > 1 ? ` · also ${totals.filter(([c]) => c !== a.currency).map(([c, n]) => money(n, c)).join(', ')}` : ''}`)),
        h('div', { class: 'rate' }, ring(a.rate, a.need), h('p', {}, a.need ? (a.rate >= a.need ? `Above the ${Math.round(a.need)}% you need` : `Below the ${Math.round(a.need)}% you need`) : 'Needs a win and a loss to compare'))),
      a.n > 1 && closed.every((t) => t.currency === a.currency) && curve(closed),
      h('dl', { class: 'jstats' },
        stat('Average win', a.win ? money(a.win, a.currency) : '–', 'pos'),
        stat('Average loss', a.loss ? money(-a.loss, a.currency) : '–', 'neg'),
        stat('Profit factor', lost ? (won / lost).toFixed(2) : won ? '∞' : '–'),
        stat('Best trade', best && best.money > 0 ? money(best.money, a.currency) : '–', 'pos'),
        stat(a.streak > 0 ? 'Wins in a row' : 'Losses in a row', String(Math.abs(a.streak)), a.streak > 0 ? 'pos' : 'neg')),
      (a.n < 30 || a.streak <= -3) && h('p', { class: 'jhero__note' }, a.streak <= -3 ? 'Three losses in a row. A good time to stop for today and come back fresh.' : `${a.n} finished ${a.n === 1 ? 'trade is' : 'trades are'} too few to judge by. Aim for at least 30 done the same way.`)),
  ];
}

function habits(a) {
  const bars = (title, rows) => {
    const most = Math.max(...rows.map((g) => Math.abs(g.total)), 1);
    return h('section', {}, h('h3', {}, title), h('ul', { class: 'hbars' }, rows.slice(0, 8).map((g) => h('li', {},
      h('div', { class: 'hb-top' }, h('b', {}, g.name), h('span', { class: `num ${tone(g.total)}` }, money(g.total, a.currency))),
      h('div', { class: 'hb-track' }, h('i', { class: g.total >= 0 ? 'gain' : 'loss', style: `width:${Math.max(4, (100 * Math.abs(g.total)) / most)}%` })),
      h('small', {}, `${g.n} ${g.n === 1 ? 'trade' : 'trades'} · ${Math.round((100 * g.won) / g.n)}% won`)))));
  };
  return [
    h('section', { class: 'panel' }, h('div', { class: 'split' }, h('h2', {}, 'Last five weeks'), h('div', { class: 'legend2' }, h('span', { class: 'g' }, 'Profit'), h('span', { class: 'l' }, 'Loss'))), calendar(a.days, a.currency)),
    h('section', { class: 'panel what' }, bars('What works for you', a.methods), bars('By market', a.markets)),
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
    const old = $('stats').querySelector('svg.curve');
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
