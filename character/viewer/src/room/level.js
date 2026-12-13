// The room: static architecture, lighting, atmosphere, and the layout of everything breakable.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as P from './props.js';
import { stencil, hazardTex } from './materials.js';

export const ROOM = { w: 14, d: 11, h: 5 };
const H = Math.PI / 2;

function boxGeo(w, h, d, k = 0.4) {           // box with UVs in metres * k so textures tile evenly
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const j = f * 4 + i; uv.setXY(j, uv.getX(j) * dims[f][0] * k, uv.getY(j) * dims[f][1] * k); }
  return g;
}

export function buildLevel(scene, world, mats, fx, quality) {
  const { M, T, std } = mats, { w: W, d: D, h: HT } = ROOM, hw = W / 2, hd = D / 2;
  const S = (tex, o) => std(tex, { vertexColors: false, ...o });
  const mat = {
    floor: S(T.concrete, { color: 0xb9b4ac, envMapIntensity: 0.9 }), brick: S(T.brick, { color: 0xcfc8ba }), dado: S(T.brick, { color: 0x3f6258 }),
    steel: S(T.steel, { color: 0x5c6066 }), beam: S(T.metal, { color: 0x7a2f22 }), ceil: S(T.corrugated, { color: 0x6b6d70, side: THREE.DoubleSide }), door: S(T.corrugated, { color: 0x56707a }),
    duct: S(T.steel, { color: 0xb4b8bc }), pipe: S(T.metal, { color: 0xb88a2a }), pipe2: S(T.metal, { color: 0x3c6f93 }), trim: S(T.metal, { color: 0x24272a }),
  };
  const statics = new THREE.Group(); scene.add(statics);
  const add = (geo, m, x, y, z, { cast = true, recv = true, ry = 0, rx = 0, rz = 0 } = {}) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = cast; o.receiveShadow = recv; o.matrixAutoUpdate = false; o.updateMatrix(); statics.add(o); return o; };
  const solid = (w, h, d, m, x, y, z, o = {}) => { world.addStatic(w / 2, h / 2, d / 2, x, y, z); return add(boxGeo(w, h, d, o.k), m, x, y, z, o); };

  // floor, ceiling, walls (the window wall is built from blocks so sunlight really comes through the openings)
  world.addStatic(hw + 1, 0.5, hd + 1, 0, -0.5, 0); world.addStatic(hw + 1, 0.5, hd + 1, 0, HT + 0.5, 0);
  const fg = new THREE.PlaneGeometry(W, D); fg.rotateX(-H); fg.attributes.uv.array.forEach((v, i, a) => { a[i] = v * (i % 2 ? D : W) / 3.6; });
  add(fg, mat.floor, 0, 0, 0, { cast: false });
  add(boxGeo(W + 0.6, 0.1, D + 0.6, 0.5), mat.ceil, 0, HT + 0.05, 0, { recv: false });
  const wall = (w, h, d, x, y, z) => solid(w, h, d, mat.brick, x, y, z, { k: 0.42 });
  wall(W + 0.6, HT, 0.3, 0, HT / 2, -hd - 0.15); wall(W + 0.6, HT, 0.3, 0, HT / 2, hd + 0.15); wall(0.3, HT, D, hw + 0.15, HT / 2, 0);
  const win = { y0: 2.85, y1: 4.25, zs: [-3.3, 0, 3.3], w: 1.9 };
  wall(0.3, win.y0, D, -hw - 0.15, win.y0 / 2, 0); wall(0.3, HT - win.y1, D, -hw - 0.15, (HT + win.y1) / 2, 0);
  { const edges = [-hd, ...win.zs.flatMap((z) => [z - win.w / 2, z + win.w / 2]), hd]; for (let i = 0; i < edges.length; i += 2) wall(0.3, win.y1 - win.y0, edges[i + 1] - edges[i], -hw - 0.15, (win.y0 + win.y1) / 2, (edges[i] + edges[i + 1]) / 2); }
  // painted dado with a steel rail
  const dz = (len, x, z, ry) => { add(boxGeo(len, 1.25, 0.02, 0.42), mat.dado, x, 0.625, z, { ry, cast: false }); add(boxGeo(len, 0.05, 0.05), mat.trim, x, 1.27, z, { ry, cast: false }); };
  dz(W, 0, -hd + 0.011, 0); dz(W, 0, hd - 0.011, 0); dz(D, -hw + 0.011, 0, H); dz(D, hw - 0.011, 0, H);

  // windows: frames, mullions and bright glass
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.7, 2.9), fog: false });
  for (const z of win.zs) {
    add(new THREE.PlaneGeometry(win.w, win.y1 - win.y0), glow, -hw - 0.28, (win.y0 + win.y1) / 2, z, { ry: H, cast: false, recv: false });
    for (let i = 0; i <= 4; i++) add(boxGeo(0.05, win.y1 - win.y0, 0.05), mat.trim, -hw - 0.1, (win.y0 + win.y1) / 2, z - win.w / 2 + (win.w / 4) * i);
    for (let i = 0; i <= 2; i++) add(boxGeo(0.05, 0.05, win.w), mat.trim, -hw - 0.1, win.y0 + ((win.y1 - win.y0) / 2) * i, z);
    add(boxGeo(0.36, 0.06, win.w + 0.2), mat.trim, -hw - 0.1, win.y0 - 0.03, z);
  }

  // steel: wall columns, roof trusses, purlins
  const zsT = [-3.6, 0, 3.6];
  for (const z of zsT) {
    for (const sx of [-1, 1]) { solid(0.24, HT, 0.24, mat.beam, sx * (hw - 0.12), HT / 2, z + (sx < 0 ? 1.65 : 0), { k: 1 }); }
    const parts = [], bx = (w, h, d, x, y, rz = 0) => { const g = boxGeo(w, h, d, 1); g.rotateZ(rz); g.translate(x, y, 0); parts.push(g); };
    bx(W, 0.14, 0.14, 0, 4.2); bx(W, 0.14, 0.14, 0, 4.86);
    for (let i = -6; i <= 6; i++) { bx(0.08, 0.6, 0.08, i * (W / 12.4), 4.53); if (i < 6) bx(0.07, 1.28, 0.07, (i + 0.5) * (W / 12.4), 4.53, (i % 2 ? 1 : -1) * 1.03); }
    add(mergeGeometries(parts), mat.beam, 0, 0, z);
  }
  for (const x of [-5.2, -2.6, 0, 2.6, 5.2]) add(boxGeo(0.1, 0.12, D, 1), mat.steel, x, 4.94, 0, { cast: false });

  // roller door, side door, services
  add(boxGeo(3.6, 3.5, 0.08, 0.6), mat.door, 0, 1.75, hd - 0.05, { cast: false });
  for (const sx of [-1, 1]) add(boxGeo(0.16, 3.6, 0.2, 1), mat.trim, sx * 1.88, 1.8, hd - 0.1);
  add(boxGeo(3.92, 0.4, 0.3, 1), mat.trim, 0, 3.7, hd - 0.15);
  const hz = hazardTex(); hz.wrapS = THREE.RepeatWrapping; hz.repeat.set(4, 1);
  add(new THREE.PlaneGeometry(3.6, 0.3), new THREE.MeshStandardMaterial({ map: hz, roughness: 0.7 }), 0, 0.17, hd - 0.1, { ry: Math.PI, cast: false });
  add(boxGeo(0.06, 2.1, 1.0, 1), S(T.metal, { color: 0x3b4a4f }), hw - 0.04, 1.05, 3.9, { cast: false }); add(boxGeo(0.04, 0.04, 0.14), mat.steel, hw - 0.09, 1.05, 3.52, { cast: false });
  const cyl = (r, len, m, x, y, z, axis) => { const g = new THREE.CylinderGeometry(r, r, len, 14); if (axis === 'x') g.rotateZ(H); if (axis === 'z') g.rotateX(H); return add(g, m, x, y, z); };
  cyl(0.07, W, mat.pipe, 0, 4.0, -hd + 0.14, 'x'); cyl(0.045, W, mat.pipe2, 0, 3.78, -hd + 0.1, 'x'); cyl(0.045, 3.78, mat.pipe2, 6.1, 1.89, -hd + 0.1, 'y');
  for (let x = -6; x <= 6; x += 2) add(boxGeo(0.06, 0.4, 0.16), mat.trim, x, 3.9, -hd + 0.08, { cast: false });
  { const g = new THREE.TorusGeometry(0.11, 0.016, 8, 20); add(g, S(T.metal, { color: 0xb3261c }), 6.1, 1.5, -hd + 0.2); }
  solid(0.7, 0.55, D - 0.4, mat.duct, 4.6, 4.45, 0, { k: 0.8 }); for (let z = -4.5; z <= 4.5; z += 1.5) add(boxGeo(0.76, 0.61, 0.04), mat.duct, 4.6, 4.45, z, { cast: false });
  add(boxGeo(0.12, 0.7, 0.5, 1), S(T.metal, { color: 0x6d7073 }), hw - 0.07, 1.7, -1.2, { cast: false }); cyl(0.02, 3.0, mat.steel, hw - 0.04, 3.55, -1.2, 'y');
  const led = (c, y) => add(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c) }), hw - 0.14, y, -1.05, { cast: false, recv: false });
  led([0.2, 3, 0.5], 1.9); led([3, 0.3, 0.2], 1.84);

  // paint: bay number, floor line, hazard border by the door
  const sign = (tex, w, h, x, y, z, rot, opacity = 1) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); m.position.set(x, y, z); m.rotation.set(...rot); m.receiveShadow = true; m.renderOrder = 1; statics.add(m); return m; };
  sign(stencil('BAY 03', { color: '#e8e1cc', font: 104 }), 3.2, 0.8, 1.2, 2.5, -hd + 0.03, [0, 0, 0], 0.85);
  sign(stencil('KEEP CLEAR', { color: '#d6a416', font: 78 }), 2.6, 0.65, 0, 0.003, 4.2, [-H, 0, Math.PI], 0.8);
  sign(stencil('TEST FLOOR · NO HELMET NO ENTRY', { w: 1024, color: '#d9d2bd', font: 54 }), 4.2, 0.52, hw - 0.03, 2.45, 0.8, [0, -H, 0], 0.7);
  const hz2 = hazardTex(); hz2.wrapS = THREE.RepeatWrapping; hz2.repeat.set(9, 1);
  sign(hz2, 9, 0.16, 0, 0.003, 2.9, [-H, 0, 0], 0.75);

  // light: hazy sun through the windows, cool sky fill, warm practicals
  scene.add(new THREE.HemisphereLight(0x9db4cf, 0x3a2f26, 0.85));
  const sunDir = new THREE.Vector3(Math.cos(0.62), -Math.sin(0.62), 0.12).normalize();
  const sun = new THREE.DirectionalLight(0xfff0d6, 5.2); sun.position.copy(sunDir).multiplyScalar(-22).add(new THREE.Vector3(-1.5, 0, 0)); sun.target.position.set(-1.5, 0, 0);
  sun.castShadow = true; const sm = quality === 'low' ? 1024 : 2048; sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 8, bottom: -8, near: 2, far: 42 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  for (const [x, y, z, c, i] of [[hw - 0.25, 2.9, 2.2, 0xffb070, 9], [0, 3.95, hd - 0.4, 0xffc890, 10], [-2.5, 2.9, -hd + 0.25, 0xffb070, 8], [4.2, 2.9, -hd + 0.25, 0xffb070, 8]]) {
    const l = new THREE.PointLight(c, i, 9, 1.7); l.position.set(x, y, z); scene.add(l);
    const g = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.1, 1.1) })); g.position.set(x + (x > 6 ? 0.12 : 0), y, z + (z < -5 ? -0.12 : z > 5 ? 0.12 : 0)); g.scale.set(1, 1.5, 1); statics.add(g);
    add(boxGeo(0.2, 0.36, 0.2), mat.trim, g.position.x + (x > 6 ? 0.1 : 0), y, g.position.z + (z < -5 ? -0.1 : z > 5 ? 0.1 : 0), { cast: false });
  }
  // sun shafts and drifting dust
  const shaftMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: 'attribute float aT; varying float vT; varying vec3 vW; void main(){ vT=aT; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: 'varying float vT; varying vec3 vW; void main(){ float a=(1.0-vT*0.8)*0.013; gl_FragColor=vec4(vec3(1.0,0.93,0.78)*a,1.0); }' });
  for (const z of win.zs) {
    const t = win.y1 / -sunDir.y, pos = [], aT = [], idx = [];
    const c = [[win.y0, z - win.w / 2], [win.y0, z + win.w / 2], [win.y1, z + win.w / 2], [win.y1, z - win.w / 2]];
    for (const [y, zz] of c) { pos.push(-hw, y, zz); aT.push(0); const k = y / -sunDir.y; pos.push(-hw + sunDir.x * k, 0.02, zz + sunDir.z * k); aT.push(k / t); }
    for (let i = 0; i < 4; i++) { const a = i * 2, b = ((i + 1) % 4) * 2; idx.push(a, a + 1, b + 1, a, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1)); g.setIndex(idx);
    const m = new THREE.Mesh(g, shaftMat); m.renderOrder = 9; m.frustumCulled = false; scene.add(m);
  }
  const motes = (() => {
    const n = quality === 'low' ? 150 : 420, pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) { const z = win.zs[i % 3] + (Math.random() - 0.5) * win.w, k = Math.random() * 5.8, y0 = win.y0 + Math.random() * (win.y1 - win.y0); pos[i * 3] = -hw + sunDir.x * k; pos[i * 3 + 1] = Math.max(0.1, y0 + sunDir.y * k); pos[i * 3 + 2] = z + sunDir.z * k; seed[i] = Math.random() * 100; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
      vertexShader: 'attribute float aSeed; uniform float uT; varying float vA; void main(){ vec3 p=position+vec3(sin(uT*0.21+aSeed),sin(uT*0.17+aSeed*1.7)*0.6,cos(uT*0.19+aSeed*2.3))*0.22; vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=(1.5+fract(aSeed)*2.5)*5.0/max(0.4,-mv.z); vA=0.5+0.5*sin(uT*0.8+aSeed*3.0); }',
      fragmentShader: 'varying float vA; void main(){ float d=length(gl_PointCoord-0.5)*2.0; gl_FragColor=vec4(vec3(1.0,0.92,0.75)*max(0.0,1.0-d)*vA*0.55,1.0); }' });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 9; scene.add(p); return m;
  })();

  // pendant lamps hang from ball joints, so a knock sets the light (and every shadow) swinging
  M.lamp.three.side = THREE.DoubleSide; M.lamp.density = 320;
  const lampDefs = [{ x: -1.2, z: 0.4, shadow: true }, { x: 3.6, z: -1.8, shadow: false }], lamps = [];
  for (const d of lampDefs) {
    const spot = new THREE.SpotLight(0xffd7a0, 95, 11, 1.02, 0.55, 1.5); spot.castShadow = d.shadow && quality !== 'low'; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0006; spot.shadow.camera.near = 0.25; spot.shadow.camera.far = 9; spot.shadow.radius = 4;
    scene.add(spot, spot.target);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 6), mat.trim); cord.castShadow = false; scene.add(cord);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.1, 1.9) })); scene.add(bulb);
    lamps.push({ ...d, spot, cord, bulb, e: null, flicker: 0 });
  }
  const LAMP_Y = 2.72, tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);

  const R = world.R;
  function populate() {
    const put = (rec, x, z, y = 0, ry = 0, o = {}) => world.spawn(rec.parts, { pos: new THREE.Vector3(x, y + rec.half + 0.002, z), quat: new THREE.Quaternion().setFromAxisAngle(UPV, ry), collider: rec.collider, counted: o.counted ?? true, keep: true, kind: o.kind, explosive: o.explosive });
    const r = (a) => (Math.random() * 2 - 1) * a;
    // racks on the back wall, loaded
    for (const rx of [-4.4, -2.25]) {
      put(P.rack(), rx, -hd + 0.42, 0, 0, { kind: 'rack' });
      const L = [0.12, 0.78, 1.44, 2.06].map((y) => y + 0.026), z = -hd + 0.42;
      put(P.carton(0.5, 0.34, 0.36), rx - 0.6, z, L[0], r(0.1)); put(P.paintCan(M), rx + 0.05, z + 0.05, L[0]); put(P.paintCan(M), rx + 0.28, z - 0.04, L[0]); put(P.crate(0.42, 0.42), rx + 0.68, z, L[0], r(0.1));
      for (let i = 0; i < 5; i++) put(P.bottle(M, i % 2 ? 'amber' : 'bottle'), rx - 0.8 + i * 0.17, z + r(0.08), L[1]);
      put(P.jug(M), rx + 0.3, z, L[1]); put(P.jug(M), rx + 0.66, z + 0.05, L[1]);
      put(P.crate(0.42, 0.42), rx - 0.6, z, L[2], r(0.1)); for (let i = 0; i < 4; i++) put(P.bottle(M, i % 2 ? 'bottle' : 'amber'), rx - 0.05 + i * 0.16, z + r(0.1), L[2]); put(P.paintCan(M), rx + 0.75, z, L[2]);
      put(P.carton(0.42, 0.3, 0.34), rx - 0.5, z, L[3], r(0.15)); put(P.jug(M), rx + 0.2, z, L[3]); put(P.carton(0.36, 0.26, 0.3), rx + 0.65, z, L[3], r(0.2));
    }
    // crate stacks on the left
    for (const [x, z, y, s, ry] of [[-5.9, -1.9, 0, 0.8, 0.02], [-5.05, -1.95, 0, 0.8, -0.04], [-5.95, -1.05, 0, 0.8, 0.03], [-5.5, -1.92, 0.804, 0.8, 0.12], [-5.92, -1.08, 0.804, 0.6, 0.3], [-5.5, -1.9, 1.608, 0.55, 0.5], [-4.3, -0.6, 0, 0.8, 0.5], [-5.0, 0.4, 0, 0.6, 0.2]]) put(P.crate(s), x, z, y, ry, { kind: 'crate' });
    // a tower to knock over, right in front of the spawn
    for (let i = 0; i < 4; i++) put(P.crate(0.5), -1.3 + r(0.015), 1.0 + r(0.015), i * 0.503, i * 0.35, { kind: 'crate' });
    put(P.crate(0.55), 1.3, 2.3, 0, 0.4, { kind: 'crate' }); put(P.crate(0.5), -2.1, 1.6, 0, 0.9, { kind: 'crate' });
    // work table with clutter and two chairs
    const tb = { x: 2.3, z: 0.3 };
    put(P.table(), tb.x, tb.z, 0, 0.25, { kind: 'table' });
    for (const [dx, dz, rec] of [[-0.5, 0.1, P.bottle(M)], [-0.3, -0.12, P.bottle(M, 'amber')], [0.0, 0.1, P.jug(M)], [0.35, -0.05, P.paintCan(M)], [0.6, 0.15, P.bottle(M, 'amber')], [-0.65, -0.15, P.bottle(M)]]) put(rec, tb.x + dx * Math.cos(0.25) + dz * Math.sin(0.25), tb.z - dx * Math.sin(0.25) + dz * Math.cos(0.25), 0.784);
    put(P.chair(), 1.9, 1.15, 0, Math.PI + 0.3, { kind: 'chair' }); put(P.chair(), 3.3, -0.5, 0, -1.2, { kind: 'chair' });
    // barrels and drums on the right
    for (const [x, z] of [[6.2, -2.3], [5.5, -1.75], [6.25, -1.45]]) put(P.barrel(), x, z, 0, r(3), { kind: 'barrel' });
    put(P.pallet(), 5.9, 1.3, 0, H + 0.05, { kind: 'pallet' }); put(P.barrel(), 5.95, 0.95, 0.142, r(3), { kind: 'barrel' }); put(P.barrel(), 5.9, 1.68, 0.142, r(3), { kind: 'barrel' });
    const boom = () => ({ hp: 55, radius: 4.2, J: 430 });
    put(P.drum(M), 4.7, -2.6, 0, r(3), { kind: 'drum', explosive: boom() }); put(P.drum(M), 6.2, 0.1, 0, r(3), { kind: 'drum', explosive: boom() }); put(P.drum(M), -3.3, -2.9, 0, r(3), { kind: 'drum', explosive: boom() });
    put(P.drum(M, 'blueDrum'), 6.2, 3.1, 0, r(3), { counted: false }); put(P.drum(M, 'blueDrum'), 5.45, 3.5, 0, r(3), { counted: false });
    // masonry and glass at the back right; planks bridged over block piers
    for (let l = 0; l < 4; l++) for (let i = 0; i < 3; i++) put(P.cinder(), l % 2 ? 6.3 : 5.9 + i * 0.4 - 0.2, l % 2 ? -4.9 + i * 0.4 : -4.5, l * 0.192, l % 2 ? H : 0, { kind: 'block' });
    for (const sx of [-0.8, 0.8]) for (let l = 0; l < 2; l++) put(P.cinder(), 0.4 + sx, -2.4, l * 0.192, H, { kind: 'block' });
    for (let i = 0; i < 3; i++) put(P.plank(2.2), 0.4, -2.4 + r(0.02), 0.386 + i * 0.032, r(0.03), { kind: 'plank' });
    put(P.glassStand(), 2.6, -3.6, 0, 0.2, { kind: 'glass' }); put(P.glassStand(), 3.9, -4.3, 0, -0.35, { kind: 'glass' });
    // pallets and cartons by the door
    for (let i = 0; i < 5; i++) put(P.pallet(), -5.6 + r(0.03), 3.8 + r(0.03), i * 0.142, r(0.06), { kind: 'pallet' });
    for (const [x, z, y, s] of [[-4.2, 4.6, 0, 0.5], [-3.6, 4.7, 0, 0.42], [-4.1, 4.62, 0.36, 0.4], [-2.9, 4.5, 0, 0.36]]) put(P.carton(s, s * 0.72, s * 0.8), x, z, y, r(0.4));
    // lamps
    for (const l of lamps) {
      const rec = P.lampShade(M); l.e = world.spawn(rec.parts, { pos: new THREE.Vector3(l.x, LAMP_Y, l.z), keep: true, kind: 'lamp' });
      l.e.body.setLinearDamping(0.12); l.e.body.setAngularDamping(0.6);
      world.world.createImpulseJoint(R.JointData.spherical({ x: l.x, y: ROOM.h - 0.02, z: l.z }, { x: 0, y: ROOM.h - 0.02 - LAMP_Y, z: 0 }), world.fixed, l.e.body, true);
    }
  }

  function update(dt, time) {
    motes.uniforms.uT.value = time;
    for (const l of lamps) {
      if (!l.e || l.e.dead) continue;
      const o = l.e.obj; tmp.set(0, -0.02, 0).applyQuaternion(o.quaternion).add(o.position);
      l.bulb.position.copy(tmp); l.spot.position.copy(tmp);
      tmp2.set(0, -1, 0).applyQuaternion(o.quaternion); l.spot.target.position.copy(tmp).add(tmp2);
      tmp2.set(l.x, ROOM.h, l.z); const top = tmp.set(0, 0.16, 0).applyQuaternion(o.quaternion).add(o.position), len = top.distanceTo(tmp2);
      l.cord.position.copy(top).add(tmp2).multiplyScalar(0.5); l.cord.scale.set(1, len, 1); l.cord.quaternion.setFromUnitVectors(UPV, tmp2.sub(top).normalize());
      const v = l.e.body.linvel(), sp = Math.hypot(v.x, v.y, v.z);
      if (sp > 1.2) l.flicker = 0.5; l.flicker = Math.max(0, l.flicker - dt);
      l.spot.intensity = 95 * (l.flicker > 0 && Math.sin(time * 70) > 0.2 ? 0.35 : 1);
    }
  }
  return { populate, update, sun, lamps, spawn: new THREE.Vector3(0.2, 0, 2.3) };
}
