// The arithmetic of risk. Pure functions, tested, used by the Risk page.

/** What must be gained to win back a loss, both in %. Losing 50% needs 100% to get back. */
export const recovery = (lost) => (lost >= 100 ? Infinity : (100 * lost) / (100 - lost));

/** How often a trade must win to break even when a win pays `reward` times the risk, in %. */
export const breakEvenRate = (reward) => 100 / (1 + reward);

/** The average result of one trade, in units of the risk. */
export const expectancy = (rate, reward) => (rate / 100) * reward - (1 - rate / 100);

/** What is left of 100 after `n` losses in a row, risking `risk` % of what is left each time. */
export const afterLosses = (risk, n) => 100 * (1 - risk / 100) ** n;

/** The chance of at least one run of `n` losses in a row somewhere in `trades` trades, in %. */
export function streakChance(rate, n, trades) {
  const lose = 1 - rate / 100;
  // run[k]: the chance of having no run of n yet, and ending on exactly k losses in a row.
  let run = Array(n).fill(0);
  run[0] = 1;
  let hit = 0;
  for (let t = 0; t < trades; t++) {
    const next = Array(n).fill(0);
    for (let k = 0; k < n; k++) {
      next[0] += run[k] * (1 - lose);
      if (k + 1 < n) next[k + 1] += run[k] * lose;
      else hit += run[k] * lose;
    }
    run = next;
  }
  return 100 * hit;
}

/** The longest run of losses that is more likely than not in `trades` trades. */
export function likelyStreak(rate, trades) {
  let n = 1;
  while (n < trades && streakChance(rate, n + 1, trades) >= 50) n += 1;
  return n;
}

/**
 * Plays `trades` trades `runs` times, each risking `risk` % of the account as it is then, winning `reward`
 * times that with chance `rate` %. Returns the ends sorted and how many runs fell to half or less on the way.
 */
export function simulate({ rate, reward, risk, trades }, runs = 2000, random = Math.random) {
  const ends = [];
  let halved = 0;
  for (let r = 0; r < runs; r++) {
    let money = 100;
    let low = 100;
    for (let t = 0; t < trades && money > 1; t++) {
      const stake = (money * risk) / 100;
      money += random() * 100 < rate ? stake * reward : -stake;
      low = Math.min(low, money);
    }
    if (low <= 50) halved += 1;
    ends.push(money);
  }
  ends.sort((a, b) => a - b);
  const at = (q) => ends[Math.min(runs - 1, Math.floor(runs * q))];
  return { middle: at(0.5), bad: at(0.05), good: at(0.95), halved: (100 * halved) / runs, ahead: (100 * ends.filter((m) => m > 100).length) / runs };
}

// Contract sizes where a standard lot is not 100,000 units. Brokers can differ, so the page says to check.
const contracts = { 'Gold/USD': 100, 'Silver/USD': 5000, 'BTC/USD': 1, 'ETH/USD': 1 };
const fiat = /^(USD|EUR|GBP|JPY|CHF|AUD|CAD|NZD)\/(USD|EUR|GBP|JPY|CHF|AUD|CAD|NZD)$/;

/**
 * The size that loses `cash` if price moves `distance` against it. Prices are in the quote currency, so for
 * EUR/USD the cash is in dollars. For a pair that is not priced in dollars, `quoteToCash` converts.
 */
export function lotsFor(market, cash, distance, quoteToCash = 1) {
  if (!(cash > 0) || !(distance > 0) || !(quoteToCash > 0)) return null;
  const units = cash / (distance * quoteToCash);
  const size = fiat.test(market) ? 100_000 : contracts[market];
  return { units, lots: size ? units / size : null, size: size ?? null };
}
