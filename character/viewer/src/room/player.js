// The character in the room: capsule controller, locomotion blending, bat hits traced from the animated bat,
// ground slam, gauntlet blast, and grabbing / throwing with the gauntlet.
import * as THREE from 'three';
import { GROUPS } from './world.js';
import { Physics as Springs } from '../physics.js';

const UP = new THREE.Vector3(0, 1, 0);
const a1 = new THREE.Vector3(), a2 = new THREE.Vector3(), a3 = new THREE.Vector3(), a4 = new THREE.Vector3();
const BAT_LEN = 0.86;
// ts = playback rate; win = clip seconds in which the bat does damage; end = when control returns; fire = moment of the gauntlet pulse
export const ATTACKS = {
  swing: { clip: 'Swing', ts: 1.8, J: 70, win: [0.84, 1.14], end: 1.32, stop: 0.055, shake: 0.28 },
  smash: { clip: 'GroundSlam', ts: 1.0, J: 210, win: [0.86, 1.02], end: 1.7, stop: 0.09, shake: 0.4 },
  blast: { clip: 'GauntletBlast', ts: 1.0, J: 170, end: 1.1, fire: 0.55 },
};

export class Player {
  constructor(gltf, world, fx, spawn) {
    this.root = gltf.scene; this.world = world; this.fx = fx; this.spawn = spawn.clone();
    const R = world.R;
    this.radius = 0.27; this.half = 0.56; this.cy = this.radius + this.half + 0.03;
    this.body = world.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, this.cy, spawn.z));
    this.collider = world.world.createCollider(R.ColliderDesc.capsule(this.half, this.radius).setCollisionGroups(GROUPS.player).setFriction(0), this.body);
    const c = this.ctrl = world.world.createCharacterController(0.025);
    c.enableAutostep(0.3, 0.18, false); c.enableSnapToGround(0.22); c.setApplyImpulsesToDynamicBodies(true); c.setCharacterMass(75); c.setMaxSlopeClimbAngle(0.9); c.setMinSlopeSlideAngle(0.7);
    this.pos = new THREE.Vector3(spawn.x, this.cy, spawn.z); this.p0 = this.pos.clone(); this.vel = new THREE.Vector3(); this.grounded = true; this.airT = 0;
    this.yaw = Math.PI; this.wish = new THREE.Vector3(); this.speed = 0;
    this.bones = {}; this.root.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    this.bat = this.bones.bat; this.hand = this.bones.handL;
    this.mixer = new THREE.AnimationMixer(this.root); this.act = {};
    for (const clip of gltf.animations) { const a = this.act[clip.name] = this.mixer.clipAction(clip); a.enabled = true; }
    for (const n of ['Idle', 'Walk', 'Run']) { this.act[n].play(); this.act[n].setEffectiveWeight(n === 'Idle' ? 1 : 0); }
    this.springs = new Springs(this.root);
    this.state = 'move'; this.atk = null; this.atkAct = null; this.atkW = 0; this.hitSet = new Set(); this.slammed = false; this.fired = false; this.queued = null;
    this.tip = new THREE.Vector3(); this.grip = new THREE.Vector3(); this.tipPrev = new THREE.Vector3(); this.gripPrev = new THREE.Vector3(); this.tipVel = new THREE.Vector3(); this.haveTip = false;
    this.held = null; this.stepPhase = 0; this.fwd = new THREE.Vector3(0, 0, -1);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, 1, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.9, 2.6), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.beam.visible = false; this.beam.frustumCulled = false; world.scene.add(this.beam);
    world.onLose = (e) => { if (e === this.held) this.held = null; };
  }

  reset() {
    this.pos.set(this.spawn.x, this.cy, this.spawn.z); this.p0.copy(this.pos); this.vel.set(0, 0, 0); this.body.setTranslation(this.pos, true); this.yaw = Math.PI;
    this.held = null; this.endAttack(true); this.springs.reset(); this.haveTip = false;
  }

  start(type) {
    const d = ATTACKS[type]; if (!d || !this.act[d.clip]) return;
    if (this.atkAct && this.atkAct !== this.act[d.clip]) this.atkAct.stop();
    this.state = 'attack'; this.atk = d; this.atkType = type; this.faceTarget = this.yaw; this.atkAct = this.act[d.clip];
    this.atkAct.reset(); this.atkAct.setLoop(THREE.LoopOnce, 1); this.atkAct.clampWhenFinished = true; this.atkAct.timeScale = d.ts; this.atkAct.play();
    this.hitSet.clear(); this.slammed = false; this.fired = false; this.queued = null; this.landed = false;
    if (type === 'blast') this.fx.audio.charge();
  }
  endAttack(now = false) { this.state = 'move'; this.atk = null; if (now && this.atkAct) { this.atkAct.stop(); this.atkAct = null; this.atkW = 0; } }

  // camYaw: direction the camera looks (radians, 0 = -Z)
  control(input, camYaw, dt) {
    const ax = input.axis(), f = a1.set(-Math.sin(camYaw), 0, -Math.cos(camYaw)), r = a2.set(-f.z, 0, f.x);
    this.wish.set(0, 0, 0).addScaledVector(f, ax.y).addScaledVector(r, ax.x);
    const mag = Math.min(1, this.wish.length()), sprint = input.sprint && mag > 0.5;
    this.camFwd = f.clone();
    for (const t of ['swing', 'smash', 'blast']) if (input.take(t)) {
      if (this.held && t !== 'blast') { this.throwHeld(); continue; }
      if (this.state === 'move' && this.grounded) { this.start(t); this.faceTarget = Math.atan2(f.x, f.z); }
      else if (this.state === 'attack') this.queued = t;
    }
    if (input.take('grab')) { if (this.held) this.throwHeld(); else this.grab(); }
    if (input.take('jump') && this.grounded && this.state === 'move') { this.vel.y = 5.8; this.grounded = false; this.fx.audio.step(1.5); }
    let target = 0, turn = null;
    if (this.state === 'attack') { turn = this.faceTarget; target = 0; }
    else if (mag > 0.05) { target = (sprint ? 5.1 : 3.4) * mag; turn = Math.atan2(this.wish.x, this.wish.z); }
    if (this.held && mag <= 0.05 && this.state === 'move') turn = Math.atan2(f.x, f.z);
    const k = Math.min(1, (this.grounded ? 13 : 3) * dt);
    if (mag > 0.05) this.wish.normalize();
    this.vel.x += (this.wish.x * target - this.vel.x) * k; this.vel.z += (this.wish.z * target - this.vel.z) * k;
    if (turn !== null) { let d = turn - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, (this.state === 'attack' ? 9 : 13) * dt); }
    this.fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  tick(h) {
    this.p0.copy(this.pos);
    this.vel.y = Math.max(-30, this.vel.y - 17 * h);
    this.ctrl.computeColliderMovement(this.collider, { x: this.vel.x * h, y: this.vel.y * h, z: this.vel.z * h }, undefined, GROUPS.player);
    const m = this.ctrl.computedMovement(), was = this.grounded; this.grounded = this.ctrl.computedGrounded();
    if (this.grounded) { if (!was && this.airT > 0.25) { this.fx.audio.step(2); this.fx.dust(a1.set(this.pos.x, 0.05 + this.pos.y - this.cy, this.pos.z), 4, [0.6, 0.57, 0.52], 0.25, 0.3, 0.35); } if (this.vel.y < 0) this.vel.y = -1.5; this.airT = 0; } else this.airT += h;
    if (m.y < this.vel.y * h * 0.5 && this.vel.y > 0) this.vel.y = 0;          // bumped a ceiling or prop overhead
    this.pos.x += m.x; this.pos.y += m.y; this.pos.z += m.z;
    this.body.setNextKinematicTranslation(this.pos);
    if (this.held) this.carry(h);
  }

  grab() {
    const o = a1.copy(this.pos), f = this.camFwd || this.fwd; let best = null, bs = Infinity;
    for (const e of this.world.ents.values()) {
      if (e.dead || e.kind === 'lamp' || e.kind === 'rack' || e.mass > 60 || e.fade != null) continue;
      const c = this.world.position(e, a2), v = a3.subVectors(c, o), d = v.length(); if (d > 3.6 || d < 0.2) continue;
      const cos = (v.x * f.x + v.z * f.z) / (Math.hypot(v.x, v.z) || 1); if (cos < 0.55) continue;
      const s = d * (1.6 - cos) / Math.min(1.5, 0.4 + e.radius); if (s < bs) { bs = s; best = e; }
    }
    if (!best) { this.fx.audio.impact('soft', 0.2); return; }
    this.held = best; best.held = true; best.body.setGravityScale(0, true); best.body.wakeUp();
    for (let i = 0; i < best.body.numColliders(); i++) best.body.collider(i).setCollisionGroups(GROUPS.debris);
    this.fx.audio.charge();
  }
  carry(h) {
    const e = this.held, b = e.body, t = b.translation(), c = this.world.position(e, a1), off = a2.set(c.x - t.x, c.y - t.y, c.z - t.z);
    const goal = a3.copy(this.pos).addScaledVector(this.fwd, 0.95 + e.radius * 0.8); goal.y += 0.45; goal.sub(off);
    const v = a4.set(goal.x - t.x, goal.y - t.y, goal.z - t.z).multiplyScalar(13); if (v.length() > 14) v.setLength(14);
    b.setLinvel(v, true); const w = b.angvel(); b.setAngvel({ x: w.x * 0.85, y: w.y * 0.85 + 0.25, z: w.z * 0.85 }, true);
  }
  throwHeld() {
    const e = this.held; if (!e) return; this.held = null; e.held = false; if (e.dead) return;
    const b = e.body; b.setGravityScale(1, true); b.enableCcd(true);
    for (let i = 0; i < b.numColliders(); i++) b.collider(i).setCollisionGroups(e.debris ? GROUPS.debris : GROUPS.prop);
    const dir = this.aim ? a1.copy(this.aim) : a1.copy(this.fwd); dir.y = Math.max(dir.y, -0.25) + 0.16; dir.normalize();
    const sp = Math.min(19, 9 + 220 / (e.mass + 6));
    b.setLinvel({ x: dir.x * sp, y: dir.y * sp, z: dir.z * sp }, true); b.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 6 }, true);
    e.immune = this.world.time + 0.05; this.fx.audio.whoosh(1.2); this.fx.shake(0.12);
    this.fx.ring(this.world.position(e, a2).clone(), 0.1, 0.7, 0.25, 0xb050ff, dir.clone());
  }

  // after physics: place the model, animate, then trace the bat through the world
  frame(dt, alpha, aim) {
    this.aim = aim;
    const root = this.root; root.position.lerpVectors(this.p0, this.pos, alpha); root.position.y -= this.cy; root.rotation.y = this.yaw;
    const sp = Math.hypot(this.vel.x, this.vel.z); this.speed = sp;
    // locomotion blend
    const air = this.grounded ? 0 : Math.min(1, this.airT * 6), run = Math.max(air, THREE.MathUtils.smoothstep(sp, 1.0, 2.6)), walk = (1 - run) * THREE.MathUtils.smoothstep(sp, 0.15, 0.9), idle = 1 - run - walk;
    const A = this.act;
    if (this.state === 'attack') {
      const t = this.atkAct.time;
      this.atkW = Math.min(1, this.atkW + dt * 9);
      if (this.atk.fire && !this.fired && t >= this.atk.fire) { this.fired = true; this.blast(); }
      if (t >= this.atk.end || (this.landed && this.queued && t >= this.atk.end * 0.8)) { const q = this.queued; this.endAttack(); if (q) { this.start(q); } }
    } else this.atkW = Math.max(0, this.atkW - dt * 5);
    if (this.atkAct) { this.atkAct.setEffectiveWeight(this.atkW); if (this.atkW <= 0 && this.state === 'move') { this.atkAct.stop(); this.atkAct = null; } }
    const loco = 1 - this.atkW;
    A.Idle.setEffectiveWeight(idle * loco); A.Walk.setEffectiveWeight(walk * loco); A.Run.setEffectiveWeight(run * loco);
    A.Walk.timeScale = THREE.MathUtils.clamp(sp / 0.62, 0.7, 2.2); A.Run.timeScale = this.grounded ? THREE.MathUtils.clamp(sp / 3.2, 0.7, 1.7) : 0.45;
    this.mixer.update(dt);
    if (this.grounded && sp > 1.2 && this.state === 'move') { const ph = Math.floor((A.Run.time / A.Run.getClip().duration) * 2); if (ph !== this.stepPhase) { this.stepPhase = ph; this.fx.audio.step(0.6 + sp * 0.12); } }
    root.updateMatrixWorld(true);
    this.springs.update(dt);
    // bat segment in world space
    this.bat.updateWorldMatrix(true, false);
    const e = this.bat.matrixWorld.elements, ax = a1.set(e[4], e[5], e[6]).normalize();
    this.grip.setFromMatrixPosition(this.bat.matrixWorld).addScaledVector(ax, 0.3); this.tip.setFromMatrixPosition(this.bat.matrixWorld).addScaledVector(ax, BAT_LEN + 0.03);
    if (!this.haveTip) { this.tipPrev.copy(this.tip); this.gripPrev.copy(this.grip); this.haveTip = true; }
    this.tipVel.subVectors(this.tip, this.tipPrev).multiplyScalar(1 / Math.max(dt, 1e-4));
    const tipSpeed = this.tipVel.length();
    if (this.state === 'attack' && this.atkType !== 'blast' && dt > 0) {
      const ct = this.atkAct.time;
      if (ct >= this.atk.win[0] && ct <= this.atk.win[1]) {
        if (!this.swished) { this.swished = true; this.fx.audio.whoosh(this.atkType === 'smash' ? 1.4 : 1); }
        const n = Math.min(12, Math.max(1, Math.ceil(this.tip.distanceTo(this.tipPrev) / 0.14)));
        for (let i = 1; i <= n; i++) {
          const g = a2.lerpVectors(this.gripPrev, this.grip, i / n).clone(), t = a3.lerpVectors(this.tipPrev, this.tip, i / n).clone();
          this.world.sweep(g, t, 0.085, (ent) => this.batHit(ent, g, t, tipSpeed), this.body);
        }
      } else this.swished = false;
      if (this.atkType === 'smash' && !this.slammed && (this.tip.y - root.position.y < 0.3 || ct > this.atk.win[1])) this.slam();
    }
    this.tipPrev.copy(this.tip); this.gripPrev.copy(this.grip);
    // tether to a held object
    if (this.held && !this.held.dead) {
      const h = this.hand.getWorldPosition(a1), c = this.world.position(this.held, a2); c.copy(this.held.obj.position).add(a3.copy(this.held.centre).applyQuaternion(this.held.obj.quaternion));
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
    const J = this.atk.J * (0.65 + 0.35 * Math.min(1, speed / 12));
    this.world.strike(e, p, J, dir, this.atkType === 'smash' ? 11 : 8);
    if (!this.landed) { this.landed = true; this.fx.hitstop(this.atk.stop); this.fx.shake(this.atk.shake); }
    this.fx.sparks(p, dir, 5, [1, 0.85, 0.6], 4);
  }

  slam() {
    this.slammed = true; this.landed = true;
    const p = new THREE.Vector3(this.tip.x, this.root.position.y, this.tip.z);
    this.world.explode(p, 2.9, 240, { lift: 1.1, push: 7 });
    this.fx.decal(p, 2.8, 'crack'); this.fx.ring(new THREE.Vector3(p.x, p.y + 0.05, p.z), 0.2, 3.1, 0.4, 0xffe2b0);
    this.fx.dust(new THREE.Vector3(p.x, p.y + 0.08, p.z), 34, [0.66, 0.63, 0.58], 1.2, 0.9, 0.8); this.fx.chips(p, UP, [0.5, 0.48, 0.45], 26, 5); this.fx.sparks(p, UP, 18);
    this.fx.flash(new THREE.Vector3(p.x, p.y + 0.4, p.z), 0xffd9a0, 14, 0.25);
    this.fx.audio.slam(); this.fx.shake(0.85); this.fx.hitstop(0.1);
  }

  blast() {
    const o = this.hand.getWorldPosition(new THREE.Vector3()), dir = this.fwd.clone(), R = 6.5;
    for (const e of [...this.world.ents.values()]) {
      if (e.dead || e === this.held) continue;
      const c = this.world.position(e, new THREE.Vector3()), v = c.clone().sub(o), d = v.length(); if (d > R) continue;
      const cos = v.dot(dir) / (d || 1); if (cos < 0.74 && d > 1.3) continue;
      const f = Math.pow(1 - d / R, 0.8), push = dir.clone().multiplyScalar(0.8).addScaledVector(v.normalize(), 0.4); push.y += 0.22; push.normalize();
      const hit = c.clone().addScaledVector(push, -e.radius * 0.6);
      if (!this.world.damage(e, hit, this.atk.J * f, push) && !e.dead) e.body.applyImpulseAtPoint(push.multiplyScalar(Math.min(this.atk.J * f, e.mass * 13 * f)), hit, true);
    }
    for (let i = 0; i < 3; i++) this.fx.ring(o.clone().addScaledVector(dir, 0.3 + i * 0.5), 0.15, 1.0 + i * 0.7, 0.35 + i * 0.08, i % 2 ? 0xff9a40 : 0xb060ff, dir);
    for (let i = 0; i < 60; i++) { const s = 6 + Math.random() * 14; this.fx.glowP.emit(o, { x: dir.x * s + (Math.random() - 0.5) * 5, y: (Math.random() - 0.5) * 5 + 0.5, z: dir.z * s + (Math.random() - 0.5) * 5 }, i % 3 ? [0.75, 0.3, 1] : [1, 0.6, 0.25], 1.3, 0.06 + Math.random() * 0.08, 0.2 + Math.random() * 0.35, 0, 2.5, 0); }
    this.fx.dust(new THREE.Vector3(o.x + dir.x, 0.1, o.z + dir.z), 16, [0.6, 0.57, 0.52], 1.0, 0.5, 0.7);
    this.fx.flash(o.clone().addScaledVector(dir, 0.5), 0xb060ff, 22, 0.3); this.fx.audio.blast(); this.fx.shake(0.55); this.landed = true;
  }
}
