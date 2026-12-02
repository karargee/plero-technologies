// Google Gemini is used on its free plan, so the site sets no limit on it. Claude charges for every
// request, so with Claude none is sent without passing a daily limit.
// The counts live in Supabase (supabase/003_ai_usage.sql) because the host runs many short-lived
// copies of the server, and a count kept in memory would not be shared between them.
import { createHash } from 'node:crypto';
import { getRequestHeader, getRequestIP } from 'h3';
import { useRuntimeConfig } from '#imports';
import { UserError } from '../../shared/trading/errors.js';
import { allowedIn, provider } from './ai.js';

const headers = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });

function settings(event) {
  const cfg = useRuntimeConfig(event);
  return {
    url: (cfg.public.supabaseUrl || '').replace(/\/+$/, ''),
    key: cfg.supabaseServiceKey || '',
    perVisitor: Number(cfg.aiPerVisitor) || 0,
    perSite: Number(cfg.aiPerSite) || 0,
  };
}

async function count({ url, key }, visitor, perVisitor, perSite) {
  const res = await fetch(`${url}/rest/v1/rpc/use_ai`, {
    method: 'POST',
    headers: { ...headers(key), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_visitor: visitor, p_visitor_max: perVisitor, p_site_max: perSite }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Supabase use_ai failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

const country = (event) => getRequestHeader(event, 'x-vercel-ip-country');
const off = () => new UserError('The AI reader is not switched on yet. Please check back soon.', 503);

/** Lets an AI request through, or explains why it cannot be made. With Claude, if counting fails nothing is sent. */
export async function spend(event) {
  const s = settings(event);
  if (!provider()) throw off();
  if (!allowedIn(country(event))) throw new UserError('The AI tools are not available in your country.', 403);
  if (provider() === 'gemini') return;
  if (!s.key) throw off();
  // A one-way code that changes daily, so no visitor's address is ever stored.
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const visitor = createHash('sha256').update(`${day} ${ip} ${s.key}`).digest('hex').slice(0, 32);
  let answer;
  try {
    answer = await count(s, visitor, s.perVisitor, s.perSite);
  } catch (err) {
    console.error('[trading]', err);
    throw off();
  }
  if (answer === 'visitor') throw new UserError(`You have used your ${s.perVisitor} AI requests for today. Come back tomorrow.`, 429);
  if (answer !== 'ok') throw new UserError('The AI reader has reached its limit for today. Come back tomorrow.', 429);
}

let checked = { until: 0, counting: false };

/** Whether the AI tools can run, and which setup step is missing if not. */
export async function aiStatus(event) {
  const s = settings(event);
  const here = allowedIn(country(event));
  if (provider() === 'gemini') return { ready: here, ai: 'gemini', here, perDay: null, missing: [] };
  if (s.key && checked.until < Date.now()) {
    // A site limit of zero always answers "site" and counts nothing.
    const counting = await count(s, 'check', 0, 0).then((a) => a === 'site', () => false);
    checked = { until: Date.now() + 60_000, counting };
  }
  const missing = [!provider() && 'ai-key', !s.key && 'supabase-key', s.key && !checked.counting && 'usage-table'].filter(Boolean);
  return { ready: !missing.length && here, ai: provider(), here, perDay: s.perVisitor, missing };
}
