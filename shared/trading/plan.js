// Arithmetic and sanity checks on the model's answer. The model reads prices off the
// chart; risk, reward and the kind of order are worked out here, never taken from the model.
import { strategyIds, strategyById } from './strategies.js';

export function buildPlan(direction, entry, stop, targets) {
  if (![entry, stop].every((n) => Number.isFinite(n) && n > 0)) return null;
  const sign = direction === 'long' ? 1 : -1;
  const risk = (entry - stop) * sign;
  if (!(risk > 0)) return null; // stop on the wrong side of entry
  const good = [...new Set(targets)]
    .filter((t) => Number.isFinite(t) && t > 0 && (t - entry) * sign > 0)
    .sort((a, b) => (a - b) * sign)
    .map((price) => ({ price, r: ((price - entry) * sign) / risk }));
  if (!good.length) return null;
  return { entry, stop, risk, targets: good };
}

// Professionals pass on trades that pay too little for the risk, so those are never shown.
export const MIN_REWARD = 1.5;

// A plain list of what a careful trader checks, worked out here and not by the AI.
export function proChecks(setup, analysis, checks, readings) {
  const best = setup.plan ? setup.plan.targets.at(-1).r : 0;
  const way = setup.direction === 'long' ? 'up' : 'down';
  const known = readings.filter((r) => r.trend === 'up' || r.trend === 'down');
  return [
    { ok: analysis.bias === (setup.direction === 'long' ? 'bullish' : 'bearish'), text: 'Goes with the overall direction of the chart' },
    { ok: checks.find((c) => c.strategy_id === setup.strategy_id)?.fit === 'strong', text: 'All the conditions of the method are met' },
    { ok: best >= 2, text: 'Can win at least twice what it risks' },
    { ok: known.length > 1 && known.every((r) => r.trend === way), text: 'Two or more timeframes agree' },
    { ok: analysis.confidence === 'high', text: 'The chart gives a clear reading' },
  ];
}

// The kind of order follows from where the price is now, so it is worked out and not left to the AI.
export function orderFor(direction, entry, last, range) {
  if (Math.abs(entry - last) <= range * 0.15) return 'market';
  return (entry < last) === (direction === 'long') ? 'limit' : 'stop';
}

/** Where the price is now compared with the plan. */
export function stateOf(direction, plan, last) {
  const sign = direction === 'long' ? 1 : -1;
  if ((last - plan.stop) * sign <= 0) return 'stopped';
  if ((last - plan.targets[0].price) * sign >= 0) return 'reached';
  return 'waiting';
}

export const tooFar = (plan, last, range) => Math.abs(plan.entry - last) > 15 * range || plan.risk > 15 * range;

// count: how many screenshots were sent.
export function finishAnalysis(raw, count) {
  const seen = new Map();
  for (const c of raw.checks) {
    if (strategyById.has(c.strategy_id) && !seen.has(c.strategy_id)) seen.set(c.strategy_id, c);
  }
  const checks = strategyIds.map(
    (id) => seen.get(id) ?? { strategy_id: id, fit: 'not_checked', reason: 'The analysis did not return a result for this one.' },
  );
  const readings = Array.from({ length: count }, (_, i) => {
    const r = raw.readings.find((x) => x.image === i + 1);
    if (!r) return { timeframe: 'Not shown', trend: 'unclear', says: 'The analysis did not return a reading for this screenshot.' };
    const { image, ...rest } = r;
    return rest;
  });
  const setups = raw.setups
    .filter((s) => strategyById.has(s.strategy_id))
    .slice(0, 3)
    .map(({ entry, stop, targets, image, ...rest }) => ({
      ...rest,
      image: image >= 1 && image <= count ? image - 1 : 0,
      plan: buildPlan(rest.direction, entry, stop, targets),
    }))
    .filter((s) => !s.plan || s.plan.targets.at(-1).r >= MIN_REWARD)
    .map((s) => ({ ...s, pro: proChecks(s, raw, checks, readings) }))
    .sort((a, b) => b.pro.filter((c) => c.ok).length - a.pro.filter((c) => c.ok).length);
  return { ...raw, checks, readings, setups: raw.is_chart ? setups : [] };
}

/**
 * When there is no good trade yet: the two prices that would start one. A buy opens only above the
 * nearest resistance and a sell only below the nearest support, each aiming for twice what it risks.
 * levels: prices where the market has turned. range: the size of a normal candle (ATR).
 */
export function watchPlan({ last, range, levels, digits }) {
  if (!(last > 0 && range > 0)) return null;
  const tidy = (n) => (digits === undefined ? Number(n.toPrecision(7)) : Number(n.toFixed(digits)));
  const sorted = [...levels].filter((p) => p > 0).sort((a, b) => a - b);
  // A level closer than this is part of where price is already.
  const top = sorted.find((p) => p > last + range * 0.3 && p < last + range * 8) ?? last + range * 1.5;
  const floor = sorted.findLast((p) => p < last - range * 0.3 && p > last - range * 8) ?? last - range * 1.5;
  const side = (edge, sign) => {
    const entry = edge + sign * range * 0.2;
    return { entry: tidy(entry), stop: tidy(entry - sign * range * 1.5), target: tidy(entry + sign * range * 3) };
  };
  const plan = { buy: side(top, 1), sell: side(floor, -1) };
  return plan.sell.target > 0 ? plan : null;
}
