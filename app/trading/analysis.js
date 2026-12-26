// Shows a finished analysis: what the trade says, where it could go, and what to learn from it.
import { $, call, root, h, price, cap, kv, size, keep, remember, position, arrive, pleroAtWork } from './ui.js';
import { openStrategy, strategyName } from './library.js';
import { tradeCard, tradeView, sideView, reasonsFor, watchView, whenFor, orderName, digitsFor } from './tradecard.js';
import { planTrade, saveButton } from './journal.js';
import { prose } from './research.js';
import { strictExtras, strictMarkets, strictState } from '../../shared/trading/strict.js';
import { toolList } from '../../shared/trading/tools.js';
import { explainTrade, moneyFor } from '../../shared/trading/explain.js';
import { ENTRY15, ENTRY15_PAST, BEST_HOURS, STRATEGY_PAST } from '../../shared/trading/entry15.js';
import { modelNames } from '../../shared/trading/models.js';
import { TOPDOWN_PAST } from '../../shared/trading/topdown.js';

const box = (...kids) => $('result').replaceChildren(h('div', { class: `result ${strictOn() ? 'strict' : ''}`, id: 'verdict' }, kids));
// Check my trade now shows one trade only: the best strict one, entered on its 15 minute confirmation.
const strictOn = () => true;
const section = (title, cls, ...kids) => h('section', { class: cls }, h('div', { class: 'split' }, h('h2', {}, title)), kids);

// While the chart is being read, it is shown being scanned.
export function showReading(shots) {
  box(h('section', { class: 'reading' },
    h('div', { class: 'scan' }, h('img', { src: shots[0].url, alt: '' })),
    h('div', {}, pleroAtWork('Plero is on it'), h('h2', { class: 'title' }, 'Reading your chart'),
      h('p', {}, 'The pictures come first, usually in a few seconds. The full explanation follows.'),
      h('ul', {}, ['The trend and key prices', 'Every timeframe, from the week down to 15 minutes', 'Interest rates, big funds, market fear and the news', 'Your own trade, if one is open', 'Where the next buy and the next sell could be'].map((t, i) => h('li', { style: `animation-delay:${i * 0.5}s` }, t))))));
  $('verdict').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

export function showScanning(name) {
  box(h('section', {}, pleroAtWork(`Plero is checking ${name}`), h('p', {}, 'Reading live prices on every timeframe. This takes a few seconds.')));
  $('verdict').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

export function showMessage(title, text, waiting) {
  box(h('section', {}, h('h2', { class: 'title' }, title), h('p', {}, text), waiting && h('div', { class: 'wait' })));
  $('verdict').scrollIntoView({ block: 'nearest' });
}

const unitsText = (market, plan) => {
  const p = position(market, plan.risk);
  if (!p) return 'Enter an account size and risk to see a position size.';
  return `Risking ${p.cash.toLocaleString('en-US', { maximumFractionDigits: 2 })} allows ${p.text}. ${p.currency ? `This assumes the account is in ${p.currency}.` : 'This assumes your account is in the same currency as the price.'}`;
};

/* ---------- Setups ---------- */

const meaning = {
  market: 'You enter at the price now, once the signal below is there.',
  limit: 'The order waits for a better price than now. It may never fill.',
  stop: 'The order only opens if price moves past your entry, which shows it is going your way.',
};

// What to press and type, in order.
function steps(s, live, market) {
  const d = digitsFor(live);
  const num = (p) => h('b', { class: 'num' }, price(p, d));
  return h('ol', { class: 'steps' },
    h('li', {}, 'Open ', h('b', {}, market), ' on your trading platform.'),
    h('li', {}, 'Choose ', h('b', {}, orderName(s)), '.', h('small', {}, meaning[s.order])),
    s.order !== 'market' && h('li', {}, 'Price: ', num(s.plan.entry)),
    h('li', { class: 'loss' }, 'Stop loss: ', num(s.plan.stop)),
    h('li', { class: 'gain' }, 'Take profit: ', s.plan.targets.map((t, i) => [i ? ', then ' : '', num(t.price)])));
}

const states = {
  stopped: 'Too late: the price has already passed the stop loss. Do not place this one.',
  reached: 'Too late: the price has already reached the first target. Do not chase it.',
};

const marketOf = (a, live) => live?.symbol ?? (a.instrument === 'Not shown' ? 'Your market' : a.instrument);

/* Every picture is kept in this browser, so it is still there after a refresh. */
const KEEP = 10;
function show(view) {
  keep('pictures', [view, ...remember('pictures', [])].slice(0, KEEP));
  return tradeCard(view);
}

// skip: how many of the newest are already on the page as part of the result.
export function showPictures(skip = 0) {
  const all = remember('pictures', []).slice(skip);
  $('pictures').hidden = !all.length;
  $('pictures').replaceChildren(h('div', { class: 'split' }, h('h2', {}, 'Your last pictures'),
    h('button', { class: 'btn', type: 'button', onclick: () => { keep('pictures', []); showPictures(); } }, 'Clear them')),
  h('p', { class: 'hint' }, 'Saved in this browser only. Prices move, so check an old picture against the price now before you use it.'),
  h('div', { class: 'gallery' }, all.map((view) => {
    try { return tradeCard(view, { quiet: true }); } catch { return null; } // one kept by an older version of the site
  })));
}

/* ---------- Buy and sell, side by side ---------- */

const grades = { A: 'the most things line up', B: 'with the trend, but fewer things line up', C: 'little lines up, so be careful' };

const per = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}`;

/** How this kind of trade really ended in past years, beside what it needs to break even. */
export function pastPanel(p, title) {
  if (!p) return h('section', { class: 'past' }, h('h4', {}, title), h('p', {}, 'There is no long price history for this market, so no win rate can be given.'));
  const ahead = p.average > 0;
  return h('section', { class: 'past' }, h('h4', {}, title),
    h('div', { class: 'rate' }, h('strong', { class: ahead ? 'up' : 'down' }, `${p.won.toFixed(0)}%`), h('span', {}, `won of ${p.n.toLocaleString('en-US')} trades`)),
    h('div', { class: 'meter', role: 'img', 'aria-label': `Won ${p.won.toFixed(0)}%, needs ${p.need.toFixed(0)}% to break even` }, h('i', { class: ahead ? 'gain' : 'loss', style: `width:${p.won}%` }), h('b', { style: `left:${p.need}%` })),
    h('p', { class: 'hint' }, `The line is the ${p.need.toFixed(0)}% needed to break even at 2 to 1. Average result ${per(p.average)} for every 1 risked. It made money in ${p.good} of ${p.years} years.`));
}

// What this trade could lose and win in the visitor's own money.
// second: how many times the risk TP2 is (2 for the usual trades, 1.5 for the 15 minute entry).
function moneyBox(second = 2) {
  const saved = remember('size', {});
  const out = h('p', { role: 'status' });
  const now = { account: saved.account || 100, risk: saved.risk || 1 };
  const write = () => {
    const m = moneyFor(now.account, now.risk);
    const cash = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
    out.textContent = m ? `If it hits the stop loss you lose ${cash(m.lose)} and have ${cash(m.left)} left. TP1 wins ${cash(m.one)} and TP2 wins ${cash(m.one * second)}, before the broker's costs.${now.risk > 2 ? ' That is a high risk for one trade. Most careful traders stay at 1% or 2%.' : ''}` : 'Type your account and a risk of up to 100%.';
  };
  const field = (label, key) => h('label', {}, label, h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: now[key], oninput: (e) => {
    now[key] = size[key] = Math.max(0, Number(e.target.value) || 0);
    keep('size', size);
    write();
  } }));
  write();
  return h('div', { class: 'cashbox' }, h('h5', {}, 'Your money'), h('div', {}, field('Money in account', 'account'), field('Risk on this trade, %', 'risk')), out);
}

function explained(t, a) {
  const chart = a.charts[t.frame];
  const d = digitsFor(chart);
  return explainTrade(t, {
    f: (n) => price(n, d), range: chart.range, ready: whenFor(t, a).ready, better: a.action.better, against: a.action.against, best: a.times?.best, view: a.view, synthetic: a.today.synthetic, closed: a.today.closed, strict: strictState(t) !== 'no',
  });
}

export function tradeBody(t, a, view) {
  const d = digitsFor(a.charts[t.frame]);
  const when = whenFor(t, a);
  const { good, bad } = reasonsFor(t, a);
  const row = (name, p, cls) => h('div', { class: cls }, h('dt', {}, name), h('dd', { class: 'num' }, price(p, d)));
  const list = (items, cls) => h('ul', { class: cls }, items.map((x) => h('li', {}, x)));
  const { short, parts } = explained(t, a);
  return [
    h('p', { class: 'short' }, h('b', {}, 'In short: '), short),
    h('p', { class: `grade g${t.grade}` }, h('b', {}, t.grade), h('span', {}, h('strong', {}, `Grade ${t.grade}`), `: ${grades[t.grade]}`)),
    h('section', { class: `when ${when.ready ? 'ready' : ''}` }, h('h4', {}, 'When to enter'), h('b', {}, when.ready ? 'The signal is there now' : cap(when.state.toLowerCase())),
      h('ol', {}, when.steps.map(([text, done]) => h('li', { class: done ? 'done' : '' }, text, done && h('span', { class: 'sr' }, ' (done)'))))),
    h('dl', { class: 'orders' }, row(when.ready ? `${cap(t.side)} now, near` : 'Entry would be near', t.entry, ''), row('Stop loss (SL)', t.stop, 'loss'), t.targets.map((x, i) => row(`Take profit ${i + 1} (TP${i + 1})`, x.price, 'gain'))),
    moneyBox(),
    h('details', { class: 'explain', open: true }, h('summary', {}, 'The full explanation'), parts.map(([title, text]) => h('section', {}, h('h5', {}, title), h('p', {}, text)))),
    pastPanel(t.past, 'How trades like this did in past years'),
    t.past && h('p', { class: 'hint' }, `Counted on ${t.past.scope}, ${t.past.frame} chart, 2012 to 2022 and the last 12 months.${t.past.same ? '' : ` There is no long history for ${t.frame}, so it may be worse there.`}`),
    h('p', { class: 'hint' }, `Skip it if your broker's spread is more than ${price(t.maxSpread, d)}, a tenth of the stop loss.`),
    h('h4', {}, `Reasons to ${t.side}`), list(good, 'for'),
    bad.length > 0 && [h('h4', {}, 'Reasons against it'), list(bad, 'against')],
    saveButton(() => ({ market: a.today.symbol, symbol: a.today.id, side: t.direction, entry: t.entry, stop: t.stop, target: t.targets[1].price, method: t.name, frame: t.frame, grade: t.grade }), view),
  ];
}

function sideCard(side, a) {
  const t = a.trades.find((x) => x.side === side);
  const best = a.action.better === side;
  const view = t && sideView(t, a);
  if (!t) return h('article', { class: 'side-card' }, h('header', {}, h('h3', {}, `Next ${side}`)), h('p', {}, `There is no place to ${side} from near the price now, on any timeframe.`));
  return h('article', { class: `side-card ${side} ${best && t.trend > 0 ? 'best' : ''}` },
    h('header', {}, h('h3', {}, side === 'buy' ? 'If you buy' : 'If you sell'), h('span', { class: 'badge' }, best ? (t.trend > 0 ? 'Better choice' : 'Stronger, but wait') : a.action.better ? 'Weaker side' : a.action.against ? 'Mixed signals' : 'No clear winner')),
    show(view), tradeBody(t, a, view));
}

// Everything else nearby, each with its own picture when it is opened.
function nearest(a) {
  const shown = ['buy', 'sell'].map((s) => a.trades.find((x) => x.side === s));
  const rest = a.trades.filter((t) => !shown.includes(t));
  if (!rest.length) return null;
  return h('section', { class: 'nearest' }, h('h3', {}, 'Other trades nearby'), h('p', { class: 'hint' }, 'Best first. Open one for its picture and its steps.'),
    rest.map((t) => {
      const d = digitsFor(a.charts[t.frame]);
      const body = h('div', { class: 'side-card' });
      return h('details', { ontoggle: (e) => { if (e.target.open && !body.childElementCount) { const view = sideView(t, a); body.append(...[tradeCard(view), tradeBody(t, a, view)].flat(3).filter(Boolean)); } } },
        h('summary', {}, h('span', { class: `badge ${t.direction}` }, cap(t.side)), h('b', {}, t.name), h('span', {}, t.frame), h('span', { class: 'num' }, t.ready ? 'Signal now' : `at ${price(t.entry, d)}`), h('small', {}, `Grade ${t.grade}`)), body);
    }));
}

// The trade the visitor already has, read from their screenshot.
function ownTrade(a) {
  const { mine } = a;
  if (!mine) return null;
  const d = digitsFor(a.today);
  const ok = mine.notes.filter((n) => n.ok).length;
  return h('section', { class: 'own' }, h('h3', {}, `Your trade: ${mine.direction === 'long' ? 'buy' : 'sell'} at ${price(mine.entry, d)}`),
    h('p', {}, [mine.stop && `Stop loss ${price(mine.stop, d)}.`, mine.target && `Take profit ${price(mine.target, d)}.`, `Price is now ${price(a.today.last, d)}, so it is ${mine.inProfit ? 'in profit' : 'losing'}${mine.now === null ? '' : ` by ${Math.abs(mine.now).toFixed(1)} times what you risked`}.`].filter(Boolean).join(' ')),
    h('b', {}, `${ok} of ${mine.notes.length} checks passed`),
    h('ul', {}, mine.notes.map((n) => h('li', { class: n.ok ? 'yes' : 'no' }, h('span', { class: 'sr' }, n.ok ? 'Passed: ' : 'Not passed: '), n.text))),
    mine.closer && h('p', {}, `The nearest place for this kind of trade is `, h('b', { class: 'num' }, price(mine.closer, d)), '.'),
    h('p', { class: 'hint' }, 'If these prices are not your trade, they were misread. Send a screenshot where the SL and TP labels can be seen clearly.'));
}

// Which timeframe is clearest now, and what to use each one for.
function timeframes(a) {
  const { times } = a;
  if (!times?.frames.length) return null;
  const job = times.best && [['Direction', times.direction, 'See which way the market is going'], ['Trade', times.best, 'Find the zone, the stop loss and the take profit'], ['Entry', times.trigger, 'Watch for the turn, for a closer look at the entry']];
  return h('section', { class: 'times-now' },
    h('h3', {}, times.best ? `Best timeframe now: ${times.best}` : 'No timeframe is clear now'),
    h('p', {}, times.best ? `The ${times.best} chart has the clearest side that agrees with the larger ones, so it is the one to trust first. Each picture says which timeframe it is on.` : `The timeframes disagree, so waiting is better.`),
    job && h('dl', { class: 'tiles jobs' }, job.map(([k, v, t]) => h('div', {}, h('dt', {}, k), h('dd', {}, v), h('small', {}, t)))),
    h('div', { class: 'frames' }, times.frames.map((f) => h('div', { class: f.frame === times.best ? 'on' : '' }, h('b', {}, f.frame),
      h('div', { class: 'tug' }, h('i', { class: 'gain', style: `flex-grow:${f.buy || 0.15}` }), h('i', { class: 'loss', style: `flex-grow:${f.sell || 0.15}` })),
      h('span', {}, f.better === 'buy' ? 'Buyers' : f.better === 'sell' ? 'Sellers' : 'Unclear')))));
}

// What the real world says about this market, from the numbers.
function fundamentalPanel(view, text) {
  if (!view) return null;
  const pull = { 1: 'for', '-1': 'against', 0: 'flat' };
  return h('section', { class: 'fview' },
    h('div', { class: 'split' }, h('h3', {}, view.lean === 'buy' ? 'The fundamentals lean towards buyers' : view.lean === 'sell' ? 'The fundamentals lean towards sellers' : 'The fundamentals are mixed')),
    view.urgent && h('p', { class: 'late' }, 'Major news for this market is due within 4 hours. Price can jump past a stop loss, so it is safer to wait until after it.'),
    h('ul', {}, view.lines.map((l) => h('li', { class: pull[l.way] }, h('span', { class: 'sr' }, { 1: 'Helps buyers: ', '-1': 'Helps sellers: ', 0: 'Neutral: ' }[l.way]), l.text))),
    view.news.length > 0 && h('p', {}, h('b', {}, 'Major news in the next 24 hours: '), view.news.map((n) => `${n.currency} ${n.title} at ${new Date(n.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`).join('; '), '.'),
    text && h('p', {}, text),
    h('a', { class: 'btn', href: '/trading/fundamentals', 'data-go': 'fundamentals' }, 'See all the fundamentals'));
}
export { fundamentalPanel };

const moreIdeas = (a) => h('details', { class: 'other' }, h('summary', {}, a.setups.length === 1 ? 'One more idea' : `${a.setups.length} more ideas`), a.setups.map((s) => setupRow(s, a)));

// Every standard tool on every timeframe. It is information: agreement between them did not win more in our test.
function toolPanel({ tools }) {
  if (!tools) return null;
  const { frames, votes, buy, sell, total } = tools;
  const mark = { 1: ['▲', 'Buyers', 'up'], '-1': ['▼', 'Sellers', 'down'], 0: ['·', 'No vote', 'soft'] };
  const groups = [...new Set(toolList.map((t) => t.group))];
  return h('section', { class: 'tools-panel' },
    h('h3', {}, 'Every chart tool, on every timeframe'),
    h('div', { class: 'tug', role: 'img', 'aria-label': `${buy} votes for buyers, ${sell} for sellers` }, h('i', { class: 'gain', style: `flex-grow:${buy || 0.15}` }), h('i', { class: 'loss', style: `flex-grow:${sell || 0.15}` })),
    h('div', { class: 'ends' }, h('span', {}, `Buyers ${buy}`), h('span', {}, `No vote ${total - buy - sell}`), h('span', {}, `Sellers ${sell}`)),
    h('details', {}, h('summary', {}, 'See each tool'),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Tool'), frames.map((f) => h('th', {}, f)))),
        groups.map((g) => h('tbody', {}, h('tr', {}, h('th', { colspan: frames.length + 1, scope: 'colgroup' }, g)), toolList.filter((t) => t.group === g).map((t) => h('tr', {},
          h('td', {}, h('b', {}, t.name), h('small', {}, t.what)), frames.map((f) => { const [sign, word, cls] = mark[votes[f][t.id]]; return h('td', { class: cls, title: word }, h('span', { 'aria-hidden': 'true' }, sign), h('span', { class: 'sr' }, word)); }))))))),
    h('p', { class: 'hint' }, 'More agreement is not a better chance. In about 178,000 past trades, those with nearly every tool behind them won 33%, and those with most tools against them won 34%. So these votes do not change the grade.'));
}

function bothSides(a) {
  const { action, today } = a;
  const { buy, sell } = action.points;
  const name = { buy: 'Buying', sell: 'Selling' };
  const agreed = Boolean(a.times?.best);
  const signal = a.trades.find((t) => t.side === action.better && whenFor(t, a).ready);
  const say = action.better && !agreed ? `${name[action.better]} has more behind it, but wait`
    : action.better ? `${name[action.better]} is the better choice right now`
    : action.against ? 'Mixed signals: waiting is better' : 'No clear winner: waiting is better';
  const more = action.better ? `Price action gives buying ${buy} points and selling ${sell}. ${!agreed ? 'The timeframes disagree, so it is safer to wait until they line up.' : signal ? `There is a signal now: ${signal.name.toLowerCase()} on the ${signal.frame} chart.` : 'Do not enter yet: wait for the steps under the picture.'}`
    : action.against ? `The chart rules lean towards ${action.lean === 'buy' ? 'buying' : 'selling'} (${buy} points for buying, ${sell} for selling), but your screenshot reads the other way.`
      : `Price action gives buying ${buy} points and selling ${sell}. One side needs at least 3 more than the other to be called better.`;
  return [
    ownTrade(a),
    h('div', { class: `winner ${action.better ?? ''}` }, h('h3', {}, say), h('p', {}, more),
      h('div', { class: 'tug', role: 'img', 'aria-label': `${buy} points for buying, ${sell} for selling` }, h('i', { class: 'gain', style: `flex-grow:${buy || 0.15}` }), h('i', { class: 'loss', style: `flex-grow:${sell || 0.15}` })),
      h('div', { class: 'ends' }, h('span', {}, `Buy ${buy}`), h('span', {}, `Sell ${sell}`))),
    fundamentalPanel(a.view, a.fundamentals),
    timeframes(a),
    a.why && h('p', { class: 'late' }, `${a.why} The pictures below use the prices now.`),
    h('p', { class: 'hint' }, `Drawn on live ${today.symbol} prices from ${today.source}. Your broker's prices can be slightly different, so check them first.${today.closed ? ' This market is closed now.' : ''}`),
    h('div', { class: 'duo' }, sideCard('buy', a), sideCard('sell', a)),
    nearest(a),
    toolPanel(a),
    h('details', { class: 'legend' }, h('summary', {}, 'What the marks mean, and how Plero chooses'),
      h('dl', { class: 'rows' }, [
        ['HH, HL', 'Higher high and higher low. Both together show buyers in control.'], ['LH, LL', 'Lower high and lower low. Both together show sellers in control.'],
        ['BOS', 'Break of structure: a candle closed past an old high or low, and the move carried on.'], ['CHoCH', 'Change of character: the break went against the last one, which can be the start of a turn.'],
        ['Demand, Supply', 'Where price left fast before. Buyers may be waiting at demand and sellers at supply.'], ['White arrow', 'The route price must take for the idea to work. It is not a forecast.'],
      ].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
      h('p', {}, 'Points come from fixed rules about structure, trend, momentum, zones and the fundamentals. They are not a chance of winning. Only finished candles count.'),
      h('p', {}, 'The win rates are real. We ran every method over about 178,000 past entries on gold and 11 currency pairs, with the spread paid. They all won about a third of the time at 2 to 1, which is close to even before the spread and a small loss after it. Grade A did better from 2018 onwards, and worse from 2012 to 2017.'),
      h('p', {}, 'So no trade is sure. Use this to be patient, to enter at a planned price and to limit losses, not as a promise of profit.')),
    today.synthetic && h('p', { class: 'hint' }, /boom/i.test(today.symbol) ? 'Boom spikes upward without warning, and a spike can jump past the stop loss of a sell.' : /crash/i.test(today.symbol) ? 'Crash drops without warning, and a drop can jump past the stop loss of a buy.' : 'This index comes from a random number generator, so these marks have no proven edge on it.'),
    a.setups.length > 0 && moreIdeas(a),
  ];
}

// No good trade yet, so the picture shows what would start one.
function watchRow(a) {
  const { watch } = a;
  const market = marketOf(a, watch.live);
  const d = digitsFor(watch.live);
  const num = (p) => h('b', { class: 'num' }, price(p, d));
  const way = (title, plan, order, cls) => h('section', { class: `way ${cls}` }, h('h4', {}, title),
    h('p', {}, `Place a ${order} at `, num(plan.entry), '.'), h('p', {}, 'Stop loss ', num(plan.stop), ', take profit ', num(plan.target), '.'));
  return h('article', { class: 'setup' }, show(watchView(watch, { market })),
    h('div', {},
      h('header', {}, h('h3', {}, 'Wait for one of these')),
      h('p', {}, 'There is no good trade at the price now. These are the prices where one could start, just past where the market turned before.'),
      way('If price breaks upward', watch.buy, 'buy stop', 'gain'), way('If price breaks downward', watch.sell, 'sell stop', 'loss'),
      h('p', { class: 'hint' }, 'If one opens, cancel the other. Each aims for twice what it risks. Breakouts often fail and come straight back, so keep the size small, or wait for a candle to close past the price first.'),
      watch.live?.synthetic && h('p', { class: 'hint' }, 'This index comes from a random number generator, so a breakout on it has no proven edge.')));
}

function setupRow(s, a) {
  const { plan } = s;
  const { live } = a;
  const market = marketOf(a, live);
  const passed = s.pro.filter((c) => c.ok).length;
  const para = (title, text) => h('p', {}, h('b', {}, title), text);
  return h('article', { class: 'setup' },
    plan ? (a.action ? tradeCard : show)(tradeView(s, { live, market, method: strategyName(s.strategy_id) }))
      : h('p', { class: 'error' }, 'The prices could not be read from your chart, so there is no picture for this idea. Send a screenshot that shows the price axis.'),
    h('div', {},
      h('header', {}, h('h3', {}, strategyName(s.strategy_id)), h('span', { class: `badge ${s.direction}` }, s.direction === 'long' ? 'Buy' : 'Sell')),
      states[s.state] && h('p', { class: 'late' }, states[s.state]),
      plan && [h('h4', {}, 'How to place it'), steps(s, live, market)],
      h('div', { class: 'pro' },
        h('div', { class: 'score', style: `--p:${(100 * passed) / s.pro.length}` }, h('span', {}, `${passed}/${s.pro.length}`)),
        h('div', {}, h('b', {}, passed >= s.pro.length - 1 ? 'Strong checks' : passed < s.pro.length / 2 ? 'Weak: better to wait' : 'Mixed checks'),
          h('ul', {}, s.pro.map((c) => h('li', { class: c.ok ? 'yes' : 'no' }, h('span', { class: 'sr' }, c.ok ? 'Passed: ' : 'Not passed: '), c.text))))),
      para('Wait for this first', s.trigger),
      para('Why here', s.why),
      para('You are wrong if', s.invalidation),
      h('details', {}, h('summary', {}, 'More about this method'), para('How its rules fit this chart', s.rules_say), para('Common mistake', s.mistake)),
      plan && Object.assign(h('p', { class: 'units' }, unitsText(market, plan)), { refresh: () => unitsText(market, plan) }),
      h('div', { class: 'actions' },
        plan && h('button', {
          class: 'btn', type: 'button',
          onclick: () => planTrade({ market, side: s.direction, entry: plan.entry, stop: plan.stop, target: plan.targets[0].price, note: strategyName(s.strategy_id) }),
        }, 'Save to my journal'),
        h('button', { class: 'btn', type: 'button', onclick: () => openStrategy(s.strategy_id) }, 'Learn this strategy'))));
}

function sizeInputs() {
  const field = (label, key, max) => h('label', {}, label, h('input', {
    type: 'number', id: `size-${key}`, min: 0, max, step: 'any', value: size[key],
    oninput: (e) => {
      size[key] = Math.max(0, Number(e.target.value) || 0);
      keep('size', size);
      $(`p-${key}`).value = size[key];
      root.querySelectorAll('.units').forEach((el) => { el.textContent = el.refresh(); });
    },
  }));
  return h('div', { class: 'size' }, field('Account', 'account'), field('Risk, %', 'risk', 100));
}

/* ---------- Follow-up questions ---------- */

function chat(ask) {
  const history = [];
  const log = h('div', { class: 'talk', 'aria-live': 'polite' });
  const input = h('input', { type: 'text', id: 'follow', maxlength: 500, required: true, 'aria-label': 'Your question', placeholder: 'For example: why is the stop there and not closer?' });
  const button = h('button', { class: 'btn main' }, 'Ask');
  return section('Ask Plero about this trade', '', log, h('form', {
    class: 'line',
    onsubmit: async (e) => {
      e.preventDefault();
      const question = input.value.trim();
      if (!question || button.disabled) return;
      button.disabled = true;
      const answer = h('div', {}, pleroAtWork('Plero is on it'));
      log.append(h('h3', {}, question), answer);
      try {
        const { text } = await ask(history, question);
        history.push({ question, answer: text });
        answer.replaceChildren(...prose(text, []));
        input.value = '';
      } catch (err) {
        answer.replaceChildren(h('p', { class: 'error' }, err.message));
      }
      button.disabled = false;
    },
  }, input, button));
}

/* ---------- The whole result ---------- */

const trends = { up: ['bullish', 'Up'], down: ['bearish', 'Down'], sideways: ['', 'Sideways'], unclear: ['', 'Unclear'] };
// The one trade in a word: its side, and whether to enter now or wait for the 15 minute confirmation.
const bestWord = (a) => { const p = pickOf(a); return p ? `${cap(p.side)}, ${p.go ? 'now' : 'wait'}` : 'None now'; };

// The band at the top, once the full reading is there.
const head = (a) => h('section', { class: `verdict ${a.bias}` },
  h('div', {}, h('span', { class: `badge ${a.bias}` }, cap(a.bias)), h('h2', { class: 'title' }, a.headline), h('p', {}, a.plain_words), h('p', { class: 'hint' }, a.structure)),
  kv([['Market', a.instrument], ['Last price', a.last_price], ['Chart clarity', cap(a.confidence)], ['Timeframes', a.readings.map((r) => r.timeframe).join(', ')], a.action ? ['Best trade', bestWord(a)] : ['Trade ideas', a.setups.length || 'None']]));

// The same band from live prices only, before or without a reading.
const quickHead = (a, text) => {
  const t = pickOf(a);
  const go = t?.go;
  const way = t ? { buy: 'bullish', sell: 'bearish' }[t.side] : 'neutral';
  const say = !t ? ': no trade worth taking now' : go ? `: ${t.side} now` : `: ${t.side} setup, wait for 15 minutes`;
  return h('section', { class: `verdict ${way}` },
    h('div', {}, h('span', { class: 'badge' }, 'From live prices'), h('h2', { class: 'title' }, `${a.today.symbol}${say}`), h('p', {}, text)),
    kv([['Market', a.today.symbol], ['Price now', price(a.today.last, digitsFor(a.today))], ['Best trade', bestWord(a)], ['Best timeframe', a.times?.best ?? 'None clear'], ['Trades found', a.trades.length], ['Checked at', new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })]]));
};

const normal = (a) => h('div', { class: 'ways' },
  a.action ? bothSides(a) : a.setups.length ? [h('p', { class: 'wide-text' }, a.live ? `Drawn on live ${a.live.symbol} prices from ${a.live.source}. Your broker's prices can be slightly different, so check them before you place anything.${a.live.closed ? ' This market is closed now.' : ''}` : a.why), a.setups.map((s) => setupRow(s, a))]
    : !a.watch && h('p', {}, 'No picture could be made, because the prices could not be read and the market was not recognised. Send a screenshot that shows the market name and the price axis, or choose the market from the list above.'),
  a.watch && watchRow(a));

/* ---------- Strict mode ---------- */

const checkList = (checks) => h('ul', { class: 'checks' }, checks.map((c) => h('li', { class: c.ok ? 'yes' : 'no' }, h('span', { class: 'sr' }, c.ok ? 'Passed: ' : 'Not passed: '), c.text)));
const passes = (t) => t.strict.filter((c) => c.ok).length;
const pct = (n) => `${Math.round(n)}%`;
// The best first: those that can be taken now, then by grade.
const strictOf = (a, state) => a.trades.filter((t) => strictState(t) === state).sort((x, y) => Number(y.ready) - Number(x.ready) || x.grade.localeCompare(y.grade));
const closest = (a) => a.trades.filter((t) => t.strict).sort((x, y) => passes(y) - passes(x))[0];
const missing = (t) => t.strict.filter((c) => !c.ok).map((c) => c.text).join('. ');
const searchButton = (cls) => h('button', { class: `btn ${cls}`, type: 'button', onclick: () => $('strict-go').click() }, `Search ${strictMarkets.length} markets for one`);

// The 15 minute entry: what to wait for on the 15 minute chart, or the trade once it is confirmed.
const hoursText = `${BEST_HOURS[0] + 1}:00 to ${BEST_HOURS[1] + 1}:00 Nigeria time, when London and New York trade`;
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const entryWords = {
  wait: 'Wait for price', watching: 'Watch the 15 minute chart', confirmed: 'Confirmed on 15 minutes', costly: 'Skip: the spread is too big',
  weak: 'Weak confirmation: skip', offhours: 'Outside the best hours: skip', tired: 'The day has already moved: skip', cancelled: 'Cancelled', expired: 'No confirmation in time', won: 'Already reached its target', lost: 'Already hit its stop',
};
export const entryLine = (t, d) => {
  const e = t.entry15;
  if (!e) return '';
  const past = t.side === 'buy' ? 'above' : 'below';
  // Only the line for the state we are in is written, since each state has different prices.
  return {
    wait: () => `Wait for price to reach ${price(e.level, d)}, then for a 15 minute close ${past} the last 3 ${t.side === 'buy' ? 'highs' : 'lows'}.`,
    watching: () => `Price is at the level. ${cap(t.side)} only when a 15 minute candle closes ${past} ${price(e.trigger, d)}, before ${clock(e.until)}.`,
    confirmed: () => e.chase ? `Confirmed at ${clock(e.at)}, but price has already run more than halfway to the target. Do not chase it.` : `Confirmed at ${clock(e.at)}. ${cap(t.side)} near ${price(e.entry, d)}, stop ${price(e.stop, d)}. At TP1 ${price(e.tp1, d)} move the stop to the entry. TP2 ${price(e.target, d)}.`,
    costly: () => 'The 15 minute stop would be so small that the spread eats too much of it. Skip it.',
    weak: () => `A 15 minute candle closed ${past} the level at ${clock(e.at)}, but it passed fewer than 2 of the 3 quality checks. Skip it: weak confirmations lost in the test.`,
    offhours: () => `It confirmed at ${clock(e.at)}, outside ${hoursText}. In our test, confirmations at other times lost, so skip it.`,
    tired: () => `It confirmed at ${clock(e.at)}, but the market had already moved its normal daily range today. In our test, those trades lost: there is little move left. Skip it.`,
    cancelled: () => `Price closed through the level at ${clock(e.at)}. The idea is over.`,
    expired: () => `No 15 minute confirmation came within ${ENTRY15.window / 4} hours of price reaching the level. Let it go.`,
    won: () => `It confirmed at ${clock(e.at)} and has already reached its target. Too late now.`,
    lost: () => `It confirmed at ${clock(e.at)} and has already hit its stop.`,
  }[e.state]();
};

function entryPanel(t, a) {
  const e = t.entry15;
  const chart = a.charts['15m'];
  if (!e || !chart) return null;
  const d = digitsFor(a.charts[t.frame]);
  const buy = t.side === 'buy';
  const past = buy ? 'above' : 'below';
  const go = e.state === 'confirmed' && !e.chase;
  // Before the confirmation the zones are drawn from estimated prices; the confirmation fixes the real ones.
  const plan = e.entry ? e : e.about;
  const est = !e.entry && plan ? ', about' : '';
  const steps = [
    [`Price reaches the ${t.frame} level at ${price(t.near, d)}`, e.state !== 'wait'],
    [`A 15 minute candle closes ${past} the ${buy ? 'highs' : 'lows'} of the 3 before it, within ${ENTRY15.window / 4} hours`, ['confirmed', 'won', 'lost', 'costly', 'weak', 'offhours', 'tired'].includes(e.state)],
    [`It passes at least 2 of the 3 quality checks below`, ['confirmed', 'won', 'lost', 'costly', 'offhours', 'tired'].includes(e.state)],
    ...(a.today.synthetic ? [] : [[`It confirms between ${hoursText}`, ['confirmed', 'won', 'lost', 'costly', 'tired'].includes(e.state)]]),
    [`The market has not already moved its normal daily range today`, ['confirmed', 'won', 'lost', 'costly'].includes(e.state)],
    [`Enter at that close. Stop past the ${buy ? 'lowest' : 'highest'} point since the touch`, e.state === 'confirmed'],
    [`At TP1, ${ENTRY15.first} times the risk, move the stop to the entry. TP2 is ${ENTRY15.target} times the risk`, false],
  ];
  const picture = {
    made: Date.now(), market: chart.symbol, sub: '15 minute chart: the entry', digits: digitsFor(chart), tone: go ? t.side : 'wait',
    label: go ? `${t.side.toUpperCase()} NOW` : entryWords[e.state].toUpperCase(), bars: chart.candles.map((c) => [c.open, c.high, c.low, c.close]),
    zones: plan ? [[plan.entry, plan.target, 1], [plan.entry, plan.stop, 0]] : [],
    path: plan ? [plan.entry, plan.target] : undefined,
    levels: [
      ...(plan ? [[`TP2${est}`, plan.target, 'up'], [`TP1${est}, stop to entry`, plan.tp1, 'up']] : []),
      ...(plan ? [[e.state === 'watching' ? `Entry: a close ${past} this` : e.state === 'wait' ? `${t.frame} level: entry, about` : `Entry${est}`, plan.entry, 'entry']] : []),
      ...(plan ? [] : [[`${t.frame} level`, t.near, 'entry']]),
      ['Price now', chart.last, 'now'],
      ...(plan ? [[`Stop loss${est}`, plan.stop, 'down']] : []),
    ],
    foot: go ? `Confirmed at ${clock(e.at)}. TP1 ${ENTRY15.first}×, TP2 ${ENTRY15.target}× the risk` : entryWords[e.state],
  };
  const row = (name, p, cls) => p !== undefined && h('div', { class: cls }, h('dt', {}, name), h('dd', { class: 'num' }, price(p, d)));
  return h('section', { class: `entry15 ${go ? 'go' : ''}`, 'data-state': e.state },
    h('div', { class: 'split' }, h('h4', {}, '15 minute entry'), h('span', { class: `badge ${go ? 'go' : ''}` }, entryWords[e.state])),
    h('p', { class: 'short' }, h('b', {}, 'Now: '), entryLine(t, d)),
    tradeCard(picture),
    h('ol', { class: 'steps' }, steps.map(([text, done]) => h('li', { class: done ? 'done' : '' }, text))),
    h('h5', {}, 'Quality checks on the confirmation candle'),
    h('ul', { class: 'checks' }, qualityChecks(t, e).map((c) => h('li', { class: c.ok === undefined ? 'notyet' : c.ok ? 'yes' : 'no' }, h('span', { class: 'sr' }, c.ok === undefined ? 'Not yet: ' : c.ok ? 'Passed: ' : 'Not passed: '), c.text))),
    plan && h('dl', { class: 'orders' }, row(`Entry${est}`, plan.entry, ''), row(`Stop loss${est}`, plan.stop, 'loss'), row(`TP1${est}: move stop to entry`, plan.tp1, 'gain'), row(`TP2${est}`, plan.target, 'gain')),
    est && h('p', { class: 'hint' }, 'These prices are an estimate, so you can see where the zones will be. Do not place the order yet: the 15 minute confirmation sets the real entry and stop.'),
    /gold/i.test(a.today.symbol) && h('p', { class: 'late' }, `Careful on gold: in the test it reached TP1 only ${ENTRY15_PAST.groups.gold[1]}% of the time and lost overall. Gold's 15 minute swings are wild, so the small stop was hit too often.`),
    entryRecord());
}

// The 3 quality checks, in words. Before the confirmation they are only what to look for.
function qualityChecks(t, e) {
  const buy = t.side === 'buy';
  const ok = (id) => e.checks?.find((c) => c.id === id)?.ok;
  return [
    { ok: ok('strong'), text: `A strong close: in the ${buy ? 'top' : 'bottom'} 30% of its candle` },
    { ok: ok('wick'), text: `A rejection wick ${buy ? 'below' : 'above'} a recent candle, at least half a normal candle long: price was pushed away from the level` },
    { ok: ok('near'), text: 'The entry is close to the level, within 1.5 normal candles, so the stop stays small' },
  ];
}

const entryRecord = () => {
  const p = ENTRY15_PAST;
  return h('div', { class: 'entry15-past' },
    h('div', { class: 'tiles' },
      h('div', {}, h('small', {}, 'Reached TP1'), h('b', { class: 'up' }, `${p.first}%`)),
      h('div', {}, h('small', {}, 'Reached TP2'), h('b', {}, `${p.second}%`)),
      h('div', {}, h('small', {}, 'Average per trade'), h('b', {}, `${p.average >= 0 ? '+' : ''}${p.average}×`)),
      h('div', {}, h('small', {}, 'Months ahead'), h('b', {}, `${p.monthsAhead} of ${p.months}`))),
    h('p', { class: 'hint' }, `Check my trade was replayed every 15 minutes over ${p.markets} markets, ${p.from} to ${p.to}, with the spread paid. It now takes only confirmations in the best hours, before the day has made its normal move, not on trendlines, and with no untouched equal highs or lows in the way. That gave ${p.n} trades: ${p.first}% reached TP1, and they averaged ${p.average >= 0 ? '+' : ''}${p.average} for every 1 risked, give or take ${p.margin}. Without these rules the same year gave ${p.all.n.toLocaleString('en-US')} trades averaging ${p.all.average}. The rules were chosen on this same year, so expect a little less in future. Forex did best (${p.groups.forex[1]}% reached TP1, ${p.groups.forex[0]} trades). Volatility indices came out about even, and gold and BTC lost. No trade is sure: risk about 1% a trade.`));
};

function strictCard(t, a) {
  const view = sideView(t, a, { strict: true });
  const extras = strictExtras(t, { ...a, better: a.action.better });
  const state = strictState(t);
  return h('article', { class: `side-card ${t.side} ${state === 'pass' ? 'best' : ''}` },
    h('header', {}, h('h3', {}, cap(t.side)), h('span', { class: 'badge' }, t.entry15?.state === 'confirmed' && !t.entry15.chase ? 'Confirmed on 15 minutes' : state === 'pass' ? 'Passes every check' : 'Passes, but not yet')),
    state === 'later' && h('p', { class: 'late' }, `${missing(t)}. Wait until that has passed, then check this market again.`),
    entryPanel(t, a),
    // With a 15 minute entry, its prices are the only ones shown, so the card never gives two different trades.
    !t.entry15 && show(view),
    h('h4', {}, 'Strict checks'), checkList(t.strict),
    h('details', {}, h('summary', {}, `More factors: ${extras.filter((c) => c.ok).length} of ${extras.length} agree`), checkList(extras), h('p', { class: 'hint' }, 'These are for you to weigh. They do not decide, because in past years they did not add wins.')),
    t.entry15 ? setupWhy(t, a, view) : tradeBody(t, a, view));
}

// Why the place was chosen on the bigger chart, without its own entry and stop: the 15 minute entry sets those.
function setupWhy(t, a, view) {
  const e = t.entry15;
  const { good, bad } = reasonsFor(t, a);
  const { parts } = explained(t, a);
  const list = (items, cls) => h('ul', { class: cls }, items.map((x) => h('li', {}, x)));
  const keep = parts.filter(([title]) => !/stop loss|take profit|wait for a candle|while the trade|how sure/i.test(title));
  return [
    h('p', { class: `grade g${t.grade}` }, h('b', {}, t.grade), h('span', {}, h('strong', {}, `Grade ${t.grade}`), `: the ${t.frame} chart found ${t.name.toLowerCase()} here.`)),
    moneyBox(ENTRY15.target),
    h('details', { class: 'explain' }, h('summary', {}, `Why this place, on the ${t.frame} chart`), keep.map(([title, text]) => h('section', {}, h('h5', {}, title), h('p', {}, text)))),
    h('h4', {}, `Reasons to ${t.side}`), list(good, 'for'),
    bad.length > 0 && [h('h4', {}, 'Reasons against it'), list(bad, 'against')],
    e.entry && saveButton(() => ({ market: a.today.symbol, symbol: a.today.id, side: t.direction, entry: e.entry, stop: e.stop, target: e.target, method: `${t.name}, 15 minute entry`, frame: '15m', grade: t.grade }), view),
  ];
}

// The one trade to show: strict, and still alive on the 15 minute chart. Best first.
const alive = { confirmed: 0, watching: 1, wait: 2 };
const rankOf = (t) => {
  const e = t.entry15;
  if (!e) return t.frame === '15m' ? 9 : 5; // no 15 minute entry worked out
  if (e.state === 'confirmed' && e.chase) return 4;
  return alive[e.state] ?? 99;
};
function bestOf(a) {
  const strict = [...strictOf(a, 'pass'), ...strictOf(a, 'later')];
  return strict.filter((t) => rankOf(t) < 99).sort((x, y) => rankOf(x) - rankOf(y) || (strictState(x) === 'pass' ? 0 : 1) - (strictState(y) === 'pass' ? 0 : 1))[0] ?? null;
}

// Every strategy's own best trade: what it sees, why, and why it was or was not the trade to take.
function everyStrategy(a) {
  const list = a.strategies ?? [];
  if (!list.length) return null;
  const best = bestOf(a);
  const idle = Object.entries(modelNames).filter(([m]) => !list.some((t) => t.model === m)).map(([, name]) => name);
  const verdict = (t) => {
    if (best && t.id === best.id) return ['best', 'This is the best trade above'];
    const state = strictState(t);
    if (state === 'no') return ['no', `Not taken: ${t.strict.find((c) => !c.ok).text.replace(/^./, (c) => c.toLowerCase())}`];
    if (t.entry15 && rankOf(t) >= 99) return ['no', `Not taken: ${entryWords[t.entry15.state].replace(/: skip$/, '').toLowerCase()}`];
    return ['ok', state === 'later' ? 'Passes, but wait' : 'Passes every check'];
  };
  const record = (t) => {
    const r = STRATEGY_PAST[t.model];
    if (!r || r[0] < 20) return `Too few trades of this kind in our 2026 replay to judge it${r ? ` (${r[0]})` : ''}.`;
    return `In our 2026 replay, ${r[0]} strict trades of this kind reached TP1 ${r[1]}% of the time and averaged ${r[2] > 0 ? '+' : ''}${r[2]} for every 1 risked.`;
  };
  return h('section', { class: 'nearest every' },
    h('h3', {}, `What every strategy sees on ${a.today.symbol}`),
    h('p', { class: 'hint' }, 'Each strategy found its own place to trade. Open one for its picture, its entry, stop loss and take profit, and why. Only one that passes every check and confirms on the 15 minute chart is the trade to take: the others are here so you can see why they were left out.'),
    list.map((t) => {
      const d = digitsFor(a.charts[t.frame]);
      const [kind, words] = verdict(t);
      const body = h('div', { class: 'side-card' });
      const fill = () => {
        const view = sideView(t, a);
        const { short } = explained(t, a);
        const { good, bad } = reasonsFor(t, a);
        body.append(...[
          h('p', { class: kind === 'no' ? 'late' : 'short' }, h('b', {}, `${words}. `), kind === 'no' ? 'Do not trade it from this list.' : ''),
          tradeCard(view),
          h('p', { class: 'short' }, h('b', {}, 'Why it was found: '), short),
          h('dl', { class: 'orders' }, ...[['Entry', t.entry, ''], ['Stop loss (SL)', t.stop, 'loss'], ...t.targets.map((x, i) => [`Take profit ${i + 1} (TP${i + 1})`, x.price, 'gain'])].map(([n, p, c]) => h('div', { class: c }, h('dt', {}, n), h('dd', { class: 'num' }, price(p, d))))),
          h('h4', {}, `Reasons to ${t.side}`), h('ul', { class: 'for' }, good.map((x) => h('li', {}, x))),
          bad.length > 0 && [h('h4', {}, 'Reasons against it'), h('ul', { class: 'against' }, bad.map((x) => h('li', {}, x)))],
          h('h4', {}, 'Strict checks'), checkList(t.strict),
          h('p', { class: 'hint' }, record(t)),
        ].flat(3).filter(Boolean));
      };
      return h('details', { ontoggle: (e) => { if (e.target.open && !body.childElementCount) fill(); } },
        h('summary', {}, h('span', { class: `badge ${t.direction}` }, cap(t.side)), h('b', {}, t.name), h('span', {}, t.frame), h('span', { class: 'num' }, t.ready ? 'Signal now' : `at ${price(t.entry, d)}`), h('small', { class: `verdict-${kind}` }, words)), body);
    }),
    idle.length > 0 && h('p', { class: 'hint' }, `Nothing near the price now: ${idle.join(', ')}.`));
}

// A button that jumps down to every strategy's trade, so the list is easy to find.
const strategiesButton = (a) => a.strategies?.length > 0 && h('button', { class: 'btn', type: 'button', onclick: () => { const more = root.querySelector('details.more'); if (more) more.open = true; root.querySelector('.every')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, `See all ${a.strategies.length} strategies and why`);

// Everything that is not the answer, folded away under one heading.
const moreDetails = (...kids) => h('details', { class: 'more' }, h('summary', {}, 'More details: every strategy, the test results and the indicators'), h('div', { class: 'ways' }, kids));

// The two engines: the strict one (bestOf) and the top-down one. The one further along wins; strict wins a tie.
const tdRank = { confirmed: 0, watching: 1, wait: 2 };
const tdAlive = (td) => td?.zone && td.state in tdRank && !(td.state === 'confirmed' && td.chase);
function pickOf(a) {
  if (!a.action) return null;
  const t = bestOf(a);
  const td = tdAlive(a.topdown) ? a.topdown : null;
  const strictRank = t ? (rankOf(t) > 2 ? 3 : rankOf(t)) : 9;
  if (td && tdRank[td.state] < strictRank) return { kind: 'topdown', side: td.side, go: td.state === 'confirmed', td };
  if (t) return { kind: 'strict', side: t.side, go: t.entry15?.state === 'confirmed' && !t.entry15.chase, t };
  return null;
}

// The top-down trade: the trend on the daily and 4 hour charts, the zone, and the 15 minute entry.
function topdownCard(td, a) {
  const chart = a.charts['15m'];
  const d = digitsFor(chart ?? a.today);
  const buy = td.side === 'buy';
  const past = buy ? 'above' : 'below';
  const go = td.state === 'confirmed';
  const plan = td.entry ? td : td.about;
  const est = !td.entry && plan ? ', about' : '';
  const word = { 1: 'up', [-1]: 'down', 0: 'unclear' };
  const steps = [
    [`The daily and 4 hour charts both go ${word[td.trend.day]}`, true],
    [`A 4 hour ${buy ? 'demand' : 'supply'} zone that has held: ${price(td.zone.near, d)} to ${price(td.zone.far, d)}`, true],
    [`Price pulls back into the zone`, td.state !== 'wait'],
    [`A 15 minute candle closes ${past} the ${buy ? 'highs' : 'lows'} of the 3 before it, and passes 2 of the 3 quality checks`, go],
    [`Stop past the ${buy ? 'lowest' : 'highest'} point since the touch. At TP1 move the stop to the entry. TP2 is the next zone on the bigger chart`, false],
  ];
  const line = {
    wait: () => `Wait for price to come back to the zone at ${price(td.zone.near, d)}. Do not ${td.side} before that.`,
    watching: () => `Price is in the zone. ${cap(td.side)} only when a 15 minute candle closes ${past} ${price(td.trigger, d)}, before ${clock(td.until)}.`,
    confirmed: () => `Confirmed at ${clock(td.at)}. ${cap(td.side)} near ${price(td.entry, d)}, stop ${price(td.stop, d)}. At TP1 ${price(td.tp1, d)} move the stop to the entry. TP2 ${price(td.target, d)}.`,
  }[td.state]();
  const row = (name, p, cls) => p !== undefined && h('div', { class: cls }, h('dt', {}, name), h('dd', { class: 'num' }, price(p, d)));
  const picture = chart && {
    made: Date.now(), market: chart.symbol, sub: '15 minute chart: the top-down entry', digits: digitsFor(chart), tone: go ? td.side : 'wait',
    label: go ? `${td.side.toUpperCase()} NOW` : td.state === 'watching' ? 'WATCH 15 MIN' : 'WAIT FOR THE ZONE', bars: chart.candles.map((c) => [c.open, c.high, c.low, c.close]),
    zones: plan ? [[plan.entry, plan.target, 1], [plan.entry, plan.stop, 0]] : [],
    path: plan ? [plan.entry, plan.target] : undefined,
    levels: [
      ...(plan ? [[est ? `TP2${est}` : 'TP2: next zone', plan.target, 'up'], [`TP1${est}, stop to entry`, plan.tp1, 'up']] : []),
      [td.state === 'watching' ? `Entry: a close ${past} this` : `Zone: entry${est}`, plan ? plan.entry : td.zone.near, 'entry'],
      ['Price now', chart.last, 'now'],
      ...(plan ? [[`Stop loss${est}`, plan.stop, 'down']] : []),
    ],
    foot: go ? `Confirmed at ${clock(td.at)}. TP2 at the next zone` : 'Top-down: daily and 4 hour trend, 4 hour zone, 15 minute entry',
  };
  const P = TOPDOWN_PAST;
  return h('article', { class: `side-card ${td.side} best` },
    h('header', {}, h('h3', {}, cap(td.side)), h('span', { class: 'badge' }, go ? 'Confirmed on 15 minutes' : 'Top-down: wait')),
    h('section', { class: `entry15 ${go ? 'go' : ''}`, 'data-state': td.state },
      h('p', { class: 'short' }, h('b', {}, 'Now: '), line),
      picture && tradeCard(picture),
      h('ol', { class: 'steps' }, steps.map(([text, done]) => h('li', { class: done ? 'done' : '' }, text))),
      plan && h('dl', { class: 'orders' }, row(`Entry${est}`, plan.entry, ''), row(`Stop loss${est}`, plan.stop, 'loss'), row(`TP1${est}: move stop to entry`, plan.tp1, 'gain'), row(est ? `TP2${est}` : 'TP2: next zone', plan.target, 'gain')),
      est && h('p', { class: 'hint' }, 'These prices are an estimate, so you can see where the zones will be. Do not place the order yet: the 15 minute confirmation sets the real entry and stop.'),
      moneyBox(plan ? Number((((plan.target - plan.entry) / (plan.entry - plan.stop)) || 1.5).toFixed(1)) : ENTRY15.target),
      h('p', { class: 'hint' }, `Top-down was replayed every 15 minutes over the same 24 markets, March to December 2026, with the spread paid: ${P.n} trades, ${P.first}% reached TP1, average ${P.average >= 0 ? '+' : ''}${P.average} for every 1 risked (give or take ${P.margin}). Used together with the strict trades it gave ${P.both.n} trades at the same quality, ${P.both.total} times the risk over the year instead of ${P.both.alone}. No trade is sure: risk about 1% a trade.`),
      td.entry && saveButton(() => ({ market: a.today.symbol, symbol: a.today.id, side: buy ? 'long' : 'short', entry: td.entry, stop: td.stop, target: td.target, method: 'Top-down, 15 minute entry', frame: '15m', grade: 'B' }), picture)));
}

// With no trade to take, the closest idea is still drawn with its zone, entry, stop loss and take profits, so the
// visitor can see where it would be and watch it. It is marked clearly as not ready.
function closestPlan(t, a) {
  const d = digitsFor(a.charts[t.frame]);
  const view = { ...sideView(t, a), label: `${t.side.toUpperCase()}: NOT READY`, tone: 'wait' };
  const row = (name, p, cls) => h('div', { class: cls }, h('dt', {}, name), h('dd', { class: 'num' }, price(p, d)));
  return h('div', { class: 'closest-plan' },
    tradeCard(view),
    h('dl', { class: 'orders' }, row('Entry zone', t.entry, ''), row('Stop loss (SL)', t.stop, 'loss'), t.targets.map((x, i) => row(`Take profit ${i + 1} (TP${i + 1})`, x.price, 'gain'))),
    h('p', { class: 'hint' }, 'This is where the trade would be. Do not place it yet: it becomes a trade only when the checks above pass and the 15 minute chart confirms it. Check this market again later.'));
}

function bestBody(a) {
  if (!a.action) return h('div', { class: 'ways' }, h('div', { class: 'no-trade' }, h('h3', {}, 'No trade now'), h('p', {}, 'Live prices for this market did not load. Try again in a moment, or search the other markets.'), searchButton('main')));
  const pick = pickOf(a);
  const t = pick?.kind === 'strict' ? pick.t : null;
  const dead = [...strictOf(a, 'pass'), ...strictOf(a, 'later')].find((x) => rankOf(x) >= 99);
  const near = closest(a);
  // Synthetics: half the usual size, and Volatility 75 was the weakest market in both engines' replays.
  const synthNote = a.today.synthetic && h('p', { class: 'late' }, /volatility 75/i.test(a.today.symbol)
    ? 'Careful: Volatility 75 was the weakest market in our replay of both engines (it lost overall). It comes from a random number generator, so nothing on the chart can see the next move for sure. If you trade it, use a quarter of your forex size, or pick another market.'
    : /boom|crash/i.test(a.today.symbol) ? `Boom and Crash spike without warning. In the test they reached TP1 ${ENTRY15_PAST.groups.boomCrash[1]}% of the time, but a single spike can take the stop at once. Use half the size you would use on forex.`
      : `This index comes from a random number generator. It is not steered against you, but nothing on the chart can see the next move for sure. In the test Volatility indices reached TP1 ${ENTRY15_PAST.groups.volatility[1]}% of the time and came out about even. Use half the size you would use on forex.`);
  if (pick?.kind === 'topdown') {
    const go = pick.go;
    return h('div', { class: 'ways' }, ownTrade(a),
      h('div', { class: `winner ${go ? 'buy' : ''}` }, h('h3', {}, go ? `${cap(pick.side)} now: confirmed on 15 minutes` : `The best trade here: ${pick.side}, but wait for the 15 minute confirmation`),
        h('p', {}, go ? 'The daily and 4 hour trends agree, price came back to a 4 hour zone, and the 15 minute candle confirmed it. Enter near the entry, and move your stop to the entry at TP1.' : 'Do not enter yet. Follow the steps below: no confirmation means no trade.')),
      synthNote,
      h('div', { class: 'duo single' }, topdownCard(pick.td, a)),
      h('div', { class: 'actions' }, searchButton(''), strategiesButton(a)),
      moreDetails(everyStrategy(a), entryRecord(), toolPanel(a)));
  }
  if (!t) {
    return h('div', { class: 'ways' }, ownTrade(a),
      h('div', { class: 'no-trade' }, h('h3', {}, `No trade worth taking on ${a.today.symbol} now`),
        h('p', {}, dead ? `There was a setup here, but ${entryLine(dead, digitsFor(a.charts[dead.frame])).replace(/^./, (c) => c.toLowerCase())}` : 'Plero only shows a trade when it passes every strict check and then confirms on the 15 minute chart. Most of the time a market has none. That is the point: no trade is better than a bad one.'),
        h('div', { class: 'actions' }, searchButton('main'), strategiesButton(a)),
        near && [h('h4', {}, `The closest idea here: ${near.side}, ${near.name.toLowerCase()}, ${near.frame} chart. Not ready because:`), checkList(near.strict.filter((c) => !c.ok)), closestPlan(near, a)]),
      moreDetails(everyStrategy(a), entryRecord(), toolPanel(a)));
  }
  const go = pick.go;
  return h('div', { class: 'ways' }, ownTrade(a),
    h('div', { class: `winner ${go ? 'buy' : ''}` }, h('h3', {}, go ? `${cap(t.side)} now: confirmed on 15 minutes` : `The best trade here: ${t.side}, but wait for the 15 minute confirmation`),
      h('p', {}, go ? 'Every strict check passed and the 15 minute candle confirmed it. Enter near the entry, and move your stop to the entry at TP1.' : 'Do not enter yet. Follow the steps in the 15 minute box: no confirmation means no trade.')),
    synthNote,
    h('div', { class: 'duo single' }, strictCard(t, a)),
    h('div', { class: 'actions' }, searchButton(''), strategiesButton(a)),
    moreDetails(everyStrategy(a), entryRecord(), toolPanel(a)));
}

let result = null; // the trades on the page, so that the switch can change them at once

export function setStrict(on) {
  keep('strict', on);
  root.querySelectorAll('.strict-box').forEach((b) => { b.checked = on; });
  $('verdict')?.classList.toggle('strict', on);
  if (result?.place.isConnected) result.draw();
}


const titleOf = (a) => (pickOf(a) ? 'The best trade now' : 'No trade now');

function trades(a) {
  const made = {}; // each view is made once, so its pictures are drawn and kept once
  const title = h('h2', {});
  const place = h('div', {});
  const draw = () => {
    title.textContent = a.action ? titleOf(a) : 'No trade now';
    // Without live prices (a screenshot of an unknown market) only what was read from the picture can be shown.
    place.replaceChildren(made.best ??= a.action ? bestBody(a) : normal(a));
  };
  draw();
  result = { place, draw };
  return h('section', {}, h('div', { class: 'split' }, title, h('div', { class: 'tools' }, a.setups.some((s) => s.plan) && sizeInputs())), place);
}

/** Looks through many markets for trades that pass every check. stale() is true once something else is shown. */
export async function strictSearch(stale) {
  const open = (id, name) => {
    const list = $('scan-market');
    if (![...list.options].some((o) => o.value === id)) list.append(h('option', { value: id }, name));
    list.value = id;
    list.dispatchEvent(new Event('change'));
    setStrict(true);
    $('scan').requestSubmit();
  };
  const status = h('p', { class: 'wide-text', role: 'status' });
  const bar = h('progress', { max: strictMarkets.length, value: 0, 'aria-label': 'Markets checked' });
  const lists = { pass: h('ul', { class: 'found' }), later: h('ul', { class: 'found' }), no: h('ul', { class: 'found' }) };
  const group = { pass: h('div', { hidden: true }, h('h3', {}, 'Pass every check now'), lists.pass), later: h('div', { hidden: true }, h('h3', {}, 'Right, but wait first'), lists.later), no: h('details', { hidden: true }, h('summary', {}, 'Markets with no strict trade'), lists.no) };
  const working = pleroAtWork(`Plero is checking ${strictMarkets.length} markets`);
  box(h('section', {}, h('div', { class: 'split' }, h('h2', {}, 'Best trades now')), working, bar, status, h('div', { class: 'ways' }, group.pass, group.later, group.no)), h('section', {}, entryRecord()));
  $('verdict').scrollIntoView({ block: 'start', behavior: 'smooth' });
  const found = { pass: 0, later: 0, no: 0 };
  let missed = 0;
  const queue = [...strictMarkets];
  const again = [];
  const work = async () => {
    while (queue.length && !stale()) {
      const [id, name, second] = queue.shift();
      let state = 'no';
      let text = 'Could not be checked. Try it alone.';
      try {
        const a = await call(`/api/trading/scan?symbol=${encodeURIComponent(id)}`);
        const pass = strictOf(a, 'pass');
        const later = strictOf(a, 'later');
        const near = closest(a);
        const say = (t) => `${cap(t.side)}, ${t.name.toLowerCase()}, ${t.frame} chart, grade ${t.grade}. ${t.entry15 ? entryLine(t, digitsFor(a.charts[t.frame])) : t.ready ? 'The signal is there now.' : `Wait for ${price(t.near, digitsFor(a.charts[t.frame]))}.`}`;
        state = pass.length ? 'pass' : later.length ? 'later' : 'no';
        text = pass.length ? pass.map(say).join(' ') : later.length ? `${say(later[0])} ${missing(later[0])}.` : near ? `${missing(near)}.` : 'No trade near the price.';
        // The top-down engine counts too, when the strict one has nothing better.
        const pick = pickOf(a);
        if (pick?.kind === 'topdown') {
          const td = pick.td;
          state = pick.go ? 'pass' : 'later';
          text = `${cap(td.side)}, top-down: the daily and 4 hour trends agree and price is ${td.state === 'wait' ? 'coming back to' : 'at'} a 4 hour zone. ${pick.go ? 'Confirmed on 15 minutes now.' : 'Wait for the 15 minute confirmation.'}`;
        }
        if (a.today.synthetic && state !== 'no') text += ' Random index, so no proven edge.';
      } catch {
        if (!second) {
          again.push([id, name, true]);
          continue;
        }
        missed += 1;
      }
      found[state] += 1;
      bar.value += 1;
      group[state].hidden = false;
      lists[state].append(h('li', { class: state === 'pass' ? 'hit' : '' }, h('b', {}, name), h('span', {}, text), h('button', { class: `btn ${state === 'pass' ? 'main' : ''}`, type: 'button', 'aria-label': `Open ${name}`, onclick: () => open(id, name) }, state === 'no' ? 'Open' : 'See the picture')));
    }
  };
  await Promise.all(Array.from({ length: 4 }, work));
  if (again.length && !stale()) {
    // A busy price source gets a short rest, then the ones that failed are asked once more.
    await new Promise((ok) => setTimeout(ok, 8000));
    queue.push(...again);
    await Promise.all([work(), work()]);
  }
  if (stale()) return;
  working.remove();
  bar.remove();
  group.no.open = !found.pass && !found.later;
  status.textContent = `${found.pass ? `${found.pass} ${found.pass === 1 ? 'market has' : 'markets have'} a trade that passes every check.` : 'No market passes every check now.'}${found.later ? ` ${found.later} more ${found.later === 1 ? 'is' : 'are'} right but must wait.` : ''}${missed ? ` ${missed} could not be checked.` : ''} Checked at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;
}

// Everything under the pictures that comes from the full reading.
function details(a, shots, ask) {
  const many = shots.length > 1;
  return [
    a.late && a.foundTrade && h('section', {}, ownTrade(a)),
    a.late && h('section', {}, h('div', { class: 'split' }, h('h2', {}, 'What Plero sees')), h('p', { class: 'wide-text' }, a.fundamentals), a.setups.length > 0 && moreIdeas(a)),
    section(many ? 'What each timeframe says' : 'What this timeframe says', '',
      h('div', { class: 'times' }, a.readings.map((r, i) => h('article', {}, many && h('img', { src: shots[i].url, alt: '' }),
        h('header', {}, h('h3', {}, r.timeframe === 'Not shown' ? `Screenshot ${i + 1}` : r.timeframe), h('span', { class: `badge ${trends[r.trend][0]}` }, trends[r.trend][1])), h('p', {}, r.says)))),
      h('p', { class: 'wide-text' }, h('b', {}, many ? 'Together: ' : 'Other timeframes: '), a.together)),
    a.fundamentals && !a.view && !a.late && h('section', { class: 'facts-band' }, h('h2', {}, a.live?.synthetic ? 'News and interest rates' : 'What the fundamentals say'), h('p', { class: 'wide-text' }, a.fundamentals), h('a', { class: 'btn', href: '/trading/fundamentals', 'data-go': 'fundamentals' }, 'Open the fundamentals')),
    a.scenarios.length > 0 && section('What could happen next', '', h('dl', { class: 'rows next' }, a.scenarios.map((s) => h('div', {}, h('dt', {}, s.if_this), h('dd', {}, s.then_that))))),
    a.lessons.length > 0 && section('Learn from this chart', '', h('div', { class: 'lessons' }, a.lessons.map((l) => h('article', {}, h('h3', {}, l.term), h('p', {}, l.meaning), h('p', { class: 'hint' }, h('b', {}, 'On your chart: '), l.on_chart))))),
    h('section', { class: 'two' },
      h('div', {}, h('h2', {}, 'Price levels'), a.levels.length
        ? h('dl', { class: 'rows' }, [...a.levels].sort((x, y) => y.price - x.price).map((l) => h('div', {}, h('dt', {}, price(l.price)), h('dd', {}, h('span', { class: `badge ${l.kind}` }, cap(l.kind)), l.note))))
        : h('p', {}, 'No price levels could be read.')),
      h('div', {}, h('h2', {}, 'Details on the chart'), h('dl', { class: 'rows' },
        a.observations.map((o) => h('div', {}, h('dt', {}, o.label), h('dd', {}, o.detail))),
        a.cannot_see.length > 0 && h('div', {}, h('dt', {}, 'Not visible'), h('dd', {}, a.cannot_see.join('; ')))))),
    ask && chat(ask),
  ].filter(Boolean);
}

function settle(move = true) {
  showPictures(root.querySelectorAll('#verdict .place').length);
  if (move) $('verdict').scrollIntoView({ block: 'start', behavior: 'smooth' });
}

// shots are the pictures that were analysed, in order. ask sends a follow-up question.
export function showAnalysis(a, shots, { ask } = {}) {
  if (!a.is_chart) return showMessage('This does not look like a price chart', a.structure || 'Try a clearer screenshot that includes the price axis.');
  const more = details(a, shots, ask);
  box(head(a), trades(a), more);
  arrive(more);
  settle();
}

/** A market chosen from the list: live prices and fixed rules only. */
export function showScan(a, again) {
  box(quickHead(a, 'Plero worked this out from live prices on every timeframe and today\'s fundamentals.'), trades(a),
    h('section', {}, h('div', { class: 'actions' }, h('button', { class: 'btn main', type: 'button', onclick: again }, 'Check this market again'))));
  settle();
}

/**
 * The pictures first, while the full reading is still being written. Returns what to do when it arrives: the
 * pictures stay where they are, and the words are added around them.
 */
export function showQuick(q, shots) {
  const top = quickHead(q, 'Here is the best trade, if there is one. Plero is still writing the full explanation, and it will appear here and below.');
  const wait = h('section', {}, pleroAtWork('Plero is writing the full explanation'), h('p', { class: 'hint' }, 'You can use the pictures already.'));
  box(top, trades(q), wait);
  settle();
  return {
    fill(a, ask) {
      if (!wait.isConnected) return;
      if (!a.is_chart) return wait.replaceChildren(h('p', {}, 'The full reading could not make sense of this screenshot, but the pictures above come from live prices.'));
      const all = { ...a, action: q.action, trades: q.trades, today: q.today, charts: q.charts, times: q.times, view: q.view, late: true, foundTrade: a.mine && !q.mine };
      const more = details(all, shots, ask);
      top.replaceWith(head(all));
      wait.replaceWith(...more);
      arrive(more);
      showPictures(root.querySelectorAll('#verdict .place').length);
    },
    fail(message, retry) {
      if (wait.isConnected) wait.replaceChildren(h('h3', {}, 'The written explanation did not arrive'), h('p', {}, `${message} The pictures above come from live prices, so you can still use them.`), h('button', { class: 'btn', type: 'button', onclick: () => { wait.replaceChildren(pleroAtWork('Plero is writing the full explanation')); retry(); } }, 'Try the explanation again'));
    },
  };
}
