// The main page: drop in screenshots, get the trade explained.
import { $, host, go, h, call, keep, remember, post } from './ui.js';
import { setStrict, strictSearch, showAnalysis, showMessage, showQuick, showReading, showScan, showScanning } from './analysis.js';

const MAX = 4;
const frames = ['Timeframe: read it for me', '1m', '5m', '15m', '30m', '1h', '2h', '4h', '1D', '1W', '1M'];
let shots = []; // { url, width, height, timeframe, name, market? }
let ready = false;
let offReason = '';
let busy = false;
let turn = 0; // a newer request takes over the page, and older answers are dropped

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

// The first look only reads names and prices, so a small copy is enough and costs little data.
const small = (list) => Promise.all(list.map(async (s) => {
  const img = new Image();
  img.src = s.url;
  await img.decode();
  const scale = Math.min(1, 1500 / Math.max(s.width, s.height));
  const c = document.createElement('canvas');
  c.width = Math.round(s.width * scale);
  c.height = Math.round(s.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.8);
  return { data: url.slice(url.indexOf(',') + 1), width: c.width, height: c.height, timeframe: s.timeframe };
}));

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
  $('go').textContent = busy ? 'Plero is on it' : 'Ask Plero to check it';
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
  const mine = ++turn;
  busy = true;
  showShots();
  $('scan-go').disabled = false;
  showReading(sent);
  try {
    const [images, look] = await Promise.all([pack(sent), small(sent)]);
    const market = sent.length === 1 ? sent[0].market : undefined;
    let early = null; // the pictures, once they are on the page
    let finished = false;
    const full = () => post('/api/trading/analyse', { images, note: $('note').value, market });
    const ask = (a) => (history, question) => post('/api/trading/ask', { images, analysis: { ...a, charts: undefined, today: undefined }, history, question });
    // Both are asked at once. The quick one only reads the market, so the pictures come in seconds.
    const quick = post('/api/trading/quick', { images: look, market }).then((q) => {
      if (mine === turn && !finished && q.is_chart && q.action) early = showQuick(q, sent);
    }, () => {}); // the full answer brings its own pictures
    const write = async () => {
      try {
        const a = await full();
        finished = true;
        if (mine !== turn) return;
        if (early) early.fill(a, ask(a));
        else showAnalysis(a, sent, { ask: ask(a) });
      } catch (err) {
        if (!early) await quick;
        finished = true;
        if (mine !== turn) return;
        if (early) early.fail(err.message, write);
        else showMessage('The reading did not finish', `${err.message} You can also choose your market from the list above, which does not need a screenshot.`);
      }
    };
    await write();
  } catch (err) {
    if (mine === turn) showMessage('The reading did not finish', err.message);
  }
  if (mine !== turn) return;
  busy = false;
  showShots();
}

// A market chosen from the list, with no screenshot.
async function scan() {
  const mine = ++turn;
  const list = $('scan-market');
  const symbol = list.value;
  keep('scan', symbol);
  busy = false; // a screenshot that was still being read is dropped
  $('scan-go').disabled = true;
  showShots();
  showScanning(list.selectedOptions[0].textContent);
  try {
    const a = await call(`/api/trading/scan?symbol=${encodeURIComponent(symbol)}`);
    if (mine === turn) showScan(a, scan);
  } catch (err) {
    if (mine === turn) showMessage('The market could not be checked', err.message);
  }
  if (mine !== turn) return;
  busy = false;
  $('scan-go').disabled = false;
  showShots();
}

// Every tested market at once, for a trade that passes all the strict checks.
async function search() {
  const mine = ++turn;
  busy = false;
  $('scan-go').disabled = false;
  showShots();
  await strictSearch(() => mine !== turn);
}

// The short list is there at once. The full one replaces it when it arrives.
async function fillMarkets() {
  try {
    const { groups } = await call('/api/trading/markets');
    const list = $('scan-market');
    const was = remember('scan', 'deriv:frxXAUUSD');
    const first = ['deriv:frxXAUUSD', 'deriv:frxEURUSD', 'deriv:frxGBPUSD', 'deriv:R_75', 'deriv:BOOM1000', 'deriv:CRASH1000', 'deriv:cryBTCUSD'];
    const all = groups.flatMap((g) => g.symbols);
    list.replaceChildren(h('optgroup', { label: 'Popular' }, first.map((id) => all.find((s) => s.id === id)).filter(Boolean).map((s) => h('option', { value: s.id }, s.name))),
      ...groups.filter((g) => g.frames.includes('1h') && g.frames.includes('4h') && g.frames.includes('15m')).map((g) => h('optgroup', { label: g.name }, g.symbols.map((s) => h('option', { value: s.id }, s.name)))));
    list.value = was;
    if (!list.value) list.selectedIndex = 0;
  } catch { /* the short list still works */ }
}

// The live chart page hands its picture over to be analysed like any screenshot.
export function analyseShot(shot) {
  if (busy) return;
  $('scan-go').disabled = false;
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
  $('scan').addEventListener('submit', (e) => { e.preventDefault(); scan(); });
  $('strict').checked = remember('strict', false) === true;
  $('strict').addEventListener('change', (e) => setStrict(e.target.checked));
  $('strict-go').addEventListener('click', search);
  fillMarkets();
  // The search box picks from the list, so a market can be found by typing part of its name.
  const find = $('scan-find');
  const choose = () => {
    const words = find.value.trim().toLowerCase().replace(/[\s/._-]+/g, '');
    const list = $('scan-market');
    const options = [...list.options];
    const hits = words ? options.filter((o) => o.textContent.toLowerCase().replace(/[\s/._-]+/g, '').includes(words) || o.value.toLowerCase().includes(words)) : options;
    for (const o of options) o.hidden = words ? !hits.includes(o) : false;
    if (hits.length) list.value = hits[0].value;
    $('scan-count').textContent = !words ? '' : hits.length ? `${hits.length} ${hits.length === 1 ? 'market' : 'markets'} found. Showing ${hits[0].textContent}.` : 'No market with that name. Try another word, such as gold or volatility.';
    $('scan-go').disabled = Boolean(words) && !hits.length;
  };
  find.addEventListener('input', choose);
  $('scan-market').addEventListener('change', () => { find.value = ''; choose(); });
  void here;
  showShots();
}
