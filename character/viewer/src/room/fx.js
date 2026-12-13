// Effects: pooled particles, floor decals, shock rings, light flashes, camera shake.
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

export class Fx {
  constructor(scene) {
    this.scene = scene; this.dustP = new Particles(scene, 1400, false); this.glowP = new Particles(scene, 900, true);
    this.trauma = 0; this.hitstopT = 0; this.slowT = 0;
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
  }
  breakFx(p, dir, mat, k, parts) {
    const n = Math.min(26, 5 + parts * 2);
    this.chips(p, dir, mat.dust, Math.round(n * (0.5 + k)), 3 + 4 * k);
    this.dust(p, Math.round(4 + 7 * k), mat.dust, 0.35 + 0.3 * k, 0.6, mat.sound === 'glass' ? 0.2 : 0.55);
    if (mat.sound === 'glass') this.sparks(p, dir, 10, [0.8, 1, 0.95], 3);
    if (mat.sound === 'metal') this.sparks(p, dir, 12);
  }
  explosion(p, radius) {
    for (let i = 0; i < 46; i++) { const a = Math.random() * 6.3, e = Math.random() * 1.4 - 0.2, s = 2 + Math.random() * 7; this.glowP.emit(p, { x: Math.cos(a) * Math.cos(e) * s, y: Math.sin(e) * s + 1.5, z: Math.sin(a) * Math.cos(e) * s }, [1, 0.45 + Math.random() * 0.3, 0.1], 0.9, 0.5 + Math.random() * 0.7, 0.35 + Math.random() * 0.45, -2.5, 3.2, 1.4); }
    this.sparks(p, { x: 0, y: 1, z: 0 }, 70, [1, 0.75, 0.35], 11);
    for (let i = 0; i < 34; i++) { const a = Math.random() * 6.3, s = 0.5 + Math.random() * 2.6, g = 0.08 + Math.random() * 0.1; this.dustP.emit({ x: p.x + rnd(0.4), y: p.y + Math.random() * 0.8, z: p.z + rnd(0.4) }, { x: Math.cos(a) * s, y: 1 + Math.random() * 2.6, z: Math.sin(a) * s }, [g, g, g], 0.15, 0.5 + Math.random() * 0.5, 1.8 + Math.random() * 1.8, -0.5, 1.4, 0.9); }
    this.dust({ x: p.x, y: 0.1, z: p.z }, 26, [0.5, 0.47, 0.43], 1.6, 0.5, 0.9);
    this.ring(new THREE.Vector3(p.x, 0.06, p.z), 0.3, radius * 1.15, 0.45, 0xffb060);
    this.flash(new THREE.Vector3(p.x, p.y + 0.7, p.z), 0xffa860, 42, 0.38);
    this.decal(p, 3.4, 'scorch'); this.shake(0.9); this.slowmo(0.28);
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
