// The interactive chart, built on TradingView's open-source Lightweight Charts.
import { createChart, CandlestickSeries, HistogramSeries, LineSeries, LineStyle } from 'lightweight-charts';
import { bollinger, ema, macd, rsi } from './indicators.js';
import { $, places } from './ui.js';

// Canvas needs real colours, so each CSS variable is resolved through an element.
export function colours() {
  const probe = $('app').appendChild(document.createElement('i'));
  const get = (name) => {
    probe.style.color = `var(--${name})`;
    return getComputedStyle(probe).color;
  };
  const out = Object.fromEntries(['panel', 'line', 'ink', 'soft', 'accent', 'up', 'down', 'amber', 'violet'].map((n) => [n, get(n)]));
  probe.remove();
  return out;
}
const fade = (rgb, a) => rgb.replace(/^rgb\((.+)\)$/, `rgba($1, ${a})`);
const FONT = 'Inter, system-ui, sans-serif';

export const studies = { ema: 'EMA', bands: 'Bands', rsi: 'RSI', macd: 'MACD' };

export function chartView(el, { onHover }) {
  let data = null;
  let on = new Set();
  let col = colours();
  let overlays = []; // { series, points }

  const chart = createChart(el, { autoSize: true });
  const main = chart.addSeries(CandlestickSeries, { borderVisible: false });

  function paint() {
    col = colours();
    chart.applyOptions({
      layout: { background: { color: col.panel }, textColor: col.soft, fontFamily: FONT, fontSize: 13, panes: { separatorColor: col.line, separatorHoverColor: fade(col.accent, 0.3) } },
      grid: { vertLines: { color: fade(col.line, 0.45) }, horzLines: { color: fade(col.line, 0.45) } },
      crosshair: { mode: 0, vertLine: { color: col.soft, labelBackgroundColor: col.accent }, horzLine: { color: col.soft, labelBackgroundColor: col.accent } },
      rightPriceScale: { borderColor: col.line },
      timeScale: { borderColor: col.line, timeVisible: true, secondsVisible: false, rightOffset: 6 },
    });
    main.applyOptions({ upColor: col.up, downColor: col.down, wickUpColor: col.up, wickDownColor: col.down });
  }

  const times = () => data.candles.map((c) => c.time / 1000);
  const line = (values) => { const t = times(); return values.flatMap((value, i) => (value === null ? [] : [{ time: t[i], value }])); };
  const closes = () => data.candles.map((c) => c.close);

  function rebuild() {
    overlays.forEach((o) => chart.removeSeries(o.series));
    overlays = [];
    if (!data) return;
    const quiet = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, lineWidth: 2, priceFormat: main.options().priceFormat };
    const add = (type, options, pane, points) => {
      const series = chart.addSeries(type, { ...quiet, ...options }, pane);
      overlays.push({ series, points });
      return series;
    };
    if (data.candles.some((c) => c.volume)) {
      add(HistogramSeries, { priceScaleId: 'volume', priceFormat: { type: 'volume' } }, 0, () => data.candles.map((c) => ({
        time: c.time / 1000, value: c.volume ?? 0, color: fade(c.close >= c.open ? col.up : col.down, 0.3),
      }))).priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    }
    if (on.has('ema')) {
      add(LineSeries, { color: col.accent }, 0, () => line(ema(closes(), 20)));
      add(LineSeries, { color: col.amber }, 0, () => line(ema(closes(), 50)));
    }
    if (on.has('bands')) {
      for (const k of ['upper', 'lower']) add(LineSeries, { color: col.violet, lineWidth: 1 }, 0, () => line(bollinger(closes())[k]));
    }
    let pane = 0;
    if (on.has('rsi')) {
      pane += 1;
      const s = add(LineSeries, { color: col.violet, lastValueVisible: true, title: 'RSI 14', priceFormat: { type: 'price', precision: 1, minMove: 0.1 }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 15, maxValue: 85 } }) }, pane, () => line(rsi(closes())));
      for (const p of [30, 70]) s.createPriceLine({ price: p, color: col.soft, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: '' });
    }
    if (on.has('macd')) {
      pane += 1;
      add(HistogramSeries, {}, pane, () => line(macd(closes()).hist).map((p) => ({ ...p, color: fade(p.value >= 0 ? col.up : col.down, 0.55) })));
      add(LineSeries, { color: col.accent, title: 'MACD', lastValueVisible: true }, pane, () => line(macd(closes()).line));
      add(LineSeries, { color: col.amber }, pane, () => line(macd(closes()).signal));
    }
    chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 4 : 1));
    overlays.forEach((o) => o.series.setData(o.points()));
  }

  const bar = (c) => ({ time: c.time / 1000, open: c.open, high: c.high, low: c.low, close: c.close });
  chart.subscribeCrosshairMove((p) => onHover(p.time ? p.seriesData.get(main) ?? null : null));
  paint();

  return {
    // A new market or timeframe.
    show(next) {
      data = next;
      const precision = places(data.candles.at(-1).close, data.digits);
      main.applyOptions({ priceFormat: { type: 'price', precision, minMove: 10 ** -precision } });
      main.setData(data.candles.map(bar));
      main.priceScale().applyOptions({ autoScale: true });
      rebuild();
      const n = data.candles.length;
      chart.timeScale().setVisibleLogicalRange({ from: n - (el.clientWidth < 600 ? 60 : 130), to: n + 6 });
    },
    // New prices for the same chart. Zoom and position stay as they are.
    update(next) {
      const from = data.candles.at(-1).time;
      data = next;
      data.candles.filter((c) => c.time >= from).forEach((c) => main.update(bar(c)));
      overlays.forEach((o) => o.series.setData(o.points()));
    },
    studies(set) {
      on = new Set(set);
      rebuild();
    },
    repaint() {
      paint();
      rebuild();
    },
    // The chart as a PNG with its name and legend written on top, for the analysis. scale holds
    // the prices at the top and bottom edge, so a plan can be drawn on it exactly.
    picture() {
      const shot = chart.takeScreenshot();
      const ratio = shot.width / el.clientWidth;
      const top = Math.round(34 * ratio);
      const c = document.createElement('canvas');
      c.width = shot.width;
      c.height = shot.height + top;
      const g = c.getContext('2d');
      g.fillStyle = col.panel;
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(shot, 0, top);
      g.textBaseline = 'middle';
      let x = 12 * ratio;
      const write = (text, color, weight) => {
        g.font = `${weight} ${15 * ratio}px ${FONT}`;
        g.fillStyle = color;
        g.fillText(text, x, top / 2);
        x += g.measureText(text).width + 16 * ratio;
      };
      write(`${data.symbol}, ${data.frame}`, col.ink, 600);
      if (on.has('ema')) {
        write('EMA 20', col.accent, 500);
        write('EMA 50', col.amber, 500);
      }
      if (on.has('bands')) write('Bollinger Bands 20, 2', col.violet, 500);
      const perPixel = (main.coordinateToPrice(0) - main.coordinateToPrice(100)) / 100;
      const edge = main.coordinateToPrice(0) + (top / ratio) * perPixel;
      return {
        url: c.toDataURL('image/png'), width: c.width, height: c.height, name: `${data.symbol}, ${data.frame}`, timeframe: data.frame,
        market: { symbol: data.id, frame: data.frame }, scale: { top: edge, bottom: edge - (c.height / ratio) * perPixel },
      };
    },
  };
}
