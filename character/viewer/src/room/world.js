// Rigid-body world: every prop is an assembly of convex parts. Damage frees the parts near the hit (and
// shatters the ones that took the brunt); whatever is left stays together as smaller assemblies.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boxPoly, measure, recentre, hullPoints, polyGeometry, shatter } from './fracture.js';

const grp = (member, filter) => (member << 16) | filter;
export const GROUPS = { world: grp(1, 15), prop: grp(2, 15), debris: grp(4, 7), player: grp(8, 3) };
const G = 9.81;
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion(), m1 = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);
const rnd = (a = 1) => (Math.random() * 2 - 1) * a;

// A part: convex poly in its own frame (wood grain along X), placed in the assembly by pos/quat.
export function part(mat, poly, pos = [0, 0, 0], quat = null, extra = {}) {
  const m = measure(poly);
  const p = { mat, poly, pos: new THREE.Vector3(...pos), quat: quat ? quat.clone() : new THREE.Quaternion(), vol: m.vol, min: m.min, max: m.max,
    uvShift: new THREE.Vector3(), uvOff: [Math.random(), Math.random()], box: null, visual: null, visualMat: null, ...extra };
  return p;
}
export const boxPart = (mat, lx, ly, lz, pos, quat, extra) => part(mat, boxPoly(lx, ly, lz), pos, quat, { box: [lx, ly, lz], ...extra });

function partAABB(p) {                 // bounds in the assembly frame
  const b = new THREE.Box3(); m1.compose(p.pos, p.quat, ONE);
  for (let i = 0; i < 8; i++) b.expandByPoint(v1.set(i & 1 ? p.max.x : p.min.x, i & 2 ? p.max.y : p.min.y, i & 4 ? p.max.z : p.min.z).applyMatrix4(m1));
  return b;
}

export class World {
  constructor(RAPIER, scene, mats, fx, { maxDebris = 380 } = {}) {
    this.R = RAPIER; this.scene = scene; this.M = mats; this.fx = fx; this.maxDebris = maxDebris;
    this.world = new RAPIER.World({ x: 0, y: -G, z: 0 });
    this.h = 1 / 60; this.world.timestep = this.h;
    this.events = new RAPIER.EventQueue(true);
    this.ents = new Map(); this.active = []; this.tickId = 0; this.time = 0;
    this.fixed = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.debris = []; this.dying = []; this.fuses = [];
    this.stats = { total: 0, wrecked: 0 };
    this.queue = []; this.lastSound = 0; this.onShake = () => {}; this.onDetonate = () => {}; this.onLose = () => {};
  }

  addStatic(hx, hy, hz, x, y, z, quat) {
    const d = this.R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setCollisionGroups(GROUPS.world).setFriction(0.8).setRestitution(0.05);
    if (quat) d.setRotation(quat);
    return this.world.createCollider(d, this.fixed);
  }

  // opts: pos, quat, kind, collider ({type:'box',h:[..]} | {type:'cyl',hh,r}), linvel, angvel, gen, counted, explosive, immune
  spawn(parts, o = {}) {
    const R = this.R, pos = o.pos || new THREE.Vector3(), quat = o.quat || new THREE.Quaternion();
    const desc = R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(quat).setLinearDamping(0.05).setAngularDamping(0.25);
    if (o.linvel) desc.setLinvel(o.linvel.x, o.linvel.y, o.linvel.z);
    if (o.angvel) desc.setAngvel(o.angvel);
    const body = this.world.createRigidBody(desc);
    let mass = 0, tmin = Infinity, maxDim = 0;
    for (const p of parts) { mass += p.vol * this.M[p.mat].density; tmin = Math.min(tmin, this.M[p.mat].tough); p.aabb ??= partAABB(p); }
    const single = parts.length === 1, first = this.M[parts[0].mat];
    if (single) { const p = parts[0]; maxDim = Math.max(p.max.x - p.min.x, p.max.y - p.min.y, p.max.z - p.min.z); }
    const isDebris = single && maxDim < 0.2 && !o.keep;
    const jth = Math.min(0.5 * tmin, Math.max(0.7, mass * 1.1)) + 3 * mass * G * this.h;
    const finish = (d, m, mat) => {
      d.setMass(Math.max(m, 0.004)).setFriction(mat.friction ?? 0.6).setRestitution(mat.restitution).setCollisionGroups(isDebris ? GROUPS.debris : GROUPS.prop);
      if (mass > 0.12) d.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(jth / this.h);
      this.world.createCollider(d, body);
    };
    if (o.collider?.type === 'box') finish(R.ColliderDesc.cuboid(...o.collider.h), mass, first);
    else if (o.collider?.type === 'cyl') finish(R.ColliderDesc.cylinder(o.collider.hh, o.collider.r), mass, first);
    else for (const p of parts) {
      const mat = this.M[p.mat]; let d = null;
      if (p.box) d = R.ColliderDesc.cuboid(Math.max(p.box[0] / 2, 0.004), Math.max(p.box[1] / 2, 0.004), Math.max(p.box[2] / 2, 0.004));
      else { d = R.ColliderDesc.convexHull(hullPoints(p.poly)); if (!d) { const c = v1.addVectors(p.min, p.max).multiplyScalar(0.5); d = R.ColliderDesc.cuboid(Math.max((p.max.x - p.min.x) / 2, 0.004), Math.max((p.max.y - p.min.y) / 2, 0.004), Math.max((p.max.z - p.min.z) / 2, 0.004)); p._off = c.clone(); } }
      const t = p._off ? v1.copy(p._off).applyQuaternion(p.quat).add(p.pos) : p.pos;
      d.setTranslation(t.x, t.y, t.z).setRotation(p.quat);
      finish(d, p.vol * mat.density, mat);
    }
    const obj = this.buildVisual(parts);
    obj.position.copy(pos); obj.quaternion.copy(quat); obj.matrixAutoUpdate = false; obj.updateMatrix();
    this.scene.add(obj);
    const bb = new THREE.Box3(); for (const p of parts) bb.union(p.aabb);
    const e = { body, obj, parts, kind: o.kind || 'debris', gen: o.gen || 0, mass, born: this.time, immune: this.time + (o.immune ?? 0), debris: isDebris, dead: false,
      radius: bb.getBoundingSphere(new THREE.Sphere()).radius, centre: bb.getCenter(new THREE.Vector3()), explosive: o.explosive || null, hp: o.explosive ? o.explosive.hp : 0, counted: !!o.counted,
      p0: pos.clone(), p1: pos.clone(), q0: quat.clone(), q1: quat.clone(), tick: -1, maxDim, held: false, sound: first.sound };
    this.ents.set(body.handle, e);
    if (e.counted) this.stats.total++;
    if (single && !o.keep && !o.counted) { this.debris.push(e); this.trim(); }
    return e;
  }

  buildVisual(parts) {
    const byMat = new Map(), add = (key, three, g, noShadow) => { let s = byMat.get(key); if (!s) byMat.set(key, s = { three, list: [], noShadow }); s.list.push(g); };
    for (const p of parts) {
      const mat = this.M[p.mat]; m1.compose(p.pos, p.quat, ONE);
      if (p.visual) for (const [g, three] of p.visual) add(three.uuid, three, g.clone().applyMatrix4(m1), mat.noShadow);
      else add(mat.three.uuid, mat.three, polyGeometry(p.poly, { uvShift: p.uvShift, uvOff: p.uvOff, uvScale: mat.uv, innerTint: mat.inner }).applyMatrix4(m1), mat.noShadow);
    }
    const group = new THREE.Group();
    for (const s of byMat.values()) {
      const mesh = new THREE.Mesh(s.list.length === 1 ? s.list[0] : mergeGeometries(s.list), s.three);
      mesh.castShadow = !s.noShadow; mesh.receiveShadow = true; group.add(mesh);
    }
    return group;
  }

  remove(e) {
    if (e.dead) return; e.dead = true;
    if (e.held) this.onLose(e);
    this.ents.delete(e.body.handle); this.world.removeRigidBody(e.body);
    this.scene.remove(e.obj); e.obj.traverse((o) => o.geometry?.dispose());
  }

  // keep the fragment count inside the budget: the oldest small pieces shrink away first
  trim() {
    let over = -this.maxDebris; for (const e of this.debris) if (!e.dead && e.fade == null) over++;
    for (const e of this.debris) { if (over <= 0) break; if (e.dead || e.held || e.fade != null) continue; e.fade = 0.35; this.dying.push(e); over--; }
  }

  toWorld(e, local, out) { const t = e.body.translation(), r = e.body.rotation(); return out.copy(local).applyQuaternion(q1.set(r.x, r.y, r.z, r.w)).add(v4.set(t.x, t.y, t.z)); }
  toLocal(e, world, out) { const t = e.body.translation(), r = e.body.rotation(); return out.copy(world).sub(v4.set(t.x, t.y, t.z)).applyQuaternion(q1.set(-r.x, -r.y, -r.z, r.w)); }
  position(e, out) { return this.toWorld(e, e.centre, out); }

  // One part leaves its assembly as a free fragment (whole or shattered into `count` pieces).
  release(e, p, hitLocal, count, J, dir, speed, gen) {
    const mat = this.M[p.mat], bt = e.body.translation(), br = e.body.rotation(), lv = e.body.linvel(), av = e.body.angvel();
    const bq = new THREE.Quaternion(br.x, br.y, br.z, br.w), wq = bq.clone().multiply(p.quat), bp = new THREE.Vector3(bt.x, bt.y, bt.z);
    const inv = p.quat.clone().invert(), hitP = hitLocal.clone().sub(p.pos).applyQuaternion(inv);
    const pieces = count > 1 && isFinite(mat.tough) ? shatter(p.poly, hitP, count, mat.style) : [{ poly: p.poly, m: measure(p.poly) }];
    const hitW = hitLocal.clone().applyQuaternion(bq).add(bp);
    for (const { poly, m } of pieces) {
      if (!m) continue;
      const whole = pieces.length === 1, c0 = whole ? new THREE.Vector3() : m.c;      // an unbroken part keeps its own frame (and its dedicated mesh)
      const cw = m.c.clone().applyQuaternion(p.quat).add(p.pos).applyQuaternion(bq).add(bp);
      if (m.vol < Math.min(mat.minVol, 2e-6) * 0.5) { this.fx.chips(cw, dir, mat.dust, 1); continue; }
      const origin = c0.clone().applyQuaternion(p.quat).add(p.pos).applyQuaternion(bq).add(bp);
      const np = { ...p, poly: whole ? p.poly : recentre(poly, m.c), pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vol: m.vol, min: m.min.clone().sub(c0), max: m.max.clone().sub(c0),
        uvShift: p.uvShift.clone().add(c0), box: whole ? p.box : null, visual: whole && !p.loose ? p.visual : null, aabb: null, _off: null };
      const r = v1.subVectors(cw, bp), out = v2.subVectors(cw, hitW), dist = out.length(); out.multiplyScalar(1 / (dist || 1));
      const f = speed * (0.45 + 0.55 * Math.random()) / (1 + dist * 1.5);
      const vel = new THREE.Vector3(lv.x + av.y * r.z - av.z * r.y, lv.y + av.z * r.x - av.x * r.z, lv.z + av.x * r.y - av.y * r.x)
        .addScaledVector(dir, f).addScaledVector(out, f * 0.55).add(v3.set(rnd(0.6), Math.random() * 1.2, rnd(0.6)).multiplyScalar(Math.min(1, speed / 3)));
      const sp = Math.min(14, speed * 2.2);
      this.spawn([np], { pos: origin, quat: wq, linvel: vel, angvel: { x: rnd(sp), y: rnd(sp), z: rnd(sp) }, gen, immune: 0.35, kind: 'debris' });
    }
  }

  // Apply damage J (N s) at a world point. Returns true if something broke.
  damage(e, point, J, dir, { all = false } = {}) {
    if (e.dead) return false;
    if (e.explosive) { e.hp -= J; if (e.hp <= 0 && e.fuse == null) { e.fuse = this.time + 0.06 + Math.random() * 0.22; this.fuses.push(e); } return false; }
    const hit = this.toLocal(e, point, new THREE.Vector3()), freed = [], kept = [];
    if (e.parts.length === 1) {
      const p = e.parts[0], mat = this.M[p.mat];
      if (!isFinite(mat.tough) || mat.style === 'none' || e.gen >= 3 || p.vol < mat.minVol || J < mat.tough * (0.5 + 0.6 * e.gen)) return false;
      freed.push([p, Math.min(mat.max, Math.max(2, Math.round(1 + mat.k * J / mat.tough)))]);
    } else {
      for (const p of e.parts) {
        const mat = this.M[p.mat];
        if (!isFinite(mat.tough)) { kept.push(p); continue; }
        const d = all ? 0 : p.aabb.distanceToPoint(hit), R = J >= 0.5 * mat.tough ? 0.16 + 0.2 * Math.sqrt(J / mat.tough) : -1;
        if (all || d < R) { const jl = all ? J * 0.5 : J * (1 - d / R); freed.push([p, Math.min(mat.max, Math.max(1, Math.round(mat.k * jl / mat.tough)))]); } else kept.push(p);
      }
      if (!freed.length) return false;
      if (kept.length && kept.length < 0.3 * e.parts.length) { for (const p of kept) freed.push([p, 1]); kept.length = 0; }
    }
    const budget = Math.max(0.25, 1 - this.debris.length / (this.maxDebris * 1.6));
    let freedMass = 0; for (const [p] of freed) freedMass += p.vol * this.M[p.mat].density;
    const speed = Math.min(9, 0.8 + J / (freedMass + 3));
    const bt = e.body.translation(), br = e.body.rotation(), lv = e.body.linvel(), av = e.body.angvel();
    const pos = new THREE.Vector3(bt.x, bt.y, bt.z), quat = new THREE.Quaternion(br.x, br.y, br.z, br.w);
    const mat0 = this.M[freed[0][0].mat];
    for (const [p, n] of freed) this.release(e, p, hit, Math.max(1, Math.round(n * budget)), J, dir, speed, e.gen + 1);
    // what is left: connected groups stay rigid, loners become fragments
    const groups = [], seen = new Set();
    for (const p of kept) {
      if (seen.has(p)) continue; const g = [p], stack = [p]; seen.add(p);
      while (stack.length) { const a = stack.pop(); for (const b of kept) if (!seen.has(b) && a.aabb.min.x - 0.012 <= b.aabb.max.x && b.aabb.min.x - 0.012 <= a.aabb.max.x && a.aabb.min.y - 0.012 <= b.aabb.max.y && b.aabb.min.y - 0.012 <= a.aabb.max.y && a.aabb.min.z - 0.012 <= b.aabb.max.z && b.aabb.min.z - 0.012 <= a.aabb.max.z) { seen.add(b); g.push(b); stack.push(b); } }
      groups.push(g);
    }
    for (const g of groups) {
      if (g.length === 1) { this.release(e, g[0], hit, 1, 0, dir, 0.6, e.gen + 1); continue; }
      const child = this.spawn(g, { pos, quat, linvel: lv, angvel: av, kind: e.kind, gen: e.gen, immune: 0.3, keep: true });
      child.body.applyImpulseAtPoint(v1.copy(dir).multiplyScalar(Math.min(J * 0.3, child.mass * 3)), point, true);
    }
    if (e.counted) this.stats.wrecked++;
    this.fx.breakFx(point, dir, mat0, Math.min(1, J / 150), freed.length);
    this.remove(e);
    return true;
  }

  // A blow that breaks what it can and shoves what it cannot.
  strike(e, point, J, dir, push = 8) {
    if (this.damage(e, point, J, dir) || e.dead) return true;
    e.body.applyImpulseAtPoint(v1.copy(dir).multiplyScalar(Math.min(J, e.mass * push)), point, true);
    this.fx.audio.impact(e.sound, Math.min(1, J / 80), point);
    return false;
  }

  explode(point, radius, Jmax, { exclude = null, lift = 0.4, push = 11 } = {}) {
    for (const e of [...this.ents.values()]) {
      if (e === exclude || e.dead) continue;
      const c = this.position(e, new THREE.Vector3()), dv = c.clone().sub(point), d = Math.max(0, dv.length() - e.radius * 0.6);
      if (d > radius) continue;
      const f = Math.pow(1 - d / radius, 1.4), dir = dv.setY(dv.y + lift * (dv.length() + 0.3)).normalize();
      const hit = c.clone().addScaledVector(dir, -Math.min(e.radius * 0.7, c.distanceTo(point)));
      if (!this.damage(e, hit, Jmax * f, dir) && !e.dead) { e.body.applyImpulseAtPoint(v1.copy(dir).multiplyScalar(Math.min(Jmax * f, e.mass * push * f)), hit, true); }
    }
  }

  detonate(e) {
    const c = this.position(e, new THREE.Vector3()), x = e.explosive;
    e.explosive = null;
    this.damage(e, c, 9999, new THREE.Vector3(0, 1, 0), { all: true });
    this.explode(c, x.radius, x.J);
    this.fx.explosion(c, x.radius);
    this.onDetonate(c, x.radius);
  }

  tick() {
    const w = this.world; this.tickId++; this.time += this.h;
    const prev = this.active; this.active = [];
    w.forEachActiveRigidBody((b) => { const e = this.ents.get(b.handle); if (e) { e.p0.copy(e.p1); e.q0.copy(e.q1); } });
    w.step(this.events);
    w.forEachActiveRigidBody((b) => { const e = this.ents.get(b.handle); if (!e) return; const t = b.translation(), r = b.rotation(); e.p1.set(t.x, t.y, t.z); e.q1.set(r.x, r.y, r.z, r.w); e.tick = this.tickId; this.active.push(e); });
    for (const e of prev) if (e.tick !== this.tickId && !e.dead) { e.obj.position.copy(e.p1); e.obj.quaternion.copy(e.q1); e.obj.updateMatrix(); }
    this.events.drainContactForceEvents((ev) => {
      const c1 = w.getCollider(ev.collider1()), c2 = w.getCollider(ev.collider2()); if (!c1 || !c2) return;
      const J = ev.totalForceMagnitude() * this.h, e1 = this.ents.get(c1.parent()?.handle), e2 = this.ents.get(c2.parent()?.handle);
      if (e1) this.queue.push([e1, J, c1, c2, e2]); if (e2) this.queue.push([e2, J, c2, c1, e1]);
    });
    for (const [e, Jraw, ca, cb, other] of this.queue) {
      if (e.dead || (other && other.dead)) continue;
      const J = Jraw - 3 * e.mass * G * this.h; if (J <= 0) continue;
      let pt = null; try { const c = ca.contactCollider(cb, 0.15); if (c) pt = v2.set(c.point1.x, c.point1.y, c.point1.z); } catch { /* shapes without a contact routine */ }
      const pos = this.position(e, v3); if (!pt || pt.distanceTo(pos) > e.radius * 1.5 + 0.2) pt = v2.copy(pos);
      const dir = new THREE.Vector3().subVectors(pos, pt); if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0); dir.normalize();
      const point = pt.clone();
      if (this.time < 1.2 || this.time < e.immune || e.held || !this.damage(e, point, J * 0.8, dir)) {
        if (this.time > 1.2 && this.time - this.lastSound > 0.03 && J > e.mass * 0.9) { this.lastSound = this.time; this.fx.audio.impact(e.sound, Math.min(1, J / (e.mass * 6 + 4)), point); if (J > 12) this.fx.dust(point, 2, [0.6, 0.58, 0.54], 0.2); }
      }
    }
    this.queue.length = 0;
    if (this.fuses.length) { const due = this.fuses.filter((e) => !e.dead && e.fuse <= this.time); this.fuses = this.fuses.filter((e) => !e.dead && e.fuse > this.time); for (const e of due) this.detonate(e); }
  }

  // draw state: interpolate moving bodies between the last two physics steps
  sync(alpha, dt) {
    for (const e of this.active) { if (e.dead) continue; e.obj.position.lerpVectors(e.p0, e.p1, alpha); e.obj.quaternion.slerpQuaternions(e.q0, e.q1, alpha); if (e.fade == null) e.obj.updateMatrix(); }
    if (this.dying.length) {
      for (const e of this.dying) { if (e.dead) continue; e.fade -= dt; const s = Math.max(0.001, e.fade / 0.35); e.obj.scale.setScalar(s); e.obj.updateMatrix(); if (e.fade <= 0) this.remove(e); }
      this.dying = this.dying.filter((e) => !e.dead); this.debris = this.debris.filter((e) => !e.dead);
    }
  }

  // bodies touching a capsule between two points
  sweep(a, b, radius, cb, excludeBody = null) {
    const mid = v1.addVectors(a, b).multiplyScalar(0.5), d = v2.subVectors(b, a), len = d.length();
    q1.setFromUnitVectors(v3.set(0, 1, 0), d.multiplyScalar(1 / (len || 1)));
    const shape = new this.R.Capsule(len / 2, radius), rot = { x: q1.x, y: q1.y, z: q1.z, w: q1.w };
    const found = [];
    this.world.intersectionsWithShape(mid, rot, shape, (col) => { const e = this.ents.get(col.parent()?.handle); if (e) found.push(e); else found.push(null); return true; }, undefined, grp(7, 15), undefined, excludeBody || undefined);
    for (const e of found) cb(e);
  }

  clear() { for (const e of [...this.ents.values()]) this.remove(e); this.debris = []; this.dying = []; this.fuses = []; this.active = []; this.stats.total = 0; this.stats.wrecked = 0; this.time = 0; }
}
