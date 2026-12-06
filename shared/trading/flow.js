// Reading the three extra feeds. Pure functions, used on the server and tested.
//   What retail traders hold: Myfxbook's community outlook.
//   Crypto order flow: Kraken's public order book and latest trades.
//   News mood: the day's headlines, read for each currency.

/** Myfxbook's community outlook, as { EURUSD: { long, short, positions } } in %. */
export function readOutlook(body) {
  if (!body || body.error || !Array.isArray(body.symbols)) return null;
  const out = {};
  for (const s of body.symbols) {
    const [long, short] = [Number(s.longPercentage), Number(s.shortPercentage)];
    if (!/^[A-Z0-9]{6,7}$/.test(s.name ?? '') || !(long + short > 99 && long + short < 101)) continue;
    out[s.name] = { long, short, positions: Number(s.totalPositions) || 0 };
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Kraken's order book and latest trades for one market.
 * book: { asks: [[price, volume, time]...], bids: [...] }. trades: [[price, volume, time, 'b' | 's', ...]...], where
 * 'b' means the buyer crossed the spread, which is buying pressure.
 */
export function readFlow(book, trades) {
  const num = (x) => Number(x);
  const asks = (book?.asks ?? []).map(([p, v]) => [num(p), num(v)]);
  const bids = (book?.bids ?? []).map(([p, v]) => [num(p), num(v)]);
  if (!asks.length || !bids.length) return null;
  const mid = (asks[0][0] + bids[0][0]) / 2;
  // Money waiting within 1% of the price on each side.
  const near = (side, ok) => side.filter(([p]) => ok(p)).reduce((s, [p, v]) => s + p * v, 0);
  const bidMoney = near(bids, (p) => p >= mid * 0.99);
  const askMoney = near(asks, (p) => p <= mid * 1.01);
  const done = (trades ?? []).map((t) => ({ price: num(t[0]), size: num(t[1]), time: num(t[2]) * 1000, buy: t[3] === 'b' }));
  const value = (list) => list.reduce((s, t) => s + t.price * t.size, 0);
  const bought = value(done.filter((t) => t.buy));
  const all = value(done);
  const big = [...done].sort((a, b) => b.price * b.size - a.price * a.size).slice(0, 5).map((t) => ({ ...t, value: t.price * t.size }));
  return {
    price: mid,
    bookBuy: bidMoney + askMoney ? (100 * bidMoney) / (bidMoney + askMoney) : 50,
    bidMoney, askMoney,
    tradeBuy: all ? (100 * bought) / all : 50,
    trades: done.length,
    since: done.length ? Math.min(...done.map((t) => t.time)) : null,
    big,
  };
}

// Words that push a currency up or down when they are said about it. A rough reading, used only when the AI
// cannot be reached.
const up = /\b(hawkish|hike|hikes|raises?|beats?|strong(er)?|surges?|jumps?|rall(y|ies)|gains?|climbs?|rises?|higher|upbeat|robust|hot(ter)? inflation|tighten)/i;
const down = /\b(dovish|cuts?|cutting|misses|weak(er)?|slumps?|falls?|drops?|slides?|tumbles?|plunges?|lower|recession|slowdown|ease|easing|stimulus|worries|fears?)\b/i;
export const moodSubjects = {
  USD: /\b(dollar|usd|fed|fomc|powell|us (jobs|cpi|inflation|economy|gdp|payrolls?)|treasur(y|ies)|nfp)\b/i,
  EUR: /\b(euro|eur|ecb|lagarde|eurozone|euro area|germany|german)\b/i,
  GBP: /\b(pound|sterling|gbp|boe|bank of england|bailey|uk)\b/i,
  JPY: /\b(yen|jpy|boj|bank of japan|ueda|japan)\b/i,
  CHF: /\b(franc|chf|snb|swiss)\b/i,
  AUD: /\b(aussie|aud|rba|australia)\b/i,
  CAD: /\b(loonie|cad|boc|bank of canada|canada)\b/i,
  NZD: /\b(kiwi|nzd|rbnz|new zealand)\b/i,
  Gold: /\b(gold|xau|bullion)\b/i,
  Crypto: /\b(bitcoin|btc|crypto|ether(eum)?)\b/i,
  Stocks: /\b(stocks|shares|nasdaq|s&p|dow|equities|wall street)\b/i,
};

/** The rough word reading: { USD: { mood: -2..2, n, why } }. */
export function wordMood(headlines) {
  const out = {};
  for (const [subject, said] of Object.entries(moodSubjects)) {
    const about = headlines.filter((x) => said.test(x.title));
    if (!about.length) continue;
    const score = about.reduce((s, x) => s + (up.test(x.title) ? 1 : 0) - (down.test(x.title) ? 1 : 0), 0);
    const mood = Math.max(-2, Math.min(2, Math.round((2 * score) / Math.max(2, about.length))));
    out[subject] = { mood, n: about.length, why: about[0].title };
  }
  return out;
}

/** What the crowd holds on one market, as a reason for or against: big crowds are often on the wrong side. */
export function crowdLine(name, crowd) {
  const key = name.replace('/', '').replace('Gold', 'XAU').replace('Silver', 'XAG');
  const c = crowd?.[key];
  if (!c) return null;
  const [side, share] = c.long >= c.short ? ['buying', c.long] : ['selling', c.short];
  const way = share >= 65 ? (c.long > c.short ? -1 : 1) : 0;
  return { way, text: `${Math.round(share)}% of retail traders on Myfxbook are ${side} ${name}.${way ? ' When most of the crowd is on one side, price often moves against them.' : ''}` };
}
