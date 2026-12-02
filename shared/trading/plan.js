// Arithmetic and sanity checks on the model's answer. The model reads prices off the
// chart; risk, reward and line positions are worked out here, never taken from the model.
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

// Turns axis labels the model located ({ price, y in pixels }) into the prices at the top and
// bottom edge of the image, so lines can be drawn on it. Needs three labels that agree on one
// straight scale. If they do not, nothing is drawn, because a misplaced line is worse than none.
export function readScale(axis, height) {
  const marks = axis.filter((m) => Number.isFinite(m.price) && m.y >= 0 && m.y <= height).sort((a, b) => a.y - b.y);
  if (marks.length < 3) return null;
  const first = marks[0];
  const last = marks.at(-1);
  if (last.y - first.y < height * 0.2 || first.price <= last.price) return null;
  const perPixel = (first.price - last.price) / (last.y - first.y);
  const straight = marks.every((m) => Math.abs(first.y + (first.price - m.price) / perPixel - m.y) <= height * 0.015);
  if (!straight) return null;
  return { top: first.price + first.y * perPixel, bottom: first.price - (height - first.y) * perPixel };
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

// heights: the pixel height of each screenshot, in the order they were sent.
export function finishAnalysis(raw, heights) {
  const seen = new Map();
  for (const c of raw.checks) {
    if (strategyById.has(c.strategy_id) && !seen.has(c.strategy_id)) seen.set(c.strategy_id, c);
  }
  const checks = strategyIds.map(
    (id) => seen.get(id) ?? { strategy_id: id, fit: 'not_checked', reason: 'The analysis did not return a result for this one.' },
  );
  const readings = heights.map((height, i) => {
    const r = raw.readings.find((x) => x.image === i + 1);
    if (!r) return { timeframe: 'Not shown', trend: 'unclear', says: 'The analysis did not return a reading for this screenshot.', scale: null };
    const { image, axis, ...rest } = r;
    return { ...rest, scale: readScale(axis, height) };
  });
  const setups = raw.setups
    .filter((s) => strategyById.has(s.strategy_id))
    .slice(0, 3)
    .map(({ entry, stop, targets, image, ...rest }) => ({
      ...rest,
      image: heights[image - 1] ? image - 1 : 0,
      plan: buildPlan(rest.direction, entry, stop, targets),
    }))
    .filter((s) => !s.plan || s.plan.targets.at(-1).r >= MIN_REWARD)
    .map((s) => ({ ...s, pro: proChecks(s, raw, checks, readings) }))
    .sort((a, b) => b.pro.filter((c) => c.ok).length - a.pro.filter((c) => c.ok).length);
  return { ...raw, checks, readings, setups: raw.is_chart ? setups : [] };
}
