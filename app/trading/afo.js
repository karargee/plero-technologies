// The AirForexOne page: that method on its own, so it can be judged by itself.
import { $, h, call, price, keep, remember, pleroAtWork, cap } from './ui.js';
import { tradeCard } from './tradecard.js';
import { AFO_PAST } from '../../shared/trading/afo.js';
import { ENTRY15 } from '../../shared/trading/entry15.js';

let busy = false;
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const way = (n) => (n > 0 ? '▲ Up' : n < 0 ? '▼ Down' : '◆ Mixed');

function trendPanel(a) {
  const { trend } = a.plan;
  const agree = trend.day && trend.day === trend.h4;
  return h('section', { class: 'panel' }, h('div', { class: 'split' }, h('h2', {}, '1. The trend'), h('span', { class: 'hint' }, `${a.name} ${price(a.last, a.digits)}`)),
    h('div', { class: 'afo-trend' },
      h('div', { class: `st big ${trend.day > 0 ? 'up' : trend.day < 0 ? 'down' : 'none'}` }, h('small', {}, 'Daily'), h('b', {}, way(trend.day))),
      h('div', { class: `st big ${trend.h4 > 0 ? 'up' : trend.h4 < 0 ? 'down' : 'none'}` }, h('small', {}, '4 hour'), h('b', {}, way(trend.h4)))),
    h('p', {}, agree ? `Both go ${trend.day > 0 ? 'up, so only buys' : 'down, so only sells'}. AirForexOne trades with the bigger charts, never against them.` : 'The daily and 4 hour charts do not agree, so there is no trade. AirForexOne waits for a clean trend.'));
}

const stateWords = {
  'no trend': 'NO TREND', 'no breakout': 'WAIT FOR A BREAKOUT', pullback: 'WAIT FOR 0.618', wait: 'WAIT FOR 0.618', watching: 'WATCH 15 MINUTES',
  confirmed: 'CONFIRMED', weak: 'WEAK: SKIP', costly: 'SPREAD TOO BIG', cancelled: 'CANCELLED', expired: 'TOO LATE', won: 'ALREADY WON', lost: 'ALREADY LOST',
};

function planPanel(a) {
  const p = a.plan;
  const d = a.digits;
  const head = h('h2', {}, '2. What to do now');
  if (p.state === 'no trend') return h('section', { class: 'panel wide' }, head, h('div', { class: 'no-trade' }, h('h3', {}, 'No trade'), h('p', {}, 'The daily and 4 hour trends do not agree. Check again later, or try another market.')));
  const buy = p.side === 'buy';
  const past = buy ? 'above' : 'below';
  const L = p.setup?.levels;
  if (p.state === 'no breakout') {
    return h('section', { class: 'panel wide' }, head, h('div', { class: 'no-trade' }, h('h3', {}, `Wait for a breakout ${buy ? 'up' : 'down'}`),
      h('p', {}, p.small ? 'The last breakout was too small to measure. Wait for a bigger one.' : `The trend is ${buy ? 'up' : 'down'}, but no 1 hour candle has closed ${past} the last swing ${buy ? 'high' : 'low'} recently. Wait for one, then for the pullback.`)));
  }
  const go = p.state === 'confirmed' && !p.chase;
  const after = ['confirmed', 'won', 'lost', 'costly', 'weak'].includes(p.state);
  const steps = [
    [`Daily and 4 hour trends both go ${buy ? 'up' : 'down'}`, true],
    [`A 1 hour candle closed ${past} the swing ${buy ? 'high' : 'low'} at ${price(p.setup.broke, d)}`, true],
    [`Price pulls back to the 0.618 level at ${price(L[0.618], d)}`, !['pullback', 'wait'].includes(p.state)],
    [`A 15 minute candle closes ${past} the last 3 ${buy ? 'highs' : 'lows'}, and passes at least 2 of 3 quality checks`, after && p.state !== 'weak'],
    [`Enter. Stop past the ${buy ? 'lowest' : 'highest'} point since the touch. At TP1 (${ENTRY15.first}× the risk) move the stop to the entry. TP2 is ${ENTRY15.target}×`, go],
  ];
  const short = {
    pullback: () => `Do not ${p.side} yet. Wait for price to come back to ${price(L[0.618], d)}. A close ${buy ? 'below' : 'above'} ${price(p.setup.base, d)} ends the idea.`,
    wait: () => `Do not ${p.side} yet. Wait for price to come back to ${price(L[0.618], d)}.`,
    watching: () => `Price is at the 0.618. Now watch the 15 minute chart: ${p.side} only when a candle closes ${past} ${price(p.trigger, d)}, before ${clock(p.until)}.`,
    confirmed: () => (p.chase ? `It confirmed at ${clock(p.at)}, but price has already run more than halfway to the target. Do not chase it.` : `Confirmed at ${clock(p.at)}. ${cap(p.side)} near ${price(p.entry, d)}, stop ${price(p.stop, d)}. At TP1 ${price(p.tp1, d)} move the stop to the entry. TP2 ${price(p.target, d)}.`),
    weak: () => `A 15 minute candle broke out at ${clock(p.at)}, but it passed fewer than 2 of the 3 quality checks. Skip it.`,
    costly: () => 'The 15 minute stop would be so small that the spread eats too much of it. Skip it.',
    cancelled: () => `Price closed through the start of the move at ${clock(p.at)}. The idea is over.`,
    expired: () => 'Price reached the 0.618 some time ago and no 15 minute confirmation came. Wait for the next breakout.',
    won: () => `It confirmed at ${clock(p.at)} and has already reached its target. Too late now.`,
    lost: () => `It confirmed at ${clock(p.at)} and has already hit its stop.`,
  }[p.state]();
  const fibCard = {
    made: Date.now(), market: a.name, sub: '1 hour chart: the breakout and the 0.618 pullback', digits: d, tone: go ? p.side : 'wait',
    label: stateWords[p.state] ?? '', bars: a.bars,
    zones: [[L[0.618], L[0.786], 1]],
    levels: [['Start (1.0)', L[1], 'down'], ['0.786', L[0.786], 'down'], ['0.618: entry zone', L[0.618], 'entry'], ['0.5', L[0.5], 'now'], ['End of move (0)', L[0], 'up'], ['Price now', a.last, 'now']],
    foot: `The move was ${p.setup.size.toFixed(1)} normal 1 hour candles`,
  };
  const entryCard = a.bars15 && {
    made: Date.now(), market: a.name, sub: '15 minute chart: the entry', digits: d, tone: go ? p.side : 'wait',
    label: go ? `${p.side.toUpperCase()} NOW` : stateWords[p.state] ?? '', bars: a.bars15,
    zones: p.entry ? [[p.entry, p.target, 1], [p.entry, p.stop, 0]] : [],
    path: p.entry ? [p.entry, p.target] : undefined,
    levels: [
      ...(p.entry ? [['TP2', p.target, 'up'], ['TP1, stop to entry', p.tp1, 'up'], ['Entry', p.entry, 'entry']] : []),
      ...(p.state === 'watching' ? [[`Close ${past} this`, p.trigger, 'up']] : []),
      ...(p.entry ? [] : [['0.618', L[0.618], 'entry']]),
      ['Price now', a.last, 'now'],
      ...(p.stop ? [[p.entry ? 'Stop loss' : 'Stop, about', p.stop, 'down']] : []),
    ],
    foot: go ? `Confirmed at ${clock(p.at)}` : 'The entry comes from the 15 minute chart',
  };
  const row = (name, v, cls) => v !== undefined && h('div', { class: cls }, h('dt', {}, name), h('dd', { class: 'num' }, price(v, d)));
  return h('section', { class: 'panel wide' }, head,
    h('p', { class: `short ${go ? 'go' : ''}` }, h('b', {}, 'In short: '), short),
    h('div', { class: 'snr-pics' }, tradeCard(fibCard), entryCard && tradeCard(entryCard)),
    h('div', { class: 'snr-steps' },
      h('ol', { class: 'steps' }, steps.map(([t, done]) => h('li', { class: done ? 'done' : '' }, t))),
      p.entry ? h('dl', { class: 'orders' }, row('Entry', p.entry, ''), row('Stop loss', p.stop, 'loss'), row('TP1: move stop to entry', p.tp1, 'gain'), row('TP2', p.target, 'gain'))
        : h('dl', { class: 'orders' }, row('Wait for', L[0.618], ''), row(p.side === 'buy' ? 'Idea ends below' : 'Idea ends above', p.setup.base, 'loss')),
      a.synthetic && h('p', { class: 'late' }, 'This index comes from a random number generator. No chart method has a proven edge on it.')));
}

function record() {
  const P = AFO_PAST;
  const line = (label, x) => h('tr', {}, h('th', {}, label), h('td', { class: 'num' }, x.n.toLocaleString('en-US')), h('td', { class: 'num' }, `${x.won}%`), h('td', { class: `num ${x.average >= 0 ? 'up' : 'down'}` }, `${x.average > 0 ? '+' : ''}${x.average.toFixed(2)}`));
  $('afo-past').replaceChildren(
    h('div', { class: 'scroll' }, h('table', { class: 'lvtable' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Version'), h('th', {}, 'Trades'), h('th', {}, 'Won'), h('th', {}, 'Per 1 risked'))),
      h('tbody', {},
        line('Order at 0.618, stop past the swing, 3 to 1', P.plain),
        line('Order at 0.618, stop past 0.786, 3 to 1', P.tight),
        line('This page: 15 minute confirmation at 0.618', P.confirmed)))),
    h('p', {}, `Played on ${P.markets} markets (forex, gold, BTC and Deriv synthetics), ${P.from} to ${P.to}, with the spread paid. All three versions came out about even: none made money after the spread, and none lost much. The 15 minute confirmation wins more often (36%) with a smaller stop, so the losing runs are shorter. That is why this page uses it. It is a disciplined routine, not an edge.`),
    h('p', { class: 'hint' }, 'These rules were built from AirForexOne\'s public posts. Their ebooks were not read, and their own trading adds judgement that fixed rules cannot copy, such as choosing the best zones and times. They make no win rate claims. No method is sure: risk about 1% a trade.'));
}

async function check(e) {
  e?.preventDefault();
  if (busy) return;
  busy = true;
  const list = $('afo-market');
  keep('afo', list.value);
  $('afo-go').disabled = true;
  $('afo-out').replaceChildren(h('section', { class: 'panel wide' }, pleroAtWork(`Plero is reading ${list.selectedOptions[0]?.textContent ?? 'the market'} the AirForexOne way`)));
  try {
    const a = await call(`/api/trading/afo?symbol=${encodeURIComponent(list.value)}`);
    $('afo-out').replaceChildren(trendPanel(a), planPanel(a));
  } catch (err) {
    $('afo-out').replaceChildren(h('section', { class: 'panel wide' }, h('p', { class: 'hint error' }, err.message)));
  }
  busy = false;
  $('afo-go').disabled = false;
}

async function fill() {
  const list = $('afo-market');
  try {
    const { groups } = await call('/api/trading/markets');
    const keepers = groups.filter((g) => ['1D', '4h', '1h', '15m'].every((f) => g.frames.includes(f)));
    list.replaceChildren(...keepers.map((g) => h('optgroup', { label: g.name }, g.symbols.map((s) => h('option', { value: s.id }, s.name)))));
  } catch { /* the short list stays */ }
  list.value = remember('afo', 'deriv:frxEURUSD');
  if (!list.value) list.selectedIndex = 0;
}

let started = false;
export function openAfo() {
  if (started || $('afo').hidden) return;
  started = true;
  record();
  fill();
}

export function setupAfo() {
  $('afo-form').addEventListener('submit', check);
}
