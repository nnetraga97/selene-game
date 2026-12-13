// Prop recipes. Each returns the list of convex parts a prop is built from (see world.js); wood grain runs along a part's X.
import * as THREE from 'three';
import { part, boxPart } from './world.js';
import { hullPoly } from './fracture.js';

const Q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const UP = Q(0, 0, Math.PI / 2), ALONG_Z = Q(0, Math.PI / 2, 0), H = Math.PI / 2;
const j = (a) => (Math.random() * 2 - 1) * a;

function white(g) { const n = g.attributes.position.count, c = new Float32Array(n * 3).fill(1); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }
const smoothGeo = (g) => white(g.toNonIndexed());

export function crate(s = 0.8, h = s, mat = 'pine') {
  const t = 0.06, a = s / 2 - t / 2, b = h / 2 - t / 2, parts = [], n = s > 0.6 ? 4 : 3, th = 0.022;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(boxPart(mat, h, t, t, [sx * a, 0, sz * a], UP));
  for (const sy of [-1, 1]) for (const sd of [-1, 1]) { parts.push(boxPart(mat, s - 2 * t, t, t, [0, sy * b, sd * a])); parts.push(boxPart(mat, s - 2 * t, t, t, [sd * a, sy * b, 0], ALONG_Z)); }
  const L = s - 2 * t, wS = (h - 2 * t) / n, wT = L / n;
  for (let i = 0; i < n; i++) {
    const y = -h / 2 + t + wS * (i + 0.5), z = -L / 2 + wT * (i + 0.5);
    for (const sd of [-1, 1]) {
      parts.push(boxPart(mat, L, wS - 0.006, th, [0, y, sd * (a - 0.008)]));
      parts.push(boxPart(mat, L, wS - 0.006, th, [sd * (a - 0.008), y, 0], ALONG_Z));
      parts.push(boxPart(mat, L, th, wT - 0.006, [0, sd * (b - 0.008), z]));
    }
  }
  return { parts, collider: { type: 'box', h: [s / 2, h / 2, s / 2] }, half: h / 2 };
}

// lathe profile -> convex wedges ("staves") around the axis
function staves(mat, prof, n, thick, extra = {}) {
  const parts = [], R0 = prof[Math.floor(prof.length / 2)][0];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2, pts = [];
    for (const [r, y] of prof) { const w = r * Math.tan(Math.PI / n) * 0.985; for (const s of [-1, 1]) { pts.push(new THREE.Vector3(-y, r - R0, s * w)); pts.push(new THREE.Vector3(-y, r - thick - R0, s * (r - thick) * Math.tan(Math.PI / n) * 0.985)); } }
    parts.push(part(mat, hullPoly(pts), [Math.cos(th) * R0, 0, -Math.sin(th) * R0], Q(0, th, 0).multiply(Q(0, 0, -H)), extra));
  }
  return parts;
}
const disc = (mat, r, th, y, sides = 10) => { const pts = []; for (let i = 0; i < sides; i++) { const a = (i / sides) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, -th / 2, Math.sin(a) * r), new THREE.Vector3(Math.cos(a) * r, th / 2, Math.sin(a) * r)); } return part(mat, hullPoly(pts), [0, y, 0]); };

export function barrel() {
  const h = 0.92, prof = [[0.255, -h / 2], [0.315, 0], [0.255, h / 2]], parts = staves('oak', prof, 12, 0.026);
  parts.push(disc('oak', 0.225, 0.022, h / 2 - 0.04), disc('oak', 0.225, 0.022, -h / 2 + 0.04));
  for (const y of [-0.3, 0.3]) { const r = 0.315 - Math.abs(y) / (h / 2) * 0.06 + 0.004, seg = 8, len = 2 * r * Math.tan(Math.PI / seg) + 0.004;
    for (let i = 0; i < seg; i++) { const th = (i / seg) * Math.PI * 2; parts.push(boxPart('hoop', len, 0.045, 0.006, [Math.cos(th) * r, y, -Math.sin(th) * r], Q(0, th + H, 0))); } }
  return { parts, collider: { type: 'cyl', hh: h / 2, r: 0.3 }, half: h / 2 };
}

export function drum(M, mat = 'redDrum') {
  const h = 0.88, r = 0.29, parts = staves(mat, [[r, -h / 2], [r, 0], [r, h / 2]], 8, 0.012);
  parts.push(disc(mat, r - 0.012, 0.012, h / 2 - 0.012, 12), disc(mat, r - 0.012, 0.012, -h / 2 + 0.006, 12));
  // intact look: a smooth drum with rolled ribs and a label, attached to the first part (identity frame for the whole)
  const geos = [], body = new THREE.CylinderGeometry(r, r, h, 40, 1, false); geos.push([smoothGeo(body), mat === 'redDrum' ? M.redDrum.label : M[mat].three]);
  for (const y of [-h / 2 + 0.015, -h / 6, h / 6, h / 2 - 0.015]) { const g = new THREE.TorusGeometry(r + 0.002, 0.013, 8, 40); g.rotateX(H); g.translate(0, y, 0); geos.push([smoothGeo(g), M[mat].three]); }
  const cap = new THREE.CylinderGeometry(0.03, 0.03, 0.02, 12); cap.translate(0.17, h / 2 + 0.005, 0); geos.push([smoothGeo(cap), M.can.three]);
  // parts carry their own transforms, so undo the first part's placement for the shared mesh
  const p0 = parts[0], inv = new THREE.Matrix4().compose(p0.pos, p0.quat, new THREE.Vector3(1, 1, 1)).invert();
  p0.visual = geos.map(([g, m]) => [g.applyMatrix4(inv), m]);
  for (let i = 1; i < parts.length; i++) parts[i].visual = [];
  // once the drum comes apart each panel draws itself again
  for (const p of parts) p.loose = true;
  return { parts, collider: { type: 'cyl', hh: h / 2, r }, half: h / 2 };
}

export function pallet() {
  const parts = [];
  for (let i = 0; i < 5; i++) parts.push(boxPart('grey', 1.2, 0.022, 0.14, [0, 0.059, -0.43 + i * 0.215]));
  for (const x of [-0.55, 0, 0.55]) parts.push(boxPart('grey', 1.0, 0.09, 0.09, [x, 0.003, 0], ALONG_Z));
  for (const z of [-0.43, 0, 0.43]) parts.push(boxPart('grey', 1.2, 0.022, 0.12, [0, -0.053, z]));
  return { parts, half: 0.07 };
}

export function table() {
  const parts = [], W = 1.7, D = 0.8, Ht = 0.78;
  for (let i = 0; i < 4; i++) parts.push(boxPart('dark', W, 0.04, D / 4 - 0.005, [0, Ht / 2 - 0.02, -D / 2 + D / 8 + i * D / 4]));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(boxPart('dark', Ht - 0.04, 0.075, 0.075, [sx * (W / 2 - 0.09), -0.02, sz * (D / 2 - 0.08)], UP));
  for (const sz of [-1, 1]) parts.push(boxPart('dark', W - 0.26, 0.09, 0.025, [0, Ht / 2 - 0.09, sz * (D / 2 - 0.08)]));
  for (const sx of [-1, 1]) parts.push(boxPart('dark', D - 0.24, 0.09, 0.025, [sx * (W / 2 - 0.09), Ht / 2 - 0.09, 0], ALONG_Z));
  return { parts, half: Ht / 2 };
}

export function chair() {
  const parts = [], s = 0.42, sh = 0.45;
  for (let i = 0; i < 2; i++) parts.push(boxPart('dark', s, 0.03, s / 2 - 0.004, [0, 0, -s / 4 + i * s / 2]));
  for (const sx of [-1, 1]) { parts.push(boxPart('dark', sh, 0.04, 0.04, [sx * (s / 2 - 0.03), -sh / 2 - 0.015, s / 2 - 0.03], UP)); parts.push(boxPart('dark', sh + 0.5, 0.04, 0.04, [sx * (s / 2 - 0.03), -sh / 2 - 0.015 + 0.25, -s / 2 + 0.03], UP)); }
  for (const y of [0.22, 0.4]) parts.push(boxPart('dark', s - 0.1, 0.07, 0.02, [0, y, -s / 2 + 0.03]));
  for (const sx of [-1, 1]) parts.push(boxPart('dark', s - 0.1, 0.03, 0.02, [sx * (s / 2 - 0.03), -0.28, 0], ALONG_Z));
  return { parts, half: sh + 0.015 };
}

// steel rack with timber decks; `levels` are deck heights above the rack's origin (its feet)
export function rack(W = 2.0, D = 0.55, Ht = 2.1, levels = [0.12, 0.78, 1.44, 2.06]) {
  const parts = [], t = 0.05;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(boxPart('steel', Ht, t, t, [sx * (W / 2 - t / 2), Ht / 2, sz * (D / 2 - t / 2)], UP));
  for (const y of levels) {
    for (const sz of [-1, 1]) parts.push(boxPart('steel', W - 2 * t, 0.06, 0.03, [0, y - 0.03, sz * (D / 2 - t / 2)]));
    for (const sx of [-1, 1]) parts.push(boxPart('steel', D - 2 * t, 0.06, 0.03, [sx * (W / 2 - t / 2), y - 0.03, 0], ALONG_Z));
    for (let i = 0; i < 3; i++) parts.push(boxPart('pine', W - 2 * t - 0.01, 0.024, (D - 0.01) / 3 - 0.006, [0, y + 0.012, -D / 2 + (D / 3) * (i + 0.5)]));
  }
  return { parts, half: 0 };
}

export function plank(len = 2.2) { return { parts: [boxPart('pine', len, 0.03, 0.16, [0, 0, 0])], half: 0.015 }; }
export function cinder() { return { parts: [boxPart('concrete', 0.39, 0.19, 0.19, [0, 0, 0])], half: 0.095 }; }

export function glassStand() {
  const parts = [], W = 1.3, Ht = 1.5;
  for (const sx of [-1, 1]) { parts.push(boxPart('dark', 0.6, 0.06, 0.07, [sx * (W / 2), -Ht / 2 + 0.03, 0], ALONG_Z)); parts.push(boxPart('dark', Ht - 0.06, 0.05, 0.05, [sx * (W / 2), 0.03, 0], UP)); }
  parts.push(boxPart('dark', W - 0.05, 0.05, 0.05, [0, Ht / 2 - 0.025, 0]), boxPart('dark', W - 0.05, 0.05, 0.05, [0, -Ht / 2 + 0.2, 0]));
  parts.push(boxPart('glass', W - 0.05, Ht - 0.3, 0.008, [0, 0.085, 0]));
  return { parts, half: Ht / 2 };
}

function lathe(mat, prof, M, seg = 14) {
  const pts = []; for (const [r, y] of prof) for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
  const up = prof[0][1] <= prof[prof.length - 1][1] ? prof : prof.slice().reverse();
  const g = new THREE.LatheGeometry(up.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0005), y)), seg);
  return part(mat, hullPoly(pts), [0, 0, 0], null, { visual: [[smoothGeo(g), M[mat].three]] });
}
export const bottle = (M, mat = 'bottle') => ({ parts: [lathe(mat, [[0, -0.14], [0.04, -0.14], [0.042, 0.02], [0.03, 0.07], [0.015, 0.11], [0.015, 0.16], [0, 0.16]], M)], half: 0.14 });
export const jug = (M) => ({ parts: [lathe('ceramic', [[0, -0.16], [0.07, -0.16], [0.12, -0.04], [0.115, 0.04], [0.06, 0.13], [0.065, 0.16], [0, 0.16]], M, 18)], half: 0.16 });
export const paintCan = (M) => ({ parts: [lathe('can', [[0, -0.1], [0.085, -0.1], [0.085, 0.1], [0, 0.1]], M, 20)], half: 0.1 });
export const carton = (w = 0.4, h = 0.3, d = 0.3) => ({ parts: [boxPart('cardboard', w, h, d, [0, 0, 0])], half: h / 2 });

export function lampShade(M) {
  const prof = [[0, 0.16], [0.05, 0.16], [0.06, 0.08], [0.26, -0.06], [0.27, -0.08]];
  const p = lathe('lamp', prof, M, 24);
  return { parts: [p], half: 0.1 };
}
