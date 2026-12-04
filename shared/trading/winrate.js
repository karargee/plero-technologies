// Win rates from past years, counted from history.js: every entry the rules saw on gold and 11 currency
// pairs from 2012 to early 2022 and over the 12 months to December 2026, on 1h and 4h charts, aiming for
// 2 to 1, with a normal spread paid, where that spread was under a tenth of the stop loss.

const total = (cells) => cells.reduce((s, [n, won, sum]) => [s[0] + n, s[1] + won, s[2] + sum], [0, 0, 0]);
const result = ([n, won, sum]) => (n ? { n, won: (100 * won) / n, average: sum / 100 / n } : null);

/** What must be won to break even at 2 to 1 once the normal spread is paid, in %. */
export const breakEven = (history) => (100 * (1 + history.cost)) / 3;

/**
 * filter: { market, frame, model, trend }, any of them left out to mean all.
 * trend is 'with' or 'other'. model 'A' is the grade A trades, which are also counted under their own method.
 */
export function winRate(history, { market, frame, model, trend } = {}) {
  const years = {};
  const pick = (o, key, skip) => Object.entries(o ?? {}).filter(([k]) => (key ? k === key : k !== skip)).map(([, v]) => v);
  for (const m of pick(history.markets, market)) {
    for (const f of pick(m, frame)) {
      for (const k of pick(f, model, 'A')) {
        for (const t of pick(k, trend)) for (const [y, v] of Object.entries(t)) (years[y] ??= []).push(v);
      }
    }
  }
  const byYear = Object.entries(years).map(([year, v]) => ({ year: Number(year), ...result(total(v)) })).sort((a, b) => a.year - b.year);
  const all = result(total(Object.values(years).flat()));
  return all && { ...all, byYear, good: byYear.filter((y) => y.average > 0).length };
}

/** The past of one trade. A market with too few like it uses all the markets together. */
export function pastOf(history, t, market) {
  // Charts under 1h have no long history here, so the 1h figures stand in for them.
  const frame = t.frame === '4h' ? '4h' : '1h';
  const like = { frame, ...(t.grade === 'A' ? { model: 'A' } : { model: t.model, trend: t.trend > 0 ? 'with' : 'other' }) };
  const own = history.markets[market] && winRate(history, { ...like, market });
  const use = own?.n >= 100 ? own : winRate(history, like);
  if (!use) return null;
  return { n: use.n, won: use.won, average: use.average, good: use.good, years: use.byYear.length, need: breakEven(history), scope: use === own ? market : 'all 12 markets', frame, same: frame === t.frame };
}
