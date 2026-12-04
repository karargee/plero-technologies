// Grades a trade by the combinations that held up when they were tested on past prices.
//   A: a fresh zone with the trend at an area that has held before, or a top-down swing on the 4h chart.
//   B: a fresh zone with the trend, or another 4h trade with the trend.
//   C: everything else.
// Single checks such as round numbers or one candle shape made no lasting difference, so they do not count.
import { background, factorsAt } from './factors.js';
import { flip } from './models.js';

/** [trades, % won, average for every 1 risked, how far chance could move it], aiming for 2 to 1, cheap spread paid. */
export const gradeRecords = { area: [205, 42, 0.23, 0.21], swing: [220, 37, 0.07, 0.2] };

/** Returns a function that grades one trade. byFrame must hold the daily candles. */
export function grader(byFrame, synthetic) {
  const day = byFrame['1D']?.slice(0, -1); // today's candle is still forming
  const backs = { 1: day && background(day), [-1]: day && background(flip(day)) };
  // p and near are already turned upside down for a sell.
  return (t, { p, i, flipped }) => {
    const back = backs[flipped ? -1 : 1];
    const a = p.range[i];
    const near = t.near ?? t.level;
    const f = factorsAt(p, i, back, { trend: t.trend, synthetic });
    const zoneAt = back?.areas.find((z) => near <= z.high + a * 0.3 && near >= z.low - a * 1.2);
    const area = t.ready ? f.area : Boolean(zoneAt);
    const agree = [t.trend > 0, back?.day > 0, back?.week > 0].filter(Boolean).length;
    const swing = t.frame === '4h' && agree >= 2 && area && (!t.ready || f.engulf || f.pattern);
    const held = t.model === 'zone' && t.trend > 0 && area;
    return {
      grade: held || swing ? 'A' : t.trend > 0 && (t.model === 'zone' || t.frame === '4h') ? 'B' : 'C',
      ...(held ? { record: gradeRecords.area } : swing ? { record: gradeRecords.swing, engulf: !t.ready } : {}),
      agree, touches: zoneAt?.touches ?? 0, pattern: t.ready && f.pattern,
    };
  };
}
