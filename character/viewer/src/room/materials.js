// Procedural PBR textures (colour, normal, roughness/metalness) and the physical description of each material.
import * as THREE from 'three';

function hash(x, y, s) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, s, per) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, w = (a) => ((a % per) + per) % per;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(w(xi), w(yi), s), b = hash(w(xi + 1), w(yi), s), c = hash(w(xi), w(yi + 1), s), d = hash(w(xi + 1), w(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// tileable fractal noise over the unit square; px/py set the base period per axis
function fbm(x, y, s, oct = 5, px = 4, py = px) {
  let f = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) { f += a * vnoise(x * px, y * py, s + o * 17, Math.max(px, py)); n += a; a *= 0.5; px *= 2; py *= 2; }
  return f / n;
}
const sat = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// fn(u, v) -> [r, g, b, height, roughness, metalness], all 0..1
function bake(size, fn, { bump = 2, repeat = [1, 1], aniso = 8 } = {}) {
  const N = size * size, col = new Uint8ClampedArray(N * 4), orm = new Uint8ClampedArray(N * 4), nrm = new Uint8ClampedArray(N * 4), H = new Float32Array(N);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const o = fn(x / size, y / size);
    col[i * 4] = o[0] * 255; col[i * 4 + 1] = o[1] * 255; col[i * 4 + 2] = o[2] * 255; col[i * 4 + 3] = 255;
    H[i] = o[3]; orm[i * 4] = 255; orm[i * 4 + 1] = o[4] * 255; orm[i * 4 + 2] = (o[5] || 0) * 255; orm[i * 4 + 3] = 255;
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * bump * size / 256, dy = (at(x, y + 1) - at(x, y - 1)) * bump * size / 256, l = 1 / Math.hypot(dx, dy, 1);
    nrm[i * 4] = (-dx * l * 0.5 + 0.5) * 255; nrm[i * 4 + 1] = (dy * l * 0.5 + 0.5) * 255; nrm[i * 4 + 2] = (l * 0.5 + 0.5) * 255; nrm[i * 4 + 3] = 255;
  }
  const tex = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.anisotropy = aniso;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  const o = tex(orm, false);
  return { map: tex(col, true), normalMap: tex(nrm, false), roughnessMap: o, metalnessMap: o };
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

const TEX = {
  concrete: (S) => bake(S, (u, v) => {
    const n = fbm(u, v, 1, 6, 4), n2 = fbm(u, v, 9, 4, 16), stain = smooth(0.5, 0.72, fbm(u, v, 31, 4, 3)), wet = smooth(0.56, 0.66, fbm(u, v, 77, 3, 2));
    const jx = Math.abs(((u * 2) % 1) - 0.5), jy = Math.abs(((v * 2) % 1) - 0.5), joint = 1 - smooth(0.0, 0.006, Math.min(0.5 - jx, 0.5 - jy));
    const crack = 1 - smooth(0.0, 0.006, Math.abs(fbm(u, v, 55, 4, 3) - 0.5)) * 1;
    const speck = hash(Math.floor(u * S), Math.floor(v * S), 3);
    let g = 0.36 + 0.2 * (n - 0.5) + 0.07 * (n2 - 0.5) + 0.03 * (speck - 0.5);
    g *= 1 - 0.42 * stain; g *= 1 - 0.55 * joint; g *= 1 - 0.3 * crack * smooth(0.45, 0.6, n);
    const h = 0.5 + 0.25 * (n2 - 0.5) + 0.05 * (speck - 0.5) - 0.5 * joint - 0.22 * crack * smooth(0.45, 0.6, n);
    return [g * 1.02, g, g * 0.95, h, mix(0.82, 0.22, wet * (1 - joint)) + 0.1 * (n2 - 0.5), 0];
  }, { bump: 2.2 }),
  brick: (S) => bake(S, (u, v) => {
    const rows = 12, cols = 5, r = Math.floor(v * rows), fu = (u * cols + (r % 2) * 0.5) % 1, fv = (v * rows) % 1, id = hash(Math.floor(u * cols + (r % 2) * 0.5) % cols, r, 5);
    const m = Math.min(smooth(0, 0.035, fu) * smooth(0, 0.035, 1 - fu), smooth(0, 0.09, fv) * smooth(0, 0.09, 1 - fv));
    const n = fbm(u, v, 12, 5, 8), grime = smooth(0.45, 0.8, fbm(u, v, 40, 4, 3));
    const chip = smooth(0.62, 0.7, fbm(u, v, 91, 3, 14));
    let b = 0.74 + 0.16 * (id - 0.5) + 0.14 * (n - 0.5); b = mix(b, 0.42, chip * 0.8);
    const c = [b * 0.95, b * 0.93, b * 0.88].map((x, i) => mix([0.33, 0.31, 0.29][i], x, m) * (1 - 0.4 * grime));
    return [c[0], c[1], c[2], 0.25 + 0.55 * m + 0.15 * (n - 0.5) - 0.12 * chip, mix(0.95, 0.68, m) + 0.1 * (n - 0.5), 0];
  }, { bump: 2.6 }),
  wood: (S) => bake(S, (u, v) => {
    const warp = fbm(u, v, 3, 3, 2, 3) * 0.12, g = fbm(u * 1 + warp * 0.3, v + warp, 7, 5, 2, 40), fine = fbm(u, v, 21, 3, 6, 160), ring = 0.5 + 0.5 * Math.sin((v * 22 + g * 5 + warp * 20) * Math.PI);
    const kn = Math.hypot(((u * 2 + 0.3) % 1) - 0.5, (((v * 3 + 0.6) % 1) - 0.5) * 1.6), knot = 1 - smooth(0.02, 0.07, kn + 0.03 * g);
    let t = 0.55 * g + 0.25 * ring + 0.2 * fine; t = mix(t, 0.12, knot * 0.8);
    const c = [mix(0.5, 0.86, t), mix(0.34, 0.66, t), mix(0.19, 0.42, t)];
    return [c[0], c[1], c[2], 0.5 + 0.35 * (fine - 0.5) + 0.25 * (ring - 0.5) - 0.2 * knot, 0.78 - 0.15 * t, 0];
  }, { bump: 1.6 }),
  metal: (S) => bake(S, (u, v) => {
    const n = fbm(u, v, 2, 5, 5), rust = smooth(0.6, 0.72, fbm(u, v, 60, 5, 4) + 0.15 * (n - 0.5)), scr = smooth(0.88, 0.93, fbm(u, v, 88, 2, 3, 70)) * (1 - rust);
    const p = 0.86 + 0.14 * (n - 0.5);
    const c = [mix(p, 0.42, rust), mix(p, 0.23, rust), mix(p, 0.12, rust)].map((x) => mix(x, 0.95, scr));
    return [c[0], c[1], c[2], 0.5 + 0.1 * (n - 0.5) + 0.2 * rust - 0.15 * scr, mix(mix(0.42, 0.9, rust), 0.3, scr) + 0.12 * (n - 0.5), mix(mix(0.35, 0.1, rust), 1, scr)];
  }, { bump: 1.2 }),
  steel: (S) => bake(S, (u, v) => {
    const n = fbm(u, v, 4, 5, 6), brush = fbm(u, v, 14, 3, 3, 120), rust = smooth(0.66, 0.8, fbm(u, v, 70, 5, 5));
    const g = 0.6 + 0.16 * (n - 0.5) + 0.12 * (brush - 0.5);
    return [mix(g, 0.4, rust), mix(g, 0.24, rust), mix(g * 1.03, 0.14, rust), 0.5 + 0.2 * (brush - 0.5) + 0.2 * rust, mix(0.38, 0.9, rust) + 0.2 * (n - 0.5), mix(0.95, 0.15, rust)];
  }, { bump: 1 }),
  corrugated: (S) => bake(S, (u, v) => {
    const w = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 16), n = fbm(u, v, 5, 5, 4), rust = smooth(0.6, 0.78, fbm(u, v, 33, 5, 3, 6) + 0.25 * (1 - v) * 0);
    const g = 0.52 + 0.12 * (n - 0.5) + 0.1 * (w - 0.5);
    return [mix(g, 0.38, rust), mix(g, 0.22, rust), mix(g * 1.04, 0.13, rust), w * 0.9 + 0.1 * n, mix(0.45, 0.92, rust), mix(0.85, 0.1, rust)];
  }, { bump: 5 }),
  cardboard: (S) => bake(S, (u, v) => {
    const n = fbm(u, v, 6, 4, 6), f = fbm(u, v, 16, 2, 4, 90), tape = smooth(0.46, 0.47, v) * (1 - smooth(0.53, 0.54, v));
    const t = 0.9 + 0.14 * (n - 0.5) + 0.1 * (f - 0.5);
    return [mix(0.66 * t, 0.78, tape), mix(0.5 * t, 0.7, tape), mix(0.33 * t, 0.52, tape), 0.5 + 0.2 * (f - 0.5) + 0.2 * tape, mix(0.9, 0.35, tape), 0];
  }, { bump: 1 }),
  ceramic: (S) => bake(S, (u, v) => {
    const n = fbm(u, v, 8, 4, 5), band = smooth(0.4, 0.42, v) * (1 - smooth(0.58, 0.6, v));
    const c = [mix(0.72, 0.2, band), mix(0.44, 0.32, band), mix(0.3, 0.42, band)].map((x) => x * (0.92 + 0.16 * (n - 0.5)));
    return [c[0], c[1], c[2], 0.5 + 0.1 * (n - 0.5), 0.35 + 0.2 * (n - 0.5), 0];
  }, { bump: 0.6 }),
};

export function decalTextures() {
  return {
    crack: canvasTex(512, 512, (g, w) => {
      g.translate(w / 2, w / 2);
      const grad = g.createRadialGradient(0, 0, 4, 0, 0, w * 0.48); grad.addColorStop(0, 'rgba(8,7,6,0.85)'); grad.addColorStop(0.25, 'rgba(10,9,8,0.4)'); grad.addColorStop(1, 'rgba(10,9,8,0)');
      g.fillStyle = grad; g.fillRect(-w / 2, -w / 2, w, w);
      g.strokeStyle = 'rgba(5,4,4,0.92)'; g.lineCap = 'round';
      for (let i = 0; i < 13; i++) {
        let a = (i / 13) * Math.PI * 2 + Math.random() * 0.4, r = 0, x = 0, y = 0; const len = w * (0.25 + 0.22 * Math.random());
        g.beginPath(); g.moveTo(0, 0);
        while (r < len) { r += 10 + Math.random() * 16; a += (Math.random() - 0.5) * 0.7; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineWidth = Math.max(0.6, 5 * (1 - r / len)); g.lineTo(x, y); g.stroke(); g.beginPath(); g.moveTo(x, y);
          if (Math.random() < 0.18) { g.lineWidth = 1; g.lineTo(x + Math.cos(a + 1.2) * 26, y + Math.sin(a + 1.2) * 26); g.stroke(); g.beginPath(); g.moveTo(x, y); } }
      }
      for (let k = 0; k < 3; k++) { g.beginPath(); g.lineWidth = 1.2; const R = w * (0.1 + 0.1 * k); for (let a = 0; a < 6.3; a += 0.25) { const rr = R * (0.85 + 0.3 * Math.random()); if (Math.random() < 0.6) g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.stroke(); }
    }),
    scorch: canvasTex(256, 256, (g, w) => {
      const grad = g.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2); grad.addColorStop(0, 'rgba(4,3,2,0.95)'); grad.addColorStop(0.35, 'rgba(8,6,5,0.75)'); grad.addColorStop(0.7, 'rgba(14,11,9,0.3)'); grad.addColorStop(1, 'rgba(14,11,9,0)');
      g.fillStyle = grad; g.fillRect(0, 0, w, w);
      for (let i = 0; i < 26; i++) { const a = Math.random() * 6.3, r = w * (0.2 + 0.28 * Math.random()); g.strokeStyle = 'rgba(6,5,4,0.35)'; g.lineWidth = 2 + Math.random() * 5; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 20, w / 2 + Math.sin(a) * 20); g.lineTo(w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r); g.stroke(); }
    }),
  };
}

export const stencil = (text, { w = 512, h = 128, color = '#d9d2bd', font = 86, alpha = 0.8 } = {}) => canvasTex(w, h, (g) => {
  g.font = `900 ${font}px "Arial Narrow", Impact, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; g.globalAlpha = alpha;
  g.fillText(text, w / 2, h / 2 + 4);
  g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 1;
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.5})`; g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 7, 1 + Math.random() * 3); }
});

export const hazardTex = () => canvasTex(256, 64, (g, w, h) => {
  g.fillStyle = '#d6a416'; g.fillRect(0, 0, w, h); g.fillStyle = '#15130f';
  for (let x = -h; x < w + h; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 32 + h, 0); g.lineTo(x + h, 0); g.fill(); }
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.45})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 9, 1 + Math.random() * 2); }
});

const drumLabel = () => canvasTex(512, 256, (g, w, h) => {
  g.fillStyle = '#b3261c'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,10,6' : '230,120,90'},${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 22, 1 + Math.random() * 3); }
  g.fillStyle = 'rgba(20,10,8,0.5)'; g.fillRect(0, 62, w, 5); g.fillRect(0, 186, w, 5);
  for (const cx of [128, 384]) {
    g.save(); g.translate(cx, 128); g.rotate(Math.PI / 4); g.fillStyle = '#e9c21c'; g.fillRect(-36, -36, 72, 72); g.strokeStyle = '#17130d'; g.lineWidth = 5; g.strokeRect(-36, -36, 72, 72); g.restore();
    g.fillStyle = '#17130d'; g.beginPath(); g.moveTo(cx, 96); g.bezierCurveTo(cx + 26, 124, cx + 12, 150, cx, 150); g.bezierCurveTo(cx - 14, 150, cx - 22, 128, cx - 6, 116); g.bezierCurveTo(cx - 4, 126, cx + 4, 120, cx, 96); g.fill();
  }
  g.fillStyle = '#f1e7cf'; g.font = '900 30px "Arial Narrow", Impact, sans-serif'; g.textAlign = 'center'; g.fillText('FLAMMABLE', 256, 122); g.font = '700 17px system-ui, sans-serif'; g.fillText('KEEP AWAY FROM IMPACT', 256, 148);
});

// density kg/m3; tough = impulse (N s) that breaks a piece; k = fragments per multiple of tough; style for fracture.js
export function makeMaterials(quality) {
  const S = quality === 'low' ? 256 : 512, T = {};
  for (const k of Object.keys(TEX)) T[k] = TEX[k](S);
  const std = (tex, o = {}) => new THREE.MeshStandardMaterial({ ...tex, vertexColors: true, metalness: tex.metalnessMap ? 1 : 0, roughness: 1, ...o });
  const M = {
    pine: { three: std(T.wood, { color: 0xe2c9a0 }), density: 520, tough: 38, k: 1.5, max: 6, style: 'wood', inner: [1.25, 1.2, 1.05], sound: 'wood', dust: [0.78, 0.62, 0.42], uv: 1.1, friction: 0.62 },
    oak: { three: std(T.wood, { color: 0x9a6a3c }), density: 700, tough: 46, k: 1.4, max: 5, style: 'wood', inner: [1.7, 1.55, 1.3], sound: 'wood', dust: [0.6, 0.44, 0.28], uv: 1.3, friction: 0.6 },
    grey: { three: std(T.wood, { color: 0x8f8778 }), density: 480, tough: 30, k: 1.6, max: 6, style: 'wood', inner: [1.5, 1.38, 1.1], sound: 'wood', dust: [0.7, 0.62, 0.5], uv: 0.9, friction: 0.66 },
    dark: { three: std(T.wood, { color: 0x5d4230 }), density: 640, tough: 40, k: 1.4, max: 5, style: 'wood', inner: [2.2, 1.9, 1.5], sound: 'wood', dust: [0.6, 0.46, 0.3], uv: 1.2, friction: 0.6 },
    steel: { three: std(T.steel), density: 1900, tough: 420, k: 0, max: 1, style: 'none', inner: [1, 1, 1], sound: 'metal', dust: [0.5, 0.5, 0.5], uv: 1.5, friction: 0.45, restitution: 0.25 },
    hoop: { three: std(T.steel, { color: 0x6f6a66 }), density: 3000, tough: 60, k: 0, max: 1, style: 'none', inner: [1, 1, 1], sound: 'metal', dust: [0.5, 0.5, 0.5], uv: 2, friction: 0.45, restitution: 0.2 },
    redDrum: { three: std(T.metal, { color: 0xb3261c }), density: 900, tough: 130, k: 0, max: 1, style: 'none', inner: [0.25, 0.2, 0.2], sound: 'metal', dust: [0.2, 0.2, 0.2], uv: 1, friction: 0.5, restitution: 0.2 },
    blueDrum: { three: std(T.metal, { color: 0x1f5c8f }), density: 900, tough: Infinity, sound: 'drum', dust: [0.4, 0.4, 0.4], uv: 1, friction: 0.5, restitution: 0.25 },
    can: { three: std(T.metal, { color: 0xc9c4b8 }), density: 900, tough: Infinity, sound: 'metal', dust: [0.5, 0.5, 0.5], uv: 2, friction: 0.5, restitution: 0.3 },
    lamp: { three: std(T.metal, { color: 0x2f4a3c }), density: 1400, tough: Infinity, sound: 'metal', dust: [0.5, 0.5, 0.5], uv: 2, friction: 0.5, restitution: 0.3 },
    cardboard: { three: std(T.cardboard), density: 90, tough: Infinity, sound: 'soft', dust: [0.7, 0.6, 0.45], uv: 1.6, friction: 0.7, restitution: 0.05 },
    concrete: { three: std(T.concrete, { color: 0xc9c6c0 }), density: 1500, tough: 70, k: 2.2, max: 9, style: 'chunk', inner: [1.25, 1.25, 1.25], sound: 'stone', dust: [0.72, 0.7, 0.66], uv: 2.2, friction: 0.75, minVol: 1e-4 },
    ceramic: { three: std(T.ceramic), density: 900, tough: 3.2, k: 5, max: 12, style: 'chunk', inner: [1.5, 1.2, 1.1], sound: 'ceramic', dust: [0.8, 0.6, 0.5], uv: 3, friction: 0.5, minVol: 2e-5 },
    glass: { three: new THREE.MeshPhysicalMaterial({ color: 0xbfe6dc, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.32, vertexColors: true, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false }),
      density: 2400, tough: 4, k: 7, max: 26, style: 'sheet', inner: [1.6, 2.0, 1.9], sound: 'glass', dust: [0.85, 0.95, 0.95], uv: 1, friction: 0.35, restitution: 0.1, minVol: 2e-6, noShadow: true },
    bottle: { three: new THREE.MeshPhysicalMaterial({ color: 0x2f7a3a, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.72, vertexColors: true, envMapIntensity: 1.8 }),
      density: 1100, tough: 2.4, k: 5, max: 9, style: 'chunk', inner: [1.5, 1.6, 1.5], sound: 'glass', dust: [0.6, 0.9, 0.65], uv: 1, friction: 0.35, restitution: 0.1, minVol: 2e-6 },
    amber: { three: new THREE.MeshPhysicalMaterial({ color: 0x9a5a14, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.75, vertexColors: true, envMapIntensity: 1.8 }),
      density: 1100, tough: 2.4, k: 5, max: 9, style: 'chunk', inner: [1.5, 1.4, 1.2], sound: 'glass', dust: [0.9, 0.7, 0.4], uv: 1, friction: 0.35, restitution: 0.1, minVol: 2e-6 },
  };
  for (const [k, m] of Object.entries(M)) { m.key = k; m.minVol ??= 4e-5; m.restitution ??= 0.12; m.three.name = k; }
  M.redDrum.label = new THREE.MeshStandardMaterial({ map: drumLabel(), normalMap: T.metal.normalMap, roughnessMap: T.metal.roughnessMap, metalnessMap: T.metal.metalnessMap, metalness: 1, roughness: 1, vertexColors: true });
  return { M, T, std };
}
