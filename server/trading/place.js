// Turns the AI's ideas into something that can be placed: finds the market, gets its real prices,
// checks each idea against them, and supplies the candles for the picture.
import { orderFor, stateOf, tooFar, watchPlan } from '../../shared/trading/plan.js';
import { bestTimeframe, findSwings, lastBreak, readAction } from '../../shared/trading/action.js';
import history from '../../shared/trading/history.js';
import { pastOf } from '../../shared/trading/winrate.js';
import { strictChecks, strictState } from '../../shared/trading/strict.js';
import { entry15, entryRules } from '../../shared/trading/entry15.js';
import { topdownRead } from '../../shared/trading/topdown.js';
import { toolTable } from '../../shared/trading/tools.js';
import { snrMap } from '../../shared/trading/snr.js';
import { grader } from '../../shared/trading/grade.js';
import { fundamentalView } from '../../shared/trading/view.js';
import { checkPosition, findTrades } from '../../shared/trading/models.js';
import { atr, swingLevels } from '../../shared/trading/indicators.js';
import { candles, markets } from './market.js';
import { newsFor } from './fundamentals.js';

const plain = (s) => String(s ?? '').toLowerCase().replace(/\b(index|indices|spot|cfd|deriv)\b/g, '').replace(/[^a-z0-9]/g, '');
const also = { xauusd: 'goldusd', gold: 'goldusd', xagusd: 'silverusd', silver: 'silverusd', bitcoin: 'btcusd', btcusdt: 'btcusd', ethereum: 'ethusd', ethusdt: 'ethusd', step: 'step100', nas100: 'ustech100', nasdaq100: 'ustech100', us100: 'ustech100', us30: 'wallstreet30', vix75: 'volatility75', v75: 'volatility75' };

// Brokers add letters to a pair, such as EURUSDm, XAUUSD.r or GBPJPYpro.
const bare = (n) => /^([a-z]{6})[a-z]{0,4}$/.exec(n)?.[1];

/** Finds the site's own market for a name printed on a chart. Apart from broker endings, it must match exactly. */
export function findMarket(groups, name) {
  // Charts print things like "EURUSD, H1" or "Gold/USD (XAUUSD)", so each part is tried too.
  const parts = [name, ...String(name ?? '').split(/[,(:|]/), ...String(name ?? '').split(/[\s.#_]/)].map(plain).filter(Boolean);
  const tries = [...parts, ...parts.map(bare).filter(Boolean)].map((n) => also[n] ?? n);
  for (const t of tries) {
    for (const g of groups) {
      const hit = g.symbols.find((s) => plain(s.name) === t || plain(s.id.replace('deriv:frx', '').replace('deriv:', '')) === t);
      if (hit) return { ...hit, frames: g.frames };
    }
  }
  return null;
}

const near = { '2h': '1h', '1W': '1D', '1M': '1D', '3m': '5m', '45m': '30m' };
export function frameFor(printed, frames) {
  const t = String(printed ?? '').trim();
  // MetaTrader prints M15, H1 and D1 where most others print 15m, 1h and 1D.
  const mt = /^(M|H|D|W|MN)(\d{1,2})$/.exec(t);
  const word = /^(\d{1,2})\s*(min|minute|hour|hr|day|week|m|h|d|w)[a-z]*$/i.exec(t);
  const unit = { M: 'm', H: 'h', D: 'D', W: 'W', MN: 'M' };
  const f = mt ? `${mt[2]}${unit[mt[1]]}` : word ? `${word[1]}${{ m: 'm', h: 'h', d: 'D', w: 'W' }[word[2][0].toLowerCase()]}` : /^daily$/i.test(t) ? '1D' : t;
  const use = near[f] ?? f;
  return frames.includes(use) ? use : frames.includes('1h') ? '1h' : frames.at(-1);
}

// Normal spreads, in price, for a standard account. Used to drop trades too small to be worth their cost.
const spreads = {
  'EUR/USD': 0.0001, 'GBP/USD': 0.00014, 'USD/JPY': 0.012, 'AUD/USD': 0.00012, 'USD/CAD': 0.00016, 'USD/CHF': 0.00015, 'NZD/USD': 0.00016, 'EUR/GBP': 0.00013,
  'EUR/JPY': 0.018, 'GBP/JPY': 0.025, 'AUD/JPY': 0.018, 'Gold/USD': 0.35, 'Silver/USD': 0.03, 'BTC/USD': 25, 'ETH/USD': 2, 'US Tech 100': 1.5, 'US 500': 0.6, 'Wall Street 30': 3.5,
  'Volatility 75 Index': 12, 'Volatility 100 Index': 0.3,
};

/** The normal spread of a market, by its name, or 0 when it is not known. */
export const spreadOf = (name) => spreads[name] ?? 0;

const spanOf = { '1h': 3_600_000, '4h': 14_400_000 };
const larger = { '1m': '15m', '5m': '1h', '15m': '4h', '30m': '4h', '1h': '4h', '4h': '1D' };
const SHOWN = 52;

const pack = (id, frame, data) => ({ id, symbol: data.symbol, frame, source: data.source, digits: data.digits, synthetic: Boolean(data.synthetic), closed: Boolean(data.closed), last: data.candles.at(-1).close, range: atr(data.candles).at(-1), candles: data.candles.slice(-SHOWN), levels: swingLevels(data.candles).map((l) => l.price) });

async function scan(id, frames, digits) {
  const byFrame = {};
  await Promise.all(['15m', '1h', '4h', '1D'].filter((f) => frames.includes(f)).map(async (f) => {
    byFrame[f] = (await candles(id, f).catch(() => null))?.candles;
  }));
  return { byFrame, times: bestTimeframe(byFrame, digits) };
}

// The candles and marks for each timeframe a trade is drawn on.
function chartFor(id, frame, all, info) {
  const off = Math.max(0, all.length - SHOWN);
  const broke = lastBreak(all);
  return {
    ...pack(id, frame, { ...info, candles: all }),
    turns: findSwings(all).filter((t) => t.i >= off).map((t) => ({ ...t, i: t.i - off })),
    broke: broke && broke.at >= off ? { ...broke, at: broke.at - off, from: Math.max(0, broke.from - off) } : null,
  };
}

// Moves a trade's line and zone onto the candles that are shown.
function shift(t, length) {
  const off = Math.max(0, length - SHOWN);
  let { line } = t;
  if (line) {
    const [[a, va], [b, vb]] = line;
    const at = (k) => (b === a ? vb : va + ((vb - va) * (k - a)) / (b - a));
    line = b < off ? null : [[Math.max(a, off) - off, at(Math.max(a, off))], [b - off, vb]];
  }
  return { ...t, line, zone: t.zone && { ...t.zone, i: Math.max(0, t.zone.i - off) } };
}

// The buy and the sell, worked out by fixed rules from live prices (shared/trading/action.js).
async function bothSides(today, all, frames, analysis, view) {
  const higherFrame = frames.includes(larger[today.frame]) ? larger[today.frame] : null;
  const higher = higherFrame ? (await candles(today.id, higherFrame).catch(() => null))?.candles : null;
  const extra = [];
  const read = { bullish: 1, bearish: -1 }[analysis.bias] ?? 0;
  extra.push({ way: read, points: 1, buy: 'Your screenshot reads as bullish.', sell: 'Your screenshot reads as bearish.' });
  if (view?.lean) {
    const why = view.lines.find((l) => l.way === (view.lean === 'buy' ? 1 : -1))?.text ?? '';
    extra.push({ way: view.lean === 'buy' ? 1 : -1, points: 1, buy: `The fundamentals lean towards buyers. ${why}`, sell: `The fundamentals lean towards sellers. ${why}` });
  }
  const action = readAction({ candles: all, higher, higherFrame, digits: today.digits, extra });
  if (!action) return null;
  // The rules and the reading of the screenshot must not contradict each other.
  const against = action.better && read && read !== (action.better === 'buy' ? 1 : -1);
  const off = all.length - SHOWN;
  const move = (i) => Math.max(0, i - off);
  return {
    better: against ? null : action.better, lean: action.lean, against: Boolean(against), points: action.points, buy: action.buy, sell: action.sell,
    marks: {
      turns: action.turns.filter((t) => t.i >= off).map((t) => ({ ...t, i: t.i - off })),
      broke: action.broke && action.broke.at >= off ? { ...action.broke, at: action.broke.at - off, from: move(action.broke.from) } : null,
      zones: [action.zones.demand, action.zones.supply].map((z, k) => ({ i: z.kind === 'Untested area' ? SHOWN - 16 : move(z.i), near: z.near, end: z.end, kind: z.kind, buy: !k })),
    },
  };
}

// When no method finds a place near the price for one side, the nearest level still gives a picture. It is
// always grade C, because only the level speaks for it.
function levelTrade(side, { action, today, spread }) {
  const a = action[side];
  const sign = side === 'buy' ? 1 : -1;
  const { near, end, kind } = a.zone;
  const tidy = (n) => (today.digits === undefined ? Number(n.toPrecision(7)) : Number(n.toFixed(today.digits)));
  const waiting = (today.last - near) * sign > 0;
  const entry = waiting ? near : today.last;
  const risk = Math.abs(entry - a.stop);
  return {
    id: `${today.frame}-level-only-${side}`, side, direction: a.direction, frame: today.frame, bigger: larger[today.frame] ?? '1D', model: 'near', name: kind === 'Untested area' ? 'Nearest area, not tested yet' : `Nearest ${kind.toLowerCase()}`,
    ready: false, reached: !waiting, costly: spread > risk * 0.1, trend: 0, away: 0, agree: 0, touches: 0, grade: 'C',
    entry: tidy(entry), stop: tidy(a.stop), targets: [1, 2].map((r) => ({ r, price: tidy(entry + sign * risk * r) })), maxSpread: tidy(risk * 0.1), near: tidy(near), cancel: tidy(end),
    zone: { near, end, i: SHOWN - 16 }, past: null,
  };
}

// The best buy and the best sell always come first, then the next nearest ones that do not fight the trend.
function pickTrades(all) {
  const first = ['buy', 'sell'].map((s) => all.find((t) => t.side === s)).filter(Boolean);
  const rest = all.filter((t) => !first.includes(t) && t.trend >= 0 && !t.costly);
  // Strict mode must never miss one that passes because six others came before it.
  return [...first, ...rest.filter((t, i) => i < 6 || strictState(t) !== 'no')];
}

const currenciesIn = (name) => {
  const pair = /^([A-Z]{3})\/([A-Z]{3})$/.exec(name);
  return pair ? [pair[1], pair[2]] : ['USD'];
};

// only: one method's trades and nothing else, such as 'level' for the Malaysian SNR page.
export async function place(analysis, { market, images, news, today: facts = {}, only = null }) {
  if (!analysis.is_chart) return analysis;
  let live = null;
  let today = null; // the market now, even if the screenshot is old
  let why = null;
  let action = null;
  let times = null;
  let trades = [];
  let charts = {};
  let mine = null;
  let view = null;
  let tools = null;
  let snr = null;
  let topdown = null;
  try {
    const { groups, problem } = await markets();
    const found = market ? { id: market.symbol, frames: groups.find((g) => g.symbols.some((s) => s.id === market.symbol))?.frames ?? [] } : findMarket(groups, analysis.instrument);
    if (!found) why = problem ? 'Live prices did not load, so the picture has no candles.' : 'This market is not one the site has live prices for.';
    else {
      const first = analysis.setups[0]?.image ?? 0;
      const frame = market?.frame ?? frameFor(images[first]?.timeframe || analysis.readings[first]?.timeframe, found.frames);
      const data = await candles(found.id, frame);
      const last = data.candles.at(-1).close;
      const range = atr(data.candles).at(-1);
      // An old screenshot, or a misread axis, must not be drawn over today's prices.
      const read = Number(String(analysis.last_price).replace(/[^\d.]/g, ''));
      const packed = pack(found.id, frame, data);
      const looked = await scan(found.id, found.frames, data.digits);
      times = looked.times;
      tools = toolTable(looked.byFrame);
      view = fundamentalView(data.symbol, facts);
      // The pictures use the clearest timeframe. If none is clear, they stay on the one that was sent.
      const use = times.best && times.best !== frame ? await candles(found.id, times.best).catch(() => null) : null;
      today = use ? pack(found.id, times.best, use) : packed;
      action = await bothSides(today, (use ?? data).candles, found.frames, analysis, view);
      const searched = findTrades(looked.byFrame, data.digits, spreads[data.symbol], grader(looked.byFrame, Boolean(data.synthetic))).filter((t) => !only || t.model === only);
      if (only === 'level') snr = snrMap(looked.byFrame);
      trades = searched.map((t) => ({ ...shift(t, looked.byFrame[t.frame].length), past: data.synthetic ? null : pastOf(history, t, data.symbol) }));
      for (const f of new Set(trades.map((t) => t.frame))) charts[f] = chartFor(found.id, f, looked.byFrame[f], data);
      if (action) {
        for (const side of only ? [] : ['buy', 'sell']) {
          if (trades.some((t) => t.side === side)) continue;
          const t = levelTrade(side, { action, today, spread: spreads[data.symbol] ?? 0 });
          if (Math.abs(t.entry - t.stop) > 0) trades.push({ ...t, past: data.synthetic ? null : pastOf(history, { ...t, model: undefined }, data.symbol) });
        }
        if (!charts[today.frame]) charts[today.frame] = chartFor(found.id, today.frame, (use ?? data).candles, data);
      }
      const about = { synthetic: Boolean(data.synthetic), closed: Boolean(data.closed), better: action?.better, against: action?.against, news: news ? newsFor(news, currenciesIn(data.symbol), 4) : null };
      trades = trades.map((t) => ({ ...t, strict: strictChecks(t, about) }));
      // Strict trades on the 1h and 4h charts are entered on a 15 minute confirmation.
      const low = looked.byFrame['15m'];
      trades = trades.map((t) => {
        if (strictState(t) === 'no' || !spanOf[t.frame] || !low) return t;
        const since = looked.byFrame[t.frame].at(-2).time;
        const e = entry15(t, low, { spread: spreads[data.symbol] ?? 0, since, after: since + spanOf[t.frame] });
        return e ? { ...t, entry15: entryRules(e, { low, day: looked.byFrame['1D'], synthetic: Boolean(data.synthetic) }) } : t;
      });
      // The second engine: top-down, from the daily and 4 hour trend and zones to a 15 minute entry.
      if (!only) topdown = topdownRead(looked.byFrame, { spread: spreads[data.symbol] ?? 0, synthetic: Boolean(data.synthetic) });
      if (low && (trades.some((t) => t.entry15) || topdown?.zone) && !charts['15m']) charts['15m'] = chartFor(found.id, '15m', low, data);
      const own = analysis.position;
      // A misread number must not be judged as if it were a real trade.
      if (own?.shown && own.entry > 0 && Math.abs(own.entry - last) < range * 40 && [own.stop, own.target].every((x) => !x || Math.abs(x - last) < range * 80)) {
        mine = checkPosition(own, { last, range, frame, trend: searched.length ? searched[0].trend * (searched[0].side === 'buy' ? 1 : -1) : 0, trades: searched });
      }
      if (!market && read && Math.abs(read - last) > Math.max(12 * range, last * 0.004)) why = `The screenshot shows ${analysis.last_price}, but the price now is ${last}. It may be an old screenshot.`;
      else live = packed;
    }
  } catch (err) {
    console.warn('[trading] no live prices for the picture:', String(err));
    why = 'Live prices did not load, so the picture has no candles.';
  }

  const setups = analysis.setups.flatMap((s) => {
    if (!live || !s.plan) return [s];
    // Prices many candles' worth of movement away are a misreading, not a plan.
    if (tooFar(s.plan, live.last, live.range)) return [];
    const pro = [...s.pro];
    if (!live.synthetic && news) {
      pro.push({ ok: !newsFor(news, currenciesIn(live.symbol), 4).length, text: 'No major news in the next 4 hours' });
    }
    const order = orderFor(s.direction, s.plan.entry, live.last, live.range);
    // A buy stop sits above the price, so its stop loss may be above the price too.
    return [{ ...s, pro, order, state: order === 'stop' ? 'waiting' : stateOf(s.direction, s.plan, live.last) }];
  });
  // Each strategy's own best trade, so the page can show what every one of them sees and why it was or was not taken.
  const strategies = only ? null : [...new Set(trades.map((t) => t.model).filter(Boolean))].map((m) => trades.find((t) => t.model === m));
  if (action) return { ...analysis, setups, live, why, watch: null, action, today, times, charts, mine, view, tools, snr, strategies, topdown, trades: only ? trades.slice(0, 10) : pickTrades(trades) };
  if (setups.some((s) => s.plan)) return { ...analysis, setups, live, why, watch: null };

  // Nothing to place now, so show what would start a trade instead.
  let watch = null;
  if (today) {
    const plan = watchPlan(today);
    watch = plan && { ...plan, live: today };
  } else {
    // No live prices: use the ones read from the screenshot.
    const last = Number(String(analysis.last_price).replace(/[^\d.]/g, ''));
    const levels = analysis.levels.map((l) => l.price);
    const above = Math.min(...levels.filter((x) => x > last));
    const below = Math.max(...levels.filter((x) => x < last && x > 0));
    if (last && Number.isFinite(above) && Number.isFinite(below)) {
      const plan = watchPlan({ last, levels, range: (above - below) / 4 });
      watch = plan && { ...plan, live: null, last };
    }
  }
  return { ...analysis, setups, live, why, watch };
}
