// The strategy library page and the pop-up with each strategy's rules.
import { $, h, svg, cap } from './ui.js';
import { marketNames, marketsFor, proRules } from '../../shared/trading/strategies.js';

// Draws the strategy's typical price path as candles, with its entry, stop and target.
export function diagram({ side, path, e, s, t }, W = 300, H = 160) {
  const N = 30;
  let seed = path.reduce((a, b) => a * 31 + b, 7) % 2147483647;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const right = 52;
  const x = (i) => 12 + (i * (W - right - 24)) / (N - 1);
  const y = (v) => 14 + (1 - v / 100) * (H - 28);
  const at = (i) => {
    const p = (i * (path.length - 1)) / (N - 1);
    const k = Math.min(Math.floor(p), path.length - 2);
    return path[k] + (path[k + 1] - path[k]) * (p - k);
  };
  let open = at(0) - (at(1) - at(0));
  const bars = Array.from({ length: N }, (_, i) => {
    const close = at(i) + (i === N - 1 ? 0 : (rnd() - 0.5) * 5);
    const b = { open, close, high: Math.max(open, close) + rnd() * 3, low: Math.min(open, close) - rnd() * 3 };
    open = close;
    return b;
  });
  // The trade starts where price last passes the entry on its way to the target.
  const dir = side === 'long' ? 1 : -1;
  const start = Math.max(0, bars.findLastIndex((b) => (b.close - e) * dir < 0));
  const x0 = x(start) + 4;
  const x1 = W - right;
  const zone = (a, b, fill) => svg('rect', { x: x0, width: x1 - x0, y: Math.min(y(a), y(b)), height: Math.abs(y(a) - y(b)), fill, opacity: 0.16 });
  const level = (name, v, stroke) => [
    svg('line', { x1: x0, x2: x1, y1: y(v), y2: y(v), stroke, 'stroke-width': 1.5 }),
    svg('text', { x: x1 + 6, y: y(v) + 4.5, fill: 'var(--ink)', 'font-size': 13 }, name),
  ];
  const w = ((W - right - 24) / N) * 0.62;
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Typical ${side} example with entry, stop and target` },
    zone(e, t, 'var(--up)'), zone(e, s, 'var(--down)'),
    bars.map((b, i) => {
      const fill = b.close >= b.open ? 'var(--up)' : 'var(--down)';
      return svg('g', { class: 'candle', style: `animation-delay:${i * 30}ms` },
        svg('rect', { x: x(i) - 0.6, width: 1.2, y: y(b.high), height: y(b.low) - y(b.high), fill }),
        svg('rect', { x: x(i) - w / 2, width: w, y: y(Math.max(b.open, b.close)), height: Math.max(1.5, Math.abs(y(b.open) - y(b.close))), rx: 0.8, fill }));
    }),
    level('Target', t, 'var(--up)'), level('Entry', e, 'var(--accent)'), level('Stop', s, 'var(--down)'));
}

let byId = new Map();
export const strategyName = (id) => byId.get(id)?.name ?? id;

export function openStrategy(id) {
  const s = byId.get(id);
  if (!s) return;
  const row = (k, v) => h('div', {}, h('dt', {}, k), h('dd', {}, v));
  $('detail').replaceChildren(diagram(s.diagram, 600, 260), h('div', {},
    h('h2', {}, s.name),
    h('p', {}, s.idea),
    h('p', {}, h('b', {}, 'Suits: '), marketsFor(s.id).map((m) => marketNames[m]).join(', ')),
    h('dl', { class: 'rows' },
      row('Look for', h('ul', {}, s.look.map((l) => h('li', {}, l)))),
      row('Entry', s.entry), row('Stop', s.stop), row('Target', s.target), row('When it fails', s.fails)),
    h('p', { class: 'hint' }, `${cap(s.diagram.side)} example, drawn for illustration. The rules mirror for the other side.`),
    h('button', { class: 'btn', type: 'button', onclick: () => $('detail').close() }, 'Close')));
  $('detail').showModal();
  $('detail').scrollTop = 0;
}

export function setupLibrary(strategies) {
  byId = new Map(strategies.map((s) => [s.id, s]));
  let family = 'All';
  const cards = strategies.map((s) => ({
    s,
    words: [s.name, s.family, s.idea, ...s.look].join(' ').toLowerCase(),
    el: h('button', { class: 'card', type: 'button', onclick: () => openStrategy(s.id) }, diagram(s.diagram),
      h('span', {}, h('b', {}, s.name), h('span', {}, s.idea), h('small', {}, marketsFor(s.id).length === Object.keys(marketNames).length ? 'Any market' : marketsFor(s.id).map((m) => marketNames[m]).join(', ')))),
  }));
  const apply = () => {
    const q = $('find').value.trim().toLowerCase();
    const market = $('marketFilter').value;
    let any = false;
    for (const c of cards) {
      c.el.hidden = !((family === 'All' || c.s.family === family) && c.words.includes(q) && (!market || marketsFor(c.s.id).includes(market)));
      any ||= !c.el.hidden;
    }
    for (const b of $('filters').children) b.setAttribute('aria-pressed', b.textContent === family);
    $('noMatch').hidden = any;
    $('marketNote').hidden = market !== 'synthetic';
  };
  $('count').textContent = $('methods').textContent = strategies.length;
  $('library').append(...cards.map((c) => c.el));
  $('filters').append(...['All', ...new Set(strategies.map((s) => s.family))].map((f) => h('button', { type: 'button', onclick: () => { family = f; apply(); } }, f)));
  $('find').addEventListener('input', apply);
  $('marketFilter').append(...Object.entries(marketNames).map(([id, name]) => h('option', { value: id }, name)));
  $('marketFilter').addEventListener('change', apply);
  $('marketNote').textContent = 'Deriv synthetic prices come from a random number generator. These methods can give you structure and limit losses, but none has a proven edge on them.';
  $('proRules').append(...proRules.map((r) => h('li', {}, h('b', {}, r.title), h('p', {}, r.body))));
  apply();
  for (const d of [$('detail'), $('picker')]) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}
