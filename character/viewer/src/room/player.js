// The character in the room: capsule controller, locomotion blending, bat hits traced from the animated bat,
// ground slam, gauntlet blast, and grabbing / throwing with the gauntlet.
import * as THREE from 'three';
import { GROUPS } from './world.js';
import { Physics as Springs } from '../physics.js';

const UP = new THREE.Vector3(0, 1, 0);
const a1 = new THREE.Vector3(), a2 = new THREE.Vector3(), a3 = new THREE.Vector3(), a4 = new THREE.Vector3();
const BAT_LEN = 0.86;
// ts = playback rate; win = clip seconds in which the bat does damage; end = when control returns; fire = moment of the gauntlet pulse
const clamp = THREE.MathUtils.clamp, sstep = THREE.MathUtils.smoothstep;
// ts = playback rate; win = clip seconds in which the bat does damage; end = when control returns; fire = moment of the gauntlet pulse
export const ATTACKS = {
  swing: { clip: 'Swing', ts: 1.8, J: 70, win: [0.84, 1.14], end: 1.3, chain: 1.12, stop: 0.055, shake: 0.28, move: 0.55, next: 'swing2' },
  swing2: { clip: 'Swing2', ts: 1.45, J: 85, win: [0.08, 0.42], end: 0.62, chain: 0.44, stop: 0.065, shake: 0.32, move: 0.55, next: 'swing', nextFrom: 0.5 },
  smash: { clip: 'GroundSlam', ts: 1.0, J: 210, win: [0.86, 1.02], end: 1.7, stop: 0.09, shake: 0.4, move: 0, rooted: true },
  blast: { clip: 'GauntletBlast', ts: 1.0, J: 170, end: 1.05, fire: 0.55, move: 0.4 },
  throw: { clip: 'GauntletBlast', ts: 1.7, from: 0.4, end: 0.95, fire: 0.56, move: 0.7 },
};
const GAME_CLIPS = ['Idle', 'Walk', 'Run', 'Jump', 'Fall', 'Land', 'Carry', 'Swing', 'Swing2', 'GroundSlam', 'GauntletBlast'];
const LEGS = /^(root|hips|thigh|shin|foot|toe|canisters|charm|strap)/, ARM = /^((clav|upperarm|forearm|armfix|hand|index\d|middle\d|ring\d|pinky\d|thumb\d)L|cable_anchor)$/;
const PARTS = ['legs', 'body', 'arm'];

// Every clip is split into legs / body / gauntlet arm so each can play something different:
// he keeps running under a swing, and holds the gauntlet out while the rest of him moves.
class Layers {
  constructor(mixer, clips) {
    this.act = {}; this.dur = {}; this.w = { legs: new Map(), body: new Map(), arm: new Map() };
    for (const clip of clips) {
      if (!GAME_CLIPS.includes(clip.name)) continue;
      const sets = { legs: [], body: [], arm: [] };
      for (const t of clip.tracks) { if (t.name.endsWith('.scale')) continue; const b = t.name.slice(0, t.name.lastIndexOf('.')); sets[LEGS.test(b) ? 'legs' : ARM.test(b) ? 'arm' : 'body'].push(t); }
      this.dur[clip.name] = clip.duration; this.act[clip.name] = {};
      for (const g of PARTS) { const a = mixer.clipAction(new THREE.AnimationClip(clip.name + ':' + g, clip.duration, sets[g])); a.timeScale = 0; a.play(); a.setEffectiveWeight(0); a.enabled = false; this.act[clip.name][g] = a; }
    }
  }
  begin() { for (const g of PARTS) this.w[g].clear(); }
  // layers in priority order, each taking its share of what the ones above left; returns the remainder
  mix(g, list) { let rem = 1; for (const [n, w] of list) { if (!n) continue; const k = rem * clamp(w, 0, 1); if (k > 1e-4) this.w[g].set(n, (this.w[g].get(n) || 0) + k); rem -= k; if (rem <= 1e-4) return 0; } return rem; }
  time(name, t) { const d = this.dur[name]; t = t < 0 ? 0 : t > d - 1e-4 ? d - 1e-4 : t; for (const g of PARTS) this.act[name][g].time = t; }
  loop(name, t) { const d = this.dur[name]; this.time(name, ((t % d) + d) % d); }
  apply() { for (const n in this.act) for (const g of PARTS) { const a = this.act[n][g], w = this.w[g].get(n) || 0; a.enabled = w > 0; a.setEffectiveWeight(w); } }
}

export class Player {
  constructor(gltf, world, fx, spawn) {
    this.root = gltf.scene; this.world = world; this.fx = fx; this.spawn = spawn.clone();
    const R = world.R;
    this.radius = 0.27; this.half = 0.56; this.cy = this.radius + this.half + 0.03;
    this.mod = { power: 1, speed: 1, jump: 0 };
    this.body = world.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, this.cy, spawn.z));
    this.collider = world.world.createCollider(R.ColliderDesc.capsule(this.half, this.radius).setCollisionGroups(GROUPS.player).setFriction(0), this.body);
    const c = this.ctrl = world.world.createCharacterController(0.025);
    c.enableAutostep(0.34, 0.18, false); c.enableSnapToGround(0.22); c.setApplyImpulsesToDynamicBodies(true); c.setCharacterMass(75); c.setMaxSlopeClimbAngle(0.9); c.setMinSlopeSlideAngle(0.7);
    this.pos = new THREE.Vector3(spawn.x, this.cy, spawn.z); this.p0 = this.pos.clone(); this.vel = new THREE.Vector3(); this.grounded = true; this.airT = 0; this.coyote = 0; this.jumpBuf = 0; this.jumped = false; this.peakY = this.pos.y;
    this.yaw = Math.PI; this.wish = new THREE.Vector3(); this.speed = 0;
    this.bones = {}; this.root.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    this.bat = this.bones.bat; this.hand = this.bones.handL;
    this.mixer = new THREE.AnimationMixer(this.root); this.layers = new Layers(this.mixer, gltf.animations);
    this.walkT = 0; this.runT = 0; this.idleT = 0; this.fallT = 0; this.carryT = 0; this.jumpT = 0; this.landT = 9; this.airW = 0; this.riseW = 0; this.carryW = 0; this.landK = 0;
    this.springs = new Springs(this.root);
    this.state = 'move'; this.atk = null; this.atkT = 0; this.atkW = 0; this.prev = null; this.hitSet = new Set(); this.slammed = false; this.fired = false; this.queued = null; this.plunge = false;
    this.tip = new THREE.Vector3(); this.grip = new THREE.Vector3(); this.tipPrev = new THREE.Vector3(); this.gripPrev = new THREE.Vector3(); this.tipVel = new THREE.Vector3(); this.haveTip = false;
    this.held = null; this.stepPhase = 0; this.fwd = new THREE.Vector3(0, 0, -1); this.target = null; this.scan = 0;
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, 1, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.9, 2.6), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.beam.visible = false; this.beam.frustumCulled = false; world.scene.add(this.beam);
    world.onLose = (e) => { if (e === this.held) this.held = null; if (e === this.target) this.target = null; };
  }

  warp(x, y, z, yaw) { this.pos.set(x, y + this.cy, z); this.p0.copy(this.pos); this.vel.set(0, 0, 0); this.body.setTranslation(this.pos, true); this.yaw = yaw; this.rope = null; this.endAttack(true); this.grounded = true; }
  reset() {
    this.pos.set(this.spawn.x, this.cy, this.spawn.z); this.p0.copy(this.pos); this.vel.set(0, 0, 0); this.body.setTranslation(this.pos, true); this.yaw = Math.PI;
    this.held = null; this.target = null; this.rope = null; this.endAttack(true); this.springs.reset(); this.haveTip = false; this.airW = 0; this.landT = 9; this.grounded = true;
  }

  start(type, from = 0) {
    const d = ATTACKS[type]; if (!d) return;
    if (this.atk && this.atk.clip !== d.clip && this.atkW > 0.05) this.prev = { clip: this.atk.clip, w: this.atkW };
    else if (this.atk && this.atk.clip === d.clip) this.prev = null;
    if (!this.atk || this.atk.clip !== d.clip) this.atkW = Math.min(this.atkW, 0.0);
    this.state = 'attack'; this.atk = d; this.atkType = type; this.atkT = Math.max(from, d.from || 0);
    this.hitSet.clear(); this.slammed = false; this.fired = false; this.queued = null; this.landed = false; this.swished = false;
    this.plunge = type === 'smash' && !this.grounded; this.plungeK = this.plunge ? 1 : 0;
    if (this.plunge) { this.atkT = 0.5; this.vel.y = Math.min(this.vel.y, 1.5); this.vel.x *= 0.4; this.vel.z *= 0.4; }

  }
  endAttack(now = false) { this.state = 'move'; this.plunge = false; if (now) { this.atk = null; this.prev = null; this.atkW = 0; } }

  // turn an attack toward the nearest thing worth hitting that is roughly where the camera points
  assist(f, reach = 2.7) {
    let best = null, bs = 0.72;
    for (const e of this.world.ents.values()) {
      if (e.dead || e.debris || e === this.held || e.kind === 'lamp') continue;
      const c = this.world.position(e, a3), dx = c.x - this.pos.x, dz = c.z - this.pos.z, d = Math.hypot(dx, dz); if (d > reach + e.radius * 0.5 || d < 0.05 || Math.abs(c.y - this.pos.y) > 1.6) continue;
      const cos = (dx * f.x + dz * f.z) / d, s = cos - d * 0.04; if (cos > 0.72 && s > bs) { bs = s; best = Math.atan2(dx, dz); }
    }
    return best ?? Math.atan2(f.x, f.z);
  }

  // camYaw: direction the camera looks (radians, 0 = -Z)
  control(input, camYaw, dt) {
    const ax = input.axis(), f = a1.set(-Math.sin(camYaw), 0, -Math.cos(camYaw)), r = a2.set(-f.z, 0, f.x);
    this.ropeCool = Math.max(0, (this.ropeCool || 0) - dt);
    if (this.rope) {                                                                    // on a rope: up / down, jump to leap off
      for (const t of ['swing', 'smash', 'blast', 'grab']) input.take(t);
      this.camFwd = (this.camFwd || new THREE.Vector3()).copy(f); this.wish.set(0, 0, 0); this.vel.set(0, ax.y * 2.5, 0);
      let d = Math.atan2(f.x, f.z) - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, 10 * dt); this.fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      if (input.take('jump')) { this.rope = null; this.ropeCool = 0.6; this.vel.set(f.x * 4.2, 5.6, f.z * 4.2); this.jumped = true; this.jumpT = 0; this.coyote = 0; }
      return;
    }
    this.wish.set(0, 0, 0).addScaledVector(f, ax.y).addScaledVector(r, ax.x);
    const mag = Math.min(1, this.wish.length()), sprint = input.sprint && mag > 0.5;
    this.camFwd = (this.camFwd || new THREE.Vector3()).copy(f);
    for (const t of ['swing', 'smash', 'blast']) if (input.take(t)) {
      if (this.held) { if (this.state === 'move') { this.start('throw'); this.faceTarget = Math.atan2(f.x, f.z); } continue; }
      if (this.state === 'move' && (this.grounded || t !== 'blast')) { this.start(t); this.faceTarget = t === 'blast' ? Math.atan2(f.x, f.z) : this.assist(f, t === 'smash' ? 2.2 : 2.7); }
      else if (this.state === 'attack') this.queued = t;
    }
    if (input.take('grab')) { if (this.held) { if (this.state === 'move') { this.start('throw'); this.faceTarget = Math.atan2(f.x, f.z); } } else if (this.state === 'move') this.grab(); }
    if (input.take('jump')) { this.jumpBuf = 0.13; this.jumpKey = input.keys.has('Space'); }
    this.jumpBuf -= dt;
    const rooted = this.state === 'attack' && this.atk.rooted;
    if (this.jumpBuf > 0 && this.coyote > 0 && !rooted) { this.vel.y = (this.over ? 7.4 : 6.4) + this.mod.jump; this.grounded = false; this.coyote = 0; this.jumpBuf = 0; this.jumped = true; this.jumpT = 0; this.airT = Math.max(this.airT, 0.01); this.fx.dust(a3.set(this.pos.x, this.pos.y - this.cy + 0.05, this.pos.z), 3, [0.6, 0.57, 0.52], 0.2, 0.2, 0.3); }
    if (this.jumped && this.jumpKey && !input.keys.has('Space') && this.vel.y > 2.6) { this.vel.y *= 0.55; this.jumpKey = false; }   // short hop
    let target = 0, turn = null;
    const k0 = this.state === 'attack' ? this.atk.move : 1;
    if (mag > 0.05) { target = (sprint && this.state === 'move' && !this.held ? 5.3 : 3.5) * mag * k0 * (this.over ? 1.3 : 1) * this.mod.speed; if (this.state === 'move') turn = Math.atan2(this.wish.x, this.wish.z); }
    if (this.state === 'attack') turn = this.faceTarget;
    else if (this.held && (mag <= 0.05 || true)) turn = Math.atan2(f.x, f.z);
    const k = Math.min(1, (this.grounded ? (target > 0.1 ? 14 : 18) : 3.2) * dt);
    if (mag > 0.05) this.wish.normalize();
    this.vel.x += (this.wish.x * target - this.vel.x) * k; this.vel.z += (this.wish.z * target - this.vel.z) * k;
    if (turn !== null) { let d = turn - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, (this.state === 'attack' ? 14 : 13) * dt); }
    this.fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  launch(vy, vx = 0, vz = 0) { this.vel.set(vx, vy, vz); this.grounded = false; this.coyote = 0; this.jumped = true; this.jumpT = 0.12; this.airT = Math.max(this.airT, 0.01); this.peakY = this.pos.y; }
  tick(h) {
    this.p0.copy(this.pos);
    if (this.rope) {
      const r = this.rope, y = this.pos.y - this.cy + this.vel.y * h;
      if (y <= r.y0 && this.vel.y < 0) { this.rope = null; this.ropeCool = 0.5; }
      else { const k = Math.min(1, 12 * h); this.pos.x += (r.x - this.fwd.x * 0.3 - this.pos.x) * k; this.pos.z += (r.z - this.fwd.z * 0.3 - this.pos.z) * k; this.pos.y = Math.min(r.y1, Math.max(r.y0, y)) + this.cy;
        this.grounded = false; this.airT = 0.3; this.jumped = true; this.jumpT = 0.2; this.peakY = this.pos.y; this.body.setNextKinematicTranslation(this.pos); if (this.held) this.carry(h); return; }
    }
    const g = this.plunge ? 46 : this.vel.y > 0 ? 17 : 23;                                   // falls a little faster than he rises
    this.vel.y = Math.max(-32, this.vel.y - g * h);
    this.ctrl.computeColliderMovement(this.collider, { x: this.vel.x * h, y: this.vel.y * h, z: this.vel.z * h }, undefined, GROUPS.player);
    const m = this.ctrl.computedMovement(), was = this.grounded; this.grounded = this.ctrl.computedGrounded() && this.vel.y <= 0.01;
    if (this.grounded) {
      if (!was && this.airT > 0.12) this.land(this.peakY - this.pos.y, -this.vel.y);
      this.vel.y = -1.5; this.airT = 0; this.coyote = 0.11; this.jumped = false; this.peakY = this.pos.y;
    } else { this.airT += h; this.coyote -= h; this.peakY = Math.max(this.peakY, this.pos.y); }
    if (m.y < this.vel.y * h * 0.5 && this.vel.y > 0) this.vel.y = 0;          // bumped a ceiling or prop overhead
    this.pos.x += m.x; this.pos.y += m.y; this.pos.z += m.z;
    if (this.pos.y < -5) { this.pos.set(this.spawn.x, this.cy + 0.5, this.spawn.z); this.vel.set(0, 0, 0); }
    this.body.setNextKinematicTranslation(this.pos);
    if (this.held) this.carry(h);
  }

  land(drop, speed) {
    const k = clamp((speed - 3) / 9, 0, 1), feet = a1.set(this.pos.x, this.pos.y - this.cy + 0.05, this.pos.z);
   
    if (speed > 3) { this.landT = 0; this.landK = 0.45 + 0.55 * k; this.fx.dust(feet, 4 + Math.round(8 * k), [0.6, 0.57, 0.52], 0.25 + 0.3 * k, 0.3, 0.35 + 0.2 * k); }
    if (k > 0.45) this.fx.shake(0.18 * k);
    void drop;
  }

  pick() {
    const o = a1.copy(this.pos), f = this.camFwd || this.fwd; let best = null, bs = Infinity;
    for (const e of this.world.ents.values()) {
      if (e.dead || e.proxy || e.fixed || e.rail || e.kind === 'lamp' || e.mass > 60 || e.fade != null || (e.debris && e.maxDim < 0.1)) continue;
      const c = this.world.position(e, a2), v = a3.subVectors(c, o), d = v.length(); if (d > 3.6 || d < 0.2) continue;
      const cos = (v.x * f.x + v.z * f.z) / (Math.hypot(v.x, v.z) || 1); if (cos < 0.55) continue;
      const s = d * (1.6 - cos) / Math.min(1.5, 0.4 + e.radius); if (s < bs) { bs = s; best = e; }
    }
    return best;
  }
  grab() {
    const best = this.grabOverride?.() || this.pick();
    if (!best) { return; }
    this.hold(best);
  }
  hold(best) {
    this.held = best; this.target = null; best.held = true; best.body.setGravityScale(0, true); best.body.wakeUp();
    for (let i = 0; i < best.body.numColliders(); i++) best.body.collider(i).setCollisionGroups(GROUPS.debris);
   
  }
  carry(h) {
    const e = this.held, b = e.body, t = b.translation(), c = this.world.position(e, a1), off = a2.set(c.x - t.x, c.y - t.y, c.z - t.z);
    const goal = a3.copy(this.pos).addScaledVector(this.fwd, 0.85 + e.radius * 0.85).addScaledVector(a4.set(this.fwd.z, 0, -this.fwd.x), 0.18); goal.y += 0.38 + Math.sin(this.world.time * 2.6) * 0.03; goal.sub(off);
    const v = a4.set(goal.x - t.x, goal.y - t.y, goal.z - t.z).multiplyScalar(13); if (v.length() > 14) v.setLength(14);
    b.setLinvel(v, true); const w = b.angvel(); b.setAngvel({ x: w.x * 0.85, y: w.y * 0.85 + 0.25, z: w.z * 0.85 }, true);
  }
  throwHeld() {
    const e = this.held; if (!e) return; this.held = null; e.held = false; if (e.dead) return;
    const b = e.body; b.setGravityScale(e.grav ?? 1, true); b.enableCcd(true);
    for (let i = 0; i < b.numColliders(); i++) b.collider(i).setCollisionGroups(e.debris ? GROUPS.debris : GROUPS.prop);
    const dir = this.aim ? a1.copy(this.aim) : a1.copy(this.fwd); dir.y = Math.max(dir.y, -0.25) + 0.16; dir.normalize();
    const sp = Math.min(19, 9 + 220 / (e.mass + 6));
    b.setLinvel({ x: dir.x * sp, y: dir.y * sp, z: dir.z * sp }, true); b.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 6 }, true);
    e.immune = this.world.time + 0.05; this.fx.shake(0.12);
    this.fx.ring(this.world.position(e, a2).clone(), 0.1, 0.7, 0.25, 0xb050ff, dir.clone());
  }

  // after physics: place the model, animate, then trace the bat through the world
  frame(dt, alpha, aim) {
    this.aim = aim;
    const root = this.root; root.position.lerpVectors(this.p0, this.pos, alpha); root.position.y -= this.cy; root.rotation.y = this.yaw;
    const sp = Math.hypot(this.vel.x, this.vel.z); this.speed = sp;
    const L = this.layers, A = this.atk;
    // --- timers
    const moveW = sstep(sp, 0.25, 1.4);
    this.idleT += dt; this.walkT += dt * clamp(sp / 0.62, 0.7, 2.2); this.runT += dt * clamp(sp / 3.3, 0.75, 1.7); this.fallT += dt; this.carryT += dt; this.jumpT += dt; this.landT += dt;
    const inAir = !this.grounded && this.airT > 0.07;
    this.airW = clamp(this.airW + (inAir ? dt * 11 : -dt * 14), 0, 1);
    this.riseW = clamp(this.riseW + (this.jumped && this.vel.y > -1.2 ? dt * 10 : -dt * 5), 0, 1);
    this.carryW = clamp(this.carryW + (this.held ? dt * 8 : -dt * 7), 0, 1);
    const landDur = L.dur.Land, landW = this.landT < landDur ? this.landK * Math.min(1, this.landT * 22) * (1 - sstep(this.landT, landDur * 0.55, landDur)) : 0;
    if (this.state === 'attack') {
      if (!(this.plunge && !this.grounded && this.atkT >= 0.84)) this.atkT += dt * A.ts * (this.over ? 1.45 : 1);
      if (this.plunge && this.grounded) this.plunge = false;
      this.atkW = Math.min(1, this.atkW + dt * 12);
      if (A.fire && !this.fired && this.atkT >= A.fire) { this.fired = true; if (this.atkType === 'throw') this.throwHeld(); else this.blast(); }
      const q = this.queued;
      if (q && A.chain && this.atkT >= A.chain && q === 'swing' && A.next) { const f = this.camFwd; this.start(A.next, A.nextFrom || 0); this.faceTarget = this.assist(f); }
      else if (this.atkT >= A.end) { this.endAttack(); if (q && (this.grounded || q !== 'blast')) { this.start(q === 'swing' && A.next === 'swing' ? 'swing' : q, q === 'swing' && A.nextFrom ? A.nextFrom : 0); this.faceTarget = this.assist(this.camFwd); } }
    } else { if (this.atk) this.atkT += dt * this.atk.ts; this.atkW = Math.max(0, this.atkW - dt * 5.5); if (this.atkW <= 0) this.atk = null; }
    if (this.prev) { this.prev.w -= dt * 9; if (this.prev.w <= 0) this.prev = null; }
    // --- pose stack
    const cur = this.atk, cw = cur ? this.atkW : 0, pv = this.prev;
    const run = sstep(sp, 1.1, 2.7), walk = (1 - run) * sstep(sp, 0.12, 0.9), idle = 1 - run - walk;
    const legLock = cur ? (cur.rooted ? 1 : (1 - moveW)) * (cur.rooted ? 1 : 1 - this.airW) : 0;
    L.begin();
    const air = [['Jump', this.airW * this.riseW], ['Fall', this.airW]];
    const rest = (g, list) => { const rem = L.mix(g, list); if (rem > 0) { L.mix(g, [['Run', rem * run]]); L.mix(g, [['Walk', rem * walk]]); L.mix(g, [['Idle', rem * idle]]); } };
    rest('legs', [[cur?.clip, cw * legLock], [pv?.clip, (pv?.w || 0) * legLock], ['Land', landW * (1 - 0.75 * moveW)], ...air]);
    rest('body', [[cur?.clip, cw], [pv?.clip, pv?.w || 0], ['Land', landW], ...air]);
    rest('arm', [[cur?.clip, cw], [pv?.clip, pv?.w || 0], ['Carry', this.carryW], ['Land', landW], ...air]);
    L.loop('Idle', this.idleT); L.loop('Walk', this.walkT); L.loop('Run', this.runT); L.loop('Fall', this.fallT); L.loop('Carry', this.carryT);
    L.time('Jump', this.jumpT); L.time('Land', this.landT);
    if (cur) L.time(cur.clip, this.atkT);
    L.apply();
    this.mixer.update(0);
    if (this.grounded && sp > 1.2) { const ph = Math.floor((this.runT / L.dur.Run) * 2); if (ph !== this.stepPhase) { this.stepPhase = ph; } }
    root.updateMatrixWorld(true);
    this.springs.update(dt);
    // bat segment in world space
    this.bat.updateWorldMatrix(true, false);
    const e = this.bat.matrixWorld.elements, ax = a1.set(e[4], e[5], e[6]).normalize();
    this.grip.setFromMatrixPosition(this.bat.matrixWorld).addScaledVector(ax, 0.3); this.tip.setFromMatrixPosition(this.bat.matrixWorld).addScaledVector(ax, BAT_LEN + 0.03);
    if (!this.haveTip) { this.tipPrev.copy(this.tip); this.gripPrev.copy(this.grip); this.haveTip = true; }
    this.tipVel.subVectors(this.tip, this.tipPrev).multiplyScalar(1 / Math.max(dt, 1e-4));
    const tipSpeed = this.tipVel.length();
    if (this.state === 'attack' && A.win && dt > 0) {
      const ct = this.atkT;
      if (ct >= A.win[0] && ct <= A.win[1]) {
        if (!this.swished) { this.swished = true; }
        const n = Math.min(12, Math.max(1, Math.ceil(this.tip.distanceTo(this.tipPrev) / 0.14)));
        for (let i = 1; i <= n; i++) {
          const g = a2.lerpVectors(this.gripPrev, this.grip, i / n).clone(), t = a3.lerpVectors(this.tipPrev, this.tip, i / n).clone();
          this.world.sweep(g, t, 0.13, (ent) => this.batHit(ent, g, t, tipSpeed), this.body);
        }
        this.fx.trail?.(this.grip, this.tip);
      }
      if (this.atkType === 'smash' && !this.slammed && this.grounded && ct >= A.win[0] && (this.tip.y - root.position.y < 0.3 || ct > A.win[1])) this.slam();
    }
    this.tipPrev.copy(this.tip); this.gripPrev.copy(this.grip);
    // what the gauntlet would pick up right now
    if (--this.scan <= 0) { this.scan = 6; this.target = this.held || this.state !== 'move' ? null : this.pick(); }
    // tether to a held object
    if (this.held && !this.held.dead) {
      const h = this.hand.getWorldPosition(a1), c = a2.copy(this.held.obj.position).add(a3.copy(this.held.centre).applyQuaternion(this.held.obj.quaternion));
      this.beam.visible = true; this.beam.position.addVectors(h, c).multiplyScalar(0.5); this.beam.scale.set(1, h.distanceTo(c), 1); this.beam.quaternion.setFromUnitVectors(UP, a3.subVectors(c, h).normalize());
      this.beam.material.opacity = 0.45 + 0.3 * Math.random();
      if (Math.random() < 0.5) this.fx.glowP.emit(c, { x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: (Math.random() - 0.5) * 2 }, [0.8, 0.35, 1], 1.0, 0.05, 0.3, 0, 2, 0);
    } else this.beam.visible = false;
  }

  batHit(e, g, t, speed) {
    if (!e || e.dead || e === this.held || this.hitSet.has(e)) return;
    this.hitSet.add(e);
    const c = this.world.position(e, a4), seg = a1.subVectors(t, g), k = THREE.MathUtils.clamp(a4.clone().sub(g).dot(seg) / seg.lengthSq(), 0.25, 1);
    const p = g.clone().addScaledVector(seg, k); p.lerp(c, Math.min(0.5, e.radius > 0.2 ? 0.25 : 0.6));
    const dir = this.tipVel.clone().normalize(); dir.y += 0.12; dir.normalize();
    const J = this.atk.J * (0.65 + 0.35 * Math.min(1, speed / 12)) * this.mod.power;
    this.world.strike(e, p, J, dir, this.atkType === 'smash' ? 11 : 8);
    this.fx.impact?.(p, dir, e);
    if (!this.landed) { this.landed = true; this.fx.hitstop(this.atk.stop); this.fx.shake(this.atk.shake); }
    this.fx.sparks(p, dir, 5, [1, 0.85, 0.6], 4);
  }

  slam() {
    this.slammed = true; this.landed = true;
    const p = new THREE.Vector3(this.tip.x, this.root.position.y, this.tip.z);
    const pk = this.plungeK || 0; this.plungeK = 0;
    this.world.explode(p, 2.9 + 0.9 * pk, (240 + 130 * pk) * this.mod.power, { lift: 1.1, push: 7 + 3 * pk });
    this.fx.decal(p, 2.8, 'crack'); this.fx.ring(new THREE.Vector3(p.x, p.y + 0.05, p.z), 0.2, 3.1, 0.4, 0xffe2b0);
    this.fx.dust(new THREE.Vector3(p.x, p.y + 0.08, p.z), 34, [0.66, 0.63, 0.58], 1.2, 0.9, 0.8); this.fx.chips(p, UP, [0.5, 0.48, 0.45], 26, 5); this.fx.sparks(p, UP, 18);
    this.fx.flash(new THREE.Vector3(p.x, p.y + 0.4, p.z), 0xffd9a0, 14, 0.25);
    this.fx.shake(0.85); this.fx.hitstop(0.1);
  }

  blast() {
    const o = this.hand.getWorldPosition(new THREE.Vector3()), dir = this.fwd.clone(), R = 6.5, J0 = ATTACKS.blast.J * this.mod.power;
    for (const e of [...this.world.ents.values()]) {
      if (e.dead || e === this.held) continue;
      const c = this.world.position(e, new THREE.Vector3()), v = c.clone().sub(o), d = v.length(); if (d > R) continue;
      const cos = v.dot(dir) / (d || 1); if (cos < 0.74 && d > 1.3) continue;
      const f = Math.pow(1 - d / R, 0.8), push = dir.clone().multiplyScalar(0.8).addScaledVector(v.normalize(), 0.4); push.y += 0.22; push.normalize();
      const hit = c.clone().addScaledVector(push, -e.radius * 0.6);
      if (!this.world.damage(e, hit, J0 * f, push) && !e.dead) e.body.applyImpulseAtPoint(push.multiplyScalar(Math.min(J0 * f, e.mass * 13 * f)), hit, true);
    }
    for (let i = 0; i < 3; i++) this.fx.ring(o.clone().addScaledVector(dir, 0.3 + i * 0.5), 0.15, 1.0 + i * 0.7, 0.35 + i * 0.08, i % 2 ? 0xff9a40 : 0xb060ff, dir);
    for (let i = 0; i < 60; i++) { const s = 6 + Math.random() * 14; this.fx.glowP.emit(o, { x: dir.x * s + (Math.random() - 0.5) * 5, y: (Math.random() - 0.5) * 5 + 0.5, z: dir.z * s + (Math.random() - 0.5) * 5 }, i % 3 ? [0.75, 0.3, 1] : [1, 0.6, 0.25], 1.3, 0.06 + Math.random() * 0.08, 0.2 + Math.random() * 0.35, 0, 2.5, 0); }
    this.fx.dust(new THREE.Vector3(o.x + dir.x, 0.1, o.z + dir.z), 16, [0.6, 0.57, 0.52], 1.0, 0.5, 0.7);
    this.fx.flash(o.clone().addScaledVector(dir, 0.5), 0xb060ff, 22, 0.3); this.fx.shake(0.55); this.landed = true;
  }
}
