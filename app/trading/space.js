// The 3D view of the live chart. Drag to turn it, scroll to zoom. It is for getting a feel
// for the shape; exact prices are easier to read in 2D, which is also what the AI sees.
import * as THREE from 'three';
import { colours } from './chart.js';
import { ema } from '../../shared/trading/indicators.js';
import { price } from './ui.js';

const COUNT = 54;
const TALL = 24;
const still = matchMedia('(prefers-reduced-motion: reduce)');

export function spaceView(el, { onHover }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  el.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
  const sky = new THREE.HemisphereLight(0xffffff, 0x667080, 1.9);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-18, 44, 32);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 40, bottom: -20, far: 120 });
  scene.add(sky, sun);

  let group = null;
  let bodies, wicks, shape = [];
  let born = 0;
  let running = false;
  let turn = 0.34, lift = 0.24, zoom = 1, touched = false;

  function clear() {
    if (!group) return;
    scene.remove(group);
    group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.map?.dispose();
      o.material?.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
    group = null;
  }

  function label(text, color, height = 1.5) {
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    const font = '500 44px Inter, system-ui, sans-serif';
    g.font = font;
    c.width = Math.ceil(g.measureText(text).width) + 8;
    c.height = 60;
    g.font = font;
    g.fillStyle = color;
    g.textBaseline = 'middle';
    g.fillText(text, 4, 32);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
    s.center.set(0, 0.5);
    s.scale.set((height * c.width) / c.height, height, 1);
    return s;
  }

  function build(data, digits) {
    clear();
    const col = colours();
    group = new THREE.Group();
    scene.add(group);
    scene.background = new THREE.Color(col.panel);
    scene.fog = new THREE.Fog(col.panel, 150, 320);

    const bars = data.candles.slice(-COUNT);
    const closes = data.candles.map((c) => c.close);
    const lines = [[ema(closes, 20), col.accent], [ema(closes, 50), col.amber]].map(([v, c]) => [v.slice(-COUNT), c]);
    const all = [...bars.flatMap((b) => [b.low, b.high]), ...lines.flatMap(([v]) => v.filter((x) => x !== null))];
    const lo = Math.min(...all);
    const span = Math.max(...all) - lo || 1;
    const y = (p) => 1 + ((p - lo) / span) * TALL;
    const x = (i) => i - (bars.length - 1) / 2;
    const half = bars.length / 2 + 2;

    const box = new THREE.BoxGeometry(1, 1, 1);
    const finish = { roughness: 0.38, metalness: 0.08 };
    bodies = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial(finish), bars.length);
    wicks = new THREE.InstancedMesh(box.clone(), new THREE.MeshStandardMaterial(finish), bars.length);
    bodies.castShadow = wicks.castShadow = true;
    const up = new THREE.Color(col.up);
    const down = new THREE.Color(col.down);
    shape = bars.map((b, i) => {
      const c = b.close >= b.open ? up : down;
      bodies.setColorAt(i, c);
      wicks.setColorAt(i, c);
      return { bar: b, x: x(i), top: y(Math.max(b.open, b.close)), bottom: y(Math.min(b.open, b.close)), high: y(b.high), low: y(b.low) };
    });
    group.add(bodies, wicks);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    group.add(floor);

    const ink = new THREE.LineBasicMaterial({ color: col.line });
    const rule = (...pts) => group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p))), ink));
    for (let z = -9; z <= 9; z += 4.5) rule([-half, 0.01, z], [half, 0.01, z]);
    for (let i = 0; i < bars.length; i += 10) rule([x(i), 0.01, -9], [x(i), 0.01, 9]);
    for (let k = 0; k <= 4; k++) {
      const p = lo + (span * k) / 4;
      rule([-half, y(p), -9], [half, y(p), -9]);
      const s = label(price(p, digits), col.soft);
      s.position.set(half + 0.6, y(p), -9);
      group.add(s);
    }

    for (const [values, color] of lines) {
      const pts = values.flatMap((v, i) => (v === null ? [] : [new THREE.Vector3(x(i), y(v), 1.5)]));
      if (pts.length < 3) continue;
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 3, 0.16, 8), new THREE.MeshStandardMaterial({ color, roughness: 0.4 }));
      tube.castShadow = true;
      group.add(tube);
    }

    const last = bars.at(-1).close;
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 18), new THREE.MeshBasicMaterial({ color: col.accent, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false }));
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = y(last);
    group.add(sheet);
    const tag = label(price(last, digits), col.ink, 2);
    tag.position.set(half + 0.6, y(last), 4);
    group.add(tag);
  }

  // Candles rise from the floor one after another.
  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const flat = new THREE.Quaternion();
  let settled = false;
  function grow(now) {
    if (settled) return;
    settled = true;
    shape.forEach((s, i) => {
      const t = Math.min(1, Math.max(0, (now - born - i * 14) / 650));
      if (t < 1) settled = false;
      const k = Math.max(0.001, 1 - (1 - t) ** 3);
      const put = (mesh, a, b, w) => {
        mesh.setMatrixAt(i, m.compose(at.set(s.x, ((a + b) / 2) * k, 0), flat, scale.set(w, Math.max(0.12, (b - a) * k), w)));
      };
      put(bodies, s.bottom, s.top, 0.72);
      put(wicks, s.low, s.high, 0.14);
    });
    bodies.instanceMatrix.needsUpdate = wicks.instanceMatrix.needsUpdate = true;
    bodies.computeBoundingSphere();
    wicks.computeBoundingSphere();
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = el;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(el);

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    grow(now);
    const sway = touched || still.matches ? 0 : Math.sin((now - born) / 4200) * 0.22;
    // Far enough back to fit the width, with the price labels, on any shape of screen.
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const far = Math.max(50, (COUNT / 2 + 9) / (half * camera.aspect) + 12) * zoom;
    const a = turn + sway;
    camera.position.set(Math.sin(a) * Math.cos(lift) * far + 2, 11 + Math.sin(lift) * far, Math.cos(a) * Math.cos(lift) * far);
    camera.lookAt(2, 11, 0);
    renderer.render(scene, camera);
  }

  const ray = new THREE.Raycaster();
  const point = new THREE.Vector2();
  let drag = null;
  const c = renderer.domElement;
  c.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; touched = true; c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointerup', () => { drag = null; });
  c.addEventListener('pointercancel', () => { drag = null; });
  c.addEventListener('pointerleave', () => onHover(null));
  c.addEventListener('pointermove', (e) => {
    if (drag) {
      turn -= (e.clientX - drag[0]) * 0.006;
      lift = Math.min(1.35, Math.max(0.02, lift + (e.clientY - drag[1]) * 0.005));
      drag = [e.clientX, e.clientY];
      return;
    }
    if (!group) return;
    const r = c.getBoundingClientRect();
    ray.setFromCamera(point.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const hit = ray.intersectObjects([bodies, wicks])[0];
    onHover(hit ? shape[hit.instanceId].bar : null);
  });
  c.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom = Math.min(1.8, Math.max(0.4, zoom * (1 + e.deltaY * 0.001)));
  }, { passive: false });

  return {
    show(data, digits, animate) {
      build(data, digits);
      born = performance.now() - (animate && !still.matches ? 0 : 1e5);
      settled = false;
      if (!running) {
        running = true;
        resize();
        requestAnimationFrame(frame);
      }
    },
    stop() { running = false; },
  };
}
