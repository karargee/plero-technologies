// The Risk page: how to stay in the game, with calculators that use the visitor's own numbers.
import { $, h, keep, remember } from './ui.js';
import { afterLosses, breakEvenRate, expectancy, likelyStreak, lotsFor, recovery, simulate, streakChance } from '../../shared/trading/risk.js';

const saved = { account: 100, risk: 1, rate: 35, reward: 2, perWeek: 5, ...remember('risk', {}) };
const num = (id) => Number($(id).value);
const cash = (n) => n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 });
const pct = (n, d = 0) => `${n.toFixed(d)}%`;

function save() {
  for (const [key, id] of [['account', 'r-account'], ['risk', 'r-risk'], ['rate', 'r-rate'], ['reward', 'r-reward'], ['perWeek', 'r-week']]) saved[key] = num(id);
  keep('risk', saved);
}

function rule() {
  const account = num('r-account');
  const risk = num('r-risk');
  const lose = (account * risk) / 100;
  $('r-rule').replaceChildren(
    h('p', { class: 'big' }, `You can lose ${cash(lose)} on one trade.`),
    h('p', {}, `After 5 losses in a row you would have ${cash((account * afterLosses(risk, 5)) / 100)} left, and after 10 you would have ${cash((account * afterLosses(risk, 10)) / 100)}.`),
    h('p', { class: risk > 2 ? 'late' : 'hint' }, risk > 2 ? `${pct(risk, 1)} is a lot for one trade. A normal run of losses can take a big part of the account. Most careful traders stay at 1% or 2%.` : 'That is a careful size. A normal run of losses only takes a small part of the account.'));
}

function size() {
  const stop = Math.abs(num('r-entry') - num('r-stop'));
  const market = $('r-market').value;
  const lose = (num('r-account') * num('r-risk')) / 100;
  const jpy = /JPY$/.test(market);
  // A yen pair is priced in yen. One dollar is about 150 yen, so the loss in dollars is the yen loss / 150.
  const out = lotsFor(market, lose, stop, jpy ? 1 / num('r-yen') : 1);
  $('r-yen-row').hidden = !jpy;
  $('r-size').replaceChildren(...(out
    // Rounded down, because rounding up would risk more than planned.
    ? [h('p', { class: 'big' }, out.lots === null ? `${cash(Math.floor(out.units * 100) / 100)} units` : out.lots < 0.01 ? 'Less than 0.01 lots' : `${(Math.floor(out.lots * 100) / 100).toFixed(2)} lots`),
      h('p', {}, `If price reaches the stop loss, ${+stop.toPrecision(5)} away, you lose about ${cash(lose)}, which is ${pct(num('r-risk'), 1)} of the account.`),
      out.lots !== null && out.lots < 0.01 ? h('p', { class: 'late' }, 'That is less than 0.01, the smallest size most brokers allow. Use a wider stop loss with a smaller size, a bigger account, or skip this trade. Do not round up to 0.01 if that risks much more.') : null,
      h('p', { class: 'hint' }, out.size ? `This uses ${cash(out.size)} units in one lot, which is normal for ${market}. Check it on your platform: in MT5, right-click the market in Market Watch, then Specification, Contract size.` : 'For Deriv synthetics, indices and others, one lot is different on each market. In MT5, right-click the market in Market Watch, then Specification, Contract size. Divide the units above by it.')]
    : [h('p', { class: 'hint' }, 'Type the entry and the stop loss to see the size.')]).filter(Boolean));
}

function reward() {
  const r = num('r-reward');
  const rate = num('r-rate');
  const need = breakEvenRate(r);
  const edge = expectancy(rate, r);
  $('r-need').replaceChildren(
    h('p', { class: 'big' }, `You need to win ${pct(need)} of trades to break even.`),
    h('p', {}, `If a win pays ${r} times what you risk and you win ${pct(rate)}, each trade makes ${edge >= 0 ? '+' : '−'}${Math.abs(edge).toFixed(2)} times the risk on average, before the spread. ${edge > 0 ? 'That is a small edge, so the size of each trade decides whether you keep it.' : 'That loses money over time, whatever the size.'}`),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'A win pays'), h('th', { class: 'n' }, 'You must win'))),
      h('tbody', {}, [0.5, 1, 1.5, 2, 3, 4].map((x) => h('tr', { class: x === r ? 'on' : '' }, h('td', {}, `${x} times the risk`), h('td', { class: 'n' }, pct(breakEvenRate(x))))))));
}

function streaks() {
  const rate = num('r-rate');
  const trades = Math.round(num('r-week') * 52);
  const typical = likelyStreak(rate, trades);
  $('r-streak').replaceChildren(
    h('p', { class: 'big' }, `Expect about ${typical} losses in a row in a year.`),
    h('p', {}, `With ${trades} trades a year that win ${pct(rate)}, the chance of at least one run of:`),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Losses in a row'), h('th', { class: 'n' }, 'Chance in a year'), h('th', { class: 'n' }, 'Left at 1%'), h('th', { class: 'n' }, 'Left at 5%'))),
      h('tbody', {}, [3, 5, 8, 10, 15].map((n) => h('tr', {}, h('td', {}, n), h('td', { class: 'n' }, pct(streakChance(rate, n, trades))), h('td', { class: 'n' }, pct(afterLosses(1, n))), h('td', { class: 'n' }, pct(afterLosses(5, n))))))),
    h('p', { class: 'hint' }, 'Runs like this are normal, even for a good method. They are why each trade must be small.'));
}

function race() {
  const [rate, r] = [num('r-rate'), num('r-reward')];
  const trades = Math.round(num('r-week') * 52);
  const risks = [...new Set([1, 2, 5, 10, num('r-risk')])].filter((x) => x > 0 && x <= 50).sort((a, b) => a - b);
  $('r-race').replaceChildren(
    h('p', {}, `The same method, ${trades} trades winning ${pct(rate)} at ${r} to 1, played 2,000 times with each size. Money starts at 100.`),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Risk a trade'), h('th', { class: 'n' }, 'Middle result'), h('th', { class: 'n' }, 'Bad year (1 in 20)'), h('th', { class: 'n' }, 'Fell to half on the way'))),
      h('tbody', {}, risks.map((risk) => {
        const s = simulate({ rate, reward: r, risk, trades });
        return h('tr', { class: risk === num('r-risk') ? 'on' : '' }, h('td', {}, pct(risk, risk % 1 ? 1 : 0)), h('td', { class: `n ${s.middle >= 100 ? 'up' : 'down'}` }, cash(s.middle)), h('td', { class: `n ${s.bad >= 100 ? 'up' : 'down'}` }, cash(s.bad)), h('td', { class: 'n' }, pct(s.halved)));
      }))),
    h('p', { class: 'hint' }, expectancy(rate, r) > 0 ? 'A bigger size makes the good years bigger, but the bad ones much worse, and it raises the chance of losing half. Past a point it even lowers the middle result.' : 'This method loses on average, so every size loses in the middle. A bigger size only loses faster.'));
}

function recoveryTable() {
  $('r-recover').replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'If you lose'), h('th', { class: 'n' }, 'You must then make'))),
    h('tbody', {}, [10, 20, 30, 50, 75, 90].map((l) => h('tr', {}, h('td', {}, pct(l)), h('td', { class: 'n' }, pct(recovery(l))))))));
}

function all() {
  save();
  rule();
  size();
  reward();
  streaks();
  race();
}

export function setupRisk() {
  for (const [key, id] of [['account', 'r-account'], ['risk', 'r-risk'], ['rate', 'r-rate'], ['reward', 'r-reward'], ['perWeek', 'r-week']]) $(id).value = saved[key];
  let timer;
  $('risk').addEventListener('input', (e) => {
    if (!e.target.matches('input, select')) return;
    clearTimeout(timer);
    // The race plays many years, so it waits until typing stops.
    timer = setTimeout(all, 250);
  });
  recoveryTable();
  all();
}
