// What the fundamentals say about one market, worked out from the numbers by fixed rules.
import { crowdLine } from './flow.js';
// Each line pushes towards buyers (1), sellers (-1) or neither (0, worth knowing anyway).

const pct = (n, d = 2) => `${Math.abs(n).toFixed(d)}%`;
const HOUR = 3_600_000;

/**
 * name: as shown on the site, such as "EUR/USD" or "Gold/USD". d: the answer of /api/trading/fundamentals.
 * Returns null for Deriv synthetics, because nothing in the real world moves them.
 */
export function fundamentalView(name, d, now = Date.now()) {
  const lines = [];
  const add = (way, text) => lines.push({ way, text });
  const pair = /^([A-Z]{3})\/([A-Z]{3})$/.exec(name);
  const metal = /^(Gold|Silver|Platinum|Palladium)\/USD$/.exec(name)?.[1];
  const coin = pair && ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'ADA'].includes(pair[1]) || /^(DOGE|BTC|ETH)/.test(name);
  const index = /^(US |Wall|Germany|France|UK|Japan|Australia|Hong|Europe|Netherlands|Swiss)/.test(name) && !pair;
  if (!pair && !metal && !coin && !index) return null;
  const of = (list, c) => list?.find((s) => s.currency === c)?.value;
  const currencies = pair && !coin ? [pair[1], pair[2]] : ['USD'];

  if (pair && !coin) {
    const [a, b] = currencies;
    const gap = d.rates?.[a] && d.rates?.[b] ? d.rates[a].value - d.rates[b].value : null;
    if (gap !== null) add(gap > 0.5 ? 1 : gap < -0.5 ? -1 : 0, Math.abs(gap) < 0.05 ? `${a} and ${b} pay about the same interest.` : `${gap > 0 ? a : b} pays ${pct(gap)} more interest.`);
    const real = (c) => (d.rates?.[c] && d.inflation?.[c] ? d.rates[c].value - d.inflation[c].value : null);
    if (real(a) !== null && real(b) !== null) {
      const r = real(a) - real(b);
      if (Math.abs(r) > 0.5) add(Math.sign(r), `After inflation, ${r > 0 ? a : b} savers are ${pct(r, 1)} better off.`);
    }
    const month = of(d.month, a) !== undefined && of(d.month, b) !== undefined ? of(d.month, a) - of(d.month, b) : null;
    if (month !== null) add(month > 1 ? 1 : month < -1 ? -1 : 0, `Over the last month ${month > 0 ? a : b} has been stronger by ${pct(month, 1)}.`);
    const today = of(d.strength, a) !== undefined && of(d.strength, b) !== undefined ? of(d.strength, a) - of(d.strength, b) : null;
    if (today !== null && Math.abs(today) > 0.15) add(Math.sign(today), `Over the last 24 trading hours ${today > 0 ? a : b} has been stronger by ${pct(today)}.`);
    // The dollar has no futures report of its own here, so its side counts as level.
    const held = (c) => (c === 'USD' ? 0 : d.positions?.list[c]);
    if (held(a) !== undefined && held(b) !== undefined && d.positions) {
      const n = held(a) - held(b);
      add(n > 15 ? 1 : n < -15 ? -1 : 0, Math.abs(n) < 5 ? `Big funds are about level between ${a} and ${b}.` : `Big funds lean towards ${n > 0 ? a : b}.`);
    }
  }

  const { yields: y, fear, month } = d;
  const dollar = of(month, 'USD');
  if (metal) {
    if (y?.real) add(y.real.change > 0.05 ? -1 : y.real.change < -0.05 ? 1 : 0, `US interest after inflation is ${y.real.value.toFixed(2)}%, ${Math.abs(y.real.change) < 0.005 ? 'unchanged' : `${y.real.change > 0 ? 'up' : 'down'} ${pct(y.real.change)}`} in a week. ${metal} usually moves the other way.`);
    if (dollar !== undefined) add(dollar > 0.7 ? -1 : dollar < -0.7 ? 1 : 0, `The dollar is ${dollar > 0 ? 'up' : 'down'} ${pct(dollar, 1)} against other currencies this month. A stronger dollar usually weighs on ${metal.toLowerCase()}.`);
    const n = d.positions?.list[metal];
    if (n !== undefined) add(n > 5 ? 1 : n < -5 ? -1 : 0, n > 0 ? `Big funds hold more buys than sells in ${metal.toLowerCase()}.` : `Big funds hold more sells than buys in ${metal.toLowerCase()}.`);
    if (fear && metal === 'Gold') add(fear.value > 25 ? 1 : 0, `Market fear (VIX) is ${fear.value.toFixed(1)}, ${fear.value > 25 ? 'which is high. Worried investors often buy gold.' : fear.value < 15 ? 'which is calm.' : 'which is normal.'}`);
  }
  if (index || coin) {
    if (fear) add(fear.value > 25 || fear.change > 4 ? -1 : fear.value < 17 && fear.change <= 0 ? 1 : 0, `Market fear (VIX) is ${fear.value.toFixed(1)}, ${fear.change > 0 ? 'up' : 'down'} ${Math.abs(fear.change).toFixed(1)} in a week. Rising fear usually hurts ${coin ? 'crypto' : 'shares'}.`);
    if (y?.ten) add(y.ten.change > 0.1 ? -1 : y.ten.change < -0.1 ? 1 : 0, `The US 10 year rate is ${y.ten.value.toFixed(2)}%, ${y.ten.change > 0 ? 'up' : 'down'} ${pct(y.ten.change)} in a week. Rising rates usually hurt ${coin ? 'crypto' : 'shares'}.`);
    if (coin && dollar !== undefined) add(dollar > 0.7 ? -1 : dollar < -0.7 ? 1 : 0, `The dollar is ${dollar > 0 ? 'up' : 'down'} ${pct(dollar, 1)} this month.`);
  }

  // The crowd, the news mood and crypto order flow. None of these has been tested on past years.
  const crowd = crowdLine(metal ? `${metal}/USD` : name, d.crowd?.list);
  if (crowd) add(crowd.way, crowd.text);
  const feel = d.mood?.list;
  if (feel) {
    const of = (k) => feel[k]?.mood;
    if (pair && !coin) {
      const [a, b] = currencies;
      if (of(a) !== undefined && of(b) !== undefined && of(a) !== of(b)) add(Math.sign(of(a) - of(b)), `Today's headlines read better for ${of(a) > of(b) ? a : b} than for ${of(a) > of(b) ? b : a}.`);
    } else {
      const k = metal === 'Gold' ? 'Gold' : coin ? 'Crypto' : index ? 'Stocks' : null;
      if (k && of(k)) add(Math.sign(of(k)), `Today's headlines read ${of(k) > 0 ? 'well' : 'badly'} for ${k === 'Stocks' ? 'shares' : k.toLowerCase()}: ${feel[k].why}`);
    }
  }
  const coinFlow = coin && d.flow?.[/^ETH/.test(name) ? 'ETH' : 'BTC'];
  if (coinFlow) {
    const tilt = coinFlow.tradeBuy - 50;
    add(Math.abs(tilt) >= 8 ? Math.sign(tilt) : 0, `Of the last ${coinFlow.trades} trades on Kraken, ${Math.round(coinFlow.tradeBuy)}% of the money was buyers paying up.`);
    const book = coinFlow.bookBuy - 50;
    if (Math.abs(book) >= 10) add(Math.sign(book), `The order book has more waiting to ${book > 0 ? 'buy' : 'sell'} within 1% of the price (${Math.round(book > 0 ? coinFlow.bookBuy : 100 - coinFlow.bookBuy)}%).`);
  }

  const soon = (d.news ?? []).filter((e) => e.impact === 'High' && e.time > now && e.time < now + 24 * HOUR && (currencies.includes(e.currency) || e.currency === 'All'));
  const urgent = soon.some((e) => e.time < now + 4 * HOUR);
  const score = lines.reduce((s, l) => s + l.way, 0);
  return {
    name, lines, score, lean: score >= 2 ? 'buy' : score <= -2 ? 'sell' : null, urgent,
    news: soon.slice(0, 4).map(({ time, title, currency }) => ({ time, title, currency })), enough: lines.length >= 2,
  };
}

/** Markets offered in the report. */
export const reportMarkets = ['Gold/USD', 'EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD', 'USD/CAD', 'USD/CHF', 'NZD/USD', 'EUR/JPY', 'GBP/JPY', 'EUR/GBP', 'AUD/JPY', 'Silver/USD', 'US Tech 100', 'US 500', 'Wall Street 30', 'BTC/USD', 'ETH/USD'];
