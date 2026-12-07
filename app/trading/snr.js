// The Malaysian SNR page: the published routine on its own, so it can be judged by itself.
import { $, h, call, price, keep, remember, pleroAtWork, cap } from './ui.js';
import { tradeCard } from './tradecard.js';

const arrow = { up: '▲', down: '▼', none: '◆' };
const names = { '1D': 'Daily', '4h': '4 hour', '1h': '1 hour', '15m': '15 minute' };
const kinds = { A: 'A level', V: 'V level', gap: 'Gap level' };
let busy = false;

// The routine over 2012 to 2022 on gold and 11 currency pairs, with the spread paid. The lower chart was 1 hour,
// because there is no 30 minute history that long. Worked out by shared/trading/msnr.js, playRoutine.
const PAST = { n: 2823, won: 30.7, average: -0.085, good: 3, years: 11, rr: 2.55, need: 30 };

function storyPanel(a) {
  const s = a.story;
  const text = s.way === 'none'
    ? 'No daily candle has reacted at a fresh daily level yet, so there is no storyline. The routine does not trade without one.'
    : `The last daily reaction was a ${s.way === 'up' ? 'bounce up from fresh support' : 'drop from fresh resistance'} at ${price(s.price, a.digits)}. The storyline is ${s.way}, so the routine only looks for ${s.way === 'up' ? 'buys' : 'sells'} until a daily candle reacts the other way.`;
  return h('section', { class: 'panel' }, h('div', { class: 'split' }, h('h2', {}, 'Storyline'), h('span', { class: 'hint' }, `${a.name} ${price(a.last, a.digits)}`)),
    h('div', { class: `st big ${s.way}` }, h('small', {}, 'Daily storyline'), h('b', {}, `${arrow[s.way]} ${s.way === 'none' ? 'None yet' : cap(s.way)}`)), h('p', {}, text));
}

function levelsPanel(a) {
  const chip = (l) => h('span', { class: `lv ${/flip/.test(l.kind) ? 'flip' : ''}`, title: /flip/.test(l.kind) ? 'Price closed through it, so it changed side and is fresh again' : kinds[l.kind] },
    price(l.price, a.digits), h('em', {}, /flip/.test(l.kind) ? 'flip' : l.kind), h('small', {}, `${l.away.toFixed(1)}×`));
  return h('section', { class: 'panel' }, h('h2', {}, 'Fresh levels'),
    h('div', { class: 'scroll' }, h('table', { class: 'lvtable' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Chart'), h('th', {}, 'Resistance above'), h('th', {}, 'Support below'))),
      h('tbody', {}, Object.entries(a.levels).filter(([, l]) => l).map(([f, l]) => h('tr', {},
        h('th', {}, names[f] ?? f),
        h('td', {}, l.resistance.length ? l.resistance.map(chip) : h('span', { class: 'hint' }, 'None fresh')),
        h('td', {}, l.support.length ? l.support.map(chip) : h('span', { class: 'hint' }, 'None fresh'))))))),
    h('p', { class: 'hint' }, 'A level: a rising candle then a falling one, at the close. V level: a falling candle then a rising one, at the close. Gap: a candle that opened away from the last close. A level stays fresh until a wick touches it. "flip" means price closed through it, so it changed side and is fresh again. The number is how far away it is, in normal candles.'));
}

function planPanel(a) {
  const p = a.plan;
  const d = a.digits;
  if (!p || p.state === 'no story' || p.state === 'no level') {
    return h('section', { class: 'panel wide' }, h('h2', {}, 'What to do now'), h('div', { class: 'no-trade' }, h('h3', {}, 'No SNR trade now'),
      h('p', {}, p?.state === 'no level' ? `The storyline is ${a.story.way}, but there is no fresh 4 hour ${a.story.way === 'up' ? 'support below' : 'resistance above'} the price. Wait for a new level to form.` : 'There is no storyline yet, so the routine stays out.')));
  }
  const buy = p.side === 'buy';
  const steps = p.state === 'wait'
    ? [[`Price ${buy ? 'falls' : 'rises'} to the fresh 4 hour level at ${price(p.level, d)}`, false], [`A 4 hour candle touches it and closes back ${buy ? 'above' : 'below'} it, not through it`, false], [`Then a 30 minute candle closes ${buy ? 'above' : 'below'} its nearest level. Enter at that close`, false]]
    : [[`A 4 hour candle touched ${price(p.level, d)} and closed back ${buy ? 'above' : 'below'} it`, true], [`A 30 minute candle closes ${buy ? 'above' : 'below'} ${p.trigger ? price(p.trigger, d) : 'its nearest level'}`, false], [`Enter at that close. Stop ${buy ? 'below' : 'above'} ${price(p.stop, d)}`, false]];
  const view = {
    made: Date.now(), market: a.name, sub: '4h chart, Malaysian SNR routine', digits: d, tone: p.side,
    label: p.state === 'skip' ? 'SKIP' : `SNR ${p.side.toUpperCase()}`, bars: a.bars,
    zones: p.target ? [[p.entry, p.target, 1], [p.entry, p.stop, 0]] : [[p.entry, p.stop, 0]], path: p.target ? [p.entry, p.target] : undefined,
    levels: [...(p.target ? [['Target, next fresh level', p.target, 'up']] : []), [p.state === 'wait' ? 'Fresh level' : 'Entry', p.entry, 'entry'], ['Price now', a.last, 'now'], [p.estimate ? 'Stop loss (estimate)' : 'Stop loss', p.stop, 'down']],
    when: { ready: false, state: p.state === 'wait' ? 'WAIT FOR PRICE' : p.state === 'skip' ? 'TARGET TOO CLOSE' : 'WAIT FOR THE 30 MINUTE CLOSE', steps },
    foot: p.target ? `Target is ${p.rr.toFixed(1)} times the risk` : 'No fresh level beyond for a target',
  };
  return h('section', { class: 'panel wide' }, h('h2', {}, 'What to do now'),
    h('div', { class: 'snr-plan' }, tradeCard(view),
      h('div', { class: 'snr-steps' },
        h('p', { class: 'short' }, h('b', {}, 'In short: '), p.state === 'skip' ? `Skip it. The next fresh level is only ${p.rr.toFixed(1)} times the risk away, and the routine needs at least 1.5.` : p.state === 'wait' ? `Do not ${p.side} yet. Wait for price to reach ${price(p.level, d)}.${p.tooClose ? ` As things stand the next fresh level is only ${p.rr.toFixed(1)} times the risk away, so the routine would probably skip it. That can change after the touch.` : ''}` : `Price has touched the level. Wait for the 30 minute confirmation before you ${p.side}.`),
        h('ol', { class: 'steps' }, steps.map(([t, done]) => h('li', { class: done ? 'done' : '' }, t))),
        h('dl', { class: 'orders' },
          h('div', {}, h('dt', {}, p.state === 'wait' ? 'Level to wait for' : 'Enter past'), h('dd', { class: 'num' }, price(p.state === 'wait' ? p.level : (p.trigger ?? p.entry), d))),
          h('div', { class: 'loss' }, h('dt', {}, p.estimate ? 'Stop loss, about' : 'Stop loss'), h('dd', { class: 'num' }, price(p.stop, d))),
          p.target && h('div', { class: 'gain' }, h('dt', {}, 'Take profit'), h('dd', { class: 'num' }, price(p.target, d)))),
        h('p', { class: 'hint' }, p.estimate ? 'The stop loss is an estimate. The routine puts it past the lowest point between the touch and the entry, plus a little room, so it is only known after the touch.' : 'Stop: past the lowest point since the touch, plus a tenth of a normal 30 minute candle. Target: the nearest fresh 4 hour level beyond, or a daily one.'),
        a.synthetic && h('p', { class: 'late' }, 'This index comes from a random number generator. No method has a proven edge on it.'))));
}

function record() {
  const ahead = PAST.average > 0;
  $('snr-past').replaceChildren(h('div', { class: 'past' },
    h('div', { class: 'rate' }, h('strong', { class: ahead ? 'up' : 'down' }, `${PAST.won}%`), h('span', {}, `won of ${PAST.n.toLocaleString('en-US')} trades`)),
    h('div', { class: 'meter', role: 'img', 'aria-label': `Won ${PAST.won}%, needs about ${PAST.need}%` }, h('i', { class: ahead ? 'gain' : 'loss', style: `width:${PAST.won}%` }), h('b', { style: `left:${PAST.need}%` })),
    h('p', {}, `Its targets were far, ${PAST.rr} times the risk on average, so it needed to win about ${PAST.need}% to break even. The average result was ${PAST.average} for every 1 risked: close to even, a little below. It was ahead in ${PAST.good} of ${PAST.years} years.`),
    h('p', { class: 'hint' }, 'The same routine as on this page, run over 2012 to 2022 on gold and 11 currency pairs, with the spread paid. Over that long a history there are only 1 hour candles, so the 1 hour chart stood in for the 30 minute one. No method is sure: keep each trade small.')));
}

async function check(e) {
  e?.preventDefault();
  if (busy) return;
  busy = true;
  const list = $('snr-market');
  keep('snr', list.value);
  $('snr-go').disabled = true;
  $('snr-out').replaceChildren(h('section', { class: 'panel wide' }, pleroAtWork(`Plero is reading ${list.selectedOptions[0]?.textContent ?? 'the market'} with SNR only`)));
  try {
    const a = await call(`/api/trading/snr?symbol=${encodeURIComponent(list.value)}`);
    $('snr-out').replaceChildren(storyPanel(a), levelsPanel(a), planPanel(a));
  } catch (err) {
    $('snr-out').replaceChildren(h('section', { class: 'panel wide' }, h('p', { class: 'hint error' }, err.message)));
  }
  busy = false;
  $('snr-go').disabled = false;
}

async function fill() {
  const list = $('snr-market');
  try {
    const { groups } = await call('/api/trading/markets');
    const keepers = groups.filter((g) => ['1D', '4h', '1h', '30m', '15m'].every((f) => g.frames.includes(f)));
    list.replaceChildren(...keepers.map((g) => h('optgroup', { label: g.name }, g.symbols.map((s) => h('option', { value: s.id }, s.name)))));
  } catch { /* the short list stays */ }
  list.value = remember('snr', 'deriv:frxEURUSD');
  if (!list.value) list.selectedIndex = 0;
}

let started = false;
export function openSnr() {
  if (started || $('snr').hidden) return;
  started = true;
  record();
  fill();
}

export function setupSnr() {
  $('snr-form').addEventListener('submit', check);
}
