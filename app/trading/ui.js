// Small helpers shared by every trading page.
import css from './style.css?inline';
import html from './view.html?raw';

// The tools live in one element with its own styles (a shadow root), so the site's CSS and the
// tools' CSS cannot affect each other. The element is kept when the visitor leaves the page, so
// their screenshots and results are still there when they come back.
export const host = document.createElement('div');
export const root = host.attachShadow({ mode: 'open' });
root.innerHTML = `<style>${css}</style>${html}`;
export const $ = (id) => root.getElementById(id);

let navigate = () => {};
export const onNavigate = (fn) => { navigate = fn; };
export const go = (page) => navigate(page);

// Builds elements with text only, so nothing from the API or the web is ever parsed as HTML.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false || v === null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false && x !== ''));
  return el;
}

export function svg(tag, props = {}, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
  el.append(...kids.flat(3));
  return el;
}

export async function call(url, options) {
  let res;
  try {
    // Reading is safe to repeat, so a dropped connection or a short server hiccup gets one more try.
    res = await fetch(url, options).catch((err) => { if (options) throw err; return null; });
    if (!options && (!res || res.status === 502 || res.status === 503)) {
      await new Promise((ok) => setTimeout(ok, 900));
      res = await fetch(url);
    }
  } catch {
    throw new Error('Could not connect. Check your internet and try again.');
  }
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (res.status === 504) throw new Error(body.error || 'That took too long. Please try again, with fewer screenshots or a narrower question.');
  if (res.status === 413) throw new Error('Those screenshots are too large. Remove one and try again.');
  if (!res.ok) throw new Error(body.error || 'Something went wrong. Please try again.');
  return body;
}
export const post = (url, data) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

// The Plero logo with its ring turning, shown whenever Plero is working on something.
export const pleroAtWork = (text) => h('div', { class: 'at-work', role: 'status' },
  svg('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true' },
    svg('circle', { class: 'orbit', cx: 32, cy: 32, r: 29, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-dasharray': '46 136' }),
    svg('circle', { cx: 32, cy: 32, r: 23, fill: '#2e2c7c' }), svg('circle', { cx: 32, cy: 32, r: 16, fill: '#f1f1f6' }),
    svg('path', { fill: '#26246b', 'fill-rule': 'evenodd', d: 'M26.5 23h6.8a6 6 0 0 1 0 12h-2.8v6.5h-4zm4 3.6v4.8h2.6a2.4 2.4 0 0 0 0-4.8z' })),
  h('span', {}, text));

export function download(file) {
  const url = URL.createObjectURL(file);
  const link = h('a', { href: url, download: file.name });
  $('app').append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Parts of the page slide in as they are scrolled to. Without support they are simply there.
const arriving = new IntersectionObserver((list) => {
  for (const e of list) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('here');
    arriving.unobserve(e.target);
  }
}, { rootMargin: '0px 0px -8% 0px' });
export const arrive = (els) => [...els].forEach((el) => { el.classList.add('arrive'); arriving.observe(el); });

export const places = (n, digits) => digits ?? (n >= 1000 ? 2 : n >= 1 ? 4 : 6);
export const price = (n, digits) => (digits === undefined
  ? n.toLocaleString('en-US', n >= 1 ? { minimumFractionDigits: 2, maximumFractionDigits: n >= 1000 ? 2 : 5 } : { maximumSignificantDigits: 6 })
  : n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
export const signed = (n, d = 2, unit = '') => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(d)}${unit}`;
export const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const kv = (pairs) => h('dl', { class: 'kv' }, pairs.map(([k, v, cls]) => h('div', {}, h('dt', {}, k), h('dd', { class: cls }, String(v)))));

// Everything a visitor saves stays in their own browser. The rest works the same if storage is blocked.
export function remember(key, fallback) {
  try { return JSON.parse(localStorage.getItem(`plero-trading:${key}`)) ?? fallback; } catch { return fallback; }
}
export function keep(key, value) {
  try {
    localStorage.setItem(`plero-trading:${key}`, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// Deleting takes two presses.
export function deleteButton(remove) {
  let sure = false;
  return h('button', {
    class: 'btn', type: 'button',
    onclick: (e) => {
      const b = e.currentTarget;
      if (!sure) {
        sure = true;
        b.textContent = 'Confirm';
        return;
      }
      try {
        remove();
      } catch (err) {
        b.textContent = err.message;
      }
    },
  }, 'Delete');
}

/* Position size, shared by the setups and the planner. */
export const size = { account: 10000, risk: 1, ...remember('size', {}) };
const fiat = /^(USD|EUR|GBP|JPY|CHF|AUD|CAD|NZD|MXN|PLN)\/(USD|EUR|GBP|JPY|CHF|AUD|CAD|NZD|MXN|PLN)$/;
export function position(market, distance) {
  const cash = (size.account * size.risk) / 100;
  if (!(cash > 0) || !(distance > 0)) return null;
  const raw = cash / distance;
  const units = raw >= 100 ? Math.floor(raw) : Math.floor(raw * 1e4) / 1e4;
  const pair = fiat.exec(market ?? '');
  return {
    cash, units,
    lots: pair ? units / 100000 : null,
    currency: pair?.[2] ?? null,
    text: `${units.toLocaleString('en-US', { maximumFractionDigits: 4 })} units${pair ? ` (${(units / 100000).toFixed(2)} standard lots)` : ''}`,
  };
}
