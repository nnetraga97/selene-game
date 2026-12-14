// What you do in the hideout: the practice range (dummies, target rounds, jump pad, rope, overcharge switch),
// the snow under the roof hatch, fireworks, ball juggling, the fireplace, the hidden room, and the task list.
import * as THREE from 'three';
import { GROUPS } from './world.js';
import { stencil } from './decals.js';

const H = Math.PI / 2, UP = new THREE.Vector3(0, 1, 0), ZP = new THREE.Vector3(0, 0, 1);
const rnd = (a = 1) => (Math.random() * 2 - 1) * a;
const TASKS = [
  ['dummy', 'Deal 300 damage to a dummy inside 3 seconds'], ['round', 'Clear target round 3'], ['snow', 'Hit a target with a snowball'],
  ['pad', 'Ride the jump pad up to the catwalk'], ['rope', 'Climb the rope'], ['over', 'Punch the overcharge switch'],
  ['juggle', 'Flick the ball up and bat it 5 times'], ['fire', 'Set off the fireworks'], ['gifts', 'Smash open 5 presents'],
  ['secret', 'Find what is boarded up above the range'], ['wreck', 'Wreck 60 objects'],
];
const KEY = 'bay03.hideout.v1';

export function buildHideout({ scene, camera, renderer, world, assets, fx, level, quality, ui }) {
  const room = level.room, P = room.plan, L = room.lights, D = assets.props, R = world.R, cd = level.cd;
  const [RX0, RX1, RZ0, RZ1] = P.range, [LX0, LX1, LZ0, LZ1, LH] = P.lounge, [SX0, SX1, SZ0, SZ1, , SY] = P.secret, [CX, CY] = P.catwalk;
  const X0 = P.bay[0], X1 = P.bay[1], Z0 = P.bay[2], Z1 = P.bay[3];
  const dyn = new THREE.Group(); scene.add(dyn);                // rebuilt on every reset
  let player = null, time = 0; const later = [], hooks = {};
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();

  // ---- tasks ---------------------------------------------------------------------------------------------
  const done = new Set(); try { for (const k of JSON.parse(localStorage.getItem(KEY) || '[]')) done.add(k); } catch { /* storage not available here */ }
  const rows = {};
  for (const [k, text] of TASKS) { const li = document.createElement('li'); li.textContent = text; if (done.has(k)) li.className = 'done'; ui.tasks.appendChild(li); rows[k] = li; }
  const count = () => { ui.count.textContent = `${done.size} / ${TASKS.length}`; let first = true; for (const [k] of TASKS) { const nx = first && !done.has(k); rows[k].classList.toggle('next', nx); if (nx) first = false; } }; count();
  let toastT = 0;
  function toast(text, gold = false) { ui.toast.textContent = text; ui.toast.className = gold ? 'on gold' : 'on'; toastT = 3.2; }
  function complete(k) {
    if (done.has(k)) return; done.add(k); rows[k].className = 'done'; count();
    try { localStorage.setItem(KEY, JSON.stringify([...done])); } catch { /* not persisted */ }
    toast('Task complete · ' + TASKS.find((t) => t[0] === k)[1], true);
    if (player) confetti(v1.copy(player.pos).setY(player.pos.y + 1.2).clone(), 40);
    hooks.task?.(k);
    if (done.size === TASKS.length) { toast('Hideout complete', true); salvo(12); }
  }
  const PAL = [[1, 0.25, 0.2], [0.25, 1, 0.4], [1, 0.8, 0.25], [0.35, 0.55, 1], [1, 0.4, 0.9], [1, 1, 1]];
  function confetti(p, n, speed = 4) { for (let i = 0; i < n; i++) fx.glowP.emit(p, { x: rnd(speed), y: 1 + Math.random() * speed, z: rnd(speed) }, PAL[i % PAL.length], 1.2, 0.035 + Math.random() * 0.04, 0.9 + Math.random() * 0.9, 6, 1.2, 0); }
  // floating damage numbers (screen space)
  function number(p, text, big) {
    v3.copy(p).project(camera); if (v3.z > 1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) return;
    const d = document.createElement('i'); d.textContent = text; d.className = big ? 'big' : ''; d.style.left = ((v3.x + 1) * innerWidth / 2 + rnd(14)).toFixed(0) + 'px'; d.style.top = ((1 - v3.y) * innerHeight / 2).toFixed(0) + 'px';
    d.addEventListener('animationend', () => d.remove()); ui.nums.appendChild(d); if (ui.nums.childElementCount > 14) ui.nums.firstChild.remove();
  }

  // ---- helpers -------------------------------------------------------------------------------------------
  const propMesh = (key, parent = dyn) => { const def = D[key], m = new THREE.Mesh(world.geometry(def, def.pieces.map((_, i) => i), { caps: false }), assets.materials(def)); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  const spawn = (key, x, y, z, ry = 0, o = {}) => world.spawn(D[key], { pos: new THREE.Vector3(x, y + 0.003, z), quat: new THREE.Quaternion().setFromAxisAngle(UP, ry), keep: true, ...o });
  const label = (text, w, h, x, y, z, rot, color = '#e8e1cc', opacity = 0.85) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: stencil(text, { color, font: 78, w: 1024 }), transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); m.position.set(x, y, z); m.rotation.set(...rot); m.renderOrder = 1; scene.add(m); return m; };
  const staticCyl = (x, y, z, hh, r) => world.world.createCollider(R.ColliderDesc.cylinder(hh, r).setTranslation(x, y, z).setCollisionGroups(GROUPS.world).setFriction(0.8), world.fixed);

  // ---- string lights: one draw call for every bulb in the building -----------------------------------------
  const bulbs = { pos: [], col: [], ph: [] }, wires = [];
  const WARM = [[1, 0.72, 0.38]], MULTI = [[1, 0.2, 0.12], [0.2, 1, 0.35], [1, 0.75, 0.2], [0.3, 0.5, 1], [1, 0.72, 0.38]];
  function strand(a, b, n, sag, pal = WARM) {
    let prev = null;
    for (let i = 0; i <= n; i++) { const t = i / n, p = new THREE.Vector3().lerpVectors(a, b, t); p.y -= sag * 4 * t * (1 - t); if (prev) wires.push(prev.x, prev.y, prev.z, p.x, p.y, p.z); prev = p;
      if (i > 0 && i < n) { const c = pal[(bulbs.ph.length) % pal.length]; bulbs.pos.push(p.x, p.y - 0.03, p.z); bulbs.col.push(...c); bulbs.ph.push(Math.random() * 6.3); } }
  }
  const run = (pts, per, sag, pal) => { for (let i = 0; i + 1 < pts.length; i++) { const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]); strand(a, b, Math.max(2, Math.round(a.distanceTo(b) / per)), sag, pal); } };
  for (const z of P.trussZ) run([[X0 + 0.2, P.trussY - 0.1, z], [-3.5, P.trussY - 0.1, z], [0, P.trussY - 0.1, z], [3.5, P.trussY - 0.1, z], [X1 - 0.2, P.trussY - 0.1, z]], 0.32, 0.32, z === 0 ? MULTI : WARM);
  for (const z of P.trussZ.slice(0, 2)) run([[RX0 + 0.2, P.trussY - 0.1, z], [RX0 + 4.5, P.trussY - 0.1, z], [RX1 - 0.2, P.trussY - 0.1, z]], 0.32, 0.3, MULTI);
  run([[CX + 0.045, CY + 1.08, RZ0 + 0.1], [CX + 0.045, CY + 1.08, -3.3]], 0.3, 0.1); run([[CX + 0.045, CY + 1.08, -2.1], [CX + 0.045, CY + 1.08, -0.7]], 0.3, 0.1); run([[CX + 0.045, CY + 1.08, 0.7], [CX + 0.045, CY + 1.08, P.stair[2]]], 0.3, 0.1);
  { const y = LH - 0.3; run([[LX0 + 0.1, y, LZ0 + 0.1], [LX1 - 0.1, y, LZ0 + 0.1], [LX1 - 0.1, y, LZ1 - 0.1], [LX0 + 0.1, y, LZ1 - 0.1], [LX0 + 0.1, y, LZ0 + 0.1]], 0.3, 0.22); }
  { const [fx0, fw, fz] = P.fireplace; run([[fx0 - fw / 2 - 0.1, P.mantel - 0.04, fz - 0.26], [fx0, P.mantel - 0.04, fz - 0.26], [fx0 + fw / 2 + 0.1, P.mantel - 0.04, fz - 0.26]], 0.16, 0.14, MULTI); }
  { const [z0, z1, h] = P.loungeDoor; run([[X0 + 0.07, 0.2, z0 - 0.14], [X0 + 0.07, h + 0.2, z0 - 0.14], [X0 + 0.07, h + 0.2, z1 + 0.14], [X0 + 0.07, 0.2, z1 + 0.14]], 0.22, 0.02, MULTI); }
  { const [dz, dw, dh] = P.door; run([[RX0 + 0.05, 0.2, dz - dw / 2 - 0.2], [RX0 + 0.05, dh + 0.25, dz - dw / 2 - 0.2], [RX0 + 0.05, dh + 0.25, dz + dw / 2 + 0.2], [RX0 + 0.05, 0.2, dz + dw / 2 + 0.2]], 0.24, 0.02, MULTI); }
  { const y = room.size[1] - 0.5; run([[SX0 + 0.1, y, SZ0 + 0.1], [SX1 - 0.1, y, SZ0 + 0.1], [SX1 - 0.1, y, SZ1 - 0.1], [SX0 + 0.1, y, SZ1 - 0.1]], 0.25, 0.25, MULTI); }
  const bulbMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uScale: { value: 600 } },
    vertexShader: 'attribute vec3 aCol; attribute float aPh; uniform float uT,uScale; varying vec3 vC; void main(){ vC=aCol*(0.75+0.25*sin(uT*1.7+aPh)); vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=min(40.0,0.16*uScale/max(0.3,-mv.z)); }',
    fragmentShader: 'varying vec3 vC; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=pow(max(0.0,1.0-d),2.2)*1.3+smoothstep(0.3,0.0,d)*2.2; gl_FragColor=vec4(vC*a,1.0); }' });
  { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(bulbs.pos, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(bulbs.col, 3)); g.setAttribute('aPh', new THREE.Float32BufferAttribute(bulbs.ph, 1));
    const p = new THREE.Points(g, bulbMat); p.frustumCulled = false; p.renderOrder = 8; scene.add(p);
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); const wl = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x0c0d0c })); wl.frustumCulled = false; scene.add(wl); }

  // ---- fireplace -----------------------------------------------------------------------------------------
  const [FX, , FZ] = P.fireplace;
  const flameMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uT: { value: 0 }, uS: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform float uT,uS; varying vec2 vUv; float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){ vec2 u=vUv; float t=uT*1.7+uS; float f=n(vec2(u.x*4.0+uS,u.y*2.6-t))*0.6+n(vec2(u.x*9.0,u.y*5.0-t*1.8))*0.4;
        float w=1.0-abs(u.x-0.5)*2.0; float body=w*(1.15-u.y)+ (f-0.5)*0.9 - u.y*0.55; float a=smoothstep(0.18,0.7,body);
        vec3 c=mix(vec3(1.0,0.2,0.02),vec3(1.0,0.82,0.3),smoothstep(0.3,0.95,body)); gl_FragColor=vec4(c*a*2.4,1.0); }` });
  const flames = [];
  for (let i = 0; i < 3; i++) { const m = flameMat.clone(); m.uniforms.uS.value = i * 3.7; const f = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.85), m); f.position.set(FX + (i - 1) * 0.12, 0.5, FZ + 0.2 + i * 0.07); f.rotation.y = (i - 1) * 0.5; f.renderOrder = 9; scene.add(f); flames.push(m); }
  { const bark = new THREE.MeshStandardMaterial({ color: 0x1a0f09, roughness: 0.9, emissive: 0xff3a05, emissiveIntensity: 0.5 });
    for (const [x, y, z, ry] of [[-0.05, 0.09, 0.2, 0.1], [0.08, 0.09, 0.33, -0.15], [0, 0.22, 0.27, 0.35]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.8, 8), bark); l.rotation.set(0, ry, H); l.position.set(FX + x, y + 0.03, FZ + z); scene.add(l); } }
  const fire = new THREE.PointLight(new THREE.Color(...L.fire_color), cd(L.fire_power), 10, 2); fire.position.set(FX, 0.55, FZ - 0.25); scene.add(fire);

  // ---- snow under the open roof hatch ----------------------------------------------------------------------
  const [HX0, HX1, HZ0, HZ1] = P.hole, MX = (HX0 + HX1) / 2, MZ = (HZ0 + HZ1) / 2, MR = 1.45, HT = room.size[1];
  { const skyM = new THREE.Mesh(new THREE.PlaneGeometry(HX1 - HX0 + 0.4, HZ1 - HZ0 + 0.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.8, 3.3), fog: false })); skyM.rotation.x = H; skyM.position.set(MX, HT + 0.95, MZ); scene.add(skyM);
    const seg = 28, rings = 9, pos = [], uv = [], idx = [];
    const hgt = (r, a) => 0.52 * Math.pow(Math.cos(Math.min(1, r) * H), 1.5) * (1 + 0.12 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 7));
    for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) { const r = j / rings, a = i / seg * Math.PI * 2, rr = r * MR * (1 + 0.1 * Math.sin(a * 2.3) + 0.06 * Math.sin(a * 5)); pos.push(Math.cos(a) * rr, hgt(r, a), Math.sin(a) * rr); uv.push(Math.cos(a) * rr * 0.6, Math.sin(a) * rr * 0.6); }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const sm = assets.pbr({ d: 'x_snow_d.webp', n: 'x_snow_n.webp', a: 'x_snow_a.webp' }, { env: 0.6 }); sm.color.setRGB(1.25, 1.3, 1.4); sm.metalnessMap = null; sm.metalness = 0;
    for (const [x, z, s] of [[MX, MZ, 1], [MX + 1.5, MZ + 0.9, 0.42], [MX - 1.3, MZ - 1.0, 0.36], [RX0 + 0.7, RZ0 + 0.7, 0.6]]) { const m = new THREE.Mesh(g, sm); m.position.set(x, 0, z); m.scale.setScalar(s); m.rotation.y = x; m.receiveShadow = true; scene.add(m); }
    staticCyl(MX, 0.07, MZ, 0.07, 1.15); staticCyl(MX, 0.22, MZ, 0.08, 0.75); staticCyl(MX, 0.37, MZ, 0.07, 0.4); }
  const flakeMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uScale: { value: 600 }, uTop: { value: HT + 0.9 } },
    vertexShader: 'attribute float aS; uniform float uT,uScale,uTop; varying float vA; void main(){ vec3 p=position; float y=mod(p.y-uT*(0.7+0.5*fract(aS*7.3)),uTop); float sp=(uTop-y)/uTop; p.x+=sin(uT*0.6+aS*20.0)*0.18+ (fract(aS*3.1)-0.5)*sp*0.5; p.z+=cos(uT*0.5+aS*13.0)*0.18+(fract(aS*5.7)-0.5)*sp*0.5; p.y=y; vA=smoothstep(0.0,0.5,y); vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=min(4.5,(0.014+0.02*fract(aS*11.0))*uScale/max(0.3,-mv.z)); }',
    fragmentShader: 'varying float vA; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=smoothstep(1.0,0.2,d)*0.6*vA; if(a<0.02) discard; gl_FragColor=vec4(vec3(0.95,0.97,1.0),a); }' });
  { const n = quality === 'low' ? 260 : 700, pos = new Float32Array(n * 3), s = new Float32Array(n); for (let i = 0; i < n; i++) { pos[i * 3] = HX0 + Math.random() * (HX1 - HX0); pos[i * 3 + 1] = Math.random() * (HT + 0.9); pos[i * 3 + 2] = HZ0 + Math.random() * (HZ1 - HZ0); s[i] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1)); const p = new THREE.Points(g, flakeMat); p.frustumCulled = false; p.renderOrder = 9; scene.add(p); }

  // ---- range: fixed installations --------------------------------------------------------------------------
  { const f1 = new THREE.PointLight(0xb9d4ff, 16, 14, 1.5); f1.position.set(11.6, 4.5, -1.6); scene.add(f1); const f2 = new THREE.PointLight(0xffc890, 9, 9, 1.6); f2.position.set(10.8, 2.6, -4.4); scene.add(f2); }   // the range is a workspace: an even cool wash, a warm key on the dummies
  // scoreboard
  const bc = document.createElement('canvas'); bc.width = 512; bc.height = 256; const bg = bc.getContext('2d'), btex = new THREE.CanvasTexture(bc); btex.colorSpace = THREE.SRGBColorSpace; btex.anisotropy = 8;
  { const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshBasicMaterial({ map: btex })); m.position.set(RX0 + 2.3, 2.5, RZ0 + 0.026); scene.add(m);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(2.52, 1.32, 0.04), level.roomMats.steel); fr.position.set(RX0 + 2.3, 2.5, RZ0 + 0.0); scene.add(fr); }
  const S = { last: 0, total: 0, best3: 0, hits: [], round: 1, left: 0, juggle: 0, bestJ: 0, dirty: true, gifts: 0 };
  function drawBoard() {
    S.dirty = false; bg.fillStyle = '#0e1412'; bg.fillRect(0, 0, 512, 256); bg.strokeStyle = '#e3b23c'; bg.lineWidth = 3; bg.strokeRect(8, 8, 496, 240);
    bg.fillStyle = '#e3b23c'; bg.font = '700 22px ui-monospace,Menlo,monospace'; bg.textBaseline = 'top'; bg.fillText('RANGE 01', 24, 20); bg.textAlign = 'right'; bg.fillText(`ROUND ${S.round} · ${S.left} UP`, 488, 20); bg.textAlign = 'left';
    const row = (y, k, v) => { bg.fillStyle = '#8f988f'; bg.font = '600 20px ui-monospace,Menlo,monospace'; bg.fillText(k, 24, y); bg.fillStyle = '#f2ecdc'; bg.font = '700 34px ui-monospace,Menlo,monospace'; bg.textAlign = 'right'; bg.fillText(v, 488, y - 8); bg.textAlign = 'left'; };
    row(70, 'LAST HIT', String(S.last)); row(116, 'BEST 3 SECONDS', String(Math.round(S.best3))); row(162, 'TOTAL', String(S.total)); row(208, 'BEST JUGGLE', String(S.bestJ)); btex.needsUpdate = true;
  }
  // jump pad
  const PAD = new THREE.Vector3(CX - 0.6, 0, -0.45);
  const padMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uK: { value: 0 } },
    vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform float uT,uK; varying vec2 vP; void main(){ float r=length(vP)/0.55; if(r>1.0) discard; float w=fract(r*3.0-uT*1.4); float a=smoothstep(0.0,0.12,w)*smoothstep(0.4,0.12,w)*(1.0-r)*1.4+smoothstep(0.9,1.0,r)*0.9; gl_FragColor=vec4(vec3(0.3,0.9,1.0)*a*(1.2+uK*4.0),1.0); }' });
  { const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.66, 0.07, 28), level.roomMats.plate); base.position.set(PAD.x, 0.035, PAD.z); base.receiveShadow = true; scene.add(base);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), padMat); top.rotation.x = -H; top.position.set(PAD.x, 0.075, PAD.z); top.renderOrder = 3; scene.add(top); }
  let padCool = 0;
  // rope
  const ROPE = { x: CX - 0.45, z: -2.7, y0: 0.15, y1: 3.7, top: HT - 0.08 };
  const ropePivot = new THREE.Group(); ropePivot.position.set(ROPE.x, ROPE.top, ROPE.z); scene.add(ropePivot);
  { const len = ROPE.top - 0.45, rm = new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.95 }); const r = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, len, 8), rm); r.position.y = -len / 2; r.castShadow = true; ropePivot.add(r);
    for (let i = 0; i < 5; i++) { const k = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), rm); k.position.y = -len + i * 0.85; ropePivot.add(k); } }
  let ropeSw = 0, ropeV = 0;
  // overcharge switch
  const MACH = new THREE.Vector3(RX0 + 0.42, 0, 1.6);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color: 0x401010 }));
  { const m = propMesh('machine', scene); m.position.copy(MACH); m.rotation.y = H; lamp.position.set(MACH.x + 0.02, 1.52, MACH.z - 0.36); scene.add(lamp);
    label('OVERCHARGE', 1.3, 0.3, RX0 + 0.006, 1.95, MACH.z, [0, H, 0], '#e3b23c'); label('HIT TO TOGGLE', 1.0, 0.2, RX0 + 0.006, 1.68, MACH.z, [0, H, 0]); }
  // fireworks rack
  const MORT = new THREE.Vector3(RX0 + 1.7, 0, RZ1 - 0.75);
  { const m = propMesh('mortar', scene); m.position.copy(MORT); label('FIREWORKS · HIT TO LIGHT', 2.0, 0.24, MORT.x, 0.004, MORT.z - 0.6, [-H, 0, 0], '#d6a416', 0.7); }
  label('JUMP', 0.9, 0.3, PAD.x - 1.0, 0.004, PAD.z, [-H, 0, H], '#58d6f0', 0.7);
  const rockets = []; let salvoLeft = 0, salvoT = 0, mortCool = 0;
  function salvo(n) { salvoLeft += n; }
  function burst(p, c) {
    for (let i = 0; i < 70; i++) { const a = Math.random() * 6.283, e = Math.acos(rnd()), s = 2.2 + Math.random() * 2.6; fx.glowP.emit(p, { x: Math.sin(e) * Math.cos(a) * s, y: Math.cos(e) * s, z: Math.sin(e) * Math.sin(a) * s }, i % 6 ? c : [1, 1, 1], 1.5, 0.05 + Math.random() * 0.04, 1.0 + Math.random() * 0.7, 2.2, 1.6, 0); }
    fx.flash(p.clone(), new THREE.Color(...c).getHex(), 16, 0.5);
  }
  // targets: slots on the walls and under the trusses
  const SLOTS = [[RX1 - 0.02, 1.35, -3.6, -1, 0], [RX1 - 0.02, 1.5, -1.3, -1, 0], [RX1 - 0.02, 1.3, 0.9, -1, 0], [RX1 - 0.02, 4.0, -1.6, -1, 0], [RX1 - 0.02, 3.9, 0.7, -1, 0],
    [12.6, 3.5, 0.0, -1, 0], [11.4, 3.4, -3.6, -1, 0], [RX0 + 4.4, 2.3, RZ1 - 0.02, 0, -1], [RX1 - 0.7, 1.5, RZ0 + 0.02, 0, 1]];
  // painted face on both sides and a rim, so a raised target reads as a target from anywhere in the room
  const tgGeo = new THREE.CircleGeometry(0.285, 40), tgRim = new THREE.TorusGeometry(0.292, 0.016, 8, 40);
  const tgMat = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    for (const [r, col] of [[128, '#e9e1cc'], [118, '#c8322c'], [90, '#e9e1cc'], [62, '#c8322c'], [34, '#f0b93a']]) { x.fillStyle = col; x.beginPath(); x.arc(128, 128, r, 0, 7); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const mm = assets.ink(new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.35 })); mm.userData.band = 0.3; return mm; })();
  const targets = SLOTS.map(([x, y, z, nx, nz]) => { const g = new THREE.Group(); g.position.set(x, y, z); g.quaternion.setFromUnitVectors(ZP, new THREE.Vector3(nx, 0, nz)); scene.add(g);
    const m = propMesh('target', g); m.position.z = 0.1; { const f = new THREE.Mesh(tgGeo, tgMat); f.position.z = 0.016; m.add(f); const b2 = new THREE.Mesh(tgGeo, tgMat); b2.position.z = -0.016; b2.rotation.y = Math.PI; m.add(b2); const rim = new THREE.Mesh(tgRim, level.roomMats.steel); m.add(rim); } const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, y > 3 && nx && x < RX1 - 1 ? 0.9 : 0.1, 6), level.roomMats.steel); if (y > 3 && x < RX1 - 1) arm.position.set(0, 0.6, 0.09); else { arm.rotation.x = H; arm.position.z = 0.05; } g.add(arm);
    return { g, m, up: false, k: 0, e: null, pos: new THREE.Vector3(x + nx * 0.1, y, z + nz * 0.1) }; });
  let roundT = 0;
  function raise(n) {
    const free = targets.filter((t) => !t.up).sort(() => Math.random() - 0.5).slice(0, n);
    for (const t of free) { t.up = true; t.e = world.addProxy({ pos: t.pos, radius: 0.3, kind: 'target', sound: 'metal', onHit: (J, p, d, o) => { if (J < 1.5) return; hitTarget(t, o); } }); }
    S.left = targets.filter((t) => t.up).length; S.dirty = true;
  }
  function hitTarget(t, o) {
    if (!t.up) return; t.up = false; const e = t.e; t.e = null; later.push(() => world.remove(e));
    fx.sparks(t.pos, UP, 14, [1, 0.8, 0.3], 4); confetti(t.pos.clone(), 10, 2.5); number(t.pos, 'HIT', false);
    if (o?.other?.def?.key === 'snowball') complete('snow');
    hooks.target?.(t); if (S.rush) { later.push(() => raise(1)); return; }
    S.left = targets.filter((x) => x.up).length; S.dirty = true;
    if (!S.left) { if (S.round >= 3) complete('round'); S.round++; roundT = 1.3; toast(`Round ${S.round - 1} clear`); }
  }
  // dummies
  const dummies = [];
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x40ff80 });
  function addDummy(x, z, ry, moving, friendly) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; dyn.add(g); const tilt = new THREE.Group(); g.add(tilt); propMesh('dummy', tilt);
    const d = { g, tilt, x, z, ax: 0, az: 0, vx: 0, vz: 0, moving, e: null, base: new THREE.Vector3(x, 1.0, z) };
    if (friendly) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 8, 32), ringMat); r.rotation.x = H; r.position.y = 0.04; g.add(r); const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.02), ringMat); b.position.set(0, 2.08, 0); g.add(b); }
    d.e = world.addProxy({ pos: d.base, half: [0.3, 0.98, 0.3], kind: 'dummy', kinematic: !!moving, onHit: (J, p, dir) => {
      if (friendly) { if (J >= 2 && time - (d.fT || -9) > 0.3) { d.fT = time; number(v1.set(d.g.position.x, 1.9, d.g.position.z), 'FRIENDLY', false); d.vx += dir.z * 1.2; d.vz -= dir.x * 1.2; } return; }
      const dmg = Math.round(J); if (dmg < 2) return; hooks.dummy?.(dmg, v2.set(d.g.position.x, 1.6, d.g.position.z).clone()); S.last = dmg; S.total += dmg; S.hits.push([time, dmg]); S.dirty = true;
      number(v1.set(d.g.position.x, 1.9, d.g.position.z), String(dmg), dmg >= 150);
      const k = Math.min(1.6, J / 90); d.vx += dir.z * k * 5; d.vz -= dir.x * k * 5; fx.dust(p, 3, [0.7, 0.6, 0.45], 0.2, 0.3, 0.3);
    } });
    dummies.push(d);
  }
  // ball
  let ball = null, ballAir = false;
  // hidden room
  const duckPos = new THREE.Vector3((SX0 + SX1) / 2 + 0.6, SY + 1.05, (SZ0 + SZ1) / 2);
  const duck = (() => { const def = D.duck, m = new THREE.Mesh(world.geometry(def, def.pieces.map((_, i) => i), { caps: false }), new THREE.MeshStandardMaterial({ color: 0xffc23a, metalness: 1, roughness: 0.22, emissive: 0x6a3c00, emissiveIntensity: 1.2 })); m.position.copy(duckPos); scene.add(m); return m; })();
  const duckLight = new THREE.PointLight(0xffb040, 2.2, 5, 2); duckLight.position.copy(duckPos).y += 0.3; scene.add(duckLight);
  { const cm = assets.pbr({ d: 'x_carpet_d.webp', n: 'x_carpet_n.webp', a: 'x_carpet_a.webp' }, { env: 0.2 }); cm.color.setRGB(0.75, 0.2, 0.18); cm.metalnessMap = null; cm.metalness = 0; cm.polygonOffset = true; cm.polygonOffsetFactor = -1; cm.polygonOffsetUnits = -1;
    const rug = (w, d, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), cm); m.rotation.x = -H; m.position.set(x, y + 0.004, z); m.receiveShadow = true; scene.add(m); };
    rug(3.8, 2.6, FX, 0, FZ - 2.5); rug(1.8, 1.4, (SX0 + SX1) / 2, SY, (SZ0 + SZ1) / 2); }
  // static dressing that is not breakable
  level.fixture('tree', LX0 + 1.9, 0, LZ0 + 1.9, 0, { cast: true }); world.addStatic(0.35, 1.2, 0.35, LX0 + 1.9, 1.2, LZ0 + 1.9);
  level.fixture('wreath', FX, 2.55, FZ - 0.02, Math.PI, { cast: false }); level.fixture('wreath', 0, 3.1, Z1 - 0.3, Math.PI, { cast: false });
  for (const [i, k] of ['stocking_r', 'stocking_g', 'stocking_r', 'stocking_g'].entries()) level.fixture(k, FX - 0.75 + i * 0.5, P.mantel - 0.1, FZ - 0.27, 0, { cast: false });
  level.fixture('frame_b', LX0 + 0.02, 2.2, 0.6, H, { cast: false }); level.fixture('frame_a', LX1 - 0.02, 2.1, 1.3, -H, { cast: false }); level.fixture('frame_a', LX0 + 0.02, 2.0, -1.6, H, { cast: false });
  label('RANGE', 2.2, 0.6, X1 - 0.006, 4.3, P.door[0], [0, -H, 0], '#e8e1cc', 0.75); label('LOUNGE', 1.5, 0.4, X0 + 0.006, 3.3, (P.loungeDoor[0] + P.loungeDoor[1]) / 2, [0, H, 0], '#e8e1cc', 0.75);

  // ---- everything that resets ------------------------------------------------------------------------------
  function populate() {
    dyn.clear(); dummies.length = 0; rockets.length = 0; salvoLeft = 0; S.round = 1; S.hits.length = 0; S.juggle = 0; for (const t of targets) { t.up = false; t.e = null; }
    const put = level.put, onTop = level.onTop, stock = level.stock;
    // range
    addDummy(11.6, -4.4, 0.3); addDummy(12.9, -4.0, -0.2); addDummy(9.2, -4.3, 0.5, null, true); addDummy(11, -2.75, 0, { x0: 9.0, x1: 13.0 });
    world.addProxy({ pos: new THREE.Vector3(MACH.x, 0.62, MACH.z), half: [0.26, 0.62, 0.34], kind: 'switch', sound: 'metal', onHit: (J, p, d, o) => { if (J < 8 || o.contact || time - (S.swT || -9) < 0.5) return; S.swT = time; player.over = !player.over; fx.flash(lamp.position.clone(), player.over ? 0x60ff80 : 0xff4030, 10, 0.4); fx.ring(new THREE.Vector3(player.pos.x, player.pos.y - player.cy + 0.06, player.pos.z), 0.2, 1.6, 0.4, 0xb060ff); toast(player.over ? 'Overcharge on · faster attacks, faster legs' : 'Overcharge off'); if (player.over) complete('over'); } });
    world.addProxy({ pos: new THREE.Vector3(MORT.x, 0.6, MORT.z), half: [0.45, 0.6, 0.32], kind: 'mortar', sound: 'wood', onHit: (J) => { if (J < 6 || mortCool > 0) return; mortCool = 3.5; salvo(6); complete('fire'); } });
    raise(3);
    put('snowman', 8.4, 2.2, 0, 2.4); put('stove', RX1 - 0.75, 1.0, 0, 0, { counted: false }); put('tyre', 9.0, -1.0, 0, 0, { counted: false });
    ball = put('football', RX0 + 1.4, 0.4, 0, 0, { counted: false }); ball.onHit = hitBall; ballAir = false; ball.grav = 0.62; ball.body.setGravityScale(0.62, false);
    put('crate_a', 11.4, 1.3, 0, 0.3); put('crate_b', 11.5, 1.3, D.crate_a.size.y, 0.9); put('wine_barrel', 12.6, 1.4, 0, 1); put('drum_red', RX1 - 0.8, -2.2, 0, 0); put('drum_blue', RX1 - 0.9, -4.6, 0, 0, { counted: false });
    put('pcrate_a', 8.0, -4.9, 0, 0.1); put('pcrate_b', 8.0, -4.9, D.pcrate_a.size.y, 0.3); put('carton', 15.4, 0.2, 0, 0.4); put('jerrycan', 12.9, 2.3, 0, 1.2);
    for (const [x, z] of [[9.9, 0.2], [10.9, -1.6], [11.4, 0.1]]) put('snowball', x, z, 0.02, 0, { counted: false });
    // catwalk stock: things to throw
    const cy = CY; put('crate_b', RX1 - 0.6, RZ0 + 0.6, cy, 0.2); put('carton', RX1 - 0.6, RZ0 + 1.3, cy, 0.5); put('pcrate_a', RX1 - 0.55, 1.9, cy, 0); put('vase_b', RX1 - 0.5, -2.4, cy, 0); put('bucket', RX1 - 0.5, 0.2, cy, 0, { counted: false });
    // boards over the hidden doorway: they come off, they do not splinter
    const [sz0, sz1, stop] = P.secretDoor;
    for (const [y, tilt] of [[SY + 0.3, 0.05], [SY + 0.75, -0.09], [SY + 1.2, 0.07], [SY + 1.62, -0.04]]) {
      const e = world.spawn(D.board, { pos: new THREE.Vector3(RX1 - 0.02, y, (sz0 + sz1) / 2), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, H, 0, 'YXZ')), keep: true, fixed: true });
      e.onHit = (J) => { if (J <= 8 || e.dead) return; const q = e.q1.clone(), p = e.p1.clone(); p.x -= 0.14; fx.dust(p, 6, [0.6, 0.45, 0.3], 0.4, 0.3, 0.4); fx.chips(p, v1.set(-1, 0.3, 0), [0.6, 0.45, 0.3], 8, 3);
        later.push(() => { world.remove(e); const n = world.spawn(D.board, { pos: p, quat: q, linvel: { x: -2.5 - Math.random() * 2, y: 1.5, z: rnd(1.5) }, angvel: { x: rnd(5), y: rnd(5), z: rnd(5) }, immune: 0.4 }); n.debris = true; for (let i = 0; i < n.body.numColliders(); i++) n.body.collider(i).setCollisionGroups(GROUPS.debris); }); return 'stop'; };
    }
    void stop;
    // hidden room
    put('crate_mil', duckPos.x, duckPos.z, SY, 0.2, { counted: false }); put('present_d', SX0 + 0.7, SZ0 + 0.6, SY, 0.3); put('present_a', SX0 + 0.75, SZ0 + 0.6, SY + D.present_d.size.y, 1); put('present_c', SX1 - 0.5, SZ1 - 0.5, SY, 0.6);
    put('radio', SX0 + 0.6, SZ1 - 0.5, SY, 2.4, { counted: false }); put('wlantern', SX1 - 0.4, SZ0 + 0.4, SY, 0);
    // lounge
    put('sofa', FX, FZ - 3.3, 0, Math.PI); put('armchair', FX - 2.1, FZ - 2.2, 0, 2.2); put('armchair', FX + 2.1, FZ - 2.2, 0, -2.2); put('rocker', LX0 + 1.35, LZ1 - 1.6, 0, 2.4);
    put('gclock', LX0 + 0.35, -0.6, 0, H); put('cabinet', LX1 - 0.65, 1.3, 0, -H); put('drawers', FX + 2.5, LZ1 - 0.35, 0, Math.PI);
    stock('bookshelf', FX - 2.4, LZ1 - 0.35, Math.PI, ['book_a', 'book_b', 'book_c', 'vase_a', 'book_b', 'book_a', 'pot', 'book_c']);
    onTop('rtable', LX1 - 1.5, LZ0 + 1.5, 0, [[-0.32, 0.05, 'candles'], [0.05, -0.3, 'mclock'], [0.34, 0.12, 'jug'], [-0.05, 0.36, 'book_a']]);
    put('chair', LX1 - 2.6, LZ0 + 1.4, 0, H); put('stool', LX1 - 1.4, LZ0 + 2.7, 0, 0);
    put('crate_mil', LX1 - 0.7, -4.2, 0, H, { counted: false });
    const my = P.mantel + 0.004, mz = FZ - 0.11; for (const [dx, k] of [[-0.95, 'candles'], [-0.45, 'horse'], [0, 'mclock'], [0.5, 'lantern'], [0.95, 'vase_c']]) put(k, FX + dx, mz, my, 0);
    put('wlantern', FX - 1.55, FZ - 0.4, 0.07, 0, { counted: false }); put('axe', FX + 1.5, FZ - 0.25, 0.07, 0, { tilt: -0.2, counted: false });
    const tx = LX0 + 1.9, tz = LZ0 + 1.9;
    for (const [a, r, k] of [[0.2, 1.3, 'present_a'], [0.9, 1.5, 'present_d'], [1.6, 1.25, 'present_b'], [2.3, 1.4, 'present_c'], [-0.5, 1.45, 'present_b'], [5.2, 1.6, 'present_a'], [1.25, 2.1, 'present_c']]) put(k, tx + Math.cos(a) * r, tz + Math.sin(a) * r, 0, a * 3);
    put('duck', FX + 0.6, FZ - 2.4, 0, 1, { counted: false }); put('candy', FX - 0.5, FZ - 2.3, 0, 0.6, { counted: false });
    // bay: canes at the doorways, a few presents by the spawn
    const cane = (x, z, ry) => world.spawn(D.candy_big, { pos: new THREE.Vector3(x, 0.003, z), quat: new THREE.Quaternion().setFromAxisAngle(UP, ry), keep: true, fixed: true, counted: true });
    const [lz0, lz1] = P.loungeDoor, [dz, dw] = P.door;
    cane(X0 + 0.3, lz0 - 0.32, 0); cane(X0 + 0.3, lz1 + 0.32, Math.PI); cane(X1 - 0.5, dz + dw / 2 + 0.45, H); cane(RX0 + 0.3, dz - dw / 2 - 0.5, -H);
    put('present_d', -6.2, -3.7, 0, 0.3); put('present_b', -6.15, -3.7, D.present_d.size.y, 1.1); put('present_c', -6.3, -0.2, 0, 0.5); put('present_a', -5.6, -4.2, 0, 0.2);
    S.dirty = true;
  }

  function hitBall(J, p, dir, o) {
    if (o.contact || o.all || !ball || ball.dead || ball.held) return;
    const t = ball.body.translation(), air = ballAir && t.y > 0.45;
    S.juggle = air ? S.juggle + 1 : 1; ballAir = true; S.hitT = time; S.bestJ = Math.max(S.bestJ, S.juggle); S.dirty = true;
    const T = 1.5, gx = player.pos.x + player.fwd.x * 0.95, gz = player.pos.z + player.fwd.z * 0.95;
    ball.body.setLinvel({ x: (gx - t.x) / T + rnd(0.25), y: 4.8, z: (gz - t.z) / T + rnd(0.25) }, true); ball.body.setAngvel({ x: rnd(8), y: rnd(8), z: rnd(8) }, true);
    ui.juggle.textContent = S.juggle > 1 ? `${S.juggle} juggles` : ''; ui.juggle.className = S.juggle >= 10 ? 'on hot' : S.juggle > 1 ? 'on' : '';
    fx.sparks(p, UP, 6 + Math.min(20, S.juggle * 2), S.juggle >= 10 ? [1, 0.5, 0.2] : [1, 0.9, 0.6], 3);
    if (S.juggle >= 5) complete('juggle');
    return 'stop';
  }

  world.onBreak = (e, point) => {
    const k = e.def.key;
    if (k.startsWith('present') && e.intact) { confetti(point.clone(), 46); S.gifts++; if (S.gifts >= 5) complete('gifts');
      const toy = ['duck', 'candy', 'bauble_g', 'bauble_r', 'snowball', 'can'][Math.floor(Math.random() * 6)], c = world.position(e, v1);
      world.spawn(D[toy], { pos: new THREE.Vector3(c.x, c.y + 0.1, c.z), linvel: { x: rnd(1.5), y: 4.5, z: rnd(1.5) }, angvel: { x: rnd(6), y: rnd(6), z: rnd(6) }, immune: 0.5 }); }
    else if (k === 'snowball' || k === 'snowman') fx.dust(point, k === 'snowman' ? 40 : 10, [1.7, 1.75, 1.8], k === 'snowman' ? 0.9 : 0.3, 0.6, 0.5);
  };

  function bind(p) {
    player = p;
    // by the snow: the gauntlet packs a snowball
    p.grabOverride = () => { if (Math.hypot(p.pos.x - MX, p.pos.z - MZ) > MR + 0.9 || p.pos.y - p.cy > 1) return null; const e = world.spawn(D.snowball, { pos: new THREE.Vector3(p.pos.x + p.fwd.x * 0.7, p.pos.y, p.pos.z + p.fwd.z * 0.7) }); fx.dust(e.p1, 5, [1.7, 1.75, 1.8], 0.2, 0.3, 0.3); return e; };
  }

  function update(dt, t, scale) {
    while (later.length) later.shift()();
    time = t; bulbMat.uniforms.uT.value = t; bulbMat.uniforms.uScale.value = scale; flakeMat.uniforms.uT.value = t; flakeMat.uniforms.uScale.value = scale; padMat.uniforms.uT.value = t;
    for (const m of flames) m.uniforms.uT.value = t;
    fire.intensity = cd(L.fire_power) * (0.82 + 0.12 * Math.sin(t * 11) + 0.1 * Math.sin(t * 23.7 + 1) + 0.06 * Math.sin(t * 41));
    if (Math.random() < dt * 5) fx.glowP.emit({ x: FX + rnd(0.3), y: 0.4, z: FZ + 0.25 }, { x: rnd(0.3), y: 0.8 + Math.random(), z: rnd(0.15) - 0.1 }, [1, 0.5, 0.15], 1.2, 0.02, 1 + Math.random(), -0.3, 0.6, 0);
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) ui.toast.className = ''; }
    if (!player) return;
    const p = player.pos, feet = p.y - player.cy;
    // jump pad
    padCool -= dt; padMat.uniforms.uK.value = Math.max(0, padCool);
    if (padCool <= 0 && player.grounded && feet < 0.3 && Math.hypot(p.x - PAD.x, p.z - PAD.z) < 0.55) { player.launch(10.6, 3.4, 0); padCool = 0.8; fx.ring(new THREE.Vector3(PAD.x, 0.1, PAD.z), 0.3, 1.8, 0.4, 0x58d6f0); fx.dust(new THREE.Vector3(PAD.x, 0.1, PAD.z), 8, [0.6, 0.6, 0.6], 0.5, 0.4, 0.5); S.padUp = t; }
    if (S.padUp && t - S.padUp < 3 && player.grounded && feet > CY - 0.2 && p.x > CX) { complete('pad'); S.padUp = 0; }
    // rope
    if (!player.rope && player.ropeCool <= 0 && !player.held && Math.hypot(p.x - ROPE.x, p.z - ROPE.z) < 0.5 && feet < ROPE.y1 && (!player.grounded || feet > 0.4)) { player.rope = ROPE; player.endAttack(true); ropeV += 0.6; }
    if (player.rope && feet > CY) complete('rope');
    ropeV += (-ropeSw * 9 - ropeV * 1.2) * dt; ropeSw += ropeV * dt; ropePivot.rotation.z = ropeSw * 0.12 + Math.sin(t * 0.7) * 0.012; ropePivot.rotation.x = Math.sin(t * 0.9) * 0.01;
    // overcharge
    lamp.material.color.setHex(player.over ? 0x40ff70 : 0x501010); ui.over.className = player.over ? 'on' : '';
    if (player.over && Math.random() < dt * 14) fx.glowP.emit({ x: p.x + rnd(0.3), y: feet + Math.random() * 1.6, z: p.z + rnd(0.3) }, { x: rnd(0.4), y: 1 + Math.random(), z: rnd(0.4) }, [0.7, 0.35, 1], 1.1, 0.03, 0.5, 0, 1, 0);
    // fireworks
    mortCool -= dt; salvoT -= dt;
    if (salvoLeft > 0 && salvoT <= 0) { salvoLeft--; salvoT = 0.22 + Math.random() * 0.2; rockets.push({ p: new THREE.Vector3(MORT.x + rnd(0.25), 0.7, MORT.z + rnd(0.13)), v: new THREE.Vector3(1.2 + rnd(1.6), 9.5 + Math.random(), -0.4 + rnd(1.4)), t: 0.36 + Math.random() * 0.08, c: PAL[Math.floor(Math.random() * 5)] }); fx.sparks(new THREE.Vector3(MORT.x, 0.7, MORT.z), UP, 8); }
    for (const r of rockets) { r.t -= dt; r.p.addScaledVector(r.v, dt); r.v.y -= 6 * dt; fx.glowP.emit(r.p, { x: rnd(0.3), y: -1, z: rnd(0.3) }, [1, 0.8, 0.5], 1.4, 0.05, 0.35, 1, 1, 0); if (r.t <= 0) { burst(r.p, r.c); fx.shake(0.12); } }
    for (let i = rockets.length - 1; i >= 0; i--) if (rockets[i].t <= 0) rockets.splice(i, 1);
    // targets
    if (roundT > 0) { roundT -= dt; if (roundT <= 0) raise(Math.min(SLOTS.length, 2 + S.round)); }
    for (const tg of targets) { tg.k += ((tg.up ? 1 : 0) - tg.k) * Math.min(1, dt * 10); const s = Math.max(0.001, tg.k); tg.m.scale.setScalar(s); tg.m.rotation.z = (1 - tg.k) * 5; tg.m.visible = tg.k > 0.02; }
    // dummies
    for (const d of dummies) {
      d.vx += (-d.ax * 60 - d.vx * 5) * dt; d.vz += (-d.az * 60 - d.vz * 5) * dt; d.ax += d.vx * dt; d.az += d.vz * dt; d.tilt.rotation.set(d.ax, 0, d.az);
      if (d.moving) { const x = (d.moving.x0 + d.moving.x1) / 2 + (d.moving.x1 - d.moving.x0) / 2 * Math.sin(t * 0.8); d.g.position.x = x; if (!d.e.dead) d.e.body.setNextKinematicTranslation({ x, y: 1.0, z: d.z }); }
    }
    while (S.hits.length && S.hits[0][0] < t - 3) S.hits.shift();
    { let sum = 0; for (const h of S.hits) sum += h[1]; if (sum > S.best3) { S.best3 = sum; S.dirty = true; } if (sum >= 300) complete('dummy'); }
    // ball: run into it and it flicks up in front of you
    if (ball && !ball.dead && !ballAir && !ball.held && player.speed > 1.2 && t - (S.kickT || -9) > 0.8) { const b = ball.body.translation(); if (b.y < feet + 0.5 && b.y > feet - 0.1 && Math.hypot(b.x - p.x, b.z - p.z) < 0.5) {
      S.kickT = t; ballAir = true; S.juggle = 0; ball.body.setTranslation({ x: p.x + player.fwd.x * 0.8, y: b.y + 0.05, z: p.z + player.fwd.z * 0.8 }, true); ball.body.setLinvel({ x: player.vel.x * 0.3, y: 5.2, z: player.vel.z * 0.3 }, true); ball.body.setAngvel({ x: rnd(6), y: rnd(6), z: rnd(6) }, true); fx.dust(v1.set(b.x, b.y, b.z), 3, [0.6, 0.57, 0.52], 0.2, 0.3, 0.3); } }
    // a swing that passes near the ball in the air connects
    if (ball && !ball.dead && ballAir && !ball.held && player.state === 'attack' && player.atk.win && player.atkT >= player.atk.win[0] && player.atkT <= player.atk.win[1] && !player.hitSet.has(ball)) { const b = ball.body.translation();
      if (Math.hypot(b.x - p.x, b.z - p.z) < 1.7 && b.y > feet + 0.25 && b.y < feet + 2.5) { player.hitSet.add(ball); hitBall(60, v1.set(b.x, b.y, b.z).clone(), UP, {}); fx.hitstop(0.04); } }
    if (ball && !ball.dead && ballAir && !ball.held) { const b = ball.body.translation(), v = ball.body.linvel(), k = Math.min(1, 2.5 * dt);     // it drifts back toward the player
      ball.body.setLinvel({ x: v.x + ((p.x + player.fwd.x * 0.9 - b.x) * 1.3 - v.x) * k, y: v.y, z: v.z + ((p.z + player.fwd.z * 0.9 - b.z) * 1.3 - v.z) * k }, true); }
    if (ball && !ball.dead && ballAir && !ball.held) { const b = ball.body.translation(); if (t - (S.kickT || -9) > 0.3 && t - (S.hitT || -9) > 0.3 && (b.y < 0.22 || (ball.sp < 0.3 && ball.tick < world.tickId - 2))) {
      ballAir = false; if (S.juggle >= 10) { world.explode(new THREE.Vector3(b.x, b.y, b.z), 3.2, 280, { exclude: ball }); fx.explosion(new THREE.Vector3(b.x, b.y, b.z), 3.2); } else if (S.juggle > 2) toast(`${S.juggle} juggles`);
      S.juggle = 0; ui.juggle.className = ''; }
      else if (S.juggle >= 10 && Math.random() < dt * 40) fx.glowP.emit(b, { x: rnd(0.5), y: rnd(0.5), z: rnd(0.5) }, [1, 0.5, 0.15], 1.3, 0.07, 0.4, 0, 1, 0); }
    // hidden room
    const got = done.has('secret'); duck.rotation.y = t * (got ? 0.4 : 1.4); duck.position.y = duckPos.y + (got ? -0.42 : Math.sin(t * 2) * 0.06); duckLight.intensity = got ? 0.8 : 2.2 + Math.sin(t * 3) * 0.5;
    if (!got && p.distanceTo(duckPos) < 1.3) { complete('secret'); confetti(duckPos.clone(), 60); }
    if (world.stats.wrecked >= 60) complete('wreck');
    if (S.dirty) drawBoard();
  }
  drawBoard();
  function rush(on) { S.rush = on; if (on) { if (targets.filter((x) => x.up).length < 3) raise(3); } else { S.dirty = true; } }
  return { populate, update, bind, complete, hooks, toast, rush, taskKeys: TASKS.map((x) => x[0]), state: S, done, targets, dummies, pad: PAD, rope: ROPE, mound: new THREE.Vector3(MX, 0, MZ), mortar: MORT, machine: MACH, duckPos, get ball() { return ball; } };
}
