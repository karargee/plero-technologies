// The Malaysian support and resistance view of a market, on its own:
//   the storyline: which way the week and the day are going, read from finished candles
//   the levels: closes where the line chart turned (A shapes are resistance, V shapes are support), and old
//   levels that price closed through and that now work the other way. A level is fresh until a wick touches it.
import { bodyLevels, flip, prepare } from './models.js';
import { background } from './factors.js';
import { atr } from './indicators.js';

const frames = ['1D', '4h', '1h', '15m'];

/** The fresh levels nearest the price on one chart: up to `n` supports under it and resistances over it. */
export function levelsOf(candles, n = 4) {
  const c = candles.slice(0, -1); // the last candle is still forming
  if (c.length < 60) return null;
  const range = atr(c);
  const last = c.length - 1;
  const now = c[last].close;
  const support = bodyLevels(c, range, last).map((l) => ({ price: l.price, kind: l.kind, i: l.i }));
  const resistance = bodyLevels(flip(c), atr(flip(c)), last).map((l) => ({ price: -l.price, kind: l.kind, i: l.i }));
  const tidy = (list, way) => list.sort((a, b) => way * (a.price - b.price)).slice(0, n).map((l) => ({ ...l, away: Math.abs(now - l.price) / range[last] }));
  return { last: now, range: range[last], support: tidy(support, -1), resistance: tidy(resistance, 1) };
}

/** The storyline and the levels on every timeframe. byFrame: candles for 1D, 4h, 1h and 15m, newest last. */
export function snrMap(byFrame) {
  const day = byFrame['1D']?.slice(0, -1);
  const back = day && background(day);
  const word = { 1: 'up', [-1]: 'down', 0: 'sideways' };
  const levels = {};
  for (const f of frames) if (byFrame[f]) levels[f] = levelsOf(byFrame[f]);
  return {
    story: back ? { week: word[back.week], day: word[back.day] } : null,
    levels,
  };
}

/** What the storyline says for one side: with it, against it, or no clear story. */
export function withStory(story, side) {
  if (!story) return 'unknown';
  const way = side === 'buy' ? 'up' : 'down';
  const agree = [story.week, story.day].filter((x) => x === way).length;
  const against = [story.week, story.day].filter((x) => x !== way && x !== 'sideways').length;
  return agree === 2 ? 'with' : against ? 'against' : 'mixed';
}

// Kept for the tests: the chart prepared once, as the levels use it.
export const prepared = (c) => prepare(c);
