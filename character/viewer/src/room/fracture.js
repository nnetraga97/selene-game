// Convex fracture: every breakable piece is a convex polyhedron (a list of outward-wound polygons).
// Cutting one with a plane gives two convex polyhedra, so a fragment can always be cut again,
// drawn as a mesh and handed to the physics engine as a convex hull.
import * as THREE from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';

const EPS = 1e-6;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ta = V(), tb = V(), tc = V();

export function boxPoly(lx, ly, lz) {
  const x = lx / 2, y = ly / 2, z = lz / 2, F = (...v) => ({ v, inner: false });
  return { faces: [
    F(V(x, -y, -z), V(x, y, -z), V(x, y, z), V(x, -y, z)), F(V(-x, -y, -z), V(-x, -y, z), V(-x, y, z), V(-x, y, -z)),
    F(V(-x, y, -z), V(-x, y, z), V(x, y, z), V(x, y, -z)), F(V(-x, -y, -z), V(x, -y, -z), V(x, -y, z), V(-x, -y, z)),
    F(V(-x, -y, z), V(x, -y, z), V(x, y, z), V(-x, y, z)), F(V(-x, -y, -z), V(-x, y, -z), V(x, y, -z), V(x, -y, -z)),
  ] };
}

export function hullPoly(points) {
  const hull = new ConvexHull().setFromPoints(points);
  return { faces: hull.faces.map((f) => {
    const v = []; let e = f.edge;
    do { v.push(e.head().point.clone()); e = e.next; } while (e !== f.edge);
    return { v, inner: false };
  }) };
}

function faceNormal(vs, out) {          // Newell's method, robust for any convex polygon
  out.set(0, 0, 0);
  for (let i = 0; i < vs.length; i++) {
    const a = vs[i], b = vs[(i + 1) % vs.length];
    out.x += (a.y - b.y) * (a.z + b.z); out.y += (a.z - b.z) * (a.x + b.x); out.z += (a.x - b.x) * (a.y + b.y);
  }
  return out;
}

// Returns [front, back] (front is the side the normal points to), or null when the plane misses the piece.
export function splitPoly(poly, n, d) {
  const front = [], back = [], cut = [];
  let anyF = false, anyB = false;
  for (const f of poly.faces) {
    const vs = f.v, m = vs.length, fv = [], bv = [];
    for (let i = 0; i < m; i++) {
      const a = vs[i], b = vs[(i + 1) % m], da = n.dot(a) - d, db = n.dot(b) - d;
      if (da > EPS) anyF = true; else if (da < -EPS) anyB = true;
      if (da >= -EPS) fv.push(a);
      if (da <= EPS) bv.push(a);
      if (Math.abs(da) <= EPS) cut.push(a);
      if ((da > EPS && db < -EPS) || (da < -EPS && db > EPS)) { const p = a.clone().lerp(b, da / (da - db)); fv.push(p); bv.push(p); cut.push(p); }
    }
    if (fv.length >= 3) front.push({ v: fv, inner: f.inner });
    if (bv.length >= 3) back.push({ v: bv, inner: f.inner });
  }
  if (!anyF || !anyB) return null;
  const pts = [];
  for (const p of cut) if (!pts.some((q) => q.distanceToSquared(p) < 1e-10)) pts.push(p);
  if (pts.length < 3) return null;
  const c = V(); for (const p of pts) c.add(p); c.divideScalar(pts.length);
  const u = Math.abs(n.x) < 0.9 ? V(1, 0, 0) : V(0, 1, 0); u.cross(n).normalize(); const w = V().crossVectors(n, u);
  pts.sort((p, q) => Math.atan2(ta.subVectors(p, c).dot(w), ta.dot(u)) - Math.atan2(tb.subVectors(q, c).dot(w), tb.dot(u)));
  back.push({ v: pts, inner: true });                       // counter-clockwise around +n: outward for the back half
  front.push({ v: pts.slice().reverse(), inner: true });
  return [{ faces: front }, { faces: back }];
}

export function measure(poly) {
  let vol = 0; const c = V(), min = V(Infinity, Infinity, Infinity), max = V(-Infinity, -Infinity, -Infinity);
  for (const f of poly.faces) {
    const a = f.v[0];
    for (const p of f.v) { min.min(p); max.max(p); }
    for (let i = 1; i < f.v.length - 1; i++) {
      const b = f.v[i], cc = f.v[i + 1], v = a.dot(ta.crossVectors(b, cc)) / 6;
      vol += v; c.x += (a.x + b.x + cc.x) * v / 4; c.y += (a.y + b.y + cc.y) * v / 4; c.z += (a.z + b.z + cc.z) * v / 4;
    }
  }
  if (!(vol > 1e-10)) return null;
  return { vol, c: c.divideScalar(vol), min, max };
}

export function recentre(poly, c) {
  const map = new Map(), mv = (p) => { let q = map.get(p); if (!q) map.set(p, q = p.clone().sub(c)); return q; };
  return { faces: poly.faces.map((f) => ({ v: f.v.map(mv), inner: f.inner })) };
}

export function hullPoints(poly) {
  const pts = [];
  for (const f of poly.faces) for (const p of f.v) if (!pts.some((q) => q.distanceToSquared(p) < 1e-9)) pts.push(p);
  const out = new Float32Array(pts.length * 3);
  pts.forEach((p, i) => p.toArray(out, i * 3));
  return out;
}

// Flat-shaded mesh with box-projected UVs taken in the piece's original frame, so a fragment keeps the
// texture it had as part of the whole. Fresh break surfaces are tinted through vertex colours.
export function polyGeometry(poly, { uvShift, uvOff = [0, 0], uvScale = 1, innerTint = [1, 1, 1] } = {}) {
  const pos = [], nor = [], uv = [], col = [], n = V();
  const sx = uvShift ? uvShift.x : 0, sy = uvShift ? uvShift.y : 0, sz = uvShift ? uvShift.z : 0;
  for (const f of poly.faces) {
    if (faceNormal(f.v, n).lengthSq() < 1e-16) continue;
    n.normalize();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z), k = ax > ay && ax > az ? 0 : ay > az ? 1 : 2;
    const tint = f.inner ? innerTint : [1, 1, 1];
    for (let i = 1; i < f.v.length - 1; i++) for (const p of [f.v[0], f.v[i], f.v[i + 1]]) {
      pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); col.push(tint[0], tint[1], tint[2]);
      const x = p.x + sx, y = p.y + sy, z = p.z + sz;
      if (k === 0) uv.push(z * uvScale + uvOff[0], y * uvScale + uvOff[1]);
      else if (k === 1) uv.push(x * uvScale + uvOff[0], z * uvScale + uvOff[1]);
      else uv.push(x * uvScale + uvOff[0], y * uvScale + uvOff[1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// Break a piece into about `count` fragments around a hit point (both in the piece's frame).
//   wood  - grain runs along X: snaps across the grain with slanted ends, and splits along it into splinters
//   sheet - thin along its smallest axis: radial cracks through the hit point plus ring cracks around it
//   chunk - no preferred direction
export function shatter(poly, hit, count, style, rnd = Math.random) {
  const m0 = measure(poly); if (!m0) return [];
  const size = V().subVectors(m0.max, m0.min), thin = size.x < size.y ? (size.x < size.z ? 0 : 2) : (size.y < size.z ? 1 : 2);
  const pieces = [{ poly, m: m0 }], n = V(), p = V(), r = () => rnd() * 2 - 1;
  for (let i = 0, guard = 0; pieces.length < count && guard < count * 4; i++, guard++) {
    let best = 0, bs = -1;                                  // biggest piece near the hit goes next
    for (let j = 0; j < pieces.length; j++) { const q = pieces[j], s = q.m.vol / (0.002 + q.m.c.distanceToSquared(hit)); if (s > bs) { bs = s; best = j; } }
    const q = pieces[best], ext = tc.subVectors(q.m.max, q.m.min);
    if (style === 'wood') {
      if (rnd() < 0.55 || ext.x > 4 * Math.max(ext.y, ext.z)) n.set(1, r() * 0.7, r() * 0.7); else { const a = rnd() * Math.PI; n.set(r() * 0.12, Math.cos(a), Math.sin(a)); }
      p.copy(q.m.c).lerp(hit, 0.35 + 0.5 * rnd()); p.x += r() * ext.x * 0.18;
    } else if (style === 'sheet') {
      const a = rnd() * Math.PI * 2; n.set(Math.cos(a), Math.sin(a), 0);
      if (thin === 0) n.set(0, n.x, n.y); else if (thin === 1) n.set(n.x, 0, n.y);
      if (i % 3 === 2) { p.copy(q.m.c).lerp(hit, rnd() * 0.5); } else p.copy(hit).addScaledVector(V(r(), r(), r()), 0.01);
    } else {
      n.set(r(), r(), r());
      p.copy(q.m.c).lerp(hit, 0.6 * rnd()).add(tb.set(r() * ext.x, r() * ext.y, r() * ext.z).multiplyScalar(0.12));
    }
    if (n.lengthSq() < 1e-6) continue;
    n.normalize();
    const s = splitPoly(q.poly, n, n.dot(p)); if (!s) continue;
    const ma = measure(s[0]), mb = measure(s[1]); if (!ma || !mb) continue;
    pieces.splice(best, 1, { poly: s[0], m: ma }, { poly: s[1], m: mb });
  }
  return pieces;
}
