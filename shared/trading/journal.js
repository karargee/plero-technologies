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
export function newTrade({ market, side, outcome, amount, currency, note, entry, stop, target, units }) {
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

/* ---------- The saved copy: a CSV file, which opens in Excel and Google Sheets ---------- */

const columns = ['Date', 'Market', 'Buy or Sell', 'Won or lost', 'Currency', 'Note', 'Entry', 'Stop loss', 'Take profit', 'Size', 'Finished', 'ID'];

// A spreadsheet runs text that starts like a formula, so that text gets a quote mark in front.
const guard = (v) => (/^[=+\-@\t\r']/.test(v) ? `'${v}` : v);
const unguard = (v) => (/^'[=+\-@\t\r']/.test(v) ? v.slice(1) : v);
const cell = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

export function toCsv(trades) {
  const rows = trades.map((t) => [
    t.date, guard(t.market), t.side === 'long' ? 'Buy' : 'Sell', t.closed && t.money !== null ? t.money : '', t.currency, guard(t.note),
    t.entry ?? '', t.stop ?? '', t.target ?? '', t.units ?? '', t.closed ?? '', t.id,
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
      note: text(unguard(get('Note')), 500), currency: currencies.includes(get('Currency')) ? get('Currency') : '$',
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
