// Shows a finished analysis: what the trade says, where it could go, and what to learn from it.
import { $, root, h, price, cap, kv, size, keep, position } from './ui.js';
import { openStrategy, strategyBy, strategyName } from './library.js';
import { planTrade } from './journal.js';
import { prose } from './research.js';

const box = (...kids) => $('result').replaceChildren(h('div', { class: 'result', id: 'verdict' }, kids));
const section = (title, cls, ...kids) => h('section', { class: cls }, h('div', { class: 'split' }, h('h2', {}, title)), kids);

export function showMessage(title, text, waiting) {
  box(h('section', {}, h('h2', { class: 'title' }, title), h('p', {}, text), waiting && h('div', { class: 'wait' })));
  $('verdict').scrollIntoView({ block: 'nearest' });
}

const unitsText = (market, plan) => {
  const p = position(market, plan.risk);
  if (!p) return 'Enter an account size and risk to see a position size.';
  return `Risking ${p.cash.toLocaleString('en-US', { maximumFractionDigits: 2 })} allows ${p.text}. ${p.currency ? `This assumes the account is in ${p.currency}.` : 'This assumes your account is in the same currency as the price.'}`;
};

/* ---------- The screenshot with the trade drawn on it ---------- */

function marked(shot, scale, plan) {
  const img = h('img', { src: shot.url, alt: plan && scale ? 'Your screenshot with the entry, stop and targets drawn on it' : 'Your screenshot' });
  if (!scale || !plan) {
    return h('figure', { class: 'marked' }, h('div', {}, img),
      h('figcaption', {}, 'The price axis could not be read exactly enough to draw on this picture. Use the prices listed beside it.'));
  }
  const y = (p) => (100 * (scale.top - p)) / (scale.top - scale.bottom);
  const inside = (p) => y(p) >= 0 && y(p) <= 100;
  const lines = [
    { name: 'Entry', p: plan.entry, cls: 'entry' }, { name: 'Stop', p: plan.stop, cls: 'loss' },
    ...plan.targets.map((t, i) => ({ name: `Target ${i + 1}`, p: t.price, cls: 'gain' })),
  ].sort((a, b) => b.p - a.p);
  const zone = (a, b, cls) => {
    const [from, to] = [y(a), y(b)].map((v) => Math.min(100, Math.max(0, v))).sort((m, n) => m - n);
    return h('i', { class: `zone ${cls}`, style: `top:${from}%;height:${to - from}%` });
  };
  // Labels that would collide step sideways.
  let column = 0;
  let before = -100;
  const drawn = lines.filter((l) => inside(l.p)).map((l) => {
    column = y(l.p) - before < 11 ? column + 1 : 0;
    before = y(l.p);
    return h('div', { class: `level ${l.cls}`, style: `top:${y(l.p)}%` }, h('span', { style: `left:${column * 27}%` }, `${l.name} ${price(l.p)}`));
  });
  const out = lines.filter((l) => !inside(l.p));
  return h('figure', { class: 'marked' },
    h('div', {}, img, zone(plan.entry, plan.targets.at(-1).price, 'gain'), zone(plan.entry, plan.stop, 'loss'), drawn),
    h('figcaption', {}, 'Lines are placed from the price axis and may be slightly off. Go by the prices.',
      out.length > 0 && ` Outside this picture: ${out.map((l) => `${l.name} ${price(l.p)}`).join(', ')}.`));
}

/* ---------- Setups ---------- */

const orders = {
  market: ['Market order', 'You enter at the current price, once the condition above is met.'],
  limit: ['Limit order', 'You wait for price to come back to your entry. It may never fill.'],
  stop: ['Stop order', 'You enter only if price moves through your entry, which shows it is going your way.'],
};

function setupRow(s, market, shots, readings) {
  const { plan } = s;
  const most = plan && Math.max(1, ...plan.targets.map((t) => t.r));
  const rung = (name, p, r, cls) => h('div', { class: 'rung' },
    h('span', {}, name), h('strong', {}, price(p)),
    h('div', {}, h('i', { class: cls, style: `width:${(Math.abs(r) / most) * 100}%` })),
    h('span', {}, r ? `${r > 0 ? '' : '−'}${Math.abs(r).toFixed(1)}R` : ''));
  const [order, meaning] = orders[s.order];
  const shot = shots[s.image];
  return h('article', { class: 'setup' },
    marked(shot, shot.scale ?? readings[s.image].scale, plan),
    h('div', {},
      h('header', {}, h('h3', {}, strategyName(s.strategy_id)), h('span', { class: `badge ${s.direction}` }, s.direction === 'long' ? 'Buy (long)' : 'Sell (short)')),
      h('p', { class: 'hint' }, `Method: ${strategyBy(s.strategy_id)}`),
      plan
        ? h('div', { class: 'ladder' },
          [...plan.targets].reverse().map((t, i) => rung(`Target ${plan.targets.length - i}`, t.price, t.r, 'gain')),
          rung('Entry', plan.entry, 0, ''), rung('Stop', plan.stop, -1, 'loss'))
        : h('p', { class: 'error' }, 'No usable entry, stop and target came back for this idea, so no prices are shown.'),
      s.pro && h('div', { class: 'pro' },
        h('b', {}, `${s.pro.filter((c) => c.ok).length} of ${s.pro.length} professional checks passed`),
        h('ul', {}, s.pro.map((c) => h('li', { class: c.ok ? 'yes' : 'no' }, h('span', { class: 'sr' }, c.ok ? 'Passed: ' : 'Not passed: '), c.text))),
        s.pro.filter((c) => c.ok).length < 3 && h('p', { class: 'hint' }, 'Few checks passed. Careful traders usually wait for a better one.')),
      h('p', {}, h('b', {}, 'Why'), s.why),
      h('p', {}, h('b', {}, 'What the published rules say here'), s.rules_say),
      h('p', {}, h('b', {}, 'Wait for'), s.trigger),
      h('p', {}, h('b', {}, order), meaning),
      h('p', {}, h('b', {}, 'Wrong if'), s.invalidation),
      h('p', {}, h('b', {}, 'Common mistake'), s.mistake),
      plan && Object.assign(h('p', { class: 'units' }, unitsText(market, plan)), { refresh: () => unitsText(market, plan) }),
      h('div', { class: 'actions' },
        plan && h('button', {
          class: 'btn', type: 'button',
          onclick: () => planTrade({ market, side: s.direction, entry: plan.entry, stop: plan.stop, target: plan.targets[0].price, note: strategyName(s.strategy_id) }),
        }, 'Save to my journal'),
        h('button', { class: 'btn', type: 'button', onclick: () => openStrategy(s.strategy_id) }, 'Learn this strategy'))));
}

function sizeInputs() {
  const field = (label, key, max) => h('label', {}, label, h('input', {
    type: 'number', id: `size-${key}`, min: 0, max, step: 'any', value: size[key],
    oninput: (e) => {
      size[key] = Math.max(0, Number(e.target.value) || 0);
      keep('size', size);
      $(`p-${key}`).value = size[key];
      root.querySelectorAll('.units').forEach((el) => { el.textContent = el.refresh(); });
    },
  }));
  return h('div', { class: 'size' }, field('Account', 'account'), field('Risk, %', 'risk', 100));
}

function checkRow(c) {
  const label = { strong: 'Strong fit', partial: 'Partial fit', not_checked: 'Not checked' }[c.fit];
  return h('div', {}, h('button', { class: 'link', type: 'button', onclick: () => openStrategy(c.strategy_id) }, strategyName(c.strategy_id)),
    label && h('span', { class: `badge ${c.fit}` }, label), h('p', {}, h('b', {}, strategyBy(c.strategy_id)), h('br'), c.reason));
}

/* ---------- Follow-up questions ---------- */

function chat(ask) {
  const history = [];
  const log = h('div', { class: 'talk', 'aria-live': 'polite' });
  const input = h('input', { type: 'text', id: 'follow', maxlength: 500, required: true, 'aria-label': 'Your question', placeholder: 'For example: why is the stop there and not closer?' });
  const button = h('button', { class: 'btn main' }, 'Ask');
  return section('Ask about this trade', '', log, h('form', {
    class: 'line',
    onsubmit: async (e) => {
      e.preventDefault();
      const question = input.value.trim();
      if (!question || button.disabled) return;
      button.disabled = true;
      const answer = h('div', {}, h('div', { class: 'wait' }));
      log.append(h('h3', {}, question), answer);
      try {
        const { text } = await ask(history, question);
        history.push({ question, answer: text });
        answer.replaceChildren(...prose(text, []));
        input.value = '';
      } catch (err) {
        answer.replaceChildren(h('p', { class: 'error' }, err.message));
      }
      button.disabled = false;
    },
  }, input, button));
}

/* ---------- The whole result ---------- */

// shots are the pictures that were analysed, in order. ask sends a follow-up question.
export function showAnalysis(a, shots, { ask } = {}) {
  if (!a.is_chart) return showMessage('This does not look like a price chart', a.structure || 'Try a clearer screenshot that includes the price axis.');
  const order = { strong: 0, partial: 1, not_checked: 2 };
  const fits = a.checks.filter((c) => c.fit !== 'none').sort((x, y) => order[x.fit] - order[y.fit]);
  const rest = a.checks.filter((c) => c.fit === 'none');
  const trend = { up: ['bullish', 'Up'], down: ['bearish', 'Down'], sideways: ['', 'Sideways'], unclear: ['', 'Unclear'] };
  const many = shots.length > 1;
  box(
    h('section', { class: 'verdict' },
      h('div', {}, h('span', { class: `badge ${a.bias}` }, cap(a.bias)), h('h2', { class: 'title' }, a.headline),
        h('p', {}, a.plain_words), h('p', { class: 'hint' }, a.structure)),
      kv([['Market', a.instrument], ['Last price', a.last_price], ['Chart clarity', cap(a.confidence)], ['Timeframes', a.readings.map((r) => r.timeframe).join(', ')], ['Strategies that fit', fits.filter((c) => c.fit !== 'not_checked').length], ['Trade ideas', a.setups.length || 'None']])),
    h('section', {},
      h('div', { class: 'split' }, h('h2', {}, a.setups.length ? 'Where a trade could go' : 'No good trade here right now'), a.setups.some((s) => s.plan) && sizeInputs()),
      a.setups.length ? a.setups.map((s) => setupRow(s, a.instrument, shots, a.readings))
        : h('p', {}, 'None of the strategies gives a sound entry on this chart. Waiting is a position too.')),
    section(many ? 'What each timeframe says' : 'What this timeframe says', '',
      h('div', { class: 'times' }, a.readings.map((r, i) => h('article', {}, many && h('img', { src: shots[i].url, alt: '' }),
        h('header', {}, h('h3', {}, r.timeframe === 'Not shown' ? `Screenshot ${i + 1}` : r.timeframe), h('span', { class: `badge ${trend[r.trend][0]}` }, trend[r.trend][1])), h('p', {}, r.says)))),
      h('p', { class: 'wide-text' }, h('b', {}, many ? 'Together: ' : 'Other timeframes: '), a.together)),
    a.scenarios.length > 0 && section('What could happen next', '', h('dl', { class: 'rows next' }, a.scenarios.map((s) => h('div', {}, h('dt', {}, s.if_this), h('dd', {}, s.then_that))))),
    a.lessons.length > 0 && section('Learn from this chart', '', h('div', { class: 'lessons' }, a.lessons.map((l) => h('article', {}, h('h3', {}, l.term), h('p', {}, l.meaning), h('p', { class: 'hint' }, h('b', {}, 'On your chart: '), l.on_chart))))),
    h('section', { class: 'two' },
      h('div', {}, h('h2', {}, 'Price levels'), a.levels.length
        ? h('dl', { class: 'rows' }, [...a.levels].sort((x, y) => y.price - x.price).map((l) => h('div', {}, h('dt', {}, price(l.price)), h('dd', {}, h('span', { class: `badge ${l.kind}` }, cap(l.kind)), l.note))))
        : h('p', {}, 'No price levels could be read.')),
      h('div', {}, h('h2', {}, 'Details on the chart'), h('dl', { class: 'rows' },
        a.observations.map((o) => h('div', {}, h('dt', {}, o.label), h('dd', {}, o.detail))),
        a.cannot_see.length > 0 && h('div', {}, h('dt', {}, 'Not visible'), h('dd', {}, a.cannot_see.join('; ')))))),
    section(fits.length ? 'Traders\' methods that fit' : 'No method fits this chart', '',
      h('div', { class: 'checks' }, fits.map(checkRow)),
      rest.length > 0 && h('details', {}, h('summary', {}, `${rest.length} that do not fit, and why`), h('div', { class: 'checks' }, rest.map(checkRow)))),
    ask && chat(ask));
  $('verdict').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
