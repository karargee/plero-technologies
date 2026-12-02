// The trade journal: write a trade down, say how it ended, keep a copy on the phone.
import { $, go, h, svg, price, tone, kv, size, keep, remember, position, deleteButton } from './ui.js';
import { newTrade, closeTrade, summary, toCsv, fromCsv, merge } from '../../shared/trading/journal.js';

let trades = remember('journal', []);

// Another tab may have saved since, so each change starts from what is stored.
function change(fn) {
  const next = fn(remember('journal', trades));
  if (!keep('journal', next)) throw new Error('This browser is blocking storage, so it could not be saved.');
  trades = next;
  keep('journal-copied', false);
  navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear it
  render();
}

const num = (id) => Number($(id).value);
const chosen = (name) => $('plan').elements[name].value;
const say = (id, text, bad) => { $(id).className = bad ? 'hint error' : 'hint'; $(id).textContent = text; };
const money = (n, currency) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${currency}${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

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

function ending(t) {
  const input = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', placeholder: `Amount in ${t.currency}`, 'aria-label': `How much you won or lost on ${t.market}` });
  const problem = h('p', { class: 'hint error', role: 'alert' });
  const end = (outcome) => {
    try {
      change((all) => all.map((x) => (x.id === t.id ? closeTrade(x, outcome, input.value) : x)));
    } catch (err) {
      problem.textContent = err.message;
      input.focus();
    }
  };
  return h('div', { class: 'ending' }, h('p', {}, 'Finished? Type the amount, then press Won or Lost.'),
    h('div', {}, input,
      h('button', { class: 'btn won', type: 'button', onclick: () => end('won') }, 'Won'),
      h('button', { class: 'btn lost', type: 'button', onclick: () => end('lost') }, 'Lost')), problem);
}

function item(t) {
  const prices = [['Entry', t.entry], ['Stop loss', t.stop], ['Take profit', t.target]].filter(([, p]) => p).map(([k, p]) => `${k} ${price(p)}`).join(', ');
  return h('li', { class: 'panel trade' },
    h('div', { class: 'trade-top' },
      h('div', {}, h('b', {}, t.market), h('span', { class: `badge ${t.side}` }, t.side === 'long' ? 'Buy' : 'Sell')),
      t.closed ? h('strong', { class: tone(t.money) }, money(t.money, t.currency)) : h('span', { class: 'badge' }, 'Still open')),
    h('p', { class: 'hint' }, new Date(t.date).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }), prices && `. ${prices}`),
    t.note && h('p', {}, t.note),
    !t.closed && ending(t),
    deleteButton(() => change((all) => all.filter((x) => x.id !== t.id))));
}

function render() {
  const { closed, won, totals } = summary(trades);
  $('stats').className = closed.length ? 'panel' : '';
  $('stats').replaceChildren(...(closed.length ? [
    kv([
      ['Won', won, 'up'],
      ['Lost', closed.length - won, 'down'],
      ['Total', totals.map(([c, n]) => money(n, c)).join(', '), totals.length === 1 ? tone(totals[0][1]) : ''],
    ]),
    ...(closed.length > 1 && totals.length === 1 ? [curve(closed)] : []),
  ] : []));
  $('trades').replaceChildren(...(trades.length ? trades.map(item) : [h('li', { class: 'panel' }, h('h2', {}, 'No trades yet'), h('p', { class: 'hint' }, 'Add your first one. Your wins, losses and total will show here.'))]));
  $('j-save').disabled = $('j-share').disabled = !trades.length;
  say('j-status', trades.length && !remember('journal-copied', false) ? 'You have changes that are not in a saved copy yet.' : '');
}

/* ---------- A copy on the phone ---------- */

const copy = () => new File([toCsv(trades)], `plero-journal-${new Date().toISOString().slice(0, 10)}.csv`, { type: 'text/csv' });
const copied = (text) => { keep('journal-copied', true); say('j-status', text); };

function save() {
  const file = copy();
  const url = URL.createObjectURL(file);
  const link = h('a', { href: url, download: file.name });
  $('journal').append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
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
  showPlan();
  render();
}
