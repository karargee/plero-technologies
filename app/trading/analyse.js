// The main page: drop in screenshots, get the trade explained.
import { $, host, go, h, post } from './ui.js';
import { showAnalysis, showMessage } from './analysis.js';

const MAX = 4;
const frames = ['Timeframe: read it for me', '1m', '5m', '15m', '30m', '1h', '2h', '4h', '1D', '1W', '1M'];
let shots = []; // { url, width, height, timeframe, name, scale?, market? }
let ready = false;
let offReason = '';
let busy = false;

function hint(text, bad) {
  $('hint').textContent = text;
  $('hint').className = bad ? 'hint error' : 'hint';
}

// Shrinks large screenshots so they upload quickly and stay inside the API limits.
async function prepare(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Use a PNG, JPEG or WebP image.');
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('That image could not be opened.'); }
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  let url = c.toDataURL('image/png');
  if (url.length > 4_500_000) url = c.toDataURL('image/jpeg', 0.9);
  if (url.length > 4_500_000) url = c.toDataURL('image/jpeg', 0.7);
  return { url, width: c.width, height: c.height, timeframe: '', name: file.name || 'Pasted image' };
}

// The host accepts about 4.5 MB per request, shared between all the screenshots.
async function pack(list) {
  const room = Math.floor(3_900_000 / list.length);
  return Promise.all(list.map(async (s) => {
    let { url } = s;
    if (url.length > room) {
      const img = new Image();
      img.src = s.url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = s.width;
      c.height = s.height;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      for (const quality of [0.9, 0.75, 0.6, 0.45, 0.3]) {
        url = c.toDataURL('image/jpeg', quality);
        if (url.length <= room) break;
      }
      if (url.length > room) throw new Error('Those screenshots are too large. Remove one and try again.');
    }
    return { data: url.slice(url.indexOf(',') + 1), width: s.width, height: s.height, timeframe: s.timeframe };
  }));
}

function showShots() {
  $('drop').classList.toggle('some', shots.length > 0);
  $('shots').replaceChildren(...shots.map((s, i) => h('figure', { class: 'shot' },
    h('img', { src: s.url, alt: `Screenshot ${i + 1}: ${s.name}` }),
    h('figcaption', {},
      h('select', { 'aria-label': `Timeframe of screenshot ${i + 1}`, onchange: (e) => { s.timeframe = e.target.selectedIndex ? e.target.value : ''; } },
        frames.map((f, k) => h('option', { selected: k ? f === s.timeframe : !s.timeframe }, f))),
      h('button', { class: 'btn', type: 'button', disabled: busy, onclick: () => { shots = shots.filter((x) => x !== s); showShots(); } }, 'Remove')))));
  $('pick').textContent = shots.length ? 'Add another timeframe' : 'Choose screenshots';
  $('pick').hidden = shots.length >= MAX;
  $('go').disabled = busy || !shots.length;
  $('go').textContent = busy ? 'Analysing' : 'Analyse my trade';
}

async function add(files) {
  if (busy || !files.length) return;
  go('analyse');
  try {
    for (const file of files) {
      if (shots.length >= MAX) throw new Error(`Up to ${MAX} screenshots at a time.`);
      shots.push(await prepare(file));
    }
    hint(shots.length === 1 ? 'Add the same market on a higher or lower timeframe for a fuller reading, or analyse it now.' : 'Use the same market in every screenshot.');
  } catch (err) {
    hint(err.message, true);
  }
  showShots();
}

async function run() {
  if (busy || !shots.length) return;
  if (!ready) {
    hint(`${offReason} The strategies, journal and chart all work.`, true);
    return;
  }
  const sent = [...shots];
  busy = true;
  showShots();
  showMessage('Reading your trade', `Looking at ${sent.length === 1 ? 'your screenshot' : `${sent.length} timeframes`} and checking every strategy. This can take a minute or two.`, true);
  try {
    const images = await pack(sent);
    const a = await post('/api/trading/analyse', { images, note: $('note').value, market: sent.length === 1 ? sent[0].market : undefined });
    showAnalysis(a, sent, {
      ask: (history, question) => post('/api/trading/ask', { images, analysis: a, history, question }),
    });
  } catch (err) {
    showMessage('The analysis did not finish', err.message);
  }
  busy = false;
  showShots();
}

// The live chart page hands its picture over to be analysed like any screenshot.
export function analyseShot(shot) {
  if (busy) return;
  shots = [shot];
  go('analyse');
  showShots();
  run();
}

export function analyseReady(on, reason = '') {
  offReason = reason;
  ready = on;
}

export function setupAnalyse() {
  const here = () => host.isConnected; // these listeners outlive the page
  $('file').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; add(files); });
  $('ask-ai').addEventListener('submit', (e) => { e.preventDefault(); run(); });
  addEventListener('paste', (e) => {
    if (!here()) return;
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); add(files); }
  });
  // Accept drops anywhere, so a near miss does not navigate away from the page.
  addEventListener('dragover', (e) => { if (!here()) return; e.preventDefault(); $('drop').classList.add('over'); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
  addEventListener('drop', (e) => { if (!here()) return; e.preventDefault(); $('drop').classList.remove('over'); add([...e.dataTransfer.files]); });
  showShots();
}
