// The fundamentals page: what moves currencies and gold, and how Deriv synthetics really behave.
import { $, root, host, h, svg, call, pleroAtWork, price, signed, tone, keep, remember } from './ui.js';
import { fundamentalView, reportMarkets } from '../../shared/trading/view.js';
import { fundamentalPanel } from './analysis.js';
import { sessions, spikeChance, stakePlans, testBot, usualMove } from '../../shared/trading/numbers.js';

const names = { USD: 'US dollar', EUR: 'Euro', GBP: 'British pound', JPY: 'Japanese yen', CHF: 'Swiss franc', AUD: 'Australian dollar', CAD: 'Canadian dollar', NZD: 'New Zealand dollar' };
const missing = (what) => h('p', { class: 'hint' }, `${what} did not load. Try again in a few minutes.`);
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const until = (ms) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  const d = Math.floor(m / 1440);
  const hrs = Math.floor((m % 1440) / 60);
  return d ? `${d}d ${hrs}h` : hrs ? `${hrs}h ${m % 60}m` : `${m}m`;
};
let data = null;
let loadedAt = 0;

/* ---------- Forex and gold ---------- */

function showSessions() {
  const now = Date.now();
  $('f-sessions').replaceChildren(...sessions(now).map((s) => h('div', { class: `session ${s.open ? 'open' : ''}` },
    h('b', {}, s.name), h('span', {}, s.open ? 'Open' : 'Closed'), h('small', {}, `${s.open ? 'Closes' : 'Opens'} in ${until(s.next - now)}, at ${clock(s.next)} your time`))));
  const next = data?.news?.find((e) => e.impact === 'High' && e.time > now);
  $('f-next').replaceChildren(...(next ? [h('span', {}, 'Next major news'), h('strong', {}, until(next.time - now)), h('span', {}, `${next.currency}: ${next.title}`)]
    : [h('span', {}, data?.news ? 'No more major news is listed this week.' : 'The news calendar did not load.')]));
}

function showNews() {
  if (!data.news) return $('f-news').replaceChildren(missing('The news calendar'));
  const now = Date.now();
  const want = $('f-currency').value;
  const all = $('f-all').checked;
  const list = data.news.filter((e) => e.time > now - 3_600_000 && (all || e.impact === 'High') && (!want || e.currency === want || e.currency === 'All'));
  const days = Map.groupBy ? Map.groupBy(list, (e) => new Date(e.time).toDateString()) : list.reduce((m, e) => m.set(new Date(e.time).toDateString(), [...(m.get(new Date(e.time).toDateString()) ?? []), e]), new Map());
  $('f-news').replaceChildren(...(list.length ? [...days].map(([, events]) => h('section', {},
    h('h3', {}, new Date(events[0].time).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })),
    h('ul', {}, events.map((e) => h('li', { class: e.time < now ? 'past' : '' },
      h('time', {}, clock(e.time)), h('span', { class: `impact ${e.impact.toLowerCase()}` }, e.impact), h('b', {}, e.currency),
      h('span', {}, e.title, (e.forecast || e.previous) && h('small', {}, [e.forecast && `Expected ${e.forecast}`, e.previous && `Last time ${e.previous}`].filter(Boolean).join('. ')))))))) : [h('p', { class: 'hint' }, 'Nothing left on the calendar for this choice this week.')]));
}

function showStrength() {
  if (!data.strength) return $('f-strength').replaceChildren(missing('Currency strength'));
  const most = Math.max(...data.strength.map((s) => Math.abs(s.value)), 0.01);
  $('f-strength').replaceChildren(h('div', { class: 'bars' }, data.strength.map((s, i) => h('div', { title: names[s.currency] },
    h('b', {}, s.currency),
    h('div', { class: 'track' }, h('i', { class: s.value >= 0 ? 'gain' : 'loss', style: `width:${(Math.abs(s.value) / most) * 50}%;animation-delay:${i * 60}ms` })),
    h('span', { class: `num ${tone(s.value)}` }, signed(s.value, 2, '%'))))),
  h('p', { class: 'hint' }, `Strongest now: ${data.strength[0].currency}. Weakest: ${data.strength.at(-1).currency}. This shows the last 24 trading hours against the average of all eight. It describes the past and can turn at any time.`));
}

function showRates() {
  if (!data.rates) return $('f-rates').replaceChildren(missing('Interest rates'));
  const rows = Object.entries(data.rates).sort((a, b) => b[1].value - a[1].value);
  const month = (d) => new Date(`${d}-15`).toLocaleDateString([], { month: 'short', year: 'numeric' });
  $('f-rates').replaceChildren(h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Currency', 'Interest rate', 'Inflation', 'Rate minus inflation'].map((x, i) => h('th', { class: i ? 'n' : '' }, x)))),
    h('tbody', {}, rows.map(([c, r]) => {
      const cpi = data.inflation?.[c];
      const real = cpi && r.value - cpi.value;
      return h('tr', {}, h('td', {}, h('b', {}, c), h('small', {}, names[c])), h('td', { class: 'n' }, `${r.value}%`),
        h('td', { class: 'n' }, cpi ? `${cpi.value.toFixed(1)}%` : 'No figure', cpi && h('small', {}, month(cpi.date))), h('td', { class: `n ${tone(real ?? 0)}` }, cpi ? signed(real, 1, '%') : ''));
    })))),
  h('p', { class: 'hint' }, `Money often moves towards higher rates, so what a central bank may do next matters more than the rate today. Official figures from the Bank for International Settlements, rates up to ${rows.map(([, r]) => r.date).sort().at(-1)}. For the US this is the middle of the target range.`));
}

function showPair() {
  const [a, b] = [$('f-a').value, $('f-b').value];
  const out = $('f-pair');
  if (a === b) return out.replaceChildren(h('p', { class: 'hint' }, 'Choose two different currencies.'));
  const gap = data.rates?.[a] && data.rates?.[b] ? data.rates[a].value - data.rates[b].value : null;
  const of = (c) => data.strength?.find((s) => s.currency === c)?.value;
  const force = data.strength ? of(a) - of(b) : null;
  const news = data.news?.find((e) => e.impact === 'High' && e.time > Date.now() && [a, b, 'All'].includes(e.currency));
  const row = (title, text, cls) => h('div', {}, h('dt', {}, title), h('dd', { class: cls }, text));
  out.replaceChildren(h('dl', { class: 'rows' },
    gap !== null && row('Interest rates', gap === 0 ? 'Both are the same.' : `${gap > 0 ? a : b} pays ${Math.abs(gap).toFixed(2)} points more. This favours ${gap > 0 ? a : b}.`),
    force !== null && row('Last 24 hours', `${force >= 0 ? a : b} has been stronger by ${Math.abs(force).toFixed(2)}%.`),
    row('Next major news', news ? `${news.currency}: ${news.title}, in ${until(news.time - Date.now())}.` : data.news ? 'None listed for the rest of this week.' : 'The calendar did not load.')),
  gap !== null && force !== null && h('p', {}, gap === 0 || force === 0 ? 'Rates or recent strength are level, so they give no lead here.' : (gap > 0) === (force > 0) ? 'Rates and recent strength point the same way. Check the chart before you decide.' : 'Rates and recent strength point in opposite directions, so the picture is mixed.'));
}

function showReport() {
  const view = fundamentalView($('f-market').value, data);
  keep('report-market', $('f-market').value);
  $('f-report').replaceChildren(view?.enough ? fundamentalPanel(view) : missing('Enough of the numbers for this market'));
  $('f-report').querySelector('a')?.remove(); // it leads to this page
}

function showBig() {
  const { yields: y, fear, month } = data;
  const tile = (k, v, change, d, note) => h('div', {}, h('dt', {}, k), h('dd', {}, v), h('small', {}, `${change === 0 ? 'No change' : `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change).toFixed(d)}`} in a week. ${note}`));
  const usd = month?.find((s) => s.currency === 'USD')?.value;
  const tiles = [
    y?.two && tile('US 2 year rate', `${y.two.value.toFixed(2)}%`, y.two.change, 2, 'Follows what the Fed may do next.'),
    y?.ten && tile('US 10 year rate', `${y.ten.value.toFixed(2)}%`, y.ten.change, 2, 'Moves the dollar and shares.'),
    y?.real && tile('10 year after inflation', `${y.real.value.toFixed(2)}%`, y.real.change, 2, 'Gold usually moves the other way.'),
    fear && tile('Market fear (VIX)', fear.value.toFixed(1), fear.change, 1, fear.value > 25 ? 'High: expect big moves.' : fear.value < 15 ? 'Calm.' : 'Normal.'),
    usd !== undefined && h('div', {}, h('dt', {}, 'Dollar this month'), h('dd', { class: tone(usd) }, signed(usd, 1, '%')), h('small', {}, 'Against the average of eight currencies.')),
  ].filter(Boolean);
  $('f-big').replaceChildren(tiles.length ? h('dl', { class: 'tiles' }, tiles) : missing('These numbers'), h('p', { class: 'hint' }, 'From the US Treasury, Cboe and Deriv prices. The rates and the VIX are from the last finished trading day.'));
}

function showFunds() {
  if (!data.positions) return $('f-funds').replaceChildren(missing('The weekly report'));
  const list = Object.entries(data.positions.list).sort((a, b) => b[1] - a[1]);
  const most = Math.max(...list.map(([, v]) => Math.abs(v)), 1);
  $('f-funds').replaceChildren(h('div', { class: 'bars wide-names' }, list.map(([name, v], i) => h('div', { title: names[name] ?? name }, h('b', {}, name),
    h('div', { class: 'track' }, h('i', { class: v >= 0 ? 'gain' : 'loss', style: `width:${(Math.abs(v) / most) * 50}%;animation-delay:${i * 60}ms` })), h('span', { class: `num ${tone(v)}` }, signed(v, 0, '%'))))),
  h('p', { class: 'hint' }, `Green means big funds hold more buys than sells against the dollar. Counted on ${new Date(data.positions.date).toLocaleDateString([], { day: 'numeric', month: 'long' })} and published once a week by the US regulator, so it is always a few days old.`));
}

function showHeads() {
  if (!data.headlines?.length) return $('f-heads').replaceChildren(missing('The headlines'));
  $('f-heads').replaceChildren(h('ul', { class: 'heads' }, data.headlines.slice(0, 12).map((x) => h('li', {}, h('a', { href: /^https:/.test(x.link) ? x.link : undefined, target: '_blank', rel: 'noopener noreferrer' }, x.title), h('small', {}, `${x.source}, ${until(Date.now() - x.time)} ago`)))),
    h('p', { class: 'hint' }, 'Headlines belong to their publishers. Open one to read it on their site.'));
}

function showCrowd() {
  const list = data.crowd?.list;
  if (!list) return $('f-crowd').replaceChildren(h('p', { class: 'hint' }, !data.crowd || data.crowd.problem === 'not set up' ? 'This needs a free Myfxbook account connected to the site. Plero is setting it up.' : `The crowd figures did not load. ${data.crowd.problem}`));
  const want = ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD', 'AUDUSD', 'USDCAD', 'USDCHF', 'NZDUSD', 'GBPJPY', 'EURJPY', 'XAGUSD', 'BTCUSD'];
  const rows = want.filter((k) => list[k]).map((k) => [k, list[k]]);
  $('f-crowd').replaceChildren(h('div', { class: 'crowd' }, rows.map(([k, c]) => h('div', { class: c.long >= 65 || c.short >= 65 ? 'loud' : '' },
    h('b', {}, k.replace('XAU', 'Gold ').replace('XAG', 'Silver ').replace(/^([A-Z]{3})([A-Z]{3})$/, '$1/$2')),
    h('div', { class: 'split2', role: 'img', 'aria-label': `${Math.round(c.long)}% buying, ${Math.round(c.short)}% selling` }, h('i', { class: 'gain', style: `width:${c.long}%` }), h('i', { class: 'loss', style: `width:${c.short}%` })),
    h('span', { class: 'num' }, `${Math.round(c.long)}% buy`)))),
  h('p', { class: 'hint' }, 'Open positions of traders who share their accounts on Myfxbook. When 65% or more are on one side (marked bold), price has often moved the other way, because the crowd must close those trades. Not tested on past years here, so treat it as one view among many.'));
}

function showMood() {
  const m = data.mood?.list;
  if (!m || !Object.keys(m).length) return $('f-mood').replaceChildren(missing('The news mood'));
  const words = { 2: 'Good', 1: 'Leans good', 0: 'Mixed', '-1': 'Leans bad', '-2': 'Bad' };
  $('f-mood').replaceChildren(h('ul', { class: 'mood' }, Object.entries(m).sort((a, b) => b[1].mood - a[1].mood).map(([k, v]) => h('li', {}, h('b', {}, k), h('span', { class: `badge ${v.mood > 0 ? 'bullish' : v.mood < 0 ? 'bearish' : ''}` }, words[v.mood]), h('small', {}, v.why)))),
    h('p', { class: 'hint' }, `${data.mood.by === 'ai' ? 'Read by AI' : 'Read from the words used'} in the latest headlines above, for each currency or market they mention. Headlines change fast and can be wrong.`));
}

function showFlow() {
  const f = data.flow;
  if (!f) return $('f-flow').replaceChildren(missing('The order flow'));
  const usd = (n) => `$${n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}K`}`;
  $('f-flow').replaceChildren(h('div', { class: 'flows' }, Object.entries(f).map(([coin, x]) => h('article', {},
    h('h3', {}, `${coin === 'BTC' ? 'Bitcoin' : 'Ethereum'} ${price(x.price, 2)}`),
    h('dl', { class: 'tiles' },
      h('div', {}, h('dt', {}, 'Recent trades'), h('dd', { class: tone(x.tradeBuy - 50) }, `${Math.round(x.tradeBuy)}% buying`), h('small', {}, `Of the money in the last ${x.trades} trades, buyers who paid the asking price.`)),
      h('div', {}, h('dt', {}, 'Order book'), h('dd', { class: tone(x.bookBuy - 50) }, `${Math.round(x.bookBuy)}% bids`), h('small', {}, `Within 1% of the price: ${usd(x.bidMoney)} waiting to buy, ${usd(x.askMoney)} to sell.`))),
    x.big.length > 0 && h('p', { class: 'hint' }, `Biggest recent trades: ${x.big.slice(0, 3).map((t) => `${t.buy ? 'buy' : 'sell'} ${usd(t.value)}`).join(', ')}.`)))),
  h('p', { class: 'hint' }, 'Live from the public order book and trades of Kraken, one large exchange. Other exchanges can differ, and orders can be pulled at any moment. Not tested on past years here.'));
}

async function load() {
  if (data && Date.now() - loadedAt < 300_000) return showSessions();
  try {
    data = await call('/api/trading/fundamentals');
    loadedAt = Date.now();
    showSessions();
    showReport();
    showBig();
    showFunds();
    showHeads();
    showCrowd();
    showMood();
    showFlow();
    showNews();
    showStrength();
    showRates();
    showPair();
  } catch (err) {
    for (const id of ['f-news', 'f-strength', 'f-rates', 'f-pair', 'f-report', 'f-big', 'f-funds', 'f-heads', 'f-crowd', 'f-mood', 'f-flow']) $(id).replaceChildren(h('p', { class: 'hint error' }, err.message));
  }
}

/* ---------- Deriv synthetics ---------- */

const vols = [[10, 'R_10'], [25, 'R_25'], [50, 'R_50'], [75, 'R_75'], [100, 'R_100']];
let spikeData = null;
let asked = 0;

function showChance() {
  const n = Math.round(Number($('s-ticks').value));
  if (!spikeData || !(n > 0)) return $('s-chance').replaceChildren();
  const chance = 100 * spikeChance(spikeData.average, n);
  const mins = (n * spikeData.secondsPerTick) / 60;
  $('s-chance').replaceChildren(h('strong', {}, `${chance > 99.9 ? 'Over 99.9' : chance.toFixed(1)}%`),
    h('p', {}, `chance of at least one spike in the next ${n.toLocaleString('en-US')} ticks, about ${mins < 1 ? 'under a minute' : `${Math.round(mins)} ${Math.round(mins) === 1 ? 'minute' : 'minutes'}`}.`),
    h('p', { class: 'hint' }, 'The chance is the same on every tick. A long wait does not make a spike more likely.'));
}

async function loadSpikes() {
  const mine = ++asked;
  const symbol = $('s-index').value;
  keep('spike-index', symbol);
  $('s-spikes').setAttribute('aria-busy', 'true');
  try {
    const d = await call(`/api/trading/spikes?symbol=${symbol}`);
    if (mine !== asked) return;
    spikeData = d;
    const boom = /boom/i.test(d.name);
    const avg = d.spikes.length ? Math.round(d.ticks / d.spikes.length) : null;
    const tile = (k, v, more) => h('div', {}, h('dt', {}, k), h('dd', {}, v), more && h('small', {}, more));
    $('s-spikes').replaceChildren(
      h('p', { class: 'lead' }, boom ? 'Boom drifts down with sudden spikes up. Spikes hurt sellers.' : 'Crash drifts up with sudden drops down. Drops hurt buyers.'),
      h('dl', { class: 'tiles' },
        tile('Since the last one', d.since.toLocaleString('en-US'), 'ticks'),
        tile('Spikes counted', d.spikes.length, `in the last ${d.ticks.toLocaleString('en-US')} ticks`),
        tile('Average gap', avg ? avg.toLocaleString('en-US') : 'None yet', `Deriv's own average is ${d.average}`),
        tile('Longest gap', d.longest ? d.longest.toLocaleString('en-US') : 'None yet', d.shortest ? `Shortest ${d.shortest}` : '')),
      svg('svg', { class: 'strip', viewBox: '0 0 1000 90', preserveAspectRatio: 'none', role: 'img', 'aria-label': `${d.spikes.length} spikes over the last ${d.ticks} ticks` },
        svg('line', { x1: 0, x2: 1000, y1: 80, y2: 80, stroke: 'var(--line)', 'stroke-width': 2 }),
        d.spikes.map((s, i) => {
          const big = Math.max(...d.spikes.map((x) => x.size));
          const tall = 12 + 62 * (s.size / big);
          const bar = svg('rect', { x: (s.tick / d.ticks) * 994, y: 80 - tall, width: 6, height: tall, rx: 2, fill: boom ? 'var(--up)' : 'var(--down)', class: 'candle', style: `animation-delay:${i * 30}ms` });
          bar.append(svg('title', {}, `${new Date(s.time).toLocaleTimeString()}: ${s.size.toFixed(3)}%`));
          return bar;
        })),
      h('p', { class: 'ends' }, h('span', {}, `${Math.round((d.ticks * d.secondsPerTick) / 3600 * 10) / 10} hours ago`), h('span', {}, 'Now')),
      h('p', { class: 'hint' }, 'Taller bars are bigger spikes. The gaps are random: this shows how uneven they are, not when the next one will come.'));
    showChance();
  } catch (err) {
    if (mine === asked) $('s-spikes').replaceChildren(h('p', { class: 'hint error' }, err.message));
  }
  if (mine === asked) $('s-spikes').removeAttribute('aria-busy');
}

async function loadMove() {
  const [vol, symbol] = vols[$('s-vol').selectedIndex];
  const minutes = Number($('s-minutes').value);
  try {
    const d = await call(`/api/trading/candles?symbol=deriv:${symbol}&frame=1m`);
    if (vols[$('s-vol').selectedIndex][1] !== symbol || Number($('s-minutes').value) !== minutes) return;
    const last = d.candles.at(-1).close;
    const move = usualMove(last, vol, minutes);
    const p = (n) => price(n, d.digits);
    $('s-move').replaceChildren(h('strong', {}, `± ${p(move)}`),
      h('p', {}, `is the usual move in that time, or ${((100 * move) / last).toFixed(2)}%. From ${p(last)}, it ends between ${p(last - move)} and ${p(last + move)} about 68 times in 100, and between ${p(last - 2 * move)} and ${p(last + 2 * move)} about 95 times in 100.`),
      h('p', { class: 'hint' }, 'A stop loss closer than the usual move is likely to be hit by chance alone.'));
  } catch (err) {
    $('s-move').replaceChildren(h('p', { class: 'hint error' }, err.message));
  }
}

async function lookForPattern() {
  const go = $('p-go');
  go.disabled = true;
  $('p-result').replaceChildren(pleroAtWork('Plero is reading 10,000 ticks'));
  try {
    const d = await call(`/api/trading/pattern?symbol=${$('p-index').value}`);
    $('p-result').replaceChildren(h('h3', {}, d.odd ? `${d.odd} of ${d.tests.length} tests look unusual` : 'No pattern found'),
      h('p', {}, d.odd ? 'One unusual result among many tests still happens by luck. Run it again later: a real pattern would still be there.' : `Everything in the last ${d.ticks.toLocaleString('en-US')} ticks of ${d.name} is what pure chance gives.`),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Test'), ['Seen', 'Pure chance', 'Normal wobble', ''].map((x) => h('th', { class: 'n' }, x)))),
        h('tbody', {}, d.tests.map((t) => h('tr', {}, h('td', {}, t.name), h('td', { class: 'n' }, `${t.got.toFixed(1)}%`), h('td', { class: 'n' }, `${t.chance.toFixed(1)}%`), h('td', { class: 'n' }, `± ${t.room.toFixed(1)}%`), h('td', { class: 'n' }, t.odd ? 'Unusual' : 'Normal')))))),
      h('p', { class: 'hint' }, 'Deriv says its prices come from a secure random number generator that outside firms check. We also tested 400,000 ticks on 10 indices and found nothing that could be used.'));
  } catch (err) {
    $('p-result').replaceChildren(h('p', { class: 'hint error' }, err.message));
  }
  go.disabled = false;
}

function runBot() {
  const n = (id) => Number($(id).value);
  const s = { account: n('b-account'), stake: n('b-stake'), plan: $('b-plan').value, chance: n('b-chance'), payout: n('b-payout'), trades: Math.min(2000, Math.round(n('b-trades'))), stopLoss: n('b-stop'), takeProfit: n('b-take') };
  const out = $('b-out');
  if (!(s.account > 0 && s.stake > 0 && s.stake <= s.account && s.chance > 0 && s.chance < 100 && s.payout > 0 && s.trades > 0)) return out.replaceChildren(h('p', { class: 'hint' }, 'Fill in the boxes. The first stake cannot be more than the account.'));
  const r = testBot(s);
  const money = (v) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const most = r.paths.reduce((m, p) => p.reduce((a, b) => Math.max(a, b), m), s.account * 1.2);
  const long = Math.max(...r.paths.map((p) => p.length), 2);
  const tile = (k, v, more, cls) => h('div', {}, h('dt', {}, k), h('dd', { class: cls }, v), h('small', {}, more));
  out.replaceChildren(
    h('p', { class: 'lead' }, r.edge < -0.0005 ? `On average this loses ${money(-100 * r.edge)} for every 100 staked. You would need to win ${r.need.toFixed(1)}% of trades to break even, and no money plan changes that.` : r.edge > 0.0005 ? `With these numbers each 100 staked gains ${money(100 * r.edge)} on average. Make sure the chance of winning is real: it must come from hundreds of trades, not from a seller.` : 'On average these numbers break even.'),
    h('dl', { class: 'tiles' }, tile('Cannot pay the next stake', `${r.broke.toFixed(0)}%`, 'of the runs ended this way', r.broke > 5 ? 'down' : ''), tile('Ends ahead', `${r.ahead.toFixed(0)}%`, 'of the runs'), tile('Middle result', money(r.middle), `from ${money(s.account)}. The average is ${money(r.average)}`, tone(r.middle - s.account)), tile('Biggest stake used', money(r.biggest), `the first one was ${money(s.stake)}`)),
    svg('svg', { class: 'paths', viewBox: '0 0 1000 260', preserveAspectRatio: 'none', role: 'img', 'aria-label': `Forty example runs of this bot. ${r.broke.toFixed(0)}% could not pay the next stake.` },
      svg('line', { x1: 0, x2: 1000, y1: 255 - (s.account / most) * 250, y2: 255 - (s.account / most) * 250, stroke: 'var(--soft)', 'stroke-dasharray': '6 6', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' }),
      r.paths.map((p) => svg('polyline', { points: p.map((m, i) => `${((i * 1000) / (long - 1)).toFixed(1)},${(255 - (m / most) * 250).toFixed(1)}`).join(' '), fill: 'none', stroke: p.at(-1) > s.account ? 'var(--up)' : 'var(--down)', 'stroke-width': 1.4, opacity: 0.55, 'vector-effect': 'non-scaling-stroke' }))),
    h('p', { class: 'hint' }, 'Forty of the runs. The dotted line is the money you start with.', s.plan === 'martingale' && ' Martingale wins small amounts many times, then one losing streak takes them all back and more.'));
}

/* ---------- Start ---------- */

// Weltrade's indices have no public prices, so these work from what the trader types.
function showWeltrade() {
  const vol = Number($('w-vol').value);
  const last = Number($('w-price').value);
  const minutes = Number($('w-minutes').value);
  if (last > 0) {
    const move = usualMove(last, vol, minutes);
    const p = (n) => n.toLocaleString('en-US', { maximumFractionDigits: last < 100 ? 4 : 2 });
    $('w-move').replaceChildren(h('strong', {}, `± ${p(move)}`),
      h('p', {}, `is the usual move of FX Vol. ${vol} in that time, or ${((100 * move) / last).toFixed(2)}%. From ${p(last)}, it ends between ${p(last - move)} and ${p(last + move)} about 68 times in 100.`),
      h('p', { class: 'hint' }, 'Type the price from your MT5. A stop loss closer than the usual move is likely to be hit by chance alone.'));
  } else $('w-move').replaceChildren(h('p', { class: 'hint' }, 'Type the price now from your MT5.'));
  const n = Math.max(1, Number($('w-ticks').value) || 1);
  const [often, middle, rare] = [400, 800, 1200].map((avg) => 100 * spikeChance(avg, n));
  $('w-jump').replaceChildren(h('strong', {}, `${middle.toFixed(0)}%`),
    h('p', {}, `chance of at least one jump in the next ${n.toLocaleString('en-US')} ticks, if a jump comes every 800 ticks on average. Between ${rare.toFixed(0)}% (every 1,200) and ${often.toFixed(0)}% (every 400).`),
    h('p', { class: 'hint' }, 'The chance is the same on every tick. A long wait without a jump does not make one more likely.'));
}

function tab(which) {
  keep('fundamentals', which);
  for (const b of $('f-tabs').children) b.setAttribute('aria-pressed', String(b.value === which));
  $('f-forex').hidden = which !== 'forex';
  $('f-synthetic').hidden = which !== 'synthetic';
  $('f-weltrade').hidden = which !== 'weltrade';
  if (which === 'weltrade') showWeltrade();
  refresh();
}

function refresh() {
  if ($('fundamentals').hidden || !host.isConnected || document.hidden) return;
  if (!$('f-forex').hidden) load();
  else {
    loadSpikes();
    loadMove();
  }
}
export const openFundamentals = refresh;

export function setupFundamentals() {
  const options = Object.keys(names).map((c) => h('option', { value: c }, `${c}, ${names[c]}`));
  for (const id of ['f-a', 'f-b', 'f-currency']) $(id).append(...options.map((o) => o.cloneNode(true)));
  $('f-market').append(...reportMarkets.map((m) => h('option', {}, m)));
  $('f-market').value = remember('report-market', 'Gold/USD');
  if (!$('f-market').value) $('f-market').value = 'Gold/USD';
  $('f-market').addEventListener('change', () => data && showReport());
  $('f-a').value = 'EUR';
  $('f-b').value = 'USD';
  $('s-vol').append(...vols.map(([v]) => h('option', {}, `Volatility ${v} Index`)));
  $('s-vol').selectedIndex = 3;
  $('s-index').value = remember('spike-index', 'BOOM1000');
  if (!$('s-index').value) $('s-index').value = 'BOOM1000';
  for (const b of $('f-tabs').children) b.addEventListener('click', () => tab(b.value));
  for (const id of ['f-currency', 'f-all']) $(id).addEventListener('change', () => data && showNews());
  for (const id of ['f-a', 'f-b']) $(id).addEventListener('change', () => data && showPair());
  $('s-index').addEventListener('change', loadSpikes);
  $('s-ticks').addEventListener('input', showChance);
  $('b-plan').append(...Object.entries(stakePlans).map(([id, name]) => h('option', { value: id }, name)));
  $('b-plan').value = 'martingale';
  let typing;
  $('b-form').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(runBot, 250); });
  $('b-form').addEventListener('submit', (e) => { e.preventDefault(); runBot(); });
  runBot();
  $('p-go').addEventListener('click', lookForPattern);
  for (const id of ['s-vol', 's-minutes']) $(id).addEventListener('change', loadMove);
  for (const id of ['w-vol', 'w-price', 'w-minutes', 'w-ticks']) $(id).addEventListener('input', showWeltrade);
  setInterval(refresh, 60_000);
  root.ownerDocument.addEventListener('visibilitychange', refresh);
  tab(['synthetic', 'weltrade'].includes(remember('fundamentals', 'forex')) ? remember('fundamentals', 'forex') : 'forex');
}
