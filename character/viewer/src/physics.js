// Runtime secondary motion: spring bones (ears, fur, jacket hem, hanging props) and two-ended verlet ropes (cable, wire).
import * as THREE from 'three';

const SPRINGS = {
  'ear.L': { len: 0.1, stiff: 260, drag: 0.22, grav: 0 }, 'ear.R': { len: 0.1, stiff: 260, drag: 0.22, grav: 0 },
  'ruff.L': { len: 0.14, stiff: 120, drag: 0.16, grav: 0.4 }, 'ruff.R': { len: 0.14, stiff: 120, drag: 0.16, grav: 0.4 },
  'hemB.L': { len: 0.18, stiff: 70, drag: 0.12, grav: 1.2 }, 'hemB.R': { len: 0.18, stiff: 70, drag: 0.12, grav: 1.2 }, 'hemB.C': { len: 0.18, stiff: 70, drag: 0.12, grav: 1.2 },
  'hemF.L': { len: 0.17, stiff: 80, drag: 0.14, grav: 1.2 }, 'hemF.R': { len: 0.17, stiff: 80, drag: 0.14, grav: 1.2 },
  'collar.L': { len: 0.08, stiff: 300, drag: 0.25, grav: 0 }, 'collar.R': { len: 0.08, stiff: 300, drag: 0.25, grav: 0 },
  canisters: { len: 0.21, stiff: 18, drag: 0.05, grav: 6, col: 'R' }, charm: { len: 0.3, pad: 0.012, stiff: 10, drag: 0.035, grav: 7, col: 'L' }, strap: { len: 0.16, stiff: 14, drag: 0.06, grav: 5, col: 'LR' },
};
// [bone, offset along bone, radius, sideways (+ = his left), forward]
const BODY = [['chest', 0.12, 0.185], ['spine', 0.08, 0.17], ['hips', 0.02, 0.185], ['neck', 0.05, 0.125]];
const ROPES = [
  { prefix: 'cable', home: ['chest', 0.55, 0, -0.83, 9], anchor: 'cable_anchor', length: 0.7, sag: [0.2, 0.12], damp: 0.985,
    col: BODY.concat([['upperarmL', 0.1, 0.095], ['upperarmL', 0.24, 0.09], ['forearmL', 0.08, 0.085],
      ['chest', 0.1, 0.155, 0.085, -0.01], ['spine', 0.1, 0.15, 0.09, -0.01], ['spine', 0.0, 0.15, 0.085, 0.0], ['thighL', 0.05, 0.135]]) },   // jacket back and left side
  { prefix: 'wire', anchor: 'wire_anchor', length: 0.36, sag: [0.02, 0.08], damp: 0.97,
    col: BODY.concat([['head', 0.17, 0.17], ['head', 0.05, 0.13]]) },
];
const Y = new THREE.Vector3(0, 1, 0);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m1 = new THREE.Matrix4();

class Rope {
  constructor(cfg, get) {
    this.cfg = cfg; this.bones = [];
    for (let i = 0; i < 32; i++) { const b = get(cfg.prefix + String(i).padStart(2, '0')); if (!b) break; this.bones.push(b); }
    this.anchor = get(cfg.anchor);
    this.seg = cfg.length / Math.max(this.bones.length, 1);
    this.pts = this.bones.map(() => new THREE.Vector3()).concat([new THREE.Vector3()]);
    this.prev = this.pts.map(() => new THREE.Vector3());
    this.col = cfg.col.map(([n, y, r, x = 0, z = 0]) => ({ bone: get(n), x, y, z, r })).filter((c) => c.bone);
    this.home = cfg.home ? get(cfg.home[0]) : null;
    this.init = false;
  }

  get ok() { return this.bones.length > 0 && !!this.anchor; }

  step(h) {
    const n = this.bones.length, first = this.bones[0], { pts, prev, cfg } = this;
    first.parent.updateWorldMatrix(false, false); this.anchor.updateWorldMatrix(true, false);
    const a = v1.copy(first.position).applyMatrix4(first.parent.matrixWorld);
    const b = v2.setFromMatrixPosition(this.anchor.matrixWorld);
    if (!this.init) {
      for (let i = 0; i <= n; i++) { const s = Math.sin(Math.PI * i / n); pts[i].lerpVectors(a, b, i / n); pts[i].y -= s * cfg.sag[0]; pts[i].z -= s * cfg.sag[1]; prev[i].copy(pts[i]); }
      this.init = true;
    }
    // optional bias toward a "home" side of a bone, so a swing cannot leave the rope draped across the wrong side of the body
    let hx = 0, hy = 0, hz = 0;
    if (this.home) { v3.set(cfg.home[1], cfg.home[2], cfg.home[3]).transformDirection(this.home.matrixWorld); hx = v3.x * h * h; hy = v3.y * h * h; hz = v3.z * h * h; }
    for (let i = 1; i < n; i++) {
      const p = pts[i], pr = prev[i], hw = cfg.home ? cfg.home[4] * Math.sin(Math.PI * i / n) : 0;
      p.x += hx * hw; p.y += hy * hw; p.z += hz * hw;
      const vx = (p.x - pr.x) * cfg.damp, vy = (p.y - pr.y) * cfg.damp, vz = (p.z - pr.z) * cfg.damp;
      pr.copy(p); p.x += vx; p.y += vy - 9.8 * h * h; p.z += vz;
    }
    for (let it = 0; it < 14; it++) {
      pts[0].copy(a); pts[n].copy(b);
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[i + 1];
        v3.subVectors(q, p); const d = v3.length() || 1e-6, diff = (d - this.seg) / d;
        const w0 = i === 0 ? 0 : 0.5, w1 = i + 1 === n ? 0 : 0.5, sc = (w0 + w1) ? 1 / (w0 + w1) : 0;
        p.addScaledVector(v3, diff * w0 * sc); q.addScaledVector(v3, -diff * w1 * sc);
      }
      if (this.home) {
        // the rope may not pass to the far side of the body: each point stays on the anchors' side of the home bone's X axis
        const e = this.home.matrixWorld.elements, il = 1 / Math.hypot(e[0], e[1], e[2]), nx = e[0] * il, ny = e[1] * il, nz = e[2] * il;
        const lx = (p) => (p.x - e[12]) * nx + (p.y - e[13]) * ny + (p.z - e[14]) * nz, sx = lx(a), ax = lx(b);
        for (let i = 1; i < n; i++) { const p = pts[i], min = Math.min(sx + (ax - sx) * i / n, sx) - 0.07, d = min - lx(p); if (d > 0) { p.x += nx * d; p.y += ny * d; p.z += nz * d; } }
      }
      if (it % 3 === 0) for (const c of this.col) {
        v3.set(c.x, c.y, c.z).applyMatrix4(c.bone.matrixWorld);
        for (let i = 1; i < n; i++) { const p = pts[i]; const dx = p.x - v3.x, dy = p.y - v3.y, dz = p.z - v3.z; const d = Math.hypot(dx, dy, dz); if (d < c.r) { const k = c.r / (d || 1e-6); p.set(v3.x + dx * k, v3.y + dy * k, v3.z + dz * k); } }
      }
    }
    pts[0].copy(a); pts[n].copy(b);
  }

  apply() {
    if (!this.init) return;
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i], parent = bone.parent;
      parent.updateWorldMatrix(false, false);
      m1.copy(parent.matrixWorld).invert();
      const p0 = v1.copy(this.pts[i]).applyMatrix4(m1), p1 = v2.copy(this.pts[i + 1]).applyMatrix4(m1);
      if (i === 0) p0.copy(bone.position); else bone.position.copy(p0);
      bone.quaternion.setFromUnitVectors(Y, v3.subVectors(p1, p0).normalize());
      bone.updateMatrixWorld(true);
    }
  }
}

export class Physics {
  constructor(root) {
    this.root = root; this.springs = []; this.bones = {};
    root.traverse((o) => { if (o.isBone) this.bones[o.name.replace(/\./g, '')] = o; });
    const get = (n) => this.bones[n.replace(/\./g, '')];
    for (const [name, cfg] of Object.entries(SPRINGS)) {
      const bone = get(name);
      if (bone) this.springs.push({ bone, cfg, cur: new THREE.Vector3(), prev: new THREE.Vector3(), init: false });
    }
    this.ropes = ROPES.map((c) => new Rope(c, get)).filter((r) => r.ok);
    const legs = (S) => [['thigh' + S, 0.02, 0.125], ['thigh' + S, 0.16, 0.12], ['thigh' + S, 0.3, 0.11], ['hips', 0.0, 0.175]]
      .map(([n, y, r]) => ({ bone: get(n), y, r })).filter((c) => c.bone);
    this.legCol = { L: legs('L'), R: legs('R') };
    this.legCol.LR = this.legCol.L.concat(this.legCol.R);
    this.acc = 0;
  }

  reset() { for (const s of this.springs) s.init = false; for (const r of this.ropes) r.init = false; }

  update(dt) {
    this.acc = Math.min(this.acc + dt, 0.1);
    const h = 1 / 120;
    this.root.updateMatrixWorld(true);
    let steps = 0;
    while (this.acc >= h) { this.acc -= h; steps++; }
    const ready = this.ropes.every((r) => r.init);
    if (steps === 0 && ready) { this.applySprings(0, true); for (const r of this.ropes) r.apply(); return; }
    steps = Math.max(steps, 1);
    this.applySprings(steps * h, false);
    for (const r of this.ropes) { for (let i = 0; i < steps; i++) r.step(h); r.apply(); }
  }

  applySprings(dt, hold) {
    for (const s of this.springs) {
      const { bone, cfg } = s, parent = bone.parent;
      parent.updateWorldMatrix(false, false);
      const head = v1.copy(bone.position).applyMatrix4(parent.matrixWorld);
      parent.matrixWorld.decompose(v3, q1, v2);
      // The mixer only rewrites a bone when its track value changes, so a constant track leaves last frame's
      // physics output in place. Keep our own copy of the animated rest and refresh it when the mixer writes.
      if (!s.rest) { s.rest = bone.quaternion.clone(); s.out = bone.quaternion.clone(); }
      else if (!bone.quaternion.equals(s.out)) s.rest.copy(bone.quaternion);
      const restRot = q1.multiply(s.rest);                       // animated rest orientation in world
      const restDir = v2.copy(Y).applyQuaternion(restRot);
      if (!s.init) { s.cur.copy(head).addScaledVector(restDir, cfg.len); s.prev.copy(s.cur); s.init = true; }
      if (!hold) {
        const n = Math.max(1, Math.round(dt * 120)), h = dt / n;
        for (let i = 0; i < n; i++) {
          const vx = (s.cur.x - s.prev.x) * (1 - cfg.drag), vy = (s.cur.y - s.prev.y) * (1 - cfg.drag), vz = (s.cur.z - s.prev.z) * (1 - cfg.drag);
          s.prev.copy(s.cur);
          const tx = head.x + restDir.x * cfg.len, ty = head.y + restDir.y * cfg.len, tz = head.z + restDir.z * cfg.len;
          s.cur.x += vx + (tx - s.cur.x) * cfg.stiff * h * h * 8; s.cur.y += vy + (ty - s.cur.y) * cfg.stiff * h * h * 8 - cfg.grav * h * h; s.cur.z += vz + (tz - s.cur.z) * cfg.stiff * h * h * 8;
          if (cfg.col) for (const c of this.legCol[cfg.col]) {
            v4.set(0, c.y, 0).applyMatrix4(c.bone.matrixWorld);
            for (const f of [1, 0.55]) {                         // tip and mid-point against leg spheres
              const px = head.x + (s.cur.x - head.x) * f - v4.x, py = head.y + (s.cur.y - head.y) * f - v4.y, pz = head.z + (s.cur.z - head.z) * f - v4.z;
              const d = Math.hypot(px, py, pz), rr = c.r + (cfg.pad ?? 0.03);
              if (d < rr) { const k = (rr - d) / (d || 1e-6) / f; s.cur.x += px * k; s.cur.y += py * k; s.cur.z += pz * k; }
            }
          }
          v3.copy(s.cur).sub(head).normalize(); s.cur.copy(head).addScaledVector(v3, cfg.len);
        }
      }
      const dir = v3.copy(s.cur).sub(head).normalize();
      if (dir.dot(restDir) < 0.34 && !cfg.col) { dir.lerp(restDir, 0.5).normalize(); s.cur.copy(head).addScaledVector(dir, cfg.len); }  // limit swing
      q2.setFromUnitVectors(restDir, dir).multiply(restRot);    // world orientation
      parent.matrixWorld.decompose(v2, q1, v3);
      bone.quaternion.copy(q1.invert().multiply(q2));
      s.out.copy(bone.quaternion);
      bone.updateMatrixWorld(true);
    }
  }
}
