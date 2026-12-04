// The rules of the trade journal, and the copy a visitor can save to their phone and load again.
import { buildPlan } from './plan.js';
import { UserError } from './errors.js';

export const currencies = ['$', '₦', '€', '£'];
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const positive = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

export function amountOf(outcome, amount) {
  const n = positive(amount);
  if (!n) throw new UserError(outcome === 'won' ? 'Type how much you won.' : 'Type how much you lost.');
  return outcome === 'won' ? n : -n;
}

/** outcome is 'open', 'won' or 'lost'. Entry, stop and target are optional. */
export function newTrade({ market, side, outcome, amount, currency, note, entry, stop, target, units, symbol, method, frame, grade }) {
  market = text(market, 60);
  if (!market) throw new UserError('Type what you traded, such as Gold.');
  if (side !== 'long' && side !== 'short') throw new UserError('Choose Buy or Sell.');
  [entry, stop, target] = [entry, stop, target].map(positive);
  if (entry && stop && target && !buildPlan(side, entry, stop, [target])) {
    throw new UserError(side === 'long'
      ? 'When you buy, the stop loss goes below your entry and the take profit above it.'
      : 'When you sell, the stop loss goes above your entry and the take profit below it.');
  }
  const now = new Date().toISOString();
  const done = outcome === 'won' || outcome === 'lost';
  return {
    id: crypto.randomUUID(), date: now, market, side, entry, stop, target, units: positive(units), note: text(note, 500),
    symbol: /^[\w:./-]{1,30}$/.test(symbol ?? '') ? symbol : null, method: text(method, 60), frame: text(frame, 5), grade: /^[ABC]$/.test(grade ?? '') ? grade : '',
    currency: currencies.includes(currency) ? currency : '$', money: done ? amountOf(outcome, amount) : null, closed: done ? now : null,
  };
}

export function closeTrade(trade, outcome, amount) {
  if (trade.closed) throw new UserError('That trade is already finished.');
  return { ...trade, money: amountOf(outcome, amount), closed: new Date().toISOString() };
}

/** Closed trades in order, with wins and a total for each currency. */
export function summary(trades) {
  const closed = trades.filter((t) => t.closed && Number.isFinite(t.money)).sort((a, b) => a.closed.localeCompare(b.closed));
  const totals = new Map();
  for (const t of closed) totals.set(t.currency, (totals.get(t.currency) ?? 0) + t.money);
  return { closed, won: closed.filter((t) => t.money > 0).length, totals: [...totals] };
}

/**
 * What the journal says about the trader. Only one currency is used, the one with the most finished trades,
 * so that naira and dollars are never added together.
 */
export function insights(trades) {
  const { closed, totals } = summary(trades);
  if (!closed.length) return null;
  const count = (c) => closed.filter((t) => t.currency === c).length;
  const currency = totals.map(([c]) => c).sort((a, b) => count(b) - count(a))[0];
  const list = closed.filter((t) => t.currency === currency);
  const wins = list.filter((t) => t.money > 0);
  const losses = list.filter((t) => t.money < 0);
  const mean = (x) => (x.length ? x.reduce((s, t) => s + t.money, 0) / x.length : 0);
  const [win, loss] = [mean(wins), -mean(losses)];
  let streak = 0;
  for (let i = list.length - 1; i >= 0 && Math.sign(list[i].money) === Math.sign(list.at(-1).money); i--) streak += 1;
  const by = (key) => {
    const groups = new Map();
    for (const t of list) {
      const k = t[key] || (key === 'method' ? 'My own idea' : 'Other');
      const g = groups.get(k) ?? { name: k, n: 0, won: 0, total: 0 };
      g.n += 1;
      g.won += t.money > 0 ? 1 : 0;
      g.total += t.money;
      groups.set(k, g);
    }
    return [...groups.values()].sort((a, b) => b.total - a.total);
  };
  const days = new Map();
  for (const t of list) {
    const d = new Date(t.closed);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    days.set(k, (days.get(k) ?? 0) + t.money);
  }
  return {
    currency, n: list.length, rate: (100 * wins.length) / list.length, win, loss, total: list.reduce((s, t) => s + t.money, 0),
    // With this average win and loss, how often must a trade win to break even?
    need: win && loss ? (100 * loss) / (win + loss) : null, streak: streak * Math.sign(list.at(-1).money), markets: by('market'), methods: by('method'), days,
  };
}

/**
 * Follows an open trade on real candles from the moment it was written down. If one candle touches both the
 * stop loss and the take profit, the stop loss counts, because nobody can know which came first.
 */
export function follow(trade, candles, span) {
  const { entry, stop, target } = trade;
  if (!(entry > 0 && stop > 0 && target > 0) || !candles.length) return null;
  const way = trade.side === 'long' ? 1 : -1;
  const from = Date.parse(trade.date);
  const last = candles.at(-1).close;
  if (candles[0].time > from + span) return null; // the candles do not go back far enough
  let filled = null;
  for (const c of candles) {
    if (c.time + span <= from) continue;
    const partial = c.time < from; // part of this candle was before the trade, so its high and low cannot be used
    if (filled === null) {
      if (partial ? Math.abs(c.close - entry) < Math.abs(entry - stop) * 0.1 : c.low <= entry && c.high >= entry) filled = c.time;
      if (filled === null || partial) continue;
      // Inside the candle that reached the entry only the stop can be trusted to have come after it.
      if (way > 0 ? c.low <= stop : c.high >= stop) return { state: 'lost', at: c.time, last, r: -1 };
      continue;
    }
    if (way > 0 ? c.low <= stop : c.high >= stop) return { state: 'lost', at: c.time, last, r: -1 };
    if (way > 0 ? c.high >= target : c.low <= target) return { state: 'won', at: c.time, last, r: Math.abs(target - entry) / Math.abs(entry - stop) };
  }
  return filled === null ? { state: 'waiting', last, away: (last - entry) * way } : { state: 'running', last, r: ((last - entry) * way) / Math.abs(entry - stop) };
}

/* ---------- The saved copy: a CSV file, which opens in Excel and Google Sheets ---------- */

const columns = ['Date', 'Market', 'Buy or Sell', 'Won or lost', 'Currency', 'Note', 'Entry', 'Stop loss', 'Take profit', 'Size', 'Finished', 'ID', 'Method', 'Timeframe', 'Grade', 'Symbol'];

// A spreadsheet runs text that starts like a formula, so that text gets a quote mark in front.
const guard = (v) => (/^[=+\-@\t\r']/.test(v) ? `'${v}` : v);
const unguard = (v) => (/^'[=+\-@\t\r']/.test(v) ? v.slice(1) : v);
const cell = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

export function toCsv(trades) {
  const rows = trades.map((t) => [
    t.date, guard(t.market), t.side === 'long' ? 'Buy' : 'Sell', t.closed && t.money !== null ? t.money : '', t.currency, guard(t.note),
    t.entry ?? '', t.stop ?? '', t.target ?? '', t.units ?? '', t.closed ?? '', t.id, guard(t.method ?? ''), t.frame ?? '', t.grade ?? '', t.symbol ?? '',
  ]);
  return `﻿${[columns, ...rows].map((r) => r.map((v) => cell(String(v))).join(',')).join('\r\n')}\r\n`;
}

export function parseCsv(csv) {
  const rows = [[]];
  let value = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (csv[i + 1] === '"') { value += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      rows.at(-1).push(value);
      value = '';
      if (c === '\n') rows.push([]);
    } else if (c !== '\r') value += c;
  }
  rows.at(-1).push(value);
  return rows.filter((r) => r.some((v) => v.trim()));
}

export function fromCsv(csv) {
  const [head, ...rows] = parseCsv(String(csv).replace(/^﻿/, ''));
  const at = Object.fromEntries(columns.map((name) => [name, (head ?? []).findIndex((h) => h.trim() === name)]));
  if (at.Market < 0 || at['Buy or Sell'] < 0) throw new UserError('That is not a journal file from this site.');
  const when = (v) => (Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);
  return rows.slice(0, 5000).flatMap((r) => {
    const get = (name) => (r[at[name]] ?? '').trim();
    const market = text(unguard(get('Market')), 60);
    if (!market) return [];
    const date = when(get('Date')) ?? new Date().toISOString();
    const money = get('Won or lost') && Number.isFinite(Number(get('Won or lost'))) ? Number(get('Won or lost')) : null;
    return [{
      id: /^[\w-]{8,64}$/.test(get('ID')) ? get('ID') : crypto.randomUUID(), date, market, side: /^sell$/i.test(get('Buy or Sell')) ? 'short' : 'long',
      entry: positive(get('Entry')), stop: positive(get('Stop loss')), target: positive(get('Take profit')), units: positive(get('Size')),
      note: text(unguard(get('Note')), 500), symbol: /^[\w:./-]{1,30}$/.test(get('Symbol')) ? get('Symbol') : null, method: text(unguard(get('Method')), 60), frame: text(get('Timeframe'), 5), grade: /^[ABC]$/.test(get('Grade')) ? get('Grade') : '',
      currency: currencies.includes(get('Currency')) ? get('Currency') : '$',
      money, closed: money === null ? null : when(get('Finished')) ?? date,
    }];
  });
}

/** Adds trades from a saved copy. Nothing already here is lost or doubled. */
export function merge(here, loaded) {
  const byId = new Map(here.map((t) => [t.id, t]));
  for (const t of loaded) if (!byId.has(t.id) || (t.closed && !byId.get(t.id).closed)) byId.set(t.id, t);
  return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date));
}
