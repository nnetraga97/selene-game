// Effects: pooled particles, floor decals, shock rings, light flashes, camera shake and synthesised impact sounds.
import * as THREE from 'three';
import { decalTextures } from './decals.js';

const rnd = (a = 1) => (Math.random() * 2 - 1) * a;

class Particles {
  constructor(scene, n, additive) {
    this.n = n; this.i = 0; this.live = 0;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n); this.grow = new Float32Array(n); this.base = new Float32Array(n * 4);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uScale: { value: 600 } },
      vertexShader: 'attribute vec4 aCol; attribute float aSize; varying vec4 vCol; uniform float uScale; void main(){ vCol=aCol; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=aSize*uScale/max(0.1,-mv.z); }',
      fragmentShader: `varying vec4 vCol; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=${additive ? 'pow(max(0.0,1.0-d),1.6)' : 'smoothstep(1.0,0.0,d)'}; if(a<0.01) discard; gl_FragColor=vec4(vCol.rgb${additive ? '*a*vCol.a' : ''},${additive ? '1.0' : 'a*vCol.a'}); }`,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.renderOrder = additive ? 11 : 10; scene.add(this.points);
  }
  emit(p, v, c, a, size, life, grav = 0, drag = 0, grow = 0) {
    const i = this.i; this.i = (i + 1) % this.n;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z; this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    this.base[i * 4] = c[0]; this.base[i * 4 + 1] = c[1]; this.base[i * 4 + 2] = c[2]; this.base[i * 4 + 3] = a;
    this.size[i] = size; this.life[i] = this.max[i] = life; this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow;
  }
  update(dt) {
    const { pos, vel, col, life, max, base } = this; let any = false;
    for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) { if (col[i * 4 + 3] !== 0) { col[i * 4 + 3] = 0; this.size[i] = 0; any = true; } continue; }
      any = true; life[i] -= dt;
      const k = Math.max(0, 1 - this.drag[i] * dt);
      vel[i * 3] *= k; vel[i * 3 + 1] = vel[i * 3 + 1] * k - this.grav[i] * dt; vel[i * 3 + 2] *= k;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      if (pos[i * 3 + 1] < 0.015 && this.grav[i] > 0) { pos[i * 3 + 1] = 0.015; vel[i * 3 + 1] *= -0.3; vel[i * 3] *= 0.6; vel[i * 3 + 2] *= 0.6; }
      this.size[i] += this.grow[i] * dt;
      const t = Math.max(0, life[i] / max[i]), f = Math.min(1, t * 2.2) * Math.min(1, (1 - t) * 12 + 0.25);
      col[i * 4] = base[i * 4]; col[i * 4 + 1] = base[i * 4 + 1]; col[i * 4 + 2] = base[i * 4 + 2]; col[i * 4 + 3] = base[i * 4 + 3] * f;
    }
    if (any) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aCol.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true; }
  }
}

class Audio {
  constructor() { this.ctx = null; this.muted = false; this.listener = new THREE.Vector3(); this.count = 0; this.windowT = 0; }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      const ctx = this.ctx = new C(); this.out = ctx.createDynamicsCompressor(); this.gain = ctx.createGain(); this.gain.gain.value = 0.55; this.out.connect(this.gain); this.gain.connect(ctx.destination);
      // the bay answers back: a short synthetic hall on everything
      const rl = Math.floor(ctx.sampleRate * 1.7), ir = ctx.createBuffer(2, rl, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < rl; i++) { const t = i / rl; lp += ((Math.random() * 2 - 1) - lp) * (0.75 - 0.6 * t); d[i] = lp * Math.pow(1 - t, 2.6) * (i < 400 ? i / 400 : 1); } }
      const conv = ctx.createConvolver(), wet = ctx.createGain(); conv.buffer = ir; wet.gain.value = 0.5; this.out.connect(conv); conv.connect(wet); wet.connect(this.gain);
      const len = ctx.sampleRate * 1.5, buf = this.noise = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // a quiet room tone so the space does not feel dead
      const hum = ctx.createOscillator(), hg = ctx.createGain(); hum.type = 'sawtooth'; hum.frequency.value = 50; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140; hg.gain.value = 0.012; hum.connect(lp); lp.connect(hg); hg.connect(this.out); hum.start();
    } catch { this.ctx = null; }
  }
  setMuted(m) { this.muted = m; if (this.gain) this.gain.gain.value = m ? 0 : 0.55; }
  budget() { const t = this.ctx.currentTime; if (t - this.windowT > 0.1) { this.windowT = t; this.count = 0; } return this.count++ < 7; }
  vol(pos, v) { if (!pos) return v; const d = pos.distanceTo(this.listener); return v / (1 + d * d * 0.03); }
  burst(freq, q, dur, vol, type = 'bandpass', delay = 0, sweep = 1) {
    const c = this.ctx, t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.7 + Math.random() * 0.6; f.type = type; f.frequency.setValueAtTime(freq, t); if (sweep !== 1) f.frequency.exponentialRampToValueAtTime(Math.max(30, freq * sweep), t + dur); f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  tone(freq, dur, vol, type = 'sine', sweep = 1, delay = 0) {
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (sweep !== 1) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * sweep), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.05);
  }
  // k = 0..1 strength
  impact(kind, k, pos, broke = false) {
    if (!this.ctx || this.muted || !this.budget()) return;
    const v = this.vol(pos, 0.25 + 0.75 * k), r = 0.85 + Math.random() * 0.3;
    if (kind === 'wood') { this.burst(900 * r, 1.2, 0.09 + 0.1 * k, v * 0.9); this.tone(150 * r, 0.12, v * 0.5, 'triangle', 0.6); if (broke) for (let i = 0; i < 4; i++) this.burst((1400 + Math.random() * 2200), 3, 0.05, v * 0.5, 'bandpass', 0.02 + i * 0.03 * Math.random() + i * 0.02); }
    else if (kind === 'glass' || kind === 'ceramic') { const hi = kind === 'glass' ? 1 : 0.55; if (broke) { this.burst(6500 * hi, 0.8, 0.35, v * 0.7, 'highpass'); for (let i = 0; i < 5; i++) this.tone((2200 + Math.random() * 5200) * hi, 0.12 + Math.random() * 0.25, v * 0.16, 'sine', 1, Math.random() * 0.16); } else { this.tone(2600 * hi * r, 0.2, v * 0.3); this.burst(4000 * hi, 2, 0.04, v * 0.4); } }
    else if (kind === 'metal') { for (const m of [1, 2.76, 5.4]) this.tone(310 * r * m, 0.5 / m + 0.15, v * 0.22 / m, 'sine'); this.burst(2600, 1.5, 0.05, v * 0.5); }
    else if (kind === 'drum') { for (const m of [1, 1.59, 2.14, 2.9]) this.tone(92 * r * m, 0.7 / m + 0.2, v * 0.32 / m, 'sine'); this.burst(500, 1, 0.07, v * 0.6); }
    else if (kind === 'stone') { this.burst(420 * r, 0.9, 0.16, v, 'lowpass'); this.tone(80 * r, 0.14, v * 0.6, 'sine', 0.5); if (broke) this.burst(1800, 1, 0.25, v * 0.35); }
    else { this.burst(300 * r, 0.8, 0.12, v * 0.7, 'lowpass'); }
  }
  whoosh(k = 1) { if (!this.ctx || this.muted) return; this.burst(500, 1.4, 0.28, 0.22 * k, 'bandpass', 0, 3.2); }
  slam() { if (!this.ctx || this.muted) return; this.tone(70, 0.7, 1.0, 'sine', 0.4); this.burst(160, 0.7, 0.5, 0.9, 'lowpass'); this.burst(1200, 0.8, 0.25, 0.3); }
  blast() { if (!this.ctx || this.muted) return; this.tone(240, 0.5, 0.5, 'sawtooth', 0.25); this.burst(900, 0.9, 0.4, 0.5, 'bandpass', 0, 0.3); this.tone(1400, 0.25, 0.15, 'square', 0.3); }
  charge() { if (!this.ctx || this.muted) return; this.tone(180, 0.45, 0.16, 'sawtooth', 3.4); }
  boom(pos) { if (!this.ctx || this.muted) return; const v = this.vol(pos, 1.3); this.tone(55, 1.3, v, 'sine', 0.45); this.burst(110, 0.5, 1.4, v, 'lowpass'); this.burst(700, 0.6, 0.6, v * 0.5, 'bandpass', 0, 0.3); this.burst(3000, 0.7, 0.2, v * 0.3, 'highpass'); }
  hiss() { if (!this.ctx || this.muted) return; this.burst(5200, 0.6, 0.3, 0.12, 'highpass'); }
  step(k = 1) { if (!this.ctx || this.muted) return; this.burst(180 + Math.random() * 60, 0.9, 0.07, 0.1 * k, 'lowpass'); }
}

export class Fx {
  constructor(scene) {
    this.scene = scene; this.dustP = new Particles(scene, 1400, false); this.glowP = new Particles(scene, 900, true);
    this.audio = new Audio(); this.trauma = 0; this.hitstopT = 0; this.slowT = 0;
    const tex = decalTextures(); this.decals = []; this.decalI = 0;
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex.crack, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 - i * 0.2, polygonOffsetUnits: -2, toneMapped: true }));
      m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 2; scene.add(m); this.decals.push(m);
    }
    this.decalTex = tex;
    this.rings = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uCol: { value: new THREE.Color() }, uA: { value: 0 } },
        vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 uCol; uniform float uA; varying vec2 vP; void main(){ float r=length(vP); float a=smoothstep(0.82,0.97,r)*smoothstep(1.0,0.97,r); gl_FragColor=vec4(uCol*a*uA,1.0); }' }));
      m.visible = false; m.renderOrder = 12; scene.add(m); this.rings.push({ m, t: 0, dur: 1, r0: 0, r1: 1 });
    }
    { const max = 14, geo = new THREE.BufferGeometry(), idx = [];
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 6), 3)); geo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(max * 2), 1));
      for (let k = 0; k < max - 1; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        vertexShader: 'attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(vec3(1.0,0.86,0.62)*vA*0.3,1.0); }' }));
      mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 12; scene.add(mesh);
      this.trailData = { max, n: 0, head: 0, pts: new Float32Array(max * 6), age: new Float32Array(max).fill(9), geo, mesh }; }
    this.lights = [];
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffa040, 0, 14, 1.6); l.position.set(0, -50, 0); scene.add(l); this.lights.push({ l, t: 0, dur: 1, peak: 0 }); }
  }

  // ribbon behind the bat while it is doing damage
  trail(grip, tip) {
    const T = this.trailData; if (T.n && T.age[(T.head + T.max - 1) % T.max] > 0.2) T.n = 0;
    const i = T.head; T.head = (i + 1) % T.max; T.n = Math.min(T.max, T.n + 1);
    T.pts.set([grip.x + (tip.x - grip.x) * 0.45, grip.y + (tip.y - grip.y) * 0.45, grip.z + (tip.z - grip.z) * 0.45, tip.x, tip.y, tip.z], i * 6); T.age[i] = 0;
  }
  updateTrail(dt) {
    const T = this.trailData, pos = T.geo.attributes.position.array, al = T.geo.attributes.aA.array; let live = 0;
    for (let k = 0; k < T.max; k++) {
      const i = (T.head - 1 - k + T.max * 2) % T.max, ok = k < T.n; if (ok) T.age[i] += dt;
      const a = ok ? Math.max(0, 1 - T.age[i] / 0.16) : 0; if (a > 0) live++;
      pos.set(T.pts.subarray(i * 6, i * 6 + 6), k * 6); al[k * 2] = 0; al[k * 2 + 1] = a * a;
    }
    T.mesh.visible = live > 1; if (live < 1) T.n = 0;
    T.geo.setDrawRange(0, Math.max(0, Math.min(T.n, live + 1) - 1) * 6); T.geo.attributes.position.needsUpdate = true; T.geo.attributes.aA.needsUpdate = true;
  }
  // the moment of contact: a hard white pop and a puff in the direction of the blow
  impact(p, dir, e) {
    this.glowP.emit(p, { x: 0, y: 0, z: 0 }, [1, 0.92, 0.75], 1.5, 0.42, 0.09, 0, 0, -2.5);
    const c = e?.tune?.dust || [0.6, 0.58, 0.54];
    for (let i = 0; i < 5; i++) this.dustP.emit(p, { x: dir.x * (1 + Math.random() * 2.5) + rnd(0.6), y: dir.y * 2 + Math.random() * 0.8, z: dir.z * (1 + Math.random() * 2.5) + rnd(0.6) }, [c[0] * 0.6, c[1] * 0.6, c[2] * 0.6], 0.1, 0.12 + Math.random() * 0.12, 0.5 + Math.random() * 0.5, -0.1, 2.4, 0.6);
  }
  shake(a) { this.trauma = Math.min(1, this.trauma + a); }
  hitstop(t) { this.hitstopT = Math.max(this.hitstopT, t); }
  slowmo(t) { this.slowT = Math.max(this.slowT, t); }

  dust(p, n, c, spread = 0.4, up = 0.5, size = 0.5) {
    for (let i = 0; i < n; i++) this.dustP.emit({ x: p.x + rnd(spread * 0.5), y: p.y + rnd(spread * 0.3), z: p.z + rnd(spread * 0.5) }, { x: rnd(spread * 2), y: Math.random() * up + 0.1, z: rnd(spread * 2) }, [c[0] * 0.55, c[1] * 0.55, c[2] * 0.55], 0.05 + Math.random() * 0.05, size * (0.3 + 0.5 * Math.random()), 1.2 + Math.random() * 1.6, -0.15, 1.8, size * 0.35);
  }
  chips(p, dir, c, n, speed = 4) {
    for (let i = 0; i < n; i++) { const k = 0.35 + Math.random() * 0.35; this.dustP.emit(p, { x: dir.x * speed * Math.random() + rnd(2), y: dir.y * speed * Math.random() + 1 + Math.random() * 2.5, z: dir.z * speed * Math.random() + rnd(2) }, [c[0] * k, c[1] * k, c[2] * k], 1, 0.012 + Math.random() * 0.02, 0.9 + Math.random() * 1.2, 9.8, 0.4, 0); }
  }
  sparks(p, dir, n, c = [1, 0.7, 0.3], speed = 6) {
    for (let i = 0; i < n; i++) this.glowP.emit(p, { x: dir.x * speed * Math.random() + rnd(3), y: dir.y * speed * Math.random() + Math.random() * 3.5, z: dir.z * speed * Math.random() + rnd(3) }, c, 1.6, 0.04 + Math.random() * 0.05, 0.25 + Math.random() * 0.5, 9.8, 0.8, -0.03);
  }
  ring(p, r0, r1, dur, color, vertical = null) {
    const r = this.rings.find((x) => !x.m.visible) || this.rings[0];
    r.m.visible = true; r.t = 0; r.dur = dur; r.r0 = r0; r.r1 = r1; r.m.position.copy(p); r.m.material.uniforms.uCol.value.set(color);
    if (vertical) r.m.lookAt(p.clone().add(vertical)); else r.m.rotation.set(-Math.PI / 2, 0, 0);
  }
  flash(p, color, peak, dur) { const f = this.lights.find((x) => x.t >= x.dur) || this.lights[0]; f.l.position.copy(p); f.l.color.set(color); f.t = 0; f.dur = dur; f.peak = peak; }
  decal(p, size, kind = 'crack') {
    const m = this.decals[this.decalI++ % this.decals.length]; m.material.map = this.decalTex[kind]; m.material.opacity = kind === 'crack' ? 0.9 : 0.85;
    m.position.set(p.x, 0.004, p.z); m.scale.set(size, size, 1); m.rotation.z = Math.random() * 6.3; m.visible = true;
  }

  jet(p, dir) {
    for (let i = 0; i < 3; i++) this.dustP.emit(p, { x: dir.x * 7 + rnd(1.2), y: dir.y * 7 + rnd(1.2), z: dir.z * 7 + rnd(1.2) }, [0.9, 0.92, 0.95], 0.22, 0.12 + Math.random() * 0.1, 1.1 + Math.random() * 0.8, -0.2, 2.6, 0.9);
    if (Math.random() < 0.3) this.audio.hiss();
  }
  breakFx(p, dir, mat, k, parts) {
    const n = Math.min(26, 5 + parts * 2);
    this.chips(p, dir, mat.dust, Math.round(n * (0.5 + k)), 3 + 4 * k);
    this.dust(p, Math.round(4 + 7 * k), mat.dust, 0.35 + 0.3 * k, 0.6, mat.sound === 'glass' ? 0.2 : 0.55);
    if (mat.sound === 'glass') this.sparks(p, dir, 10, [0.8, 1, 0.95], 3);
    if (mat.sound === 'metal') this.sparks(p, dir, 12);
    this.audio.impact(mat.sound, 0.5 + 0.5 * k, p, true);
  }
  explosion(p, radius) {
    for (let i = 0; i < 46; i++) { const a = Math.random() * 6.3, e = Math.random() * 1.4 - 0.2, s = 2 + Math.random() * 7; this.glowP.emit(p, { x: Math.cos(a) * Math.cos(e) * s, y: Math.sin(e) * s + 1.5, z: Math.sin(a) * Math.cos(e) * s }, [1, 0.45 + Math.random() * 0.3, 0.1], 0.9, 0.5 + Math.random() * 0.7, 0.35 + Math.random() * 0.45, -2.5, 3.2, 1.4); }
    this.sparks(p, { x: 0, y: 1, z: 0 }, 70, [1, 0.75, 0.35], 11);
    for (let i = 0; i < 34; i++) { const a = Math.random() * 6.3, s = 0.5 + Math.random() * 2.6, g = 0.08 + Math.random() * 0.1; this.dustP.emit({ x: p.x + rnd(0.4), y: p.y + Math.random() * 0.8, z: p.z + rnd(0.4) }, { x: Math.cos(a) * s, y: 1 + Math.random() * 2.6, z: Math.sin(a) * s }, [g, g, g], 0.15, 0.5 + Math.random() * 0.5, 1.8 + Math.random() * 1.8, -0.5, 1.4, 0.9); }
    this.dust({ x: p.x, y: 0.1, z: p.z }, 26, [0.5, 0.47, 0.43], 1.6, 0.5, 0.9);
    this.ring(new THREE.Vector3(p.x, 0.06, p.z), 0.3, radius * 1.15, 0.45, 0xffb060);
    this.flash(new THREE.Vector3(p.x, p.y + 0.7, p.z), 0xffa860, 42, 0.38);
    this.decal(p, 3.4, 'scorch');
    this.audio.boom(p); this.shake(0.9); this.slowmo(0.28);
  }

  update(dt, real, scale) {
    if (scale) this.dustP.points.material.uniforms.uScale.value = this.glowP.points.material.uniforms.uScale.value = scale;
    this.dustP.update(dt); this.glowP.update(dt); this.updateTrail(dt);
    this.trauma = Math.max(0, this.trauma - real * 1.5); this.hitstopT -= real; this.slowT -= real;
    for (const r of this.rings) { if (!r.m.visible) continue; r.t += dt; const t = r.t / r.dur; if (t >= 1) { r.m.visible = false; continue; } const e = 1 - Math.pow(1 - t, 3); r.m.scale.setScalar(r.r0 + (r.r1 - r.r0) * e); r.m.material.uniforms.uA.value = (1 - t) * 1.6; }
    for (const f of this.lights) { if (f.t >= f.dur) { f.l.intensity = 0; continue; } f.t += dt; f.l.intensity = f.peak * Math.pow(Math.max(0, 1 - f.t / f.dur), 2); }
  }
  get timeScale() { return this.hitstopT > 0 ? 0.04 : this.slowT > 0 ? 0.3 : 1; }
}
