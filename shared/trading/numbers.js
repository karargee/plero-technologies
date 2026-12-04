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

/**
 * Looks for anything in the last ticks that could help guess the next one. Each test gives what was seen, what
 * pure chance gives, and how far chance alone can move it, so `odd` is true only when it is well outside that.
 */
export function randomTest(prices, digits) {
  const moves = prices.slice(1).map((p, i) => p - prices[i]);
  const signs = moves.map(Math.sign).filter(Boolean);
  const n = signs.length;
  const ups = signs.filter((x) => x > 0).length / n;
  const after = (way, run) => {
    let seen = 0;
    let up = 0;
    for (let i = run; i < n; i++) {
      let same = true;
      for (let k = 1; k <= run; k++) if (signs[i - k] !== way) same = false;
      if (!same) continue;
      seen += 1;
      if (signs[i] > 0) up += 1;
    }
    return { seen, up: seen ? up / seen : 0 };
  };
  const tests = [];
  // Three standard errors: several tests are run at once, so a smaller gap would often appear by luck.
  const share = (name, seen, got, chance) => {
    const room = 3 * Math.sqrt((chance * (1 - chance)) / Math.max(1, seen));
    tests.push({ name, seen, got: 100 * got, chance: 100 * chance, room: 100 * room, odd: seen > 50 && Math.abs(got - chance) > room });
  };
  for (const [way, word] of [[1, 'up'], [-1, 'down']]) {
    for (const run of [3, 5]) {
      const a = after(way, run);
      if (a.seen > 50) share(`Next tick is up, after ${run} ${word} in a row`, a.seen, a.up, ups);
    }
  }
  const mean = moves.reduce((a, b) => a + b, 0) / moves.length;
  let top = 0;
  let all = 0;
  moves.forEach((m, i) => {
    all += (m - mean) ** 2;
    if (i) top += (m - mean) * (moves[i - 1] - mean);
  });
  const link = all ? top / all : 0;
  tests.push({ name: 'Link between one move and the next', got: 100 * link, chance: 0, room: 300 / Math.sqrt(moves.length), odd: Math.abs(link) > 3 / Math.sqrt(moves.length), seen: moves.length });
  const counts = Array(10).fill(0);
  for (const p of prices) counts[Number(p.toFixed(digits).slice(-1))] += 1;
  const worst = counts.reduce((b, c, d) => (Math.abs(c - prices.length / 10) > Math.abs(counts[b] - prices.length / 10) ? d : b), 0);
  share(`Last digit ${worst}, the most uneven one`, prices.length, counts[worst] / prices.length, 0.1);
  return { ticks: prices.length, tests, odd: tests.filter((t) => t.odd).length };
}

/** How the next stake follows from the last result. */
export const stakePlans = {
  same: 'Same stake every time', martingale: 'Martingale: double after a loss', dalembert: "D'Alembert: one unit more after a loss", anti: 'Double after a win',
};

/**
 * Plays a bot many times over. chance and payout are in %, such as 50 and 95: a win pays 95% of the stake.
 * The bot stops when it cannot pay the next stake, or reaches stopLoss or takeProfit (0 means none).
 */
export function testBot({ account, stake, plan, chance, payout, trades, stopLoss = 0, takeProfit = 0 }, runs = 3000, random = Math.random) {
  const ends = [];
  const paths = [];
  let broke = 0;
  let stopped = 0;
  let biggest = 0;
  for (let r = 0; r < runs; r++) {
    let money = account;
    let next = stake;
    const path = r < 40 ? [money] : null;
    let t = 0;
    for (; t < trades; t++) {
      if (next > money + 1e-9) { broke += 1; break; }
      if ((stopLoss && money <= account - stopLoss) || (takeProfit && money >= account + takeProfit)) { stopped += 1; break; }
      biggest = Math.max(biggest, next);
      const won = random() * 100 < chance;
      money += won ? (next * payout) / 100 : -next;
      if (plan === 'martingale') next = won ? stake : next * 2;
      else if (plan === 'dalembert') next = won ? Math.max(stake, next - stake) : next + stake;
      else if (plan === 'anti') next = won ? next * 2 : stake;
      path?.push(money);
    }
    ends.push(money);
    if (path) paths.push(path);
  }
  ends.sort((a, b) => a - b);
  return {
    broke: (100 * broke) / runs, stopped: (100 * stopped) / runs, ahead: (100 * ends.filter((m) => m > account).length) / runs, middle: ends[Math.floor(runs / 2)],
    average: ends.reduce((a, b) => a + b, 0) / runs, worst: ends[Math.floor(runs * 0.05)], best: ends[Math.floor(runs * 0.95)], biggest, paths,
    edge: (chance / 100) * (payout / 100) - (1 - chance / 100), need: 100 / (1 + payout / 100),
  };
}
