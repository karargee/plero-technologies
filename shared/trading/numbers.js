// The arithmetic behind the fundamentals page. Pure functions, used on both sides and tested.

// moves: how far each currency moved against the dollar, in % (USD itself is 0). Taking away the
// average shows each one against all the others, so the list always adds up to zero.
export function strengthOf(moves) {
  const all = Object.entries(moves);
  const mean = all.reduce((s, [, v]) => s + v, 0) / all.length;
  return all.map(([currency, v]) => ({ currency, value: v - mean })).sort((a, b) => b.value - a.value);
}

// ticks: { times (seconds), prices }, oldest first. way: 1 for Boom (spikes up), -1 for Crash.
// A spike is a move in the spike direction at least ten times the size of a normal tick.
export function spikeStats({ times, prices }, way) {
  const moves = prices.slice(1).map((p, i) => ((p - prices[i]) / prices[i]) * way);
  const normal = moves.filter((m) => m < 0).map(Math.abs).sort((a, b) => a - b);
  const usual = normal[Math.floor(normal.length / 2)] ?? 0;
  const at = moves.flatMap((m, i) => (usual && m > 10 * usual ? [{ tick: i + 1, time: times[i + 1] * 1000, size: 100 * m }] : []));
  const gaps = at.slice(1).map((s, i) => s.tick - at[i].tick);
  return {
    ticks: moves.length,
    secondsPerTick: moves.length ? (times.at(-1) - times[0]) / moves.length : 1,
    spikes: at,
    since: at.length ? moves.length - at.at(-1).tick : moves.length,
    longest: gaps.length ? Math.max(...gaps) : null,
    shortest: gaps.length ? Math.min(...gaps) : null,
    last: prices.at(-1),
  };
}

// The chance of at least one spike in the next n ticks. Every tick has the same chance, whatever
// happened before, so a long wait does not make a spike more likely.
export const spikeChance = (average, n) => 1 - (1 - 1 / average) ** Math.max(0, n);

// How far a Volatility index usually moves. Its name is its yearly volatility, and it trades every
// minute of the year. About 68 times in 100 the price ends within one of these.
export const usualMove = (price, yearly, minutes) => price * (yearly / 100) * Math.sqrt(minutes / 525_600);

const zones = [
  { name: 'Sydney', zone: 'Australia/Sydney', from: 7, to: 16 },
  { name: 'Tokyo', zone: 'Asia/Tokyo', from: 9, to: 18 },
  { name: 'London', zone: 'Europe/London', from: 8, to: 17 },
  { name: 'New York', zone: 'America/New_York', from: 8, to: 17 },
];
const formats = new Map();
function local(time, zone) {
  if (!formats.has(zone)) formats.set(zone, new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }));
  const p = Object.fromEntries(formats.get(zone).formatToParts(time).map((x) => [x.type, x.value]));
  return { weekend: p.weekday === 'Sat' || p.weekday === 'Sun', hour: Number(p.hour) };
}
const isOpen = (s, time) => {
  const { weekend, hour } = local(time, s.zone);
  return !weekend && hour >= s.from && hour < s.to;
};

/** Which trading sessions are open, and when each next changes. Allows for summer time. */
export function sessions(now) {
  return zones.map((s) => {
    const open = isOpen(s, now);
    // Sessions start and end on the hour, so checking each coming hour is exact.
    let next = Math.floor(now / 3_600_000) * 3_600_000;
    do next += 3_600_000; while (isOpen(s, next) === open);
    return { name: s.name, open, next };
  });
}
