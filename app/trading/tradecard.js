// The picture of where to place a trade: real candles with the entry, stop loss and take profit on them.
import { h, price, places, download } from './ui.js';

const W = 1080;
const SQUARE = 1080;
const TALL = 1390; // with the reasons underneath
const heightOf = (view) => (view.why ? TALL : SQUARE);
const still = matchMedia('(prefers-reduced-motion: reduce)');
const ease = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
const colour = { up: '#2fc79b', down: '#ff7a66', entry: '#a9acff', now: '#ffffff', soft: '#b9b8dc' };

export const orderName = (s) => {
  const side = s.direction === 'long' ? 'Buy' : 'Sell';
  return { market: `${side} now`, limit: `${side} limit`, stop: `${side} stop` }[s.order];
};
export const digitsFor = (live) => (live ? places(live.last, live.digits) : undefined);

function round(g, x, y, w, ht, r, fill) {
  g.beginPath();
  g.roundRect(x, y, w, ht, r);
  g.fillStyle = fill;
  g.fill();
}

// Shrinks text until it fits, so long market names never run off the picture.
function write(g, text, x, y, { size, weight = 500, fill = '#fff', font = 'Inter', max = 900, align = 'left' }) {
  let s = size;
  do g.font = `${weight} ${s}px ${font}, system-ui, sans-serif`; while (g.measureText(text).width > max && (s -= 2) > 16);
  g.fillStyle = fill;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.fillText(text, x, y);
}

const tones = { buy: [colour.up, 'rgba(47,199,155,.28)'], sell: [colour.down, 'rgba(255,122,102,.26)'], wait: ['#ffc66b', 'rgba(255,198,107,.22)'] };
const num = (p, digits) => price(p, digits);
const small = (live, count) => (live ? live.candles.slice(-count).map((c) => [c.open, c.high, c.low, c.close]) : []);

/** The picture for a trade that can be placed. Everything in it is plain data. */
export function tradeView(setup, { live, market, method }) {
  const { plan } = setup;
  return {
    made: Date.now(), market, sub: [live && `${live.frame} chart`, method].filter(Boolean).join(', '), digits: digitsFor(live),
    label: orderName(setup).toUpperCase(), tone: setup.direction === 'long' ? 'buy' : 'sell', bars: small(live, 48),
    zones: [[plan.entry, plan.targets.at(-1).price, 1], [plan.entry, plan.stop, 0]],
    levels: [
      ['Entry', plan.entry, 'entry'], ['Stop loss', plan.stop, 'down'],
      ...plan.targets.map((x, i) => [plan.targets.length > 1 ? `Take profit ${i + 1}` : 'Take profit', x.price, 'up']),
      ...(live ? [['Price now', live.last, 'now']] : []),
    ],
    foot: `Could win ${plan.targets.at(-1).r.toFixed(1)} for every 1 risked`,
  };
}

/** The picture for when there is nothing to place yet: what would start a buy, and what would start a sell. */
export function watchView(watch, { market }) {
  const { live, buy, sell } = watch;
  return {
    made: Date.now(), market, sub: live ? `${live.frame} chart, no trade yet` : 'No trade yet', digits: digitsFor(live), label: 'WAIT', tone: 'wait', bars: small(live, 48),
    zones: [[buy.entry, buy.target, 1], [sell.entry, sell.target, 0]],
    levels: [['Buy target', buy.target, 'up'], ['Buy only above', buy.entry, 'up'], ['Price now', live?.last ?? watch.last, 'now'], ['Sell only below', sell.entry, 'down'], ['Sell target', sell.target, 'down']],
    foot: 'Wait until price passes one of these',
  };
}

/** A marked-up chart for one side. Zones, swings and breaks are drawn where the rules found them. */
export function sideView(side, { action, today, market }) {
  const plan = action[side];
  const way = side === 'buy' ? 'Buy' : 'Sell';
  return {
    made: Date.now(), market, sub: `${today.frame} chart, ${plan.zone.kind.toLowerCase()}`, digits: digitsFor(today), tone: side,
    label: `${way} ${plan.order === 'market' ? 'now' : 'limit'}`.toUpperCase(), bars: small(today, 70), marks: action.marks,
    ribbon: action.better === side ? 'BETTER CHOICE' : action.better ? 'WEAKER SIDE' : action.against ? 'MIXED SIGNALS' : 'NO CLEAR WINNER', best: action.better === side,
    zones: [[plan.entry, plan.targets.at(-1).price, 1], [plan.entry, plan.stop, 0]],
    path: [plan.entry, plan.targets[0].price, plan.targets[1].price],
    levels: [['Entry', plan.entry, 'entry'], ['Stop loss (SL)', plan.stop, 'down'], ...plan.targets.map((x, i) => [`Take profit (TP${i + 1})`, x.price, 'up']), ...(plan.order === 'market' ? [] : [['Price now', today.last, 'now']])],
    why: { points: `${action.points[side]} points for, ${action.points[side === 'buy' ? 'sell' : 'buy']} against`, good: plan.good.slice(0, 4), bad: plan.bad.slice(0, 2) },
    foot: `TP1 wins ${plan.targets[0].r.toFixed(1)}, TP2 wins ${plan.targets[1].r.toFixed(1)}, for every 1 risked`,
  };
}

// The marks a price-action trader would draw by hand.
function drawMarks(g, view, { box, y, step, t }) {
  const { turns, broke, zones } = view.marks;
  const x = (i) => box.x + step * (i + 0.5);
  const end = box.x + box.w * 0.71;
  const show = ease((t - 0.35) / 0.3);
  if (!show) return;
  g.save();
  g.beginPath();
  g.rect(box.x, box.y - 24, box.w, box.h + 48);
  g.clip();
  g.globalAlpha = show;
  for (const z of zones) {
    const [top, low] = [z.near, z.end].map(y).sort((a, b) => a - b);
    const deep = Math.max(10, low - top);
    g.fillStyle = z.buy ? 'rgba(47,199,155,.2)' : 'rgba(255,122,102,.2)';
    g.fillRect(x(z.i), top, end - x(z.i), deep);
    g.strokeStyle = z.buy ? colour.up : colour.down;
    g.lineWidth = 1.5;
    g.strokeRect(x(z.i), top, end - x(z.i), deep);
    write(g, z.kind, Math.max(box.x + 6, Math.min(x(z.i) + 8, end - 130)), z.buy ? top - 8 : top + deep + 24, // the swing label is on the other side
      { size: 21, weight: 600, fill: z.buy ? colour.up : colour.down, max: 180 });
  }
  g.setLineDash([3, 7]);
  g.strokeStyle = 'rgba(255,255,255,.4)';
  g.lineWidth = 2;
  for (const high of [true, false]) {
    const two = turns.filter((s) => s.high === high).slice(-3);
    if (two.length < 2) continue;
    g.beginPath();
    two.forEach((s, k) => (k ? g.lineTo(x(s.i), y(s.price)) : g.moveTo(x(s.i), y(s.price))));
    g.stroke();
  }
  g.setLineDash([]);
  for (const s of turns.slice(-8)) if (s.label) write(g, s.label, x(s.i), s.high ? y(s.price) - 10 : y(s.price) + 26, { size: 21, weight: 700, fill: s.label[0] === 'H' ? colour.up : colour.down, align: 'center', max: 60 });
  if (broke) {
    g.strokeStyle = '#ffc66b';
    g.setLineDash([10, 6]);
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(x(broke.from), y(broke.price));
    g.lineTo(x(broke.at), y(broke.price));
    g.stroke();
    g.setLineDash([]);
    write(g, broke.label, (x(broke.from) + x(broke.at)) / 2, broke.way > 0 ? y(broke.price) + 25 : y(broke.price) - 9, { size: 21, weight: 700, fill: '#ffc66b', align: 'center', max: 90 });
  }
  g.restore();
}

// The route the idea needs: back to the entry, then to each target.
function drawPath(g, view, { box, y, from, last, t }) {
  const k = ease((t - 0.7) / 0.3);
  if (!k) return;
  const wide = box.x + box.w - from;
  const [entry, one, two] = view.path.map(y);
  const pts = [[from - 4, last], [from + wide * 0.26, entry], [from + wide * 0.5, one], [from + wide * 0.62, one + (entry - one) * 0.3], [from + wide * 0.88, two]];
  g.save();
  g.globalAlpha = k;
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.lineWidth = 4;
  g.lineJoin = 'round';
  g.setLineDash([12, 8]);
  g.beginPath();
  pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
  g.stroke();
  g.setLineDash([]);
  const [[ax, ay], [bx, by]] = pts.slice(-2);
  g.translate(bx, by);
  g.rotate(Math.atan2(by - ay, bx - ax));
  g.beginPath();
  g.moveTo(8, 0);
  g.lineTo(-16, -11);
  g.lineTo(-16, 11);
  g.fill();
  g.restore();
}

function drawWhy(g, view) {
  const { why } = view;
  round(g, 48, 960, W - 96, 268, 18, 'rgba(255,255,255,.07)');
  write(g, view.ribbon, 76, 1004, { size: 28, weight: 700, font: 'Sora', fill: view.best ? '#ffc66b' : '#fff', max: 460 });
  write(g, why.points, W - 76, 1004, { size: 24, weight: 600, fill: colour.soft, align: 'right', max: 440 });
  const lines = [...why.good.map((x) => [x, true]), ...why.bad.map((x) => [x, false])].slice(0, why.good.length ? 5 : 2);
  lines.forEach(([text, good], i) => {
    write(g, good ? '+' : '−', 76, 1046 + i * 39, { size: 32, weight: 700, fill: good ? colour.up : colour.down });
    write(g, text, 108, 1044 + i * 39, { size: 25, max: W - 190 });
  });
}

// t runs from 0 to 1 as the picture draws itself.
function draw(g, view, t) {
  const H = heightOf(view);
  const { market, digits, bars } = view;
  const [main, light] = tones[view.tone];
  const back = g.createLinearGradient(0, 0, W, H);
  back.addColorStop(0, '#0c0c24');
  back.addColorStop(1, '#29276f');
  g.fillStyle = back;
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.85, 60, 0, W * 0.85, 60, 620);
  glow.addColorStop(0, light);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  // Heading
  write(g, market, 48, 104, { size: 62, weight: 700, font: 'Sora', max: 660 });
  write(g, view.sub, 48, 152, { size: 30, fill: colour.soft, max: 660 });
  g.font = '700 42px Sora, Inter, sans-serif';
  const { label } = view;
  const wide = g.measureText(label).width + 56;
  round(g, W - 48 - wide, 50, wide, 82, 18, main);
  write(g, label, W - 48 - wide / 2, 106, { size: 42, weight: 700, font: 'Sora', fill: '#0c0c24', align: 'center', max: wide });

  // Chart area
  const box = { x: 48, y: 200, w: 700, h: 700 };
  const levels = view.levels.map(([name, p, c]) => ({ name, p, c: colour[c], now: c === 'now' }));
  const all = [...bars.flatMap((b) => [b[1], b[2]]), ...levels.map((l) => l.p)];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo) * 0.06 || hi * 0.01;
  const y = (p) => box.y + ((hi + pad - p) / (hi - lo + 2 * pad)) * box.h;

  g.strokeStyle = 'rgba(255,255,255,.07)';
  g.lineWidth = 2;
  for (let i = 0; i <= 5; i++) {
    g.beginPath();
    g.moveTo(box.x, box.y + (box.h * i) / 5);
    g.lineTo(box.x + box.w, box.y + (box.h * i) / 5);
    g.stroke();
  }

  // Where the trade could win (green) and lose (red), to the right of the last candle.
  const from = bars.length ? box.x + box.w * 0.72 : box.x;
  const grow = ease((t - 0.45) / 0.3);
  const zone = (a, b, fill) => {
    g.fillStyle = fill;
    g.fillRect(from, Math.min(y(a), y(b)), (box.x + box.w - from) * grow, Math.abs(y(a) - y(b)));
  };
  for (const [a, b, win] of view.zones) zone(a, b, win ? 'rgba(47,199,155,.26)' : 'rgba(255,122,102,.28)');

  const step = (box.w * 0.7) / Math.max(1, bars.length);
  if (view.marks) drawMarks(g, view, { box, y, step, t });
  bars.forEach(([open, high, low, close], i) => {
    const k = ease((t * 2.2 - i / bars.length) * 2);
    if (!k) return;
    const x = box.x + step * (i + 0.5);
    g.globalAlpha = k;
    g.fillStyle = close >= open ? colour.up : colour.down;
    g.fillRect(x - 1.5, y(high), 3, y(low) - y(high));
    const top = y(Math.max(open, close));
    g.fillRect(x - step * 0.34, top, step * 0.68, Math.max(3, y(Math.min(open, close)) - top));
  });
  g.globalAlpha = 1;

  if (view.path) drawPath(g, view, { box, y, from, last: y(bars.at(-1)[3]), t });

  // Labels never cover each other: they are spread out, and a thin line joins each to its price.
  const tall = 84;
  const placed = levels.map((l) => ({ ...l, y: y(l.p), at: y(l.p) })).sort((a, b) => a.y - b.y);
  placed.forEach((l, i) => { if (i) l.at = Math.max(l.at, placed[i - 1].at + tall + 8); });
  const over = placed.at(-1).at + tall / 2 - (box.y + box.h + 20);
  if (over > 0) {
    placed.at(-1).at -= over;
    for (let i = placed.length - 2; i >= 0; i--) placed[i].at = Math.min(placed[i].at, placed[i + 1].at - tall - 8);
  }
  const show = ease((t - 0.6) / 0.35);
  for (const l of placed) {
    const right = box.x + box.w;
    g.strokeStyle = l.c;
    g.lineWidth = l.now ? 2 : 4;
    g.setLineDash(l.now ? [6, 10] : []);
    g.beginPath();
    const start = l.now ? box.x : from;
    g.moveTo(start, l.y);
    g.lineTo(start + (right - start) * grow, l.y);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = show;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(right, l.y);
    g.lineTo(right + 26, l.at);
    g.stroke();
    round(g, right + 26, l.at - tall / 2, W - 48 - right - 26, tall, 14, l.now ? 'rgba(255,255,255,.12)' : l.c);
    const ink = l.now ? '#fff' : '#0c0c24';
    write(g, l.name, right + 44, l.at - 9, { size: 24, weight: 600, fill: ink, max: 220 });
    write(g, num(l.p, digits), right + 44, l.at + 27, { size: 36, weight: 700, fill: ink, max: 220 });
    g.globalAlpha = 1;
  }

  // Foot
  if (view.why) drawWhy(g, view);
  g.fillStyle = 'rgba(255,255,255,.14)';
  g.fillRect(48, H - 136, W - 96, 2);
  write(g, view.foot, 48, H - 84, { size: 32, weight: 600, max: 660 });
  write(g, `${new Date(view.made).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. Education, not financial advice. You can lose money.`, 48, H - 42, { size: 23, fill: colour.soft, max: 690 });
  write(g, 'pleropay.com', W - 48, H - 64, { size: 32, weight: 700, font: 'Sora', align: 'right', max: 260 });
}

/** A picture that draws itself when it comes into view, with a button to save it. */
export function tradeCard(view, { quiet } = {}) {
  const canvas = h('canvas', { width: W, height: heightOf(view), role: 'img' });
  canvas.setAttribute('aria-label', `${view.label} on ${view.market}. ${view.levels.map(([name, p]) => `${name} ${num(p, view.digits)}`).join(', ')}.`);
  const g = canvas.getContext('2d');
  const finish = () => draw(g, view, 1);

  document.fonts.load('700 42px Sora').catch(() => {}).then(() => {
    if (quiet || still.matches) return finish();
    draw(g, view, 0);
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      let start;
      const frame = (now) => {
        start ??= now;
        const t = Math.min(1, (now - start) / 1800);
        draw(g, view, t);
        if (t < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }, { threshold: 0.25 });
    seen.observe(canvas);
  });

  const status = h('span', { class: 'hint', role: 'status' });
  const file = () => new Promise((ok) => {
    const copy = h('canvas', { width: W, height: heightOf(view) });
    draw(copy.getContext('2d'), view, 1);
    copy.toBlob((b) => ok(new File([b], `${view.market.replace(/[^A-Za-z0-9]+/g, '-')}-${view.tone}.png`, { type: 'image/png' })), 'image/png');
  });
  const canShare = navigator.canShare?.({ files: [new File(['x'], 'x.png', { type: 'image/png' })] });
  return h('figure', { class: 'place' }, canvas,
    h('figcaption', { class: 'actions' },
      h('button', { class: 'btn main', type: 'button', onclick: async () => { download(await file()); status.textContent = 'Saved. Look in your gallery or Downloads.'; } }, 'Save this picture'),
      canShare && h('button', {
        class: 'btn', type: 'button',
        onclick: async () => {
          try { await navigator.share({ files: [await file()] }); } catch (err) { if (err.name !== 'AbortError') status.textContent = 'It could not be shared here. Save the picture instead.'; }
        },
      }, 'Share'), status));
}
