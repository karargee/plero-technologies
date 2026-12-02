// The research page: ask, read, keep.
import { $, h, post, keep, remember, deleteButton, pleroAtWork } from './ui.js';

const ideas = [
  'How do interest rates move EUR/USD and gold?',
  'What does research say about moving average crossovers in forex?',
  'How do Deriv Boom and Crash indices work, and what are the risks?',
  'How much of my account should I risk on one trade?',
];

const safeUrl = (u) => (/^https?:\/\//i.test(u) ? u : undefined);
const link = (s, text) => h('a', { href: safeUrl(s.url), target: '_blank', rel: 'noopener noreferrer', title: s.title }, text);

// Plain text with "## " headings, "- " bullets and [[n]] source markers.
export function prose(text, sources) {
  const inline = (line) => line.replaceAll('**', '').split(/(\[\[\d+\]\])/).map((part) => {
    const n = part.match(/^\[\[(\d+)\]\]$/)?.[1];
    return n && sources[n - 1] ? link(sources[n - 1], ` [${n}]`) : part;
  });
  const out = [];
  let list = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('- ')) {
      if (!list) out.push((list = h('ul')));
      list.append(h('li', {}, inline(line.slice(2))));
      continue;
    }
    if (line) list = null;
    if (/^#+ /.test(line)) out.push(h('h3', {}, inline(line.replace(/^#+ /, ''))));
    else if (line) out.push(h('p', {}, inline(line)));
  }
  return out;
}

function noteItem(n, open) {
  const el = h('details', { class: 'note', open }, h('summary', {}, n.question),
    h('div', { class: 'body' },
      h('p', { class: 'hint' }, `Researched ${new Date(n.date).toLocaleDateString([], { dateStyle: 'long' })}`),
      n.searched === false && h('p', { class: 'hint' }, 'Written from general knowledge, without a live web search. Check anything important before you rely on it.'),
      prose(n.text, n.sources),
      n.sources.length > 0 && [h('h3', {}, n.cited ? 'Sources' : 'Pages found in the search'), h('ol', {}, n.sources.map((s) => h('li', {}, link(s, s.title))))],
      deleteButton(() => { keep('research', remember('research', []).filter((x) => x.id !== n.id)); el.remove(); })));
  return el;
}

export function researchReady(ready, reason = '') {
  $('askGo').disabled = !ready;
  $('askStatus').textContent = ready ? '' : reason;
}

export function setupResearch() {
  $('ideas').append(...ideas.map((q) => h('button', { class: 'btn', type: 'button', onclick: () => { $('question').value = q; $('question').focus(); } }, q)));
  $('ask').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('askGo').disabled = true;
    $('askStatus').className = 'hint';
    $('askStatus').replaceChildren(pleroAtWork('Plero is on it. This can take a minute or two.'));
    try {
      const n = await post('/api/trading/research', { question: $('question').value });
      const saved = keep('research', [n, ...remember('research', [])].slice(0, 50));
      $('notes').prepend(noteItem(n, true));
      $('question').value = '';
      $('askStatus').textContent = saved ? 'Saved below, in this browser.' : 'Shown below. This browser is blocking storage, so copy it if you want to keep it.';
    } catch (err) {
      $('askStatus').className = 'hint error';
      $('askStatus').textContent = err.message;
    }
    $('askGo').disabled = false;
  });
  $('notes').append(...remember('research', []).map((n) => noteItem(n, false)));
}
