import { buildPlan } from './plan.js';
import { UserError } from './errors.js';

const text = (v, max) => String(v ?? '').trim().slice(0, max);

export function newTrade(body) {
  const { side } = body ?? {};
  if (side !== 'long' && side !== 'short') throw new UserError('Choose long or short.');
  const market = text(body.market, 60);
  if (!market) throw new UserError('Enter the market.');
  const [entry, stop, target, units] = ['entry', 'stop', 'target', 'units'].map((k) => Number(body[k]));
  const plan = buildPlan(side, entry, stop, [target]);
  if (!plan) {
    throw new UserError(side === 'long'
      ? 'For a long, the stop goes below the entry and the target above it.'
      : 'For a short, the stop goes above the entry and the target below it.');
  }
  return {
    id: crypto.randomUUID(), date: new Date().toISOString(), market, side, entry, stop, target,
    units: Number.isFinite(units) && units > 0 ? units : null,
    planned: plan.targets[0].r, note: text(body.note, 500), exit: null, r: null, closed: null,
  };
}

export function closeTrade(trade, exit) {
  exit = Number(exit);
  if (!Number.isFinite(exit) || exit <= 0) throw new UserError('Enter the exit price.');
  if (trade.closed) throw new UserError('That trade is already closed.');
  const sign = trade.side === 'long' ? 1 : -1;
  return { ...trade, exit, r: ((exit - trade.entry) * sign) / Math.abs(trade.entry - trade.stop), closed: new Date().toISOString() };
}
