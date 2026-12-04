// The win rates on the Strategies page, counted from past prices.
import { $, h, signed, tone, keep, remember } from './ui.js';
import { breakEven, winRate } from '../../shared/trading/winrate.js';
import { modelNames } from '../../shared/trading/models.js';

let history = null;
let asked = false;

function bars(years, need) {
  // Each bar is one year. Above the middle line it beat break-even, below it did not.
  return h('div', { class: 'years', role: 'img', 'aria-label': years.map((y) => `${y.year}: ${y.won.toFixed(0)}%`).join(', ') },
    years.map((y) => h('i', { class: y.won >= need ? 'gain' : 'loss', title: `${y.year}: won ${y.won.toFixed(0)}% of ${y.n}`, style: `--v:${Math.min(1, Math.abs(y.won - need) / 14)}` })));
}

function show() {
  const filter = { market: $('w-market').value || undefined, frame: $('w-frame').value || undefined, trend: $('w-trend').value || undefined };
  keep('winrates', [$('w-market').value, $('w-frame').value, $('w-trend').value]);
  const need = breakEven(history);
  const rows = [...Object.entries(modelNames), ['A', 'Grade A trades']].map(([model, name]) => ({ name, model, r: winRate(history, { ...filter, model, ...(model === 'A' && { trend: undefined }) }) })).filter((x) => x.r && x.r.n >= 30).sort((a, b) => b.r.average - a.r.average);
  const best = rows[0]?.r;
  $('w-out').replaceChildren(h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Method'), ['Trades', 'Won', 'Average'].map((x) => h('th', { class: 'n' }, x)), h('th', {}, 'Year by year'))),
    h('tbody', {}, rows.map(({ name, r }) => h('tr', {}, h('td', {}, h('b', {}, name)), h('td', { class: 'n' }, r.n.toLocaleString('en-US')), h('td', { class: 'n' }, `${r.won.toFixed(1)}%`),
      h('td', { class: `n ${tone(r.average)}` }, signed(r.average)), h('td', {}, bars(r.byYear, need), h('small', {}, `${r.good} of ${r.byYear.length} years ahead`))))))),
  h('p', {}, h('b', {}, `You must win ${need.toFixed(0)}% to break even`), ` when you aim for 2 to 1 and pay the spread. ${best && best.average > 0 ? 'A method can look good for one market here and still be luck: ' : ''}When we picked the best of these from the early years, they did no better than the rest in the years that followed. So use this to see what is normal, not to find a sure winner.`),
  h('p', { class: 'hint' }, 'Average is the result for every 1 risked. Years are 2012 to 2022 and the 12 months to December 2026. Deriv synthetics are left out, because a random number generator has no past to learn from.'));
}

/** Loads the numbers the first time the page is opened. */
export async function openWinRates() {
  if (asked || $('strategies').hidden) return;
  asked = true;
  try {
    history = (await import('../../shared/trading/history.js')).default;
    $('w-market').append(...Object.keys(history.markets).sort().map((m) => h('option', { value: m }, m)));
    const [market, frame, trend] = remember('winrates', ['Gold/USD', '', 'with']);
    $('w-market').value = history.markets[market] ? market : '';
    $('w-frame').value = frame;
    $('w-trend').value = trend;
    for (const id of ['w-market', 'w-frame', 'w-trend']) $(id).addEventListener('change', show);
    show();
  } catch {
    asked = false;
    $('w-out').replaceChildren(h('p', { class: 'hint error' }, 'The win rates did not load. Open this page again to retry.'));
  }
}
