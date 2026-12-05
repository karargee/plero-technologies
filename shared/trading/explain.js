// Explains one trade in plain words, from its own numbers. No guesses and no AI, so it is always there.

const times = (n) => (n < 1.05 && n > 0.95 ? 'about the size of one normal candle' : `about ${n.toFixed(1)} times the size of one normal candle`);

// What each method has seen, for each side. p is the price it is about.
const story = {
  level: (b, p) => `${p} is a price where candles ${b ? 'stopped falling and turned up' : 'stopped rising and turned down'} with strength, or a level that was broken and changed sides. Price has not touched it since. The first touch is the one this method trades, because ${b ? 'buyers' : 'sellers'} who missed the first move may still be waiting there.`,
  retest: (b, p) => `Price broke ${b ? 'above an old high' : 'below an old low'} at ${p}. An old ${b ? 'ceiling' : 'floor'} often becomes a ${b ? 'floor' : 'ceiling'}, so the trade is taken when price comes back to it and holds, not during the break itself.`,
  trendline: (b, p) => `A line drawn through the last ${b ? 'rising lows' : 'falling highs'} is at ${p} now. Price has respected that line, and the trade is another turn from it.`,
  counterline: (b, p) => `Price was held by a ${b ? 'falling' : 'rising'} line, and then broke it near ${p}. That shows the ${b ? 'sellers' : 'buyers'} are losing control. The trade waits for price to come back a little after the break, and then go on ${b ? 'up' : 'down'}.`,
  zone: (b, p) => `${p} is the edge of a ${b ? 'demand' : 'supply'} zone: the last ${b ? 'falling' : 'rising'} candle before price left very fast. Such a move often means large orders were there, and some may be left when price returns for the first time.`,
  sweep: (b, p) => `There is an old ${b ? 'low' : 'high'} at ${p}. Many traders keep their stop losses just ${b ? 'under' : 'above'} it. When price runs past it, takes those stops and closes back, the move ${b ? 'down' : 'up'} was probably a trap.`,
  pullback: (b, p) => `The market is trending ${b ? 'up' : 'down'}, and ${p} is near its 20 candle average. Prices rarely move in a straight line. This trade joins the trend after a rest, at a better price.`,
  breakout: (b, p) => `Price was stuck in a narrow range, and ${p} is its ${b ? 'top' : 'bottom'}. A strong close outside it can start a new move.`,
  fvg: (b, p) => `Price jumped ${b ? 'up' : 'down'} so fast that it left a gap, called a fair value gap, which starts at ${p}. Price often comes back to fill such a gap. The trade is taken the first time it does, if ${b ? 'buyers' : 'sellers'} step in there.`,
  orderblock: (b, p) => `${p} is an order block: the last ${b ? 'falling' : 'rising'} candle before a strong move that broke an old ${b ? 'high' : 'low'}. Large orders may still be waiting there, so the first return to it is the trade.`,
  inducement: (b, p) => `${p} is an order block, the last ${b ? 'falling' : 'rising'} candle before a move that broke structure. On the way back, price first took the stops under a small ${b ? 'low' : 'high'}, called inducement. Traders who entered too early were pushed out, which can leave the real move to start from the block.`,
  breaker: (b, p) => `${p} is a breaker block. It was a ${b ? 'ceiling' : 'floor'}, but price broke through it, so the ${b ? 'sellers' : 'buyers'} there were wrong. A failed level often works the other way when price comes back to it.`,
  choch: (b, p) => `The market was making ${b ? 'lower highs and lower lows' : 'higher highs and higher lows'}, then broke that pattern: a change of character. The move that broke it left a gap from ${p}, and the trade is the first return into it.`,
  ote: (b, p) => `After a strong move ${b ? 'up' : 'down'} that broke structure, price is pulling back. ${p} is the start of the 62% to 79% area of that move, the optimal trade entry, where many traders wait to join the trend.`,
  eqsweep: (b, p) => `There were two ${b ? 'lows' : 'highs'} at almost the same price, ${p}. Many traders put stops just past such equal ${b ? 'lows' : 'highs'}. Price ran through them, took the stops, and closed back, so the move ${b ? 'down' : 'up'} was probably a trap.`,
  pdl: (b, p) => `Yesterday's ${b ? 'low' : 'high'} was ${p}. Price went past it today, took the stops there, and closed back. That often marks the end of the move ${b ? 'down' : 'up'}.`,
  asian: (b, p) => `${p} is the ${b ? 'low' : 'high'} of the quiet Asian hours. When London or New York opens, price often runs past it first to take the stops, then turns. That run and turn is the signal.`,
  near: (b, p) => `No method found a full set-up on this side, so this is only the nearest area, at ${p}, where price could turn ${b ? 'up' : 'down'}. Treat it as a place to watch.`,
};

/**
 * t: the trade. ready: the signal is complete and nothing points the other way. f: formats a price.
 * range: the size of a normal candle on its chart. better: the side with more behind it, or null.
 * Returns { short, parts: [title, text] }.
 */
export function explainTrade(t, { f, range, ready, better, against, best, view, synthetic, closed, strict }) {
  const buy = t.side === 'buy';
  const [up, down] = buy ? ['rises', 'falls'] : ['falls', 'rises'];
  const risk = Math.abs(t.entry - t.stop);
  // Price comes back to a level by moving against the trade for a while, so that is not a warning yet.
  const other = !(strict && !t.ready) && better && better !== t.side;
  const urgent = view?.urgent;

  const short = closed ? `This market is closed. Prices can jump when it opens, so check again then.`
    : urgent ? `Wait. Major news is due within 4 hours, and it can jump straight past a stop loss.`
      : t.costly ? `Skip this one. The stop loss is so close that the broker's spread would cost too much.`
        : other || (against && !(strict && !t.ready)) || t.trend < 0 ? `Better to leave this one. ${against ? 'The screenshot and the chart rules disagree.' : other ? `The market has more behind ${buy ? 'sellers' : 'buyers'} now.` : `It goes against the ${t.bigger} trend.`}`
          : t.model === 'near' ? `Only watch this one. No method has confirmed it.`
            : ready ? `The signal is complete. If you take it, ${t.side} near ${f(t.entry)}, with the stop loss at ${f(t.stop)}.`
              : t.ready ? `There is a signal, but the ${t.bigger} trend is not behind it. Only take it with a small size, or wait.`
                : `Do not ${t.side} yet. ${t.reached ? `Price has reached ${f(t.near)}, so wait for the candle to close the right way.` : `Wait for price to reach ${f(t.near)} first.`}`;

  const parts = [];
  parts.push(['What the market is doing', [
    t.trend > 0 ? `The ${t.bigger} trend is ${buy ? 'up' : 'down'}, so this ${t.side} goes with it.` : t.trend < 0 ? `The ${t.bigger} trend is ${buy ? 'down' : 'up'}, so this ${t.side} goes against it. Trades against the trend fail more easily.` : `The ${t.bigger} trend is not clear, so the market could go either way.`,
    best ? `The clearest chart now is the ${best}.` : 'The timeframes do not agree with each other now.',
    view && (view.lean ? `The fundamentals lean towards ${view.lean === 'buy' ? 'buyers' : 'sellers'}, which ${view.lean === t.side ? 'helps' : 'works against'} this trade.` : 'The fundamentals are mixed, so they do not choose a side.'),
    synthetic && 'This index is made by a random number generator, so news and interest rates do not move it, and patterns on it are not proven.',
  ]]);
  parts.push(['Why this price', [story[t.model]?.(buy, f(t.near)), t.touches >= 3 && `The daily chart has turned in this area ${t.touches} times before.`,
    t.pool && `There are equal ${buy ? 'highs' : 'lows'} at ${f(t.pool)}, where many stops rest. Price is often drawn there. In our test, aiming for them did not win more than the fixed take profit, so it is only something to watch.`]]);
  parts.push(['Why you wait for a candle to close', [
    t.ready ? `A ${t.frame} candle has already closed ${buy ? 'up' : 'down'} from the level. That is the signal.` : `Price reaching ${f(t.near)} is not enough, because it can go straight through. A ${t.frame} candle that closes ${buy ? 'back above it, green and strong' : 'back below it, red and strong'} shows that ${buy ? 'buyers' : 'sellers'} really came in.`,
    !t.ready && `If a candle closes ${buy ? 'below' : 'above'} ${f(t.cancel)} first, the idea is finished. Forget it.`,
  ]]);
  parts.push(['Why the stop loss is there', [
    `${f(t.stop)} is past the place that should hold, with a little room for normal movement. If price gets there, the reason for the trade is gone.`,
    range > 0 && `It is ${f(risk)} away from the entry, ${times(risk / range)} on the ${t.frame} chart.`,
    'Never move it further away to avoid a loss.',
  ]]);
  parts.push(['Why the take profits are there', [
    `TP1 at ${f(t.targets[0].price)} wins the same amount you risk. TP2 at ${f(t.targets[1].price)} wins twice that.`,
    'The past win rates on this site were counted with the whole trade held for TP2. Some traders close half at TP1. That gives smaller wins more often, and it is a choice, not a rule.',
  ]]);
  parts.push(['While the trade is open', [
    `If price ${up} to TP1, you may move the stop loss to your entry, so the rest cannot lose much. It also means some trades close early that would have won.`,
    `If price ${down} to the stop loss, accept it and do not open another trade at once to win it back.`,
    view?.news?.length && 'Check the time of the next major news above. Many traders close, or make the trade smaller, before it.',
  ]]);
  parts.push(['How sure is it?', [
    t.past ? `Trades like this won ${Math.round(t.past.won)} times out of 100 in past years, and about ${Math.round(t.past.need)} are needed to break even. ${t.past.won >= t.past.need ? 'That is a little better than even.' : 'So on its own it is close to even, or a little worse.'}` : 'There is no long price history for this market, so no win rate can be given.',
    'This trade can win or lose. A few wins in a row do not mean the next one will win, so keep the same small risk every time.',
  ]]);
  return { short, parts: parts.map(([title, lines]) => [title, lines.filter(Boolean).join(' ')]) };
}

/** What a trade can lose and win in money, for an account and a risk in %. */
export const moneyFor = (account, risk) => {
  const lose = (account * risk) / 100;
  return lose > 0 && risk <= 100 ? { lose, one: lose, two: lose * 2, left: account - lose } : null;
};
