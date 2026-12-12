// Runtime secondary motion: spring bones (ears, fur, jacket hem, hanging props) and a two-ended verlet rope (cable).
import * as THREE from 'three';

const SPRINGS = {
  'ear.L': { len: 0.1, stiff: 260, drag: 0.22, grav: 0 }, 'ear.R': { len: 0.1, stiff: 260, drag: 0.22, grav: 0 },
  'ruff.L': { len: 0.14, stiff: 120, drag: 0.16, grav: 0.4 }, 'ruff.R': { len: 0.14, stiff: 120, drag: 0.16, grav: 0.4 },
  'hemB.L': { len: 0.18, stiff: 70, drag: 0.12, grav: 1.2 }, 'hemB.R': { len: 0.18, stiff: 70, drag: 0.12, grav: 1.2 }, 'hemB.C': { len: 0.18, stiff: 70, drag: 0.12, grav: 1.2 },
  'hemF.L': { len: 0.17, stiff: 80, drag: 0.14, grav: 1.2 }, 'hemF.R': { len: 0.17, stiff: 80, drag: 0.14, grav: 1.2 },
  'collar.L': { len: 0.08, stiff: 300, drag: 0.25, grav: 0 }, 'collar.R': { len: 0.08, stiff: 300, drag: 0.25, grav: 0 },
  canisters: { len: 0.17, stiff: 18, drag: 0.05, grav: 6, col: 'R' }, charm: { len: 0.23, stiff: 10, drag: 0.035, grav: 7, col: 'L' }, strap: { len: 0.16, stiff: 14, drag: 0.06, grav: 5, col: 'LR' },
};
const Y = new THREE.Vector3(0, 1, 0);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m1 = new THREE.Matrix4();

export class Physics {
  constructor(root) {
    this.root = root; this.springs = []; this.bones = {};
    root.traverse((o) => { if (o.isBone) this.bones[o.name.replace(/\./g, '')] = o; });
    const get = (n) => this.bones[n.replace(/\./g, '')];
    for (const [name, cfg] of Object.entries(SPRINGS)) {
      const bone = get(name);
      if (bone) this.springs.push({ bone, cfg, cur: new THREE.Vector3(), prev: new THREE.Vector3(), init: false });
    }
    this.cable = []; for (let i = 0; i < 32; i++) { const b = get('cable' + String(i).padStart(2, '0')); if (!b) break; this.cable.push(b); }
    this.anchor = get('cable_anchor');
    this.seg = 0.8 / Math.max(this.cable.length, 1);
    this.pts = this.cable.map(() => new THREE.Vector3()).concat([new THREE.Vector3()]);
    this.prev = this.pts.map(() => new THREE.Vector3());
    this.colliders = [['chest', 0.03, 0.12, 0.185], ['spine', 0, 0.08, 0.17], ['hips', 0, 0.02, 0.185], ['upperarmL', 0, 0.1, 0.085], ['upperarmL', 0, 0.24, 0.08], ['forearmL', 0, 0.08, 0.085], ['neck', 0, 0.05, 0.12]]
      .map(([n, , y, r]) => ({ bone: get(n), y, r })).filter((c) => c.bone);
    const legs = (S) => [['thigh' + S, 0.02, 0.125], ['thigh' + S, 0.16, 0.12], ['thigh' + S, 0.3, 0.11], ['hips', 0.0, 0.175]];
    this.legCol = { L: legs('L'), R: legs('R') };
    for (const k of ['L', 'R']) this.legCol[k] = this.legCol[k].map(([n, y, r]) => ({ bone: get(n), y, r })).filter((c) => c.bone);
    this.legCol.LR = this.legCol.L.concat(this.legCol.R);
    this.cableInit = false; this.acc = 0;
  }

  reset() { for (const s of this.springs) s.init = false; this.cableInit = false; }

  update(dt) {
    this.acc = Math.min(this.acc + dt, 0.1);
    const h = 1 / 120;
    this.root.updateMatrixWorld(true);
    let steps = 0;
    while (this.acc >= h) { this.acc -= h; steps++; }
    if (steps === 0 && this.cableInit) { this.applySprings(0, true); this.applyCable(); return; }
    for (let i = 0; i < Math.max(steps, 1); i++) { this.stepCable(h); }
    this.applySprings(Math.max(steps, 1) * h, false);
    this.applyCable();
  }

  applySprings(dt, hold) {
    for (const s of this.springs) {
      const { bone, cfg } = s, parent = bone.parent;
      parent.updateWorldMatrix(false, false);
      const head = v1.copy(bone.position).applyMatrix4(parent.matrixWorld);
      parent.matrixWorld.decompose(v3, q1, v2);
      const restRot = q1.multiply(bone.quaternion);              // animated rest orientation in world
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
              const d = Math.hypot(px, py, pz), rr = c.r + 0.03;
              if (d < rr) { const k = (rr - d) / (d || 1e-6) / f; s.cur.x += px * k; s.cur.y += py * k; s.cur.z += pz * k; }
            }
          }
          v3.copy(s.cur).sub(head).normalize(); s.cur.copy(head).addScaledVector(v3, cfg.len);
        }
      }
      const dir = v3.copy(s.cur).sub(head).normalize();
      // clamp swing to 70 degrees from rest
      const dot = dir.dot(restDir);
      if (dot < 0.34 && !cfg.col) { dir.lerp(restDir, 0.5).normalize(); s.cur.copy(head).addScaledVector(dir, cfg.len); }
      q2.setFromUnitVectors(restDir, dir).multiply(restRot);    // world orientation
      parent.matrixWorld.decompose(v2, q1, v3);
      bone.quaternion.copy(q1.invert().multiply(q2));
      bone.updateMatrixWorld(true);
    }
  }

  stepCable(h) {
    if (!this.cable.length || !this.anchor) return;
    const n = this.cable.length, first = this.cable[0];
    first.parent.updateWorldMatrix(false, false); this.anchor.updateWorldMatrix(true, false);
    const a = v1.copy(first.position).applyMatrix4(first.parent.matrixWorld);
    const b = v2.setFromMatrixPosition(this.anchor.matrixWorld);
    if (!this.cableInit) {
      for (let i = 0; i <= n; i++) { this.pts[i].lerpVectors(a, b, i / n); this.pts[i].y -= Math.sin(Math.PI * i / n) * 0.2; this.pts[i].z -= Math.sin(Math.PI * i / n) * 0.12; this.prev[i].copy(this.pts[i]); }
      this.cableInit = true;
    }
    for (let i = 1; i < n; i++) {
      const p = this.pts[i], pr = this.prev[i];
      const vx = (p.x - pr.x) * 0.985, vy = (p.y - pr.y) * 0.985, vz = (p.z - pr.z) * 0.985;
      pr.copy(p); p.x += vx; p.y += vy - 9.8 * h * h; p.z += vz;
    }
    for (let it = 0; it < 14; it++) {
      this.pts[0].copy(a); this.pts[n].copy(b);
      for (let i = 0; i < n; i++) {
        const p = this.pts[i], q = this.pts[i + 1];
        v3.subVectors(q, p); const d = v3.length() || 1e-6, diff = (d - this.seg) / d;
        const w0 = i === 0 ? 0 : 0.5, w1 = i + 1 === n ? 0 : 0.5, sc = (w0 + w1) ? 1 / (w0 + w1) : 0;
        p.addScaledVector(v3, diff * w0 * sc); q.addScaledVector(v3, -diff * w1 * sc);
      }
      if (it % 3 === 0) for (const c of this.colliders) {
        m1.copy(c.bone.matrixWorld); v3.set(0, c.y, 0).applyMatrix4(m1);
        for (let i = 1; i < n; i++) { const p = this.pts[i]; const dx = p.x - v3.x, dy = p.y - v3.y, dz = p.z - v3.z; const d = Math.hypot(dx, dy, dz); if (d < c.r) { const k = c.r / (d || 1e-6); p.set(v3.x + dx * k, v3.y + dy * k, v3.z + dz * k); } }
      }
    }
    this.pts[0].copy(a); this.pts[n].copy(b);
  }

  applyCable() {
    if (!this.cableInit) return;
    for (let i = 0; i < this.cable.length; i++) {
      const bone = this.cable[i], parent = bone.parent;
      parent.updateWorldMatrix(false, false);
      m1.copy(parent.matrixWorld).invert();
      const p0 = v1.copy(this.pts[i]).applyMatrix4(m1), p1 = v2.copy(this.pts[i + 1]).applyMatrix4(m1);
      if (i === 0) p0.copy(bone.position); else bone.position.copy(p0);
      bone.quaternion.setFromUnitVectors(Y, v3.subVectors(p1, p0).normalize());
      bone.updateMatrixWorld(true);
    }
  }
}
