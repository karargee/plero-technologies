// Strict mode: a trade is shown only when every one of these checks passes.

/**
 * t: a trade from findTrades. about: what is true of its market now:
 * { closed, synthetic, news (major news due within 4 hours, or null when the news did not load), better ('buy', 'sell' or null), against }
 * A check marked `later` only needs time, so the trade is worth coming back for.
 */
export function strictChecks(t, { synthetic, closed, news, better, against, now = Date.now() }) {
  const check = (ok, yes, no, later = false) => ({ ok, text: ok ? yes : no, ...(later && !ok && { later }) });
  // While price comes back to the level, the small moves point the other way, so this only counts at a signal.
  const other = t.ready && (against || (better && better !== t.side));
  return [
    check(t.grade === 'A' || t.grade === 'B', `It is grade ${t.grade}`, 'It is grade C'),
    check(t.agree === 3, 'The bigger chart, the day and the week all go the same way', `The bigger chart, the day and the week do not all go its way (${t.agree ?? 0} of 3)`),
    check(Boolean(t.area), 'The daily chart has turned in this area at least 3 times', 'The daily chart has not turned in this area often enough'),
    check(t.frame === '1h' || t.frame === '4h', `It is on the ${t.frame} chart`, `It is on the ${t.frame} chart, where the spread costs more`),
    check(!t.costly, 'The normal spread is small beside the stop loss', 'The normal spread is too big beside the stop loss'),
    // From a year of Check my trade replayed on 24 markets (2026): trendline trades and trades with untouched equal highs
    // (lows, for a sell) in the way lost, while the rest came out ahead.
    check(t.model !== 'trendline', 'It is not a trendline trade', 'It is a trendline trade, and those lost in our test'),
    check(t.pool == null, `No untouched equal ${t.side === 'sell' ? 'lows' : 'highs'} stand in the way`, `Untouched equal ${t.side === 'sell' ? 'lows' : 'highs'} stand in the way: price turned back there twice, and trades like this lost in our test`),
    check(!other, t.ready ? 'Price action agrees with the signal' : 'Price is still coming to the level, so it is not too late', 'Price action points the other way'),
    ...(synthetic ? [] : [check(Array.isArray(news) && !news.length, 'No major news in the next 4 hours', news ? 'Major news is due within 4 hours' : 'The news could not be checked', true)]),
    ...(closed ? [check(false, '', 'This market is closed now', true)] : []),
    // From 2012 to 2022, 1h entries between 21:00 and 24:00 UTC and on Friday afternoons lost clearly more than the rest.
    ...(synthetic || !t.ready ? [] : [check(!lateHours(now), 'It is not the late evening or a Friday afternoon', 'Late evening or Friday afternoon, when spreads widen and trades did worse', true)]),
  ];
}

/** 21:00 to 24:00 UTC, or Friday from 16:00 UTC. That is 22:00 to 01:00 and Friday from 17:00 in Nigeria. */
export function lateHours(time) {
  const d = new Date(time);
  return d.getUTCHours() >= 21 || (d.getUTCDay() === 5 && d.getUTCHours() >= 16);
}

/** 'pass', 'later' when only time is missing, or 'no'. */
export const strictState = (t) => {
  const failed = (t.strict ?? [{ ok: false }]).filter((c) => !c.ok);
  return !failed.length ? 'pass' : failed.every((c) => c.later) ? 'later' : 'no';
};
export const isStrict = (t) => strictState(t) === 'pass';

/** More things to weigh. They do not decide, because in past years they did not add wins. */
export function strictExtras(t, { tools, view, times, better }) {
  const buy = t.side === 'buy';
  const way = buy ? 1 : -1;
  const votes = tools?.votes[t.frame];
  const side = buy ? 'buyers' : 'sellers';
  const out = [];
  const add = (ok, yes, no) => out.push({ ok: Boolean(ok), text: ok ? yes : no });
  add(t.grade === 'A', 'Grade A, the highest', 'Grade B, not the highest');
  if (view) add(view.lean === t.side, `The fundamentals lean towards ${side}`, view.lean ? 'The fundamentals lean the other way' : 'The fundamentals are mixed');
  add(better === t.side, 'Price action has more points on this side', 'Price action does not have more points on this side');
  if (times) add(times.best && times.frames.find((f) => f.frame === times.best)?.better === t.side, `The clearest chart, ${times.best}, agrees`, 'No clear chart agrees yet');
  if (votes) {
    for (const [id, name] of [['ma200', 'The 200 moving average'], ['macd', 'MACD'], ['adx', 'ADX'], ['cloud', 'The Ichimoku cloud'], ['supertrend', 'Supertrend'], ['rsi', 'RSI']]) {
      add(votes[id] === way, `${name} agrees on the ${t.frame} chart`, votes[id] ? `${name} points the other way on the ${t.frame} chart` : `${name} has no clear side on the ${t.frame} chart`);
    }
    add(votes.divergence !== -way, 'Momentum is not warning against it', 'Momentum is fading against it (RSI divergence)');
  }
  return out;
}

// Counted the same way as history.js: grade A or B, all three bigger trends agreeing, at a daily area that had
// turned price 3 times, aiming for 2 to 1, spread paid, on 1h and 4h charts of gold and 11 currency pairs. News
// and price action points were not part of that test, because there is no record of them for those years.
export const strictPast = { n: 8723, won: 33.7, average: -0.033, good: 5, years: 12, all: { n: 177_882, won: 32.9, average: -0.073 }, before: { to: 2017, won: 32.3 }, since: { from: 2018, won: 34.9, average: -0.001 } };

/** Where the search looks. Only the first group was part of that test. */
export const strictMarkets = [
  ['deriv:frxXAUUSD', 'Gold/USD'], ['deriv:frxEURUSD', 'EUR/USD'], ['deriv:frxGBPUSD', 'GBP/USD'], ['deriv:frxUSDJPY', 'USD/JPY'], ['deriv:frxAUDUSD', 'AUD/USD'], ['deriv:frxUSDCAD', 'USD/CAD'],
  ['deriv:frxUSDCHF', 'USD/CHF'], ['deriv:frxEURGBP', 'EUR/GBP'], ['deriv:frxEURJPY', 'EUR/JPY'], ['deriv:frxGBPJPY', 'GBP/JPY'], ['deriv:frxAUDJPY', 'AUD/JPY'], ['deriv:frxEURCHF', 'EUR/CHF'],
  ['deriv:frxNZDUSD', 'NZD/USD'], ['deriv:frxEURAUD', 'EUR/AUD'], ['deriv:frxGBPAUD', 'GBP/AUD'], ['deriv:frxXAGUSD', 'Silver/USD'], ['deriv:OTC_NDX', 'US Tech 100'], ['deriv:OTC_SPC', 'US 500'], ['deriv:OTC_DJI', 'Wall Street 30'],
  ['deriv:cryBTCUSD', 'BTC/USD'], ['deriv:cryETHUSD', 'ETH/USD'],
  ['deriv:R_10', 'Volatility 10 Index'], ['deriv:R_25', 'Volatility 25 Index'], ['deriv:R_50', 'Volatility 50 Index'], ['deriv:R_75', 'Volatility 75 Index'], ['deriv:R_100', 'Volatility 100 Index'],
  ['deriv:BOOM500', 'Boom 500 Index'], ['deriv:BOOM1000', 'Boom 1000 Index'], ['deriv:CRASH500', 'Crash 500 Index'], ['deriv:CRASH1000', 'Crash 1000 Index'], ['deriv:stpRNG', 'Step Index 100'], ['deriv:JD50', 'Jump 50 Index'],
];
