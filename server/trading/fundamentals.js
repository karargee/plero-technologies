// What moves currencies and gold: news, interest rates, inflation and which currencies are strong.
//   News calendar: the weekly export from Forex Factory.
//   Interest rates and inflation: the Bank for International Settlements (BIS).
//   Currency strength: worked out from Deriv prices.
// And for Deriv synthetics, where none of that applies: how spikes and movement really behave.
import { parseCsv } from '../../shared/trading/journal.js';
import { spikeStats, strengthOf } from '../../shared/trading/numbers.js';
import { UserError } from '../../shared/trading/errors.js';
import { cached, candles, derivList, derivTicks } from './market.js';

export const areas = { US: 'USD', XM: 'EUR', GB: 'GBP', JP: 'JPY', CH: 'CHF', AU: 'AUD', CA: 'CAD', NZ: 'NZD' };

async function get(source, url) {
  if (process.env.TRADING_OFFLINE) throw new Error('offline'); // for the tests
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; website)' } });
  if (!res.ok) throw new Error(`${source} answered ${res.status}`);
  return res;
}

export function readCalendar(list) {
  return list.flatMap((e) => {
    const time = Date.parse(e.date);
    if (!Number.isFinite(time) || !e.title) return [];
    return [{ time, title: String(e.title).slice(0, 120), currency: String(e.country).slice(0, 5), impact: ['High', 'Medium', 'Low'].includes(e.impact) ? e.impact : 'Low', forecast: String(e.forecast ?? ''), previous: String(e.previous ?? '') }];
  }).sort((a, b) => a.time - b.time);
}

const calendar = () => cached('calendar', 1_800_000, async () => readCalendar(await (await get('Calendar', 'https://nfs.faireconomy.media/ff_calendar_thisweek.json')).json()));

// The newest real number for each currency. BIS writes NaN where a figure is not out yet.
export function readBis(csv) {
  const [head, ...rows] = parseCsv(csv);
  const [area, period, value] = ['REF_AREA', 'TIME_PERIOD', 'OBS_VALUE'].map((c) => head.indexOf(c));
  const out = {};
  for (const r of rows) {
    const currency = areas[r[area]];
    const n = r[value]?.trim() ? Number(r[value]) : NaN;
    if (currency && Number.isFinite(n) && !(out[currency]?.date >= r[period])) out[currency] = { value: n, date: r[period] };
  }
  return out;
}

const bis = (flow, key, n) => cached(`bis ${flow}`, 21_600_000, async () => {
  const url = `https://stats.bis.org/api/v2/data/dataflow/BIS/${flow}/1.0/${key}?lastNObservations=${n}&format=csv`;
  return readBis(await (await get('BIS', url)).text());
});
const places = Object.keys(areas).join('+');
const policyRates = () => bis('WS_CBPOL', `D.${places}`, 3);
const inflation = () => bis('WS_LONG_CPI', `M.${places}.771`, 4);

const majors = { EUR: ['frxEURUSD', 1], GBP: ['frxGBPUSD', 1], AUD: ['frxAUDUSD', 1], NZD: ['frxNZDUSD', 1], JPY: ['frxUSDJPY', -1], CHF: ['frxUSDCHF', -1], CAD: ['frxUSDCAD', -1] };
const strength = () => cached('strength', 300_000, async () => {
  const moves = { USD: 0 };
  await Promise.all(Object.entries(majors).map(async ([currency, [symbol, sign]]) => {
    const { candles: list } = await candles(`deriv:${symbol}`, '1h');
    moves[currency] = 100 * sign * Math.log(list.at(-1).close / list.at(-25).close);
  }));
  return strengthOf(moves);
});

/** Everything for the page. A source that is down leaves its part empty instead of failing the rest. */
export async function overview() {
  const part = async (run) => run().catch((err) => {
    console.warn('[trading] fundamentals:', String(err));
    return null;
  });
  const [news, rates, prices, strong] = await Promise.all([part(calendar), part(policyRates), part(inflation), part(strength)]);
  return { news, rates, inflation: prices, strength: strong };
}

/** The same facts in a few lines, for the AI to read. */
export function brief({ news, rates, inflation: cpi, strength: strong }, now = Date.now()) {
  const lines = [];
  if (rates) lines.push(`Central bank rates, %: ${Object.entries(rates).map(([c, r]) => `${c} ${r.value}`).join(', ')}.`);
  if (cpi) lines.push(`Yearly inflation, %: ${Object.entries(cpi).map(([c, r]) => `${c} ${r.value.toFixed(1)} (${r.date})`).join(', ')}.`);
  if (strong) lines.push(`Currency strength over the last 24 trading hours, % against the average of eight: ${strong.map((s) => `${s.currency} ${s.value.toFixed(2)}`).join(', ')}.`);
  if (news) {
    const next = news.filter((e) => e.time > now && e.time < now + 172_800_000 && e.impact === 'High').slice(0, 12);
    lines.push(next.length ? `High impact news in the next 48 hours, UTC: ${next.map((e) => `${new Date(e.time).toISOString().slice(0, 16)} ${e.currency} ${e.title}`).join('; ')}.` : 'No high impact news is listed for the rest of this week in the next 48 hours.');
  }
  return lines.length ? `Today's fundamentals, as of ${new Date(now).toISOString().slice(0, 16)} UTC:\n${lines.join('\n')}` : '';
}

// Waits a little for the facts, but never holds up an answer for them.
export const facts = () => Promise.race([overview(), new Promise((ok) => setTimeout(ok, 12_000, {}))]);

export const newsFor = (news, currencies, hours, now = Date.now()) => (news ?? []).filter((e) => e.impact === 'High' && e.time > now && e.time < now + hours * 3_600_000 && (currencies.includes(e.currency) || e.currency === 'All'));

export async function spikes(symbol) {
  const info = (await derivList()).find((s) => s.underlying_symbol === symbol && s.submarket === 'crash_index');
  const name = info?.underlying_symbol_name ?? '';
  const average = Number(name.match(/\d+/)?.[0]);
  if (!average) throw new UserError('Choose a Boom or Crash index.', 404);
  return cached(`spikes ${symbol}`, 20_000, async () => ({ symbol, name, average, ...spikeStats(await derivTicks(symbol, 5), /boom/i.test(name) ? 1 : -1) }));
}
