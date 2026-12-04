// The same three jobs as claude.js, done by Google Gemini, which has a free plan.
// https://ai.google.dev/gemini-api/docs (Interactions API)
import { z } from 'zod';
import { Analysis, ANALYST, DERIV_FACTS, GLANCE, Glance, TEACHER, candleTable } from './claude.js';
import { finishAnalysis } from '../../shared/trading/plan.js';
import { UserError } from '../../shared/trading/errors.js';

// Best first. On the free plan a model is often too busy or has used its daily allowance, and
// each model has its own allowance, so the next one is tried.
const MODELS = (process.env.GEMINI_MODELS || 'gemini-3.8-flash,gemini-4-hydrogen,gemini-3.6-flash,gemini-3.5-flash-lite').split(',').map((m) => m.trim());
const URL = () => `${process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com'}/v1beta/interactions`;
const TOTAL = 235_000; // the host stops a request after 300 seconds

const PAUSE = Number(process.env.GEMINI_PAUSE_MS) || 3000;

export const hasGemini = () => Boolean(process.env.GEMINI_API_KEY);

// Google's terms do not allow the free plan to serve visitors in these places.
const CLOSED = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB'.split(' '));
export const closedIn = (country) => CLOSED.has(String(country ?? '').toUpperCase());

const tidy = (text) => text.replace(/\s*—\s*/g, ', ');

// One try with one model. Gives { answer }, or { problem, again } when the next one should be tried.
async function attempt(model, { system, input, config, format, read }, signal) {
  try {
    const res = await fetch(URL(), {
      method: 'POST',
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({ model, store: false, system_instruction: system, input, generation_config: config, ...(format && { response_format: format }) }),
      signal,
    });
    const raw = await res.text();
    if (res.ok) {
      const body = JSON.parse(raw);
      const text = (body.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
      const answer = body.status === 'completed' && text ? read(tidy(text)) : null;
      return answer ? { answer } : { problem: `unusable reply, status ${body.status}`, declined: body.status === 'failed', again: 'once' };
    }
    const problem = `${res.status} ${raw.replace(/\s+/g, ' ').slice(0, 300)}`;
    // A bad key fails the same way on every model.
    return { problem, badKey: res.status === 401 || res.status === 403 || /API_KEY_INVALID|API key/i.test(raw), again: res.status >= 500 };
  } catch (err) {
    return { problem: err.name === 'TimeoutError' ? 'took too long' : String(err), again: true };
  }
}

/**
 * Asks the models in order until one gives a usable answer. If the first has said nothing after `hedge`
 * milliseconds, the next is asked as well, and whichever answers first is used.
 * read turns the reply into the answer, or returns null if it is unusable. each is how long one model may take.
 */
function generate({ models = MODELS, total = TOTAL, hedge = 14_000, each, ...request }) {
  const end = Date.now() + total;
  const queue = models.map((model) => ({ model, tries: 0 }));
  return new Promise((ok, no) => {
    const stop = new AbortController();
    let running = 0;
    let waiting = 0; // ones pausing before another try
    let declined = false;
    let finished = false;
    let timer;
    const finish = (act, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      stop.abort();
      act(value);
    };
    const giveUp = () => finish(no, declined ? new UserError('Plero could not answer that one. Try a different screenshot or question.', 422) : new UserError('Plero is very busy right now. Please try again in a few minutes.', 503));
    const launch = () => {
      if (finished || running >= 2) return;
      const next = queue.shift();
      if (!next || end - Date.now() < Math.min(10_000, total / 4)) {
        if (!running && !waiting) giveUp();
        return;
      }
      clearTimeout(timer);
      const start = () => {
        if (finished) return;
        running += 1;
        timer = setTimeout(launch, hedge);
        const began = Date.now();
        attempt(next.model, request, AbortSignal.any([stop.signal, AbortSignal.timeout(Math.max(1, Math.min(each, end - began)))])).then((r) => {
          running -= 1;
          if (finished) return;
          if (r.answer) {
            finish(ok, r.answer);
            return;
          }
          console.warn(`[trading] ${next.model} after ${Date.now() - began} ms: ${r.problem}`);
          if (r.badKey) {
            finish(no, new UserError('This tool is not set up correctly. Please tell us on WhatsApp.', 502));
            return;
          }
          declined ||= Boolean(r.declined);
          next.tries += 1;
          // Busy models go to the back of the queue. Ones that cannot help today are dropped.
          if (r.again === 'once' ? next.tries < 2 : r.again && next.tries < 8) queue.push(next);
          launch();
        });
      };
      if (!next.tries) start();
      else {
        waiting += 1;
        setTimeout(() => { waiting -= 1; start(); }, PAUSE);
      }
    };
    launch();
  });
}

const pictures = (images) => images.flatMap((m, i) => [
  { type: 'text', text: `Screenshot ${i + 1}.${m.timeframe ? ` The trader says it is the ${m.timeframe} timeframe.` : ''}` },
  { type: 'image', mime_type: m.mediaType, data: m.data },
]);

const jsonSchema = (shape) => {
  const s = z.toJSONSchema(shape);
  delete s.$schema;
  return JSON.parse(JSON.stringify(s, (k, v) => (Math.abs(v) === Number.MAX_SAFE_INTEGER ? undefined : v)));
};
const schema = jsonSchema(Analysis);
const glanceSchema = jsonSchema(Glance);
const parsed = (shape) => (text) => {
  try {
    return shape.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
};

// The small, quick models, for reading only the market, the timeframe and the trader's own trade.
const QUICK = (process.env.GEMINI_QUICK_MODELS || 'gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.6-flash').split(',').map((m) => m.trim());
export const glance = ({ images }) => generate({
  models: QUICK, total: 40_000, hedge: 5000, each: 15_000, system: GLANCE, input: [...pictures(images), { type: 'text', text: 'Read these.' }],
  config: { max_output_tokens: 3000, thinking_level: 'low' }, format: { type: 'text', mime_type: 'application/json', schema: glanceSchema }, read: parsed(Glance),
});

export async function analyseChart({ images, note, live, facts }) {
  const raw = await generate({
    system: ANALYST,
    input: [
      ...pictures(images),
      ...(live ? [{ type: 'text', text: candleTable(live) }] : []),
      ...(facts ? [{ type: 'text', text: facts }] : []),
      { type: 'text', text: `Analyse ${images.length === 1 ? 'this chart' : 'these charts'}.${note ? `\n\nTrader's note: ${note}` : ''}` },
    ],
    config: { max_output_tokens: 30000, thinking_level: 'medium' },
    each: 60_000,
    format: { type: 'text', mime_type: 'application/json', schema },
    read: parsed(Analysis),
  });
  return finishAnalysis(raw, images.length);
}

export const askAbout = ({ images, analysis, history, question }) => generate({
  system: TEACHER,
  input: [
    ...pictures(images),
    { type: 'text', text: `The analysis they received:\n${analysis}` },
    ...(history.length ? [{ type: 'text', text: `The conversation so far:\n${history.map((t) => `Trader: ${t.question}\nYou: ${t.answer}`).join('\n\n')}` }] : []),
    { type: 'text', text: `Their question now: ${question}` },
  ],
  config: { max_output_tokens: 8000, thinking_level: 'low' },
  each: 25_000,
  hedge: 7000,
  read: (text) => text,
});

// Google's free plan has no web search, so this says so and gives no links.
const RESEARCHER = `You explain trading methods, traders and markets for a site used by traders. You cannot search the web here, so answer from what you know.

Separate what is documented from what is only claimed. Do not name individual traders, authors or teachers unless the question does. Never invent a source, a quote, a statistic or a web address. If you are not sure of something, or it may have changed recently, say so. Treat sellers of courses and signals as weak evidence, and say when no reliable performance evidence exists. Never promise a result.

Format: plain text only. Use lines starting with "## " for headings and "- " for bullets, with no other markup. Cover, where relevant: what it is, the rules (setup, entry, stop, exit, position size), the markets and timeframes it suits, what the evidence says, and how it fails. Start directly with the write-up, and keep it under 600 words. If the question is not about trading or markets, say so in one sentence and stop.

${DERIV_FACTS}`;

export async function research(question, facts) {
  const input = facts ? `${facts}\nUse these only if they help answer the question.\n\nThe question: ${question}` : question;
  const text = await generate({ system: RESEARCHER, input, config: { max_output_tokens: 12000, thinking_level: 'medium' }, read: (t) => t, each: 35_000 });
  return { text, cited: false, sources: [], searched: false };
}
