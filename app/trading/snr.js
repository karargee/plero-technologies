// The Malaysian SNR page: the published routine on its own, so it can be judged by itself.
import { $, h, call, price, keep, remember, pleroAtWork, cap } from './ui.js';
import { tradeCard } from './tradecard.js';

const arrow = { up: '▲', down: '▼', none: '◆' };
const names = { '1D': 'Daily', '4h': '4 hour', '1h': '1 hour', '15m': '15 minute' };
const kinds = { A: 'A level', V: 'V level', gap: 'Gap level' };
let busy = false;

// The routine over 2012 to 2022 on gold and 11 currency pairs, with the spread paid. The lower chart was 1 hour,
// because there is no 15 minute history that long. Worked out by shared/trading/msnr.js, playRoutine.
const PAST = { n: 2823, won: 30.7, average: -0.085, good: 3, years: 11, rr: 2.55, need: 30 };

function storyPanel(a) {
  const s = typeof a.story === 'string' ? { way: a.story } : a.story;
  const text = s.way === 'none'
    ? 'No daily candle has reacted at a fresh daily level yet, so there is no storyline. The routine does not trade without one.'
    : `The last daily candle that reacted at a fresh daily level went ${s.way}. So the routine only looks for ${s.way === 'up' ? 'buys' : 'sells'} until a daily candle reacts the other way.`;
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

const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function planPanel(a) {
  const p = a.plan;
  const d = a.digits;
  const story = a.story.way ?? a.story;
  if (!p || p.state === 'no story' || p.state === 'no level') {
    return h('section', { class: 'panel wide' }, h('h2', {}, 'What to do now'), h('div', { class: 'no-trade' }, h('h3', {}, 'No SNR trade now'),
      h('p', {}, p?.state === 'no level' ? `The storyline is ${story}, but there is no fresh 4 hour ${story === 'up' ? 'support below' : 'resistance above'} the price. Wait for a new level to form.` : 'There is no storyline yet, so the routine stays out.')));
  }
  if (p.state === 'cancelled') {
    return h('section', { class: 'panel wide' }, h('h2', {}, 'What to do now'), h('div', { class: 'no-trade' }, h('h3', {}, 'The last setup was cancelled'),
      h('p', {}, `A 4 hour candle touched ${price(p.level, d)}, but at ${clock(p.cancelledAt)} a 15 minute candle closed ${p.side === 'buy' ? 'below' : 'above'} it before any confirmation. The routine drops it. Wait for the next fresh level.`)));
  }
  const buy = p.side === 'buy';
  const past = buy ? 'above' : 'below';
  // Only the steps for the state we are in are written, since each state carries different prices.
  const steps = {
    wait: () => [[`Price ${buy ? 'falls' : 'rises'} to the fresh 4 hour level at ${price(p.level, d)}`, false], [`A 4 hour candle touches it and closes back ${past} it, not through it`, false], [`Then a 15 minute candle closes ${past} its nearest level. Enter at that close`, false]],
    touched: () => [[`A 4 hour candle touched ${price(p.level, d)} and closed back ${past} it`, true], [`A 15 minute candle closes ${past} ${p.trigger ? price(p.trigger, d) : 'its nearest level'}, before ${clock(p.until)}`, false], [`Enter at that close. Stop ${buy ? 'below' : 'above'} ${price(p.stop, d)}`, false]],
    skip: () => [[`A 4 hour candle touched ${price(p.level, d)} and closed back ${past} it`, true], ['The next fresh level is too close for a target', false], ['Skip it and wait for the next one', false]],
    confirmed: () => [['A 4 hour candle touched a fresh level and held', true], [`A 15 minute candle closed ${past} its level at ${clock(p.confirmedAt)}`, true], [`${cap(p.side)} near ${price(p.entry, d)}, stop ${price(p.stop, d)}, target ${price(p.target, d)}`, false]],
  }[p.state]();
  const words = { wait: 'WAIT FOR PRICE', touched: 'WAIT FOR THE 15 MINUTE CLOSE', skip: 'TARGET TOO CLOSE', confirmed: 'CONFIRMED ON 15 MINUTES' }[p.state];
  const levels = (extra) => [...(p.target ? [['Target, next fresh level', p.target, 'up']] : []), ...extra, ['Price now', a.last, 'now'], [p.estimate ? 'Stop loss (estimate)' : 'Stop loss', p.stop, 'down']];
  const setup = {
    made: Date.now(), market: a.name, sub: '4 hour chart: the setup', digits: d, tone: p.side,
    label: p.state === 'skip' ? 'SKIP' : p.state === 'confirmed' ? `SNR ${p.side.toUpperCase()} NOW` : `SNR ${p.side.toUpperCase()}`, bars: a.bars,
    zones: p.target ? [[p.entry, p.target, 1], [p.entry, p.stop, 0]] : [[p.entry, p.stop, 0]], path: p.target ? [p.entry, p.target] : undefined,
    levels: levels([[p.state === 'wait' ? 'Fresh 4h level' : p.state === 'confirmed' ? 'Entry' : 'Touched 4h level', p.state === 'wait' ? p.level : p.state === 'confirmed' ? p.entry : p.level, 'entry']]),
    when: { ready: p.state === 'confirmed', state: words, steps },
    foot: p.target ? `Target is ${p.rr.toFixed(1)} times the risk` : 'No fresh level beyond for a target',
  };
  // The 15 minute chart: where the confirmation has to happen, or where it happened.
  const confirm = a.bars15 && {
    made: Date.now(), market: a.name, sub: '15 minute chart: the confirmation', digits: d, tone: p.state === 'confirmed' ? p.side : 'wait',
    label: p.state === 'confirmed' ? 'CONFIRMED' : p.state === 'wait' ? 'NOT YET' : 'WAITING', bars: a.bars15,
    zones: p.state === 'confirmed' ? [[p.entry, p.stop, 0]] : [],
    levels: [
      ...(p.state === 'touched' && p.trigger ? [[`Close ${past} this`, p.trigger, 'up']] : []),
      ...(p.state === 'confirmed' ? [['Entry', p.entry, 'entry']] : []),
      ...(p.level && p.state !== 'confirmed' ? [['4h level', p.level, 'entry']] : []),
      ['Price now', a.last, 'now'],
      ...(p.state !== 'wait' && p.stop ? [['Stop loss', p.stop, 'down']] : []),
    ],
    foot: p.state === 'confirmed' ? `Confirmed at ${clock(p.confirmedAt)}` : p.state === 'touched' ? `Waiting for a close ${past} ${price(p.trigger ?? p.entry, d)}` : 'The 15 minute check starts after the 4 hour touch',
  };
  const short = {
    skip: () => `Skip it. The next fresh level is only ${p.rr?.toFixed(1)} times the risk away, and the routine needs at least 1.5.`,
    wait: () => `Do not ${p.side} yet. Wait for price to reach ${price(p.level, d)}.${p.tooClose ? ` As things stand the next fresh level is only ${p.rr.toFixed(1)} times the risk away, so the routine would probably skip it. That can change after the touch.` : ''}`,
    touched: () => `Price has touched the 4 hour level. Now watch the 15 minute chart: ${p.side} only when a 15 minute candle closes ${past} ${price(p.trigger ?? p.entry, d)}.`,
    confirmed: () => `The 15 minute confirmation is in. The routine ${buy ? 'buys' : 'sells'} near ${price(p.entry, d)}. If price is already far from it, skip it rather than chase.`,
  }[p.state]();
  return h('section', { class: 'panel wide' }, h('h2', {}, 'What to do now'),
    h('p', { class: `short ${p.state === 'confirmed' ? 'go' : ''}` }, h('b', {}, 'In short: '), short),
    h('div', { class: 'snr-pics' }, tradeCard(setup), confirm && tradeCard(confirm)),
    h('div', { class: 'snr-steps' },
      h('ol', { class: 'steps' }, steps.map(([t, done]) => h('li', { class: done ? 'done' : '' }, t))),
      h('dl', { class: 'orders' },
        h('div', {}, h('dt', {}, p.state === 'wait' ? 'Level to wait for' : p.state === 'confirmed' ? 'Entry' : '15 minute close past'), h('dd', { class: 'num' }, price(p.state === 'wait' ? p.level : p.state === 'confirmed' ? p.entry : (p.trigger ?? p.entry), d))),
        h('div', { class: 'loss' }, h('dt', {}, p.estimate ? 'Stop loss, about' : 'Stop loss'), h('dd', { class: 'num' }, price(p.stop, d))),
        p.target && h('div', { class: 'gain' }, h('dt', {}, 'Take profit'), h('dd', { class: 'num' }, price(p.target, d)))),
      h('p', { class: 'hint' }, p.estimate ? 'The stop loss is an estimate. The routine puts it past the lowest point between the touch and the entry, plus a little room, so it is only known after the touch.' : 'Stop: past the lowest point since the touch, plus a tenth of a normal 15 minute candle. Target: the nearest fresh 4 hour level beyond, or a daily one.'),
      a.synthetic && h('p', { class: 'late' }, 'This index comes from a random number generator. No method has a proven edge on it.')));
}

function record() {
  const ahead = PAST.average > 0;
  $('snr-past').replaceChildren(h('div', { class: 'past' },
    h('div', { class: 'rate' }, h('strong', { class: ahead ? 'up' : 'down' }, `${PAST.won}%`), h('span', {}, `won of ${PAST.n.toLocaleString('en-US')} trades`)),
    h('div', { class: 'meter', role: 'img', 'aria-label': `Won ${PAST.won}%, needs about ${PAST.need}%` }, h('i', { class: ahead ? 'gain' : 'loss', style: `width:${PAST.won}%` }), h('b', { style: `left:${PAST.need}%` })),
    h('p', {}, `Its targets were far, ${PAST.rr} times the risk on average, so it needed to win about ${PAST.need}% to break even. The average result was ${PAST.average} for every 1 risked: close to even, a little below. It was ahead in ${PAST.good} of ${PAST.years} years.`),
    h('p', { class: 'hint' }, 'The same routine as on this page, run over 2012 to 2022 on gold and 11 currency pairs, with the spread paid. Over that long a history there are only 1 hour candles, so the 1 hour chart stood in for the 15 minute one. No method is sure: keep each trade small.')));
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
    const keepers = groups.filter((g) => ['1D', '4h', '1h', '15m'].every((f) => g.frames.includes(f)));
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
