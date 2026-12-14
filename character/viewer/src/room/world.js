// Rigid-body world. Every prop is a scanned mesh that was cut offline into structural parts and shards
// (see room-assets/build_props.py). Intact props draw the whole scan; damage frees the parts near the hit,
// shatters the ones that took the brunt into their shards, and regroups whatever is still connected.
import * as THREE from 'three';

const grp = (member, filter) => (member << 16) | filter;
export const GROUPS = { world: grp(1, 15), prop: grp(2, 15), debris: grp(4, 7), player: grp(8, 3) };
const G = 9.81;
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const rnd = (a = 1) => (Math.random() * 2 - 1) * a;

// How each class of prop behaves. tough: impulse (N s) that frees a part; shatter: impulse that splits it into shards.
export const CLS = {
  wood:    { density: 430, tough: 15, shatter: 30, sound: 'wood', dust: [0.66, 0.5, 0.32], friction: 0.62, rest: 0.1 },
  solid:   { density: 1900, tough: 150, shatter: 200, sound: 'stone', dust: [0.62, 0.6, 0.57], friction: 0.8, rest: 0.03 },
  ceramic: { density: 620, tough: 2.0, shatter: 3.0, sound: 'ceramic', dust: [0.8, 0.74, 0.66], friction: 0.5, rest: 0.08 },
  glass:   { density: 520, tough: 1.2, shatter: 1.8, sound: 'glass', dust: [0.7, 0.85, 0.75], friction: 0.4, rest: 0.1 },
  shell:   { density: 110, tough: Infinity, shatter: Infinity, sound: 'drum', dust: [0.4, 0.38, 0.36], friction: 0.5, rest: 0.18, dent: true },
  card:    { density: 70, tough: 26, shatter: Infinity, sound: 'soft', dust: [0.7, 0.6, 0.45], friction: 0.75, rest: 0.02 },
  metal:   { density: 320, tough: 60, shatter: Infinity, sound: 'metal', dust: [0.4, 0.4, 0.4], friction: 0.5, rest: 0.15 },
  frame:   { density: 520, tough: 70, shatter: Infinity, sound: 'metal', dust: [0.4, 0.4, 0.4], friction: 0.55, rest: 0.1 },
  rigid:   { density: 320, tough: Infinity, shatter: Infinity, sound: 'metal', dust: [0.4, 0.4, 0.4], friction: 0.55, rest: 0.15, dent: true },
  static:  { density: 500, tough: Infinity, shatter: Infinity, sound: 'metal', dust: [0.4, 0.4, 0.4], friction: 0.6, rest: 0.1 },
};
const BOOM = { hp: 55, radius: 4.2, J: 430 };
export const TUNE = {
  drum_red: { mass: 42, explosive: BOOM }, propane: { mass: 15, explosive: { hp: 45, radius: 3.6, J: 340 } }, lpg: { mass: 17, explosive: { hp: 45, radius: 3.6, J: 340 } },
  jerrycan: { collider: 'box', mass: 9, explosive: { hp: 30, radius: 2.9, J: 250 }, sound: 'metal' },
  drum_blue: { mass: 24 }, drum_rust: { mass: 11, tough: 75, dent: false, sound: 'soft', dust: [0.25, 0.45, 0.8] },
  extinguisher: { mass: 7, jet: true }, tyre: { mass: 9, rest: 0.6, sound: 'soft', dent: false }, cement: { collider: 'box', mass: 25, burst: [0.62, 0.61, 0.58], tough: 40 },
  barrier: { mass: 380 }, toolcart: { mass: 36 }, handtruck: { mass: 11 }, ladder: { mass: 9 }, mstool: { mass: 5 }, schoolchair: { mass: 5, dent: false },
  can: { mass: 0.5, collider: 'cyl' }, oiltin: { mass: 1.2, collider: 'box' }, spray: { mass: 0.4, collider: 'cyl' }, ammo: { mass: 2.5, collider: 'box' }, sledge: { mass: 5 }, wetsign: { mass: 1.2, sound: 'soft', dent: false },
  toolbox: { mass: 6, collider: 'box' }, mdesk: { mass: 55 }, rack: { mass: 34 }, shelves: { mass: 24 }, shelves_wide: { mass: 60 }, pendant: { mass: 6, dent: false },
  crate_a: { mass: 16, collider: 'box' }, crate_b: { mass: 9, collider: 'box' }, crate_mil: { mass: 20, collider: 'box' }, wine_barrel: { mass: 32 }, bench: { mass: 24 }, table: { mass: 16 }, desk: { mass: 34, collider: 'box' }, ptable: { mass: 38 },
  chair: { mass: 5 }, pstool: { mass: 3.5 }, stool: { mass: 3.5 }, bookshelf: { mass: 40 }, bucket: { mass: 2.5 },
  pcrate_a: { collider: 'box', mass: 1.6, tough: 34, sound: 'soft', dust: [0.6, 0.15, 0.15] }, pcrate_b: { collider: 'box', mass: 1.8, tough: 34, sound: 'soft', dust: [0.8, 0.8, 0.8] }, carton: { mass: 3, collider: 'box' },
  sofa: { mass: 45 }, armchair: { mass: 28 }, rocker: { mass: 9 }, gclock: { mass: 40 }, cabinet: { mass: 70 }, drawers: { mass: 45 }, rtable: { mass: 30 }, wlantern: { mass: 2 },
  mclock: { mass: 3, collider: 'box' }, lantern: { mass: 1.2 }, candles: { mass: 1 }, book_a: { mass: 0.7, collider: 'box', sound: 'soft', dent: false }, book_b: { mass: 0.5, collider: 'box', sound: 'soft', dent: false }, book_c: { mass: 0.5, collider: 'box', sound: 'soft', dent: false },
  duck: { mass: 0.3, sound: 'soft', dent: false, rest: 0.5 }, tv: { mass: 12 }, radio: { mass: 6, collider: 'box' }, axe: { mass: 2 }, horse: { mass: 1.5 }, stove: { mass: 30 },
  present_a: { mass: 2.5, collider: 'box', tough: 18 }, present_b: { mass: 3, collider: 'box', tough: 18 }, present_c: { mass: 1.5, collider: 'box', tough: 14 }, present_d: { mass: 6, collider: 'box', tough: 22 },
  candy: { mass: 0.25, dust: [0.95, 0.7, 0.7] }, candy_big: { mass: 14, tough: 6, shatter: 10, dust: [0.95, 0.7, 0.7] }, board: { mass: 2.2, collider: 'box' },
  bauble_r: { mass: 0.15, tough: 0.5, shatter: 0.6, sound: 'glass', dust: [0.8, 0.2, 0.2] }, bauble_g: { mass: 0.15, tough: 0.5, shatter: 0.6, sound: 'glass', dust: [0.9, 0.7, 0.3] }, bauble_b: { mass: 0.15, tough: 0.5, shatter: 0.6, sound: 'glass', dust: [0.3, 0.4, 0.9] },
  train_loco: { mass: 3, dent: false }, train_tender: { mass: 2.4, dent: false }, train_gifts: { mass: 2.4, dent: false }, train_cab: { mass: 2.4, dent: false },
  football: { mass: 0.45, rest: 0.72, dent: false, sound: 'soft', friction: 0.6 }, snowball: { mass: 0.3, tough: 0.6, shatter: 0.8, sound: 'soft', dust: [1.5, 1.55, 1.6] }, snowman: { mass: 40, tough: 4, shatter: 7, sound: 'soft', dust: [1.5, 1.55, 1.6] },
  vase_a: { mass: 1.6 }, vase_b: { mass: 2.2 }, vase_c: { mass: 1.2 }, jug: { mass: 0.8 }, pot: { mass: 1.4 }, bottle_a: { mass: 1.1 }, bottle_b: { mass: 1.1 }, bottle_c: { mass: 1.2 },
};

export class World {
  constructor(RAPIER, scene, assets, fx, { maxDebris = 380 } = {}) {
    this.R = RAPIER; this.scene = scene; this.assets = assets; this.fx = fx; this.maxDebris = maxDebris;
    this.world = new RAPIER.World({ x: 0, y: -G, z: 0 });
    this.h = 1 / 60; this.world.timestep = this.h;
    // softer contact correction: props that start a few centimetres into each other ease apart instead of being fired across the room
    this.world.integrationParameters.contact_natural_frequency = 8;
    this.events = new RAPIER.EventQueue(true);
    this.ents = new Map(); this.active = []; this.tickId = 0; this.time = 0;
    this.fixed = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.debris = []; this.dying = []; this.fuses = []; this.jets = [];
    this.stats = { total: 0, wrecked: 0 };
    this.queue = []; this.lastSound = 0; this.onDetonate = () => {}; this.onLose = () => {}; this.onScore = () => {}; this.onBreak = () => {};
    for (const def of Object.values(assets.props)) this.prepare(def);
  }

  prepare(def) {
    const t = def.tune = { ...CLS[def.cls], ...(TUNE[def.key] || {}) };
    let vol = 0; for (const p of def.pieces) vol += Math.max(p.vol, 1e-7);
    const mass = t.mass ?? Math.max(0.05, vol * t.density);
    for (const p of def.pieces) p.mass = mass * Math.max(p.vol, 1e-7) / vol;
    def.mass = mass;
    for (const part of def.parts) { let n = 0; for (const i of part.pieces) n += def.pieces[i].hull.length; const h = part.hull = new Float32Array(n); n = 0; for (const i of part.pieces) { h.set(def.pieces[i].hull, n); n += def.pieces[i].hull.length; } }
    def.box = new THREE.Box3(def.min.clone(), def.min.clone().add(def.size));
  }

  addStatic(hx, hy, hz, x, y, z, quat) {
    const d = this.R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setCollisionGroups(GROUPS.world).setFriction(0.85).setRestitution(0.04);
    if (quat) d.setRotation(quat);
    return this.world.createCollider(d, this.fixed);
  }

  // ---- geometry for a set of pieces ------------------------------------------------------------------
  geometry(def, pcs, { caps = true, own = false } = {}) {
    const all = pcs.length === def.pieces.length;
    if (!own && all && !caps) return def.geoIntact ??= this.build(def, pcs, false, true);
    if (!own && pcs.length === 1) { const p = def.pieces[pcs[0]]; return p.geo ??= this.build(def, pcs, true, true); }
    return this.build(def, pcs, caps, false, own);
  }

  build(def, pcs, caps, shared, floatNormals = false) {
    const nm = def._mats.length, runs = Array.from({ length: nm + 1 }, () => []);
    let nv = 0; const base = new Map();
    for (const i of pcs) {
      const p = def.pieces[i]; base.set(i, shared ? 0 : nv - p.v[0]); nv += p.v[1];
      for (const [mat, i0, n] of p.runs) if (caps || mat !== nm) runs[mat].push([i0, n, i]);
    }
    let ni = 0; for (const r of runs) for (const x of r) ni += x[1];
    const total = shared ? def.nv : nv, idx = total > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const g = new THREE.BufferGeometry(); let o = 0;
    runs.forEach((r, mat) => {
      if (!r.length) return; const start = o;
      for (const [i0, n, pi] of r) { const b = base.get(pi); for (let k = 0; k < n; k++) idx[o++] = def.idx[i0 + k] + b; }
      g.addGroup(start, o - start, mat);
    });
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    if (shared) { g.setAttribute('position', def.attr.pos); g.setAttribute('normal', def.attr.nor); g.setAttribute('uv', def.attr.uv); }
    else {
      const pos = new Float32Array(nv * 3), nor = floatNormals ? new Float32Array(nv * 3) : new Int8Array(nv * 3), uv = new Float32Array(nv * 2); let w = 0;
      const sp = def.attr.pos.array, sn = def.attr.nor.array, su = def.attr.uv.array;
      for (const i of pcs) {
        const [v0, n] = def.pieces[i].v;
        pos.set(sp.subarray(v0 * 3, (v0 + n) * 3), w * 3); uv.set(su.subarray(v0 * 2, (v0 + n) * 2), w * 2);
        if (floatNormals) for (let k = 0; k < n * 3; k++) nor[w * 3 + k] = sn[v0 * 3 + k] / 127; else nor.set(sn.subarray(v0 * 3, (v0 + n) * 3), w * 3);
        w += n;
      }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3, !floatNormals)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    const bb = new THREE.Box3(); for (const i of pcs) bb.union(def.pieces[i].box);
    g.boundingBox = bb; g.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
    return g;
  }

  // ---- spawning --------------------------------------------------------------------------------------
  // o: pos, quat, pieces (subset), intact, linvel, angvel, gen, counted, immune, keep, kind
  spawn(key, o = {}) {
    const def = typeof key === 'string' ? this.assets.props[key] : key, t = def.tune, R = this.R;
    if (!def) throw new Error('unknown prop ' + key);
    const pcs = o.pieces || def.pieces.map((_, i) => i), all = pcs.length === def.pieces.length, intact = all && o.intact !== false;
    const pos = o.pos || new THREE.Vector3(), quat = o.quat || new THREE.Quaternion();
    const desc = (o.fixed ? R.RigidBodyDesc.fixed() : R.RigidBodyDesc.dynamic()).setTranslation(pos.x, pos.y, pos.z).setRotation(quat).setLinearDamping(0.05).setAngularDamping(0.3);
    if (o.linvel) desc.setLinvel(o.linvel.x, o.linvel.y, o.linvel.z);
    if (o.angvel) desc.setAngvel(o.angvel);
    const body = this.world.createRigidBody(desc);
    const bb = new THREE.Box3(); let mass = 0;
    for (const i of pcs) { bb.union(def.pieces[i].box); mass += def.pieces[i].mass; }
    const size = bb.getSize(new THREE.Vector3()), maxDim = Math.max(size.x, size.y, size.z), centre = bb.getCenter(new THREE.Vector3());
    const single = pcs.length === 1, isDebris = single && maxDim < 0.24 && !o.keep && !all;
    const jth = Math.min(0.5 * (isFinite(t.tough) ? t.tough : 40), Math.max(0.7, mass * 1.1)) + 3 * mass * G * this.h;
    const group = isDebris ? GROUPS.debris : GROUPS.prop;
    const finish = (d, m) => {
      d.setMass(Math.max(m, 0.004)).setFriction(t.friction).setRestitution(t.rest).setCollisionGroups(group);
      if (mass > 0.12) d.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(jth / this.h);
      this.world.createCollider(d, body);
    };
    const boxOf = (b, m) => { const s = b.getSize(v1), c = b.getCenter(v2); finish(R.ColliderDesc.cuboid(Math.max(s.x / 2, 0.005), Math.max(s.y / 2, 0.005), Math.max(s.z / 2, 0.005)).setTranslation(c.x, c.y, c.z), m); };
    const shape = intact ? (t.collider || def.collider) : null;
    if (shape === 'box') boxOf(bb, mass);
    else if (shape === 'ball') finish(R.ColliderDesc.ball(Math.max(size.x, size.z) / 2).setTranslation(centre.x, centre.y, centre.z), mass);
    else if (shape === 'cyl') {
      const r = Math.max(size.x, size.z) / 2, flat = size.y < r;      // tyres lie flat, drums stand
      finish(R.ColliderDesc.roundCylinder(size.y / 2 - 0.02, r - 0.02, 0.02).setTranslation(centre.x, centre.y, centre.z), mass); void flat;
    } else if (intact) {
      for (const part of def.parts) {
        let m = 0; for (const i of part.pieces) m += def.pieces[i].mass;
        const d = R.ColliderDesc.convexHull(part.hull); if (d) finish(d, m); else boxOf(part.box, m);
      }
    } else for (const i of pcs) {
      const p = def.pieces[i], d = p.hull.length >= 12 ? R.ColliderDesc.convexHull(p.hull) : null;
      if (d) finish(d, p.mass); else boxOf(p.box, p.mass);
    }
    const geo = this.geometry(def, pcs, { caps: !intact });
    const obj = new THREE.Mesh(geo, this.assets.materials(def));
    obj.castShadow = !(isDebris && maxDim < 0.07); obj.receiveShadow = true;
    obj.position.copy(pos); obj.quaternion.copy(quat); obj.matrixAutoUpdate = false; obj.updateMatrix();
    this.scene.add(obj);
    const e = { def, tune: t, pcs, body, obj, kind: o.kind || def.key, gen: o.gen || 0, mass, born: this.time, immune: this.time + (o.immune ?? 0), debris: isDebris, dead: false,
      radius: size.length() / 2, centre, explosive: intact && t.explosive ? t.explosive : null, hp: t.explosive ? t.explosive.hp : 0, counted: !!o.counted, intact,
      sp: 0, sp1: 0, p0: pos.clone(), p1: pos.clone(), q0: quat.clone(), q1: quat.clone(), tick: -1, maxDim, held: false, sound: t.sound, ownGeo: !(all && intact) && !single, dents: 0, fixed: !!o.fixed };
    this.ents.set(body.handle, e);
    if (e.counted) this.stats.total++;
    if (single && !all && !o.keep) { this.debris.push(e); this.trim(); }
    return e;
  }

  // Something that can be hit but is not a prop: a target, a dummy, a switch. onHit(J, point, dir, opts) gets every blow.
  addProxy({ pos, quat, half, radius, onHit, kind = 'proxy', kinematic = false, sound = 'soft' }) {
    const R = this.R, desc = (kinematic ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed()).setTranslation(pos.x, pos.y, pos.z); if (quat) desc.setRotation(quat);
    const body = this.world.createRigidBody(desc);
    const cd = (half ? R.ColliderDesc.cuboid(half[0], half[1], half[2]) : R.ColliderDesc.ball(radius)).setCollisionGroups(GROUPS.prop).setFriction(0.6).setRestitution(0.2).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(40);
    this.world.createCollider(cd, body);
    const r = half ? Math.hypot(half[0], half[1], half[2]) : radius, q = quat ? new THREE.Quaternion(quat.x, quat.y, quat.z, quat.w) : new THREE.Quaternion();
    const e = { def: null, tune: CLS.static, pcs: [], body, obj: new THREE.Object3D(), kind, gen: 0, mass: 0, born: this.time, immune: 0, debris: false, dead: false, radius: r, centre: new THREE.Vector3(), explosive: null, hp: 0, counted: false, intact: true,
      sp: 0, sp1: 0, p0: pos.clone(), p1: pos.clone(), q0: q.clone(), q1: q.clone(), tick: -1, maxDim: r * 2, held: false, sound, ownGeo: false, dents: 0, proxy: true, onHit };
    this.ents.set(body.handle, e); return e;
  }
  // a fixed prop comes loose
  release(e) { if (e.dead || !e.fixed) return; e.fixed = false; e.body.setBodyType(this.R.RigidBodyType.Dynamic, true); e.body.wakeUp(); }

  remove(e) {
    if (e.dead) return; e.dead = true;
    if (e.held) this.onLose(e);
    this.ents.delete(e.body.handle); this.world.removeRigidBody(e.body);
    this.scene.remove(e.obj); if (e.ownGeo) e.obj.geometry.dispose();
  }

  // keep the fragment count inside the budget: the oldest small pieces shrink away first
  trim() {
    let over = -this.maxDebris; for (const e of this.debris) if (!e.dead && e.fade == null) over++;
    for (const e of this.debris) { if (over <= 0) break; if (e.dead || e.held || e.fade != null) continue; e.fade = 0.35; this.dying.push(e); over--; }
  }

  toWorld(e, local, out) { const t = e.body.translation(), r = e.body.rotation(); return out.copy(local).applyQuaternion(q1.set(r.x, r.y, r.z, r.w)).add(v4.set(t.x, t.y, t.z)); }
  toLocal(e, world, out) { const t = e.body.translation(), r = e.body.rotation(); return out.copy(world).sub(v4.set(t.x, t.y, t.z)).applyQuaternion(q1.set(-r.x, -r.y, -r.z, r.w)); }
  position(e, out) { return this.toWorld(e, e.centre, out); }

  // ---- damage ----------------------------------------------------------------------------------------
  // Push a dent into sheet metal around the hit.
  dent(e, point, dir, J) {
    if (e.dents > 14 || e.pcs.length !== e.def.pieces.length) return;
    if (!e.dentGeo) { const g = this.build(e.def, e.pcs, !e.intact, false, true); if (e.ownGeo) e.obj.geometry.dispose(); e.obj.geometry = g; e.ownGeo = true; e.dentGeo = true; }
    e.dents++;
    const hit = this.toLocal(e, point, v1), r = e.body.rotation(), ld = v2.copy(dir).applyQuaternion(q1.set(-r.x, -r.y, -r.z, r.w));
    const inward = v3.copy(e.centre).sub(hit); inward.y *= 0.2; if (inward.lengthSq() > 1e-6) ld.lerp(inward.normalize(), 0.6).normalize();
    const rad = Math.min(0.3, 0.11 + J / 700), depth = Math.min(0.075, 0.014 + J / 2600), pos = e.obj.geometry.attributes.position, a = pos.array, r2 = rad * rad;
    let any = false;
    for (let i = 0; i < a.length; i += 3) {
      const dx = a[i] - hit.x, dy = a[i + 1] - hit.y, dz = a[i + 2] - hit.z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > r2) continue;
      const w = (1 - d2 / r2); const k = depth * w * w; a[i] += ld.x * k; a[i + 1] += ld.y * k; a[i + 2] += ld.z * k; any = true;
    }
    if (any) { pos.needsUpdate = true; e.obj.geometry.computeVertexNormals(); }
  }

  child(e, pcs, o) {
    const bt = e.body.translation(), br = e.body.rotation();
    return this.spawn(e.def, { pieces: pcs, intact: false, pos: new THREE.Vector3(bt.x, bt.y, bt.z), quat: new THREE.Quaternion(br.x, br.y, br.z, br.w), kind: e.kind, ...o });
  }

  // A set of pieces leaves as its own body, thrown away from the hit.
  fling(e, pcs, hitW, dir, speed, gen) {
    const def = e.def, bt = e.body.translation(), lv = e.body.linvel(), av = e.body.angvel();
    const c = v1.set(0, 0, 0); for (const i of pcs) c.add(def.pieces[i].c); c.multiplyScalar(1 / pcs.length);
    const cw = this.toWorld(e, c, v2), rx = cw.x - bt.x, ry = cw.y - bt.y, rz = cw.z - bt.z;
    const out = v3.subVectors(cw, hitW), dist = out.length(); out.multiplyScalar(1 / (dist || 1));
    const f = speed * (0.45 + 0.55 * Math.random()) / (1 + dist * 1.5);
    const vel = new THREE.Vector3(lv.x + av.y * rz - av.z * ry, lv.y + av.z * rx - av.x * rz, lv.z + av.x * ry - av.y * rx)
      .addScaledVector(dir, f).addScaledVector(out, f * 0.55).add(v4.set(rnd(0.6), Math.random() * 1.2, rnd(0.6)).multiplyScalar(Math.min(1, speed / 3)));
    const sp = Math.min(12, speed * 1.8) * (pcs.length > 1 ? 0.4 : 1);
    return this.child(e, pcs, { linvel: vel, angvel: { x: av.x + rnd(sp), y: av.y + rnd(sp), z: av.z + rnd(sp) }, gen, immune: 0.35 });
  }

  // Apply damage J (N s) at a world point. Returns true if something broke.
  damage(e, point, J, dir, { all = false, contact = false, other = null } = {}) {
    const dentJ = contact ? Math.max(14, e.mass * 3) : 14;
    if (e.dead) return false;
    if (e.onHit) { const r = e.onHit(J, point, dir, { all, contact, other }); if (r === 'stop') return true; if (e.proxy || e.dead) return false; }
    const t = e.tune, def = e.def;
    if (e.explosive) {
      e.hp -= J; if (t.dent !== false && J > dentJ) this.dent(e, point, dir, J);
      if (e.hp <= 0 && e.fuse == null) { e.fuse = this.time + 0.06 + Math.random() * 0.22; this.fuses.push(e); }
      return false;
    }
    if (t.jet && !e.jet && J > 30) { e.jet = 2.4; this.jets.push(e); }
    if (!all && !isFinite(t.tough)) { if (t.dent && J > dentJ) this.dent(e, point, dir, J); return false; }
    if (e.pcs.length === 1) return false;
    const hit = this.toLocal(e, point, new THREE.Vector3());
    const parts = new Map(); for (const i of e.pcs) { const k = def.pieces[i].part; let a = parts.get(k); if (!a) parts.set(k, a = []); a.push(i); }
    const freed = [], kept = [];
    if (parts.size === 1) {
      if (!all && (e.gen >= 3 || J < Math.min(t.shatter, t.tough * 2) * (0.5 + 0.5 * e.gen))) return false;
      freed.push([e.pcs, true]);
    } else {
      const R = J >= 0.5 * t.tough ? Math.min(1.3, 0.16 + 0.2 * Math.sqrt(J / t.tough)) : -1;
      for (const [k, list] of parts) {
        const d = all ? 0 : def.parts[k].box.distanceToPoint(hit);
        if (all || d < R) { const jl = all ? J : J * (1 - d / R); freed.push([list, jl >= t.shatter * (all ? 0.3 + Math.random() : 1)]); } else kept.push(k);
      }
      if (!freed.length) return false;
      if (kept.length && kept.length < 0.3 * parts.size) { for (const k of kept) freed.push([parts.get(k), false]); kept.length = 0; }
    }
    let freedMass = 0; for (const [list] of freed) for (const i of list) freedMass += def.pieces[i].mass;
    const speed = Math.min(9, 0.8 + J / (freedMass + 3)), gen = e.gen + 1;
    const budget = this.debris.length < this.maxDebris * 1.5;
    let n = 0;
    for (const [list, shatter] of freed) {
      if (shatter && list.length > 1 && budget) for (const i of list) { this.fling(e, [i], point, dir, speed, gen); n++; }
      else { this.fling(e, list, point, dir, speed, gen); n++; }
    }
    // what is left: connected groups stay rigid
    const keptSet = new Set(kept), seen = new Set(), lv = e.body.linvel(), av = e.body.angvel();
    for (const k of kept) {
      if (seen.has(k)) continue; const grp = [], stack = [k]; seen.add(k);
      while (stack.length) { const a = stack.pop(); grp.push(a); for (const b of def.parts[a].link) if (keptSet.has(b) && !seen.has(b)) { seen.add(b); stack.push(b); } }
      const pcs = grp.flatMap((x) => parts.get(x));
      const c = this.child(e, pcs, { linvel: lv, angvel: av, gen: e.gen, immune: 0.3, keep: grp.length > 1 });
      c.body.applyImpulseAtPoint(v1.copy(dir).multiplyScalar(Math.min(J * 0.3, c.mass * 3)), point, true);
    }
    if (e.counted) { this.stats.wrecked++; this.onScore(e); }
    this.onBreak(e, point, dir);
    if (t.burst) this.fx.dust(point, 46, t.burst, 0.9, 1.6, 1.3);
    this.fx.breakFx(point, dir, t, Math.min(1, J / 150), n);
    this.remove(e);
    return true;
  }

  // A blow that breaks what it can and shoves what it cannot.
  strike(e, point, J, dir, push = 8) {
    if (this.damage(e, point, J, dir) || e.dead) return true;
    e.body.applyImpulseAtPoint(v1.copy(dir).multiplyScalar(Math.min(J, e.mass * push)), point, true);
    if (e.sound === 'metal' || e.sound === 'drum') this.fx.sparks(point, dir, 5);
    return false;
  }

  explode(point, radius, Jmax, { exclude = null, lift = 0.4, push = 11 } = {}) {
    for (const e of [...this.ents.values()]) {
      if (e === exclude || e.dead) continue;
      const c = this.position(e, new THREE.Vector3()), dv = c.clone().sub(point), d = Math.max(0, dv.length() - e.radius * 0.6);
      if (d > radius) continue;
      // switches, dummies and targets do not react through a wall
      if (e.proxy) { const o = v2.set(point.x, point.y + 0.5, point.z), to = v3.copy(c).sub(o), len = to.length(); if (len > 0.3 && this.world.castRay(new this.R.Ray(o, to.multiplyScalar(1 / len)), len - 0.1, true, undefined, grp(15, 1))) continue; }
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
    w.forEachActiveRigidBody((b) => { const e = this.ents.get(b.handle); if (!e) return; const t = b.translation(), r = b.rotation(); e.p1.set(t.x, t.y, t.z); e.q1.set(r.x, r.y, r.z, r.w); e.tick = this.tickId; e.sp1 = e.sp; e.sp = e.p0.distanceTo(e.p1) / this.h; this.active.push(e); });
    for (const e of prev) if (e.tick !== this.tickId && !e.dead) { e.obj.position.copy(e.p1); e.obj.quaternion.copy(e.q1); e.obj.updateMatrix(); }
    this.events.drainContactForceEvents((ev) => {
      const c1 = w.getCollider(ev.collider1()), c2 = w.getCollider(ev.collider2()); if (!c1 || !c2) return;
      const J = ev.totalForceMagnitude() * this.h, e1 = this.ents.get(c1.parent()?.handle), e2 = this.ents.get(c2.parent()?.handle);
      if (e1) this.queue.push([e1, J, c1, c2, e2]); if (e2) this.queue.push([e2, J, c2, c1, e1]);
    });
    for (const [e, Jraw, ca, cb, other] of this.queue) {
      if (e.dead || (other && other.dead)) continue;
      const J = Jraw - 3 * e.mass * G * this.h; if (J <= 0) continue;
      // resting and settling contacts are not impacts: something has to be moving
      const moving = Math.max(e.tick >= this.tickId - 1 ? Math.max(e.sp, e.sp1) : 0, other && other.tick >= this.tickId - 1 ? Math.max(other.sp, other.sp1) : 0); if (moving < 1.0) continue;
      let pt = null; try { const c = ca.contactCollider(cb, 0.15); if (c) pt = v2.set(c.point1.x, c.point1.y, c.point1.z); } catch { /* shapes without a contact routine */ }
      const pos = this.position(e, v3); if (!pt || pt.distanceTo(pos) > e.radius * 1.5 + 0.2) pt = v2.copy(pos);
      const dir = new THREE.Vector3().subVectors(pos, pt); if (dir.lengthSq() < 1e-6) dir.set(0, 1, 0); dir.normalize();
      const point = pt.clone();
      if (this.time < 0.3 || this.time < e.immune || e.held || !this.damage(e, point, J * 0.8, dir, { contact: true, other })) {
        if (this.time > 0.3 && this.time - this.lastSound > 0.03 && J > e.mass * 0.9) { this.lastSound = this.time; if (J > 12) this.fx.dust(point, 2, [0.6, 0.58, 0.54], 0.2); }
      }
    }
    this.queue.length = 0;
    if (this.fuses.length) { const due = this.fuses.filter((e) => !e.dead && e.fuse <= this.time); this.fuses = this.fuses.filter((e) => !e.dead && e.fuse > this.time); for (const e of due) this.detonate(e); }
    if (this.jets.length) {
      for (const e of this.jets) {
        if (e.dead || e.jet <= 0) continue; e.jet -= this.h;
        const r = e.body.rotation(), up = v1.set(0.25, 1, 0).normalize().applyQuaternion(q1.set(r.x, r.y, r.z, r.w)), top = this.toWorld(e, v2.set(0, e.def.size.y * 0.9, 0), v3);
        e.body.applyImpulseAtPoint({ x: -up.x * 1.5, y: -up.y * 1.5 + 0.35, z: -up.z * 1.5 }, top, true);
        e.body.applyTorqueImpulse({ x: rnd(0.12), y: rnd(0.12), z: rnd(0.12) }, true);
        this.fx.jet(top, up);
      }
      this.jets = this.jets.filter((e) => !e.dead && e.jet > 0);
    }
  }

  // Let a freshly laid-out room come to rest before anyone sees it, then put everything to sleep where it lies.
  settle(steps = 220) {
    // overlapping hulls must ease apart, not fire each other across the room: cap every body's speed while the layout settles
    const calm = (n) => { for (let i = 0; i < n; i++) { this.world.step();
      for (const e of this.ents.values()) { if (e.kind === 'lamp' || e.proxy) continue; const b = e.body, v = b.linvel(), sp = Math.hypot(v.x, v.y, v.z), w = b.angvel(), ws = Math.hypot(w.x, w.y, w.z);
        if (sp > 1.2) b.setLinvel({ x: v.x * 1.2 / sp, y: v.y * 1.2 / sp, z: v.z * 1.2 / sp }, false); if (ws > 2.5) b.setAngvel({ x: w.x * 2.5 / ws, y: w.y * 2.5 / ws, z: w.z * 2.5 / ws }, false); } } };
    // then prove it: run free for a second with nothing able to break; if anything still jumps, let it land and settle again
    const free = (n) => { let top = 0; for (let i = 0; i < n; i++) { this.world.step(); for (const e of this.ents.values()) { if (e.kind === 'lamp' || e.proxy) continue; const v = e.body.linvel(); top = Math.max(top, Math.hypot(v.x, v.y, v.z)); } } return top; };
    const rest = () => { for (const e of this.ents.values()) {
      const b = e.body, t = b.translation(), r = b.rotation();
      e.p0.set(t.x, t.y, t.z); e.p1.copy(e.p0); e.q0.set(r.x, r.y, r.z, r.w); e.q1.copy(e.q0); e.sp = e.sp1 = 0;
      e.obj.position.copy(e.p1); e.obj.quaternion.copy(e.q1); e.obj.updateMatrix();
      if (e.kind !== 'lamp') { b.setLinvel({ x: 0, y: 0, z: 0 }, false); b.setAngvel({ x: 0, y: 0, z: 0 }, false); b.sleep(); } } };
    calm(steps); for (let k = 0; k < 4 && free(70) > 1.6; k++) calm(140);
    rest(); for (let k = 0; k < 4 && free(30) > 1.6; k++) { calm(140); rest(); }      // being put to sleep and woken must not disturb it either
    rest();
    this.active = [];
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
    this.world.intersectionsWithShape(mid, rot, shape, (col) => { found.push(this.ents.get(col.parent()?.handle) || null); return true; }, undefined, grp(7, 15), undefined, excludeBody || undefined);
    for (const e of found) cb(e);
  }

  clear() { for (const e of [...this.ents.values()]) this.remove(e); this.debris = []; this.dying = []; this.fuses = []; this.jets = []; this.active = []; this.stats.total = 0; this.stats.wrecked = 0; this.time = 0; }
}
