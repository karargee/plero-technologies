// Strict mode: a trade is shown only when every one of these checks passes.

/**
 * t: a trade from findTrades. about: what is true of its market now:
 * { synthetic, closed, news (major news due within 4 hours, or null when the news did not load), better ('buy', 'sell' or null), against }
 */
export function strictChecks(t, { synthetic, closed, news, better, against }) {
  const checks = [
    [t.grade === 'A', 'It is grade A', `It is grade ${t.grade}, not A`],
    [t.agree === 3, 'The bigger chart, the day and the week all go the same way', `Only ${t.agree} of 3 bigger trends go its way`],
    [t.frame === '1h' || t.frame === '4h', `It is on the ${t.frame} chart`, `It is on the ${t.frame} chart, where the spread costs more`],
    [!t.costly, 'The normal spread is small beside the stop loss', 'The normal spread is too big beside the stop loss'],
    [!against && (!better || better === t.side), 'Price action does not point the other way', against ? 'The screenshot and the chart rules disagree' : `Price action points to ${better === 'buy' ? 'buying' : 'selling'}`],
  ];
  // A random number generator has no news and no trend that can be trusted.
  if (synthetic) checks.push([false, '', 'This index comes from a random number generator, so no chart rule has a proven edge on it']);
  else checks.push([Array.isArray(news) && !news.length, 'No major news in the next 4 hours', news ? 'Major news is due within 4 hours' : 'The news could not be checked']);
  if (closed) checks.push([false, '', 'This market is closed now']);
  return checks.map(([ok, yes, no]) => ({ ok, text: ok ? yes : no }));
}

export const isStrict = (t) => Boolean(t.strict?.length) && t.strict.every((c) => c.ok);

// Counted the same way as history.js: grade A with all three bigger trends agreeing, aiming for 2 to 1, spread
// paid, on 1h and 4h charts of gold and 11 currency pairs. News and the points were not part of that test,
// because there is no record of them for those years.
export const strictPast = { n: 3597, won: 33.9, average: -0.024, good: 5, years: 12, all: { n: 177_882, won: 32.9, average: -0.073 }, before: { to: 2017, won: 30.2 }, since: { from: 2018, won: 36.8, average: 0.058 } };

/** The markets that test was run on. */
export const strictMarkets = [
  ['deriv:frxXAUUSD', 'Gold/USD'], ['deriv:frxEURUSD', 'EUR/USD'], ['deriv:frxGBPUSD', 'GBP/USD'], ['deriv:frxUSDJPY', 'USD/JPY'], ['deriv:frxAUDUSD', 'AUD/USD'], ['deriv:frxUSDCAD', 'USD/CAD'],
  ['deriv:frxUSDCHF', 'USD/CHF'], ['deriv:frxEURGBP', 'EUR/GBP'], ['deriv:frxEURJPY', 'EUR/JPY'], ['deriv:frxGBPJPY', 'GBP/JPY'], ['deriv:frxAUDJPY', 'AUD/JPY'], ['deriv:frxEURCHF', 'EUR/CHF'],
];
