// The same three jobs as claude.js, done by Google Gemini, which has a free plan.
// https://ai.google.dev/gemini-api/docs (Interactions API)
import { z } from 'zod';
import { Analysis, ANALYST, DERIV_FACTS, TEACHER, candleTable } from './claude.js';
import { finishAnalysis } from '../../shared/trading/plan.js';
import { UserError } from '../../shared/trading/errors.js';

// Best first. On the free plan a model is often too busy or has used its daily allowance, and
// each model has its own allowance, so the next one is tried.
const MODELS = (process.env.GEMINI_MODELS || 'gemini-3.8-flash,gemini-4-hydrogen,gemini-3.6-flash,gemini-3.5-flash-lite').split(',').map((m) => m.trim());
const URL = () => `${process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com'}/v1beta/interactions`;
const TOTAL = 270_000; // the host stops a request after 300 seconds

const PAUSE = Number(process.env.GEMINI_PAUSE_MS) || 3000;

export const hasGemini = () => Boolean(process.env.GEMINI_API_KEY);

// Google's terms do not allow the free plan to serve visitors in these places.
const CLOSED = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB'.split(' '));
export const closedIn = (country) => CLOSED.has(String(country ?? '').toUpperCase());

const tidy = (text) => text.replace(/\s*—\s*/g, ', ');

// read turns the reply into the answer, or returns null if it is unusable and the next model should try.
// each is how long one model may take. One that is slower than that is overloaded.
async function generate({ system, input, config, format, read, each }) {
  const end = Date.now() + TOTAL;
  let declined = false;
  // Busy models go to the back of the queue. Ones that cannot help today are dropped.
  const queue = MODELS.map((model) => ({ model, tries: 0 }));
  while (queue.length) {
    const next = queue.shift();
    const { model } = next;
    if (next.tries) await new Promise((ok) => setTimeout(ok, PAUSE));
    const left = end - Date.now();
    if (left < 10_000) break;
    let again = true;
    const started = Date.now();
    let problem;
    try {
      const res = await fetch(URL(), {
        method: 'POST',
        headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
        body: JSON.stringify({ model, store: false, system_instruction: system, input, generation_config: config, ...(format && { response_format: format }) }),
        signal: AbortSignal.timeout(Math.min(each, left)),
      });
      const raw = await res.text();
      if (res.ok) {
        const body = JSON.parse(raw);
        const text = (body.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
        const answer = body.status === 'completed' && text ? read(tidy(text)) : null;
        if (answer) return answer;
        problem = `unusable reply, status ${body.status}`;
        declined ||= body.status === 'failed';
        again = next.tries < 1;
      } else {
        problem = `${res.status} ${raw.replace(/\s+/g, ' ').slice(0, 300)}`;
        again = res.status >= 500;
        // A bad key fails the same way on every model.
        if (res.status === 401 || res.status === 403 || /API_KEY_INVALID|API key/i.test(raw)) {
          console.error('[trading] Gemini key problem:', problem);
          throw new UserError('The AI service is not set up correctly. Please tell us on WhatsApp.', 502);
        }
      }
    } catch (err) {
      if (err instanceof UserError) throw err;
      problem = err.name === 'TimeoutError' ? 'took too long' : String(err);
    }
    console.warn(`[trading] ${model} after ${Date.now() - started} ms: ${problem}`);
    if (again && ++next.tries < 8) queue.push(next);
  }
  throw declined
    ? new UserError('The AI could not answer that one. Try a different screenshot or question.', 422)
    : new UserError('The AI is very busy right now. Please try again in a few minutes.', 503);
}

const pictures = (images) => images.flatMap((m, i) => [
  { type: 'text', text: `Screenshot ${i + 1}.${m.timeframe ? ` The trader says it is the ${m.timeframe} timeframe.` : ''}` },
  { type: 'image', mime_type: m.mediaType, data: m.data },
]);

// Tested on a real chart, Gemini read the prices correctly but put the axis labels about 30 pixels
// out, so it is not asked where they are and no lines are drawn on uploaded screenshots. Pictures from
// the site's own chart carry an exact scale and are still drawn on.
const schema = (() => {
  const s = z.toJSONSchema(Analysis);
  delete s.$schema;
  s.properties.readings.items.properties.axis.description = 'Always an empty list';
  return JSON.parse(JSON.stringify(s, (k, v) => (Math.abs(v) === Number.MAX_SAFE_INTEGER ? undefined : v)));
})();

export async function analyseChart({ images, note, live }) {
  const raw = await generate({
    system: ANALYST,
    input: [
      ...pictures(images),
      ...(live ? [{ type: 'text', text: candleTable(live) }] : []),
      { type: 'text', text: `Analyse ${images.length === 1 ? 'this chart' : 'these charts'}.${note ? `\n\nTrader's note: ${note}` : ''}` },
    ],
    config: { max_output_tokens: 30000, thinking_level: 'medium' },
    each: 60_000,
    format: { type: 'text', mime_type: 'application/json', schema },
    read: (text) => {
      try {
        return Analysis.safeParse(JSON.parse(text)).data ?? null;
      } catch {
        return null;
      }
    },
  });
  for (const r of raw.readings) r.axis = [];
  return finishAnalysis(raw, images.map((m) => m.height));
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
  each: 20_000,
  read: (text) => text,
});

// Google's free plan has no web search, so this says so and gives no links.
const RESEARCHER = `You explain trading methods, traders and markets for a site used by traders. You cannot search the web here, so answer from what you know.

Separate what is documented from what is only claimed. Name the books, interviews, regulators or studies you are relying on when you are sure they exist. Never invent a source, a quote, a statistic or a web address. If you are not sure of something, or it may have changed recently, say so. Treat sellers of courses and signals as weak evidence, and say when no reliable performance evidence exists. Never promise a result.

Format: plain text only. Use lines starting with "## " for headings and "- " for bullets, with no other markup. Cover, where relevant: what it is, who uses it, the rules (setup, entry, stop, exit, position size), the markets and timeframes it suits, what the evidence says, and how it fails. Start directly with the write-up, and keep it under 600 words. If the question is not about trading or markets, say so in one sentence and stop.

${DERIV_FACTS}`;

export async function research(question) {
  const text = await generate({ system: RESEARCHER, input: question, config: { max_output_tokens: 12000, thinking_level: 'medium' }, read: (t) => t, each: 35_000 });
  return { text, cited: false, sources: [], searched: false };
}
