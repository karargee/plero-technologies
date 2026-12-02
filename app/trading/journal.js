// The trade planner and the record of how trades ended.
import { $, go, h, svg, price, signed, tone, cap, kv, size, keep, remember, position, deleteButton } from './ui.js';
import { newTrade, closeTrade } from '../../shared/trading/journal.js';

let trades = remember('journal', []);
// Another tab may have saved since, so each change starts from what is stored.
function change(fn) {
  const next = fn(remember('journal', trades));
  if (!keep('journal', next)) throw new Error('This browser is blocking storage, so the journal could not be saved.');
  trades = next;
  render();
}
const num = (id) => Number($(id).value);
const side = () => ($('p-long').checked ? 'long' : 'short');
const fail = (el, text) => { el.className = 'hint wide error'; el.textContent = text; };

function plan() {
  const [entry, stop, target] = ['p-entry', 'p-stop', 'p-target'].map(num);
  const sign = side() === 'long' ? 1 : -1;
  const risk = (entry - stop) * sign;
  const gain = (target - entry) * sign;
  if (!(entry > 0 && stop > 0 && target > 0)) return { wait: 'Fill in the prices to see the size and the odds you need.' };
  if (risk <= 0 || gain <= 0) return { wait: side() === 'long' ? 'For a long, the stop goes below the entry and the target above it.' : 'For a short, the stop goes above the entry and the target below it.' };
  return { r: gain / risk, at: position($('p-market').value.trim().toUpperCase(), risk) };
}

function showPlan() {
  const p = plan();
  if (p.wait) return $('p-out').replaceChildren(h('p', { class: 'hint' }, p.wait));
  const cash = p.at && p.at.cash.toLocaleString('en-US', { maximumFractionDigits: 2 });
  $('p-out').replaceChildren(kv([
    ['Reward for risk', `${p.r.toFixed(2)}R`],
    ['Win rate to break even', `${(100 / (1 + p.r)).toFixed(0)}%`],
    ['Amount at risk', cash ?? 'Set account'],
    ['Position', p.at?.text ?? 'Set account'],
  ]), h('p', { class: 'hint' }, `Before costs. ${p.at?.currency ? `Assumes the account is in ${p.at.currency}, so convert first if it is not.` : 'Assumes your account is in the same currency as the price. Contract sizes differ, so check your broker.'}`));
}

// Cumulative result in R, one step per closed trade.
function curve(closed) {
  const W = Math.max(260, ($('stats').clientWidth || 840) - 42); // real width, so the text keeps its size
  const H = 190, left = 44, right = 60, top = 14, bottom = 26;
  let sum = 0;
  const values = [0, ...closed.map((t) => (sum += t.r))];
  const lo = Math.min(...values), hi = Math.max(...values);
  const span = hi - lo || 1;
  const x = (i) => left + (i * (W - left - right)) / (values.length - 1);
  const y = (v) => top + ((hi - v) / span) * (H - top - bottom);
  const text = (X, Y, t, anchor = 'start', fill = 'var(--soft)') => svg('text', { x: X, y: Y, fill, 'font-size': 13, 'text-anchor': anchor }, t);
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Running total, now ${signed(sum, 1)}R` },
    svg('line', { x1: left, x2: W - right, y1: y(0), y2: y(0), stroke: 'var(--line)', 'stroke-width': 1 }),
    text(left - 8, y(0) + 4, '0R', 'end'),
    svg('polyline', { points: values.map((v, i) => `${x(i)},${y(v)}`).join(' '), fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round' }),
    values.map((v, i) => {
      const dot = svg('circle', { cx: x(i), cy: y(v), r: i === values.length - 1 ? 5 : 8, fill: i === values.length - 1 ? 'var(--accent)' : 'transparent' });
      dot.append(svg('title', {}, i ? `${closed[i - 1].market}: ${signed(closed[i - 1].r, 1)}R, total ${signed(v, 1)}R` : 'Start'));
      return dot;
    }),
    text(x(values.length - 1) + 10, y(sum) + 5, `${signed(sum, 1)}R`, 'start', 'var(--ink)'),
    text(left, H - 6, 'First trade'), text(W - right, H - 6, 'Latest', 'end'));
}

function render() {
  const closed = trades.filter((t) => t.closed).sort((a, b) => a.closed.localeCompare(b.closed));
  const total = closed.reduce((s, t) => s + t.r, 0);
  const wins = closed.filter((t) => t.r > 0).length;
  $('stats').className = closed.length ? 'panel' : '';
  $('stats').replaceChildren(...(closed.length ? [
    kv([
      ['Closed trades', closed.length],
      ['Win rate', `${Math.round((100 * wins) / closed.length)}%`],
      ['Average result', `${signed(total / closed.length)}R`, tone(total)],
      ['Total', `${signed(total, 1)}R`, tone(total)],
    ]),
    closed.length > 1 ? curve(closed) : '',
    closed.length < 30 ? h('p', { class: 'hint' }, 'Under 30 trades, luck can easily outweigh skill in these figures.') : '',
  ].filter(Boolean) : []));

  if (!trades.length) {
    $('trades').className = 'panel';
    return $('trades').replaceChildren(h('h2', {}, 'No trades yet'), h('p', { class: 'hint' }, 'Plan one on this page, or press Plan this trade on a chart or setup. Win rate, average result and your running total appear after the first one is closed.'));
  }
  $('trades').className = 'panel scroll';
  $('trades').replaceChildren(h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Market'), h('th', {}, 'Side'), ['Entry', 'Stop', 'Target', 'Plan'].map((x) => h('th', { class: 'n' }, x)), h('th', {}, 'Result'), h('th', {}, h('span', { class: 'sr' }, 'Delete')))),
    h('tbody', {}, trades.map((t) => h('tr', {},
      h('td', {}, h('b', {}, t.market), h('small', {}, `${new Date(t.date).toLocaleDateString()}${t.note ? `. ${t.note}` : ''}`)),
      h('td', {}, h('span', { class: `badge ${t.side}` }, cap(t.side))),
      [t.entry, t.stop, t.target].map((p) => h('td', { class: 'n' }, price(p))),
      h('td', { class: 'n' }, `${t.planned.toFixed(1)}R`),
      h('td', {}, t.closed
        ? [h('b', { class: tone(t.r) }, `${signed(t.r)}R`), h('small', {}, `Out at ${price(t.exit)}`)]
        : h('form', { onsubmit: (e) => finish(e, t) }, h('input', { type: 'number', min: 0, step: 'any', required: true, placeholder: 'Exit price', 'aria-label': `Exit price for ${t.market}` }), h('button', { class: 'btn' }, 'Close trade'))),
      h('td', {}, deleteButton(() => change((all) => all.filter((x) => x.id !== t.id)))))))));
}

function finish(e, t) {
  e.preventDefault();
  const form = e.target;
  try {
    const exit = Number(form.elements[0].value);
    change((all) => all.map((x) => (x.id === t.id ? closeTrade(x, exit) : x)));
  } catch (err) {
    form.querySelector('.error')?.remove();
    form.append(h('span', { class: 'error' }, err.message));
  }
}

// Opens the planner with whatever is already known about the trade.
export function planTrade({ market, side: s = 'long', entry = '', stop = '', target = '', note = '' }) {
  $('p-market').value = market;
  $(s === 'short' ? 'p-short' : 'p-long').checked = true;
  $('p-entry').value = entry;
  $('p-stop').value = stop;
  $('p-target').value = target;
  $('p-note').value = note;
  $('p-status').textContent = '';
  go('journal');
  showPlan();
}

export function setupJournal() {
  new ResizeObserver(() => { if (trades.length) requestAnimationFrame(redraw); }).observe($('journal'));
  $('p-account').value = size.account;
  $('p-risk').value = size.risk;
  $('plan').addEventListener('input', () => {
    size.account = num('p-account') || 0;
    size.risk = num('p-risk') || 0;
    keep('size', size);
    showPlan();
  });
  $('plan').addEventListener('submit', (e) => {
    e.preventDefault();
    const p = plan();
    if (p.wait) return fail($('p-status'), p.wait);
    try {
      const t = newTrade({
        market: $('p-market').value, side: side(), entry: num('p-entry'), stop: num('p-stop'), target: num('p-target'), units: p.at?.units, note: $('p-note').value,
      });
      change((all) => [t, ...all]);
      for (const id of ['p-entry', 'p-stop', 'p-target', 'p-note']) $(id).value = '';
      showPlan();
      $('p-status').className = 'hint wide';
      $('p-status').textContent = 'Saved in this browser. This is a record only: no order was placed.';
    } catch (err) {
      fail($('p-status'), err.message);
    }
  });
  showPlan();
  render();
}

// Only the line is redrawn on a resize, so a half-typed exit price is kept.
function redraw() {
  const old = $('stats').querySelector('svg');
  if (old) old.replaceWith(curve(trades.filter((t) => t.closed).sort((a, b) => a.closed.localeCompare(b.closed))));
}
