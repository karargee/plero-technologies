// The picture of where to place a trade: real candles with the entry, stop loss and take profit on them.
import { strictState } from '../../shared/trading/strict.js';
import { h, price, places, download } from './ui.js';

const W = 1080;
const SQUARE = 1080;
const heightOf = (view) => SQUARE + (view.when ? 250 : 0) + (view.why ? 310 : 0); // with the steps and reasons underneath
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

/** What has to happen before this trade may be entered, and what has happened already. */
export function whenFor(t, a) {
  const chart = a.charts[t.frame];
  const p = (n) => price(n, digitsFor(chart));
  const buy = t.side === 'buy';
  const other = a.action.better && a.action.better !== t.side;
  // "Now" is only said when there is a finished signal, with the bigger trend, and nothing points the other way.
  const ready = t.ready && t.trend > 0 && !t.costly && !other && !a.action.against;
  return {
    ready,
    state: ready ? 'SIGNAL IS THERE NOW' : t.ready ? t.costly ? 'SIGNAL, BUT THE SPREAD COSTS TOO MUCH' : (t.trend > 0 ? 'SIGNAL, BUT WEAKER SIDE' : 'SIGNAL, BUT NOT WITH THE TREND') : t.reached ? 'PRICE IS THERE, WAIT FOR THE CANDLE' : 'NOT YET, WAIT FOR PRICE',
    steps: t.ready ? [
      [`${t.name} at ${p(t.near)}`, true],
      [`A ${t.frame} candle closed ${buy ? 'up' : 'down'} from it, and strongly`, true],
      [`${ready ? 'Enter' : 'Entry would be'} near ${p(t.entry)}. Out if it reaches ${p(t.stop)}`, false],
    ] : [
      [['sweep', 'eqsweep', 'pdl', 'asian'].includes(t.model) ? `Price ${buy ? 'dips under' : 'pokes above'} ${p(t.near)}` : `Price ${buy ? 'falls' : 'rises'} to ${p(t.near)}`, Boolean(t.reached)],
      [t.engulf ? `A ${t.frame} candle closes ${buy ? 'above the high' : 'below the low'} of the one before it` : `A ${t.frame} candle closes back ${buy ? 'above' : 'below'} it, ${buy ? 'green' : 'red'} and strong`, false],
      [`Then ${t.side}. Forget it if a candle closes ${buy ? 'below' : 'above'} ${p(t.cancel)}`, false],
    ],
  };
}

/** The reasons for and against one trade: its own facts first, then the price action behind that side. */
export function reasonsFor(t, a) {
  // The trade says what its own bigger trend is doing, so the points must not say it again in other words.
  const own = (x) => !x.startsWith('There is an untouched') && !x.startsWith(`The ${t.bigger} trend is`);
  const side = a.action[t.side];
  const good = [`${t.name} on the ${t.frame} chart.`, ...(t.touches >= 3 ? [`Price has turned at this area ${t.touches} times before.`] : []), ...(t.agree >= 2 ? ['The larger timeframes agree.'] : []), ...(t.trend > 0 ? [`It goes with the ${t.bigger} trend.`] : []), ...side.good.filter(own)];
  const bad = [...(t.costly ? ['The stop is so close that the normal spread costs too much.'] : []), ...(t.trend < 0 ? [`It goes against the ${t.bigger} trend.`] : t.trend === 0 ? [`The ${t.bigger} trend is not clear.`] : []), ...side.bad.filter(own)];
  return { good: [...new Set(good)], bad: [...new Set(bad)] };
}

/** A marked-up chart for one trade. Zones, lines, swings and breaks are drawn where the rules found them. */
export function sideView(t, a, { strict } = {}) {
  const chart = a.charts[t.frame];
  const when = whenFor(t, a);
  const { good, bad } = reasonsFor(t, a);
  const best = a.action.better === t.side;
  const { points } = a.action;
  return {
    made: Date.now(), market: chart.symbol, sub: `${t.frame} chart, ${t.name.toLowerCase()}, grade ${t.grade}`, digits: digitsFor(chart), tone: t.side,
    label: (when.ready ? `${t.side} now` : `next ${t.side}`).toUpperCase(), bars: small(chart, 52),
    marks: { turns: chart.turns, broke: chart.broke, line: t.line, zones: t.zone ? [{ ...t.zone, kind: t.side === 'buy' ? 'Demand' : 'Supply', buy: t.side === 'buy' }] : [] },
    ribbon: strict ? (strictState(t) === 'pass' ? 'PASSES EVERY STRICT CHECK' : 'PASSES, BUT NOT YET') : best ? (when.ready || t.trend > 0 ? 'BETTER CHOICE' : 'STRONGER SIDE, BUT WAIT') : a.action.better ? 'WEAKER SIDE' : a.action.against ? 'MIXED SIGNALS' : 'NO CLEAR WINNER', best, when,
    zones: [[t.entry, t.targets[1].price, 1], [t.entry, t.stop, 0]], path: [t.entry, t.targets[0].price, t.targets[1].price],
    levels: [['Entry', t.entry, 'entry'], ['Stop loss (SL)', t.stop, 'down'], ...t.targets.map((x, i) => [`Take profit (TP${i + 1})`, x.price, 'up']), ...(t.ready ? [] : [['Price now', chart.last, 'now']])],
    why: { points: `${points[t.side]} points for, ${points[t.side === 'buy' ? 'sell' : 'buy']} against`, good: good.slice(0, 4), bad: bad.slice(0, 2) },
    foot: 'TP1 wins 1, TP2 wins 2, for every 1 risked',
  };
}

/*
 * The 3D look. Everything has a front face that sits exactly on the price scale, plus a top and a side
 * set back along DEPTH. So the picture has depth, and every price can still be read off it exactly.
 */
const DEPTH = [0.82, -0.55]; // how far right and up one unit of depth goes
const shade = { up: ['#3fe0b2', '#1f9c78', '#8af3d2'], down: ['#ff8d7b', '#b8402f', '#ffc0b4'] };

function block(g, x, y, w, ht, deep, [front, side, top]) {
  const [dx, dy] = DEPTH.map((d) => d * deep);
  const face = (pts, fill) => {
    g.beginPath();
    pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  face([[x + w, y], [x + w + dx, y + dy], [x + w + dx, y + ht + dy], [x + w, y + ht]], side);
  face([[x, y], [x + dx, y + dy], [x + w + dx, y + dy], [x + w, y]], top);
  g.fillStyle = front;
  g.fillRect(x, y, w, ht);
}

// The room the candles stand in: a back wall with the price grid, and a floor.
function room(g, box) {
  const deep = 96;
  const [dx, dy] = DEPTH.map((d) => d * deep);
  const low = box.y + box.h + 26;
  const line = (a, b, c, d, o) => {
    g.strokeStyle = `rgba(169,172,255,${o})`;
    g.beginPath();
    g.moveTo(a, b);
    g.lineTo(c, d);
    g.stroke();
  };
  const wall = g.createLinearGradient(0, box.y, 0, low);
  wall.addColorStop(0, 'rgba(108,112,209,.05)');
  wall.addColorStop(1, 'rgba(108,112,209,.2)');
  g.fillStyle = wall;
  g.fillRect(box.x + dx, box.y + dy + 26, box.w - dx, box.h);
  const floor = g.createLinearGradient(0, low + dy, 0, low);
  floor.addColorStop(0, 'rgba(108,112,209,.14)');
  floor.addColorStop(1, 'rgba(143,147,255,.42)');
  g.fillStyle = floor;
  g.beginPath();
  g.moveTo(box.x, low);
  g.lineTo(box.x + dx, low + dy);
  g.lineTo(box.x + box.w, low + dy);
  g.lineTo(box.x + box.w, low);
  g.fill();
  g.lineWidth = 1.5;
  for (let i = 0; i <= 5; i++) {
    const y = box.y + 26 + (box.h * i) / 5;
    line(box.x + dx, y + dy, box.x + box.w, y + dy, 0.16);
    line(box.x, y, box.x + dx, y + dy, 0.16);
  }
  for (let i = 0; i <= 10; i++) {
    const x = box.x + ((box.w - dx) * i) / 10;
    line(x, low, x + dx, low + dy, 0.26);
    line(x + dx, low + dy, x + dx, box.y + dy + 26, 0.09);
  }
  for (let i = 0; i <= 3; i++) line(box.x + (dx * i) / 3, low + (dy * i) / 3, box.x + box.w, low + (dy * i) / 3, 0.22);
}

// A sheet of coloured glass between two prices.
function glass(g, x, top, w, ht, win, deep = 34) {
  const c = win ? '47,199,155' : '255,122,102';
  const front = g.createLinearGradient(0, top, 0, top + ht);
  front.addColorStop(0, `rgba(${c},.4)`);
  front.addColorStop(1, `rgba(${c},.2)`);
  block(g, x, top, w, ht, deep, [front, `rgba(${c},.34)`, `rgba(${c},.6)`]);
  g.strokeStyle = `rgba(${c},.95)`;
  g.lineWidth = 2;
  g.strokeRect(x, top, w, ht);
}

// The marks a price-action trader would draw by hand.
// Words on the chart get a dark edge, so they can be read over anything.
function mark(g, text, x, y, style) {
  g.save();
  g.shadowColor = '#0c0c24';
  g.shadowBlur = 6;
  for (let i = 0; i < 3; i++) write(g, text, x, y, style);
  g.restore();
}

// Zones go behind the candles, and the words go in front of them.
function drawMarks(g, view, { box, y, step, t }, front) {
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
    if (!front) glass(g, x(z.i), top, end - x(z.i), deep, z.buy, 20);
    else mark(g, z.kind, Math.max(box.x + 6, Math.min(x(z.i) + 8, end - 130)), z.buy ? top - 8 : top + deep + 24, // the swing label is on the other side
      { size: 21, weight: 600, fill: z.buy ? colour.up : colour.down, max: 180 });
  }
  if (!front) {
    g.restore();
    return;
  }
  if (view.marks.line) {
    // The line this trade is built on, carried on to the last candle.
    const [[ai, av], [bi, bv]] = view.marks.line;
    const at = (k) => (bi === ai ? bv : av + ((bv - av) * (k - ai)) / (bi - ai));
    const to = view.bars.length - 1;
    g.strokeStyle = '#ffc66b';
    g.lineWidth = 4;
    g.shadowColor = '#ffc66b';
    g.shadowBlur = 12;
    g.beginPath();
    g.moveTo(x(ai), y(av));
    g.lineTo(x(to), y(at(to)));
    g.stroke();
    g.shadowBlur = 0;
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
  for (const s of turns.slice(-8)) if (s.label) mark(g, s.label, x(s.i), s.high ? y(s.price) - 10 : y(s.price) + 26, { size: 21, weight: 700, fill: s.label[0] === 'H' ? colour.up : colour.down, align: 'center', max: 60 });
  if (broke) {
    g.strokeStyle = '#ffc66b';
    g.setLineDash([10, 6]);
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(x(broke.from), y(broke.price));
    g.lineTo(x(broke.at), y(broke.price));
    g.stroke();
    g.setLineDash([]);
    mark(g, broke.label, (x(broke.from) + x(broke.at)) / 2, broke.way > 0 ? y(broke.price) + 25 : y(broke.price) - 9, { size: 21, weight: 700, fill: '#ffc66b', align: 'center', max: 90 });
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

function drawWhen(g, { when }) {
  round(g, 48, 966, W - 96, 224, 18, when.ready ? 'rgba(255,198,107,.2)' : 'rgba(255,255,255,.07)');
  write(g, 'WHEN TO ENTER', 76, 1010, { size: 28, weight: 700, font: 'Sora', max: 400 });
  write(g, when.state, W - 76, 1010, { size: 24, weight: 700, fill: '#ffc66b', align: 'right', max: 560 });
  when.steps.forEach(([text, done], i) => {
    const y = 1056 + i * 47;
    g.beginPath();
    g.arc(92, y - 9, 16, 0, 7);
    g.fillStyle = done ? colour.up : 'rgba(255,255,255,.16)';
    g.fill();
    write(g, done ? '✓' : String(i + 1), 92, y, { size: 22, weight: 700, fill: done ? '#0c0c24' : '#fff', align: 'center', max: 30 });
    write(g, text, 124, y, { size: 26, weight: 500, max: W - 210 });
  });
}

function drawWhy(g, view) {
  const { why } = view;
  const at = view.when ? 250 : 0;
  g.save();
  g.translate(0, at);
  round(g, 48, 960, W - 96, 268, 18, 'rgba(255,255,255,.07)');
  write(g, view.ribbon, 76, 1004, { size: 28, weight: 700, font: 'Sora', fill: view.best ? '#ffc66b' : '#fff', max: 460 });
  write(g, why.points, W - 76, 1004, { size: 24, weight: 600, fill: colour.soft, align: 'right', max: 440 });
  const lines = [...why.good.map((x) => [x, true]), ...why.bad.map((x) => [x, false])].slice(0, why.good.length ? 5 : 2);
  lines.forEach(([text, good], i) => {
    write(g, good ? '+' : '−', 76, 1046 + i * 39, { size: 32, weight: 700, fill: good ? colour.up : colour.down });
    write(g, text, 108, 1044 + i * 39, { size: 25, max: W - 190 });
  });
  g.restore();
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
  round(g, W - 48 - wide + 6, 57, wide, 82, 18, 'rgba(5,5,20,.6)');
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

  const solid = Boolean(view.marks);
  if (solid) room(g, box);
  g.strokeStyle = 'rgba(255,255,255,.07)';
  g.lineWidth = 2;
  for (let i = 0; !solid && i <= 5; i++) {
    g.beginPath();
    g.moveTo(box.x, box.y + (box.h * i) / 5);
    g.lineTo(box.x + box.w, box.y + (box.h * i) / 5);
    g.stroke();
  }

  // Where the trade could win (green) and lose (red), to the right of the last candle.
  const from = bars.length ? box.x + box.w * 0.72 : box.x;
  const grow = ease((t - 0.45) / 0.3);
  const zone = (a, b, fill, win) => {
    if (solid) {
      if (grow) glass(g, from, Math.min(y(a), y(b)), (box.x + box.w - from - 24) * grow, Math.abs(y(a) - y(b)), win);
      return;
    }
    g.fillStyle = fill;
    g.fillRect(from, Math.min(y(a), y(b)), (box.x + box.w - from) * grow, Math.abs(y(a) - y(b)));
  };
  for (const [a, b, win] of view.zones) zone(a, b, win ? 'rgba(47,199,155,.26)' : 'rgba(255,122,102,.28)', win);

  const step = (box.w * 0.7) / Math.max(1, bars.length);
  if (view.marks) drawMarks(g, view, { box, y, step, t }, false);
  bars.forEach(([open, high, low, close], i) => {
    const k = ease((t * 2.2 - i / bars.length) * 2);
    if (!k) return;
    const x = box.x + step * (i + 0.5);
    g.globalAlpha = k;
    if (solid) {
      const tones3 = shade[close >= open ? 'up' : 'down'];
      const [topY, lowY] = [y(Math.max(open, close)), y(Math.min(open, close))];
      const wide = step * 0.62;
      // A soft shadow on the floor, then the wick, then the body in front of it.
      g.fillStyle = 'rgba(5,5,20,.34)';
      g.beginPath();
      g.ellipse(x + 12, box.y + box.h + 17, wide * 1.1, 4, -0.3, 0, 7);
      g.fill();
      block(g, x - 1.5, y(high), 3, Math.max(1, y(low) - y(high)), 3, tones3);
      block(g, x - wide / 2, topY, wide, Math.max(3, lowY - topY), Math.min(13, step * 0.95), tones3);
      return;
    }
    g.fillStyle = close >= open ? colour.up : colour.down;
    g.fillRect(x - 1.5, y(high), 3, y(low) - y(high));
    const top = y(Math.max(open, close));
    g.fillRect(x - step * 0.34, top, step * 0.68, Math.max(3, y(Math.min(open, close)) - top));
  });
  g.globalAlpha = 1;
  if (view.marks) drawMarks(g, view, { box, y, step, t }, true);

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
    if (solid && !l.now) round(g, right + 31, l.at - tall / 2 + 6, W - 48 - right - 26, tall, 14, 'rgba(5,5,20,.55)');
    round(g, right + 26, l.at - tall / 2, W - 48 - right - 26, tall, 14, l.now ? 'rgba(255,255,255,.12)' : l.c);
    const ink = l.now ? '#fff' : '#0c0c24';
    write(g, l.name, right + 44, l.at - 9, { size: 24, weight: 600, fill: ink, max: 220 });
    write(g, num(l.p, digits), right + 44, l.at + 27, { size: 36, weight: 700, fill: ink, max: 220 });
    g.globalAlpha = 1;
  }

  // Foot
  if (view.when) drawWhen(g, view);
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
  // The picture leans towards the pointer.
  if (!quiet && !still.matches) {
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const b = canvas.getBoundingClientRect();
      canvas.style.transform = `perspective(1100px) rotateY(${((e.clientX - b.left) / b.width - 0.5) * 9}deg) rotateX(${(0.5 - (e.clientY - b.top) / b.height) * 7}deg)`;
    });
    canvas.addEventListener('pointerleave', () => { canvas.style.transform = ''; });
  }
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
