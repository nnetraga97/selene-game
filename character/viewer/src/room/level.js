// The room: baked architecture (room-assets/room.py), lights, fixtures, atmosphere, and the layout of everything breakable.
import * as THREE from 'three';
import { stencil, hazardTex } from './decals.js';

const H = Math.PI / 2, UPV = new THREE.Vector3(0, 1, 0);

export function buildLevel(scene, world, assets, fx, quality) {
  const room = assets.room, [W, HT, D] = room.size, X0 = -W / 2, X1 = W / 2, Z0 = -D / 2, Z1 = D / 2, L = room.lights;
  const statics = new THREE.Group(); scene.add(statics);

  // ---- baked shell ------------------------------------------------------------------------------------
  const lightmap = assets.tex(room.lightmap.file, { srgb: true, repeat: false });
  lightmap.channel = 1; lightmap.anisotropy = 1; lightmap.generateMipmaps = false; lightmap.minFilter = THREE.LinearFilter;
  const roomMats = {};
  for (const [name, m] of Object.entries(room.meshes)) {
    const s = m.streams, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(s.uv2, 2)); g.setIndex(new THREE.BufferAttribute(s.idx, 1));
    const mat = roomMats[name] = assets.pbr({ d: `${m.tex}_d.webp`, n: `${m.tex}_n.webp`, a: `${m.tex}_a.webp` }, { env: 0.22 });
    mat.lightMap = lightmap; mat.lightMapIntensity = room.lightmap.range; mat.aoMapIntensity = 0.5;
    mat.userData.band = ['plaster', 'roof', 'planks'].includes(name) ? 0.2 : 0.45;       // baked light is grainy: step it gently on the shell, least on plain surfaces
    if (name === 'floor') { mat.envMapIntensity = 0.3; mat.color.setRGB(0.6, 0.66, 0.74); }
    if (name === 'brick') mat.color.setRGB(0.86, 0.8, 0.84);
    if (name === 'concrete') mat.color.setRGB(0.8, 0.82, 0.86);
    if (name === 'roof') mat.side = THREE.DoubleSide;
    if (name === 'woodfloor') { mat.envMapIntensity = 0.45; mat.color.setRGB(0.82, 0.74, 0.66); }
    if (name === 'planks') mat.color.setRGB(0.62, 0.5, 0.42);
    if (name === 'plaster') mat.color.setRGB(0.93, 0.88, 0.8);
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.castShadow = !['floor', 'roof', 'paint', 'shutter', 'plate'].includes(name);
    mesh.matrixAutoUpdate = false; statics.add(mesh);
  }
  for (const [cx, cy0, cz, hx, hy0, hz, , rot] of room.colliders) { let cy = cy0, hy = hy0; if (!rot && Math.abs(cy0 + hy0) < 0.01 && hy0 < 0.5) { hy = 1.5; cy = -1.5; }   // ground slabs are thick so nothing is ever pushed through them
    world.addStatic(hx, hy, hz, cx, cy, cz, rot ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rot) : undefined); }

  // ---- daylight: glazing, skylights -------------------------------------------------------------------
  const paneTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.7, '#e9eef2'); gr.addColorStop(1, '#b9c0c4'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${90 + Math.random() * 60},${85 + Math.random() * 50},${70 + Math.random() * 40},${Math.random() * 0.05})`; const s = 4 + Math.random() * 30; g.fillRect(Math.random() * 256, Math.random() * 256, s, s * (0.4 + Math.random() * 2)); }
    g.strokeStyle = 'rgba(40,45,50,0.16)'; g.lineWidth = 1; for (let i = 0; i <= 16; i++) { g.beginPath(); g.moveTo(i * 16, 0); g.lineTo(i * 16, 256); g.moveTo(0, i * 16); g.lineTo(256, i * 16); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 3); return t;
  })();
  const sky = new THREE.MeshBasicMaterial({ map: paneTex, color: new THREE.Color(2.6, 2.9, 3.3), fog: false });
  const addS = (geo, m, x, y, z, rot) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); if (rot) o.rotation.set(...rot); o.matrixAutoUpdate = false; o.updateMatrix(); statics.add(o); return o; };
  const SNOW = `float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float flakes(vec2 uv,float t,float sc,float sp){ uv=uv*sc; uv.y+=t*sp; uv.x+=sin(uv.y*0.7+t*0.4)*0.35; vec2 i=floor(uv),f=fract(uv)-0.5; float h=hash(i); vec2 o=(vec2(h,fract(h*17.3))-0.5)*0.6; float d=length(f-o); return smoothstep(0.07+0.06*fract(h*7.1),0.0,d)*step(0.35,h); }`;
  const paneMat = new THREE.ShaderMaterial({ fog: false, uniforms: { uT: { value: 0 }, uMap: { value: paneTex }, uSize: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform float uT; uniform sampler2D uMap; uniform vec2 uSize; varying vec2 vUv; ${SNOW}
      void main(){ vec2 m=vUv*uSize; vec3 skyc=mix(vec3(1.0,0.8,0.62),vec3(0.42,0.6,0.95),smoothstep(0.0,0.8,vUv.y))*1.9;
        float hills=smoothstep(0.02,0.0,vUv.y-0.16-0.05*sin(m.x*1.3)-0.03*sin(m.x*3.1+1.0)); skyc=mix(skyc,vec3(1.5,1.7,2.1),hills);
        float tr=smoothstep(0.03,0.0,abs(fract(m.x*0.45+0.2)-0.5)-0.02-0.16*max(0.0,0.42-vUv.y))*step(vUv.y,0.42)*step(0.14,vUv.y); skyc=mix(skyc,vec3(0.5,0.62,0.7),tr*0.55);
        float s=flakes(m,uT,5.0,0.55)+flakes(m+3.7,uT,9.0,0.36)*0.7+flakes(m+9.1,uT,15.0,0.24)*0.5; skyc+=vec3(1.6)*s;
        vec2 c=fract(m/vec2(0.725,0.767))-0.5; float frost=smoothstep(0.22,0.5,max(abs(c.x),abs(c.y)))*0.55+smoothstep(0.3,0.0,vUv.y)*0.35;
        vec3 grime=texture2D(uMap,vUv*vec2(3.0,2.0)).rgb; vec3 col=mix(skyc,vec3(2.0,2.2,2.5),frost*0.7)*mix(vec3(1.0),grime,0.45);
        gl_FragColor=vec4(col,1.0); }` });
  const panes = [];
  for (const [x, w, y0, y1] of room.windows) { const m = paneMat.clone(); m.uniforms.uMap.value = paneTex; m.uniforms.uSize.value = new THREE.Vector2(w, y1 - y0); panes.push(m); addS(new THREE.PlaneGeometry(w, y1 - y0), m, x, (y0 + y1) / 2, Z0 - 0.17); }
  for (const [x, y, z, w, l] of L.skylights) {
    addS(new THREE.PlaneGeometry(w, l), sky, x, y - 0.01, z, [H, 0, 0]);
    const fm = roomMats.steel; for (const dx of [-w / 2, w / 2]) addS(new THREE.BoxGeometry(0.06, 0.1, l + 0.1), fm, x + dx, y - 0.04, z); for (const dz of [-l / 2, 0, l / 2]) addS(new THREE.BoxGeometry(w + 0.1, 0.1, 0.06), fm, x, y - 0.04, z + dz);
  }

  // ---- real-time lights (their bounce is in the lightmap) ---------------------------------------------
  const toSun = new THREE.Vector3(...L.sun.dir).normalize(), sunDir = toSun.clone().negate();
  const sun = new THREE.DirectionalLight(new THREE.Color(...L.sun.color), L.sun.strength);
  sun.position.copy(toSun).multiplyScalar(24).add(new THREE.Vector3(0, 0, -1)); sun.target.position.set(0, 0, -1);
  sun.castShadow = true; const sm = quality === 'low' ? 2048 : 4096; sun.shadow.mapSize.set(sm, sm);
  { const P = room.plan, xs = [P.lounge[0] - 0.4, P.secret[1] + 0.4], zs = [Z0 - 0.4, Z1 + 0.4], ys = [0, HT + 1]; sun.position.copy(toSun).multiplyScalar(40).add(new THREE.Vector3(2, 0, 0)); sun.target.position.set(2, 0, 0); sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    const inv = new THREE.Matrix4().lookAt(sun.position, sun.target.position, UPV).invert().multiply(new THREE.Matrix4().makeTranslation(-sun.position.x, -sun.position.y, -sun.position.z)); const b = new THREE.Box3(), v = new THREE.Vector3();
    for (const x of xs) for (const y of ys) for (const z of zs) b.expandByPoint(v.set(x, y, z).applyMatrix4(inv));
    Object.assign(sun.shadow.camera, { left: b.min.x, right: b.max.x, bottom: b.min.y, top: b.max.y, near: Math.max(1, -b.max.z - 1), far: -b.min.z + 1 }); } sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2.5;
  scene.add(sun, sun.target);
  const cd = (w) => w / (4 * Math.PI);
  for (const p of L.tubes) { const l = new THREE.PointLight(new THREE.Color(...L.tube_color), cd(L.tube_power), 9, 2); l.position.set(p[0], p[1] - 0.12, p[2]); scene.add(l); }
  for (const p of L.wall) { const l = new THREE.PointLight(new THREE.Color(...L.wall_color), cd(L.wall_power), 7, 2); l.position.set(p[0] + 0.21 * p[3], p[1], p[2]); scene.add(l); }

  // ---- scanned fixtures -------------------------------------------------------------------------------
  const fixture = (key, x, y, z, ry = 0, o = {}) => {
    const def = assets.props[key]; if (!def) { console.warn('no fixture', key); return null; }
    const m = new THREE.Mesh(world.geometry(def, def.pieces.map((_, i) => i), { caps: false }), assets.materials(def));
    m.position.set(x, y, z); m.rotation.set(o.rx || 0, ry, o.rz || 0); m.castShadow = o.cast ?? true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); statics.add(m);
    if (o.solid) { const b = new THREE.Box3().setFromObject(m), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()); world.addStatic(s.x / 2, s.y / 2, s.z / 2, c.x, c.y, c.z); }
    return m;
  };
  fixture('utilbox_a', X0 + 0.06, 0.0, 1.2, H, { solid: true }); fixture('utilbox_b', 3.55, 0.0, Z0 + 0.06, 0, { solid: true });
  fixture('powerbox', X0 + 0.06, 1.75, -0.3, H); fixture('firealarm', X1 - 0.06, 1.45, 1.05, -H); fixture('firealarm', -2.2, 1.45, Z0 + 0.29, 0);
  fixture('shutter', X0 + 0.02, 0, -4.6, H, { cast: false }); fixture('shutter', -1.6, 0, Z1 - 0.02, Math.PI, { cast: false });
  for (const p of L.wall) fixture('walllamp', p[0] + 0.06 * p[3], p[1], p[2], p[3] * H);
  const tubeGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(...L.tube_color).multiplyScalar(5) });
  for (const p of L.tubes) { fixture('tube', p[0], p[1] + 0.07, p[2], 0, { cast: false }); addS(new THREE.CylinderGeometry(0.014, 0.014, 0.86, 8), tubeGlow, p[0], p[1] + 0.02, p[2], [0, 0, H]); }
  { // duct run above the east side, with vents
    const d = assets.props.duct, long = d.size.z > d.size.x ? 'z' : 'x', len = Math.max(d.size.x, d.size.z), x = X1 - 1.15, y = 3.93;
    for (let i = 0; i < 5; i++) fixture('duct', x, y, -3.6 + i * len, long === 'z' ? 0 : H, { cast: false });
    world.addStatic(0.32, 0.25, 2.5 * len, x, y, -3.6 + 2 * len);
  }
  { const p = assets.props.pipe, vertical = p.size.y > p.size.x && p.size.y > p.size.z; for (const x of [X0 + 0.22, X0 + 0.5]) fixture('pipe', x, vertical ? 1.0 : 1.0, Z0 + 0.2, 0, vertical ? {} : { rz: H }); }
  const fan = fixture('fan', 0, 4.27, 0, 0, { cast: false }), blades = fixture('fan_blades', 0, 4.27, 0, 0, { cast: false });
  if (blades) { blades.matrixAutoUpdate = true; }

  // ---- paint: stencils, lines, hazard stripes -----------------------------------------------------------
  const sign = (tex, w, h, x, y, z, rot, opacity = 1) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity, roughness: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); m.position.set(x, y, z); m.rotation.set(...rot); m.receiveShadow = true; m.renderOrder = 1; statics.add(m); return m; };
  sign(stencil('BAY 03', { color: '#e8e1cc', font: 104 }), 3.0, 0.75, X0 + 0.005, 3.2, 2.0, [0, H, 0], 0.8);
  sign(stencil('KEEP CLEAR', { color: '#d6a416', font: 78 }), 2.6, 0.65, X1 - 2.0, 0.004, room.door[0], [-H, 0, H], 0.75);
  sign(stencil('TEST FLOOR · NO HELMET NO ENTRY', { w: 1024, color: '#d9d2bd', font: 54 }), 4.2, 0.52, 1.4, 1.62, Z1 - 0.005, [0, Math.PI, 0], 0.7);
  const hz = hazardTex(); hz.wrapS = THREE.RepeatWrapping; hz.repeat.set(9, 1);
  sign(hz, room.door[1] + 0.6, 0.16, X1 - 1.1, 0.004, room.door[0], [-H, 0, H], 0.8);
  const hz2 = hazardTex(); hz2.wrapS = THREE.RepeatWrapping; hz2.repeat.set(7, 1);
  sign(hz2, room.dock[1] - room.dock[0], 0.14, (room.dock[0] + room.dock[1]) / 2, room.dock[3] - 0.09, room.dock[2] - 0.004, [0, Math.PI, 0], 0.85);
  { const line = new THREE.MeshStandardMaterial({ color: 0xc9a21a, roughness: 0.8, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    for (const [x, z, w, d] of [[0, -2.9, 9.2, 0.09], [0, 2.4, 9.2, 0.09], [-4.6, -0.25, 0.09, 5.3], [4.6, -0.25, 0.09, 5.3]]) { const m = addS(new THREE.PlaneGeometry(w, d), line, x, 0.003, z, [-H, 0, 0]); m.receiveShadow = true; m.renderOrder = 1; } }

  // ---- atmosphere: sun shafts through the glazing, drifting dust -----------------------------------------
  const shafts = [];
  // each shaft is the window swept along the sun: the shader integrates how much lit air the view ray crosses
  const shaftGeo = new THREE.BoxGeometry(1, 1, 1);
  for (const [x, ww, wy0, wy1] of room.windows) {
    const win = { w: ww, y0: wy0, y1: wy1 }, tMax = win.y1 / -sunDir.y;
    const m = new THREE.Mesh(shaftGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false,
      uniforms: { uLo: { value: new THREE.Vector3(x - win.w / 2, win.y0, 0) }, uHi: { value: new THREE.Vector3(x + win.w / 2, win.y1, tMax) }, uDir: { value: sunDir }, uZ0: { value: Z0 }, uCol: { value: new THREE.Color(1.0, 0.86, 0.66) }, uT: { value: 0 } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform vec3 uLo,uHi,uDir,uCol; uniform float uZ0,uT; varying vec3 vW;
        vec3 shear(vec3 p,float z0){ float t=(p.z-z0)/uDir.z; return vec3(p.x-t*uDir.x,p.y-t*uDir.y,t); }
        float hash(vec3 p){ return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453); }
        float noise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
        void main(){ vec3 ro=cameraPosition, rd=vW-ro; float L=length(rd); rd/=L;
          vec3 o=shear(ro,uZ0), d=shear(rd,0.0);
          vec3 a=(uLo-o)/d, b=(uHi-o)/d; vec3 mn=min(a,b), mx=max(a,b);
          float s0=max(max(mn.x,mn.y),max(mn.z,0.0)), s1=min(min(mx.x,mx.y),min(mx.z,L));
          float th=max(0.0,s1-s0); if(th<=0.0) discard;
          vec3 mid=ro+rd*(s0+s1)*0.5; float t=shear(mid,uZ0).z/uHi.z;
          float n=0.75+0.5*noise(mid*1.7+vec3(uT*0.05,-uT*0.03,uT*0.04));
          float glow=th*0.085*n*(1.0-0.55*t)*smoothstep(0.0,0.25,mid.y+0.05);
          gl_FragColor=vec4(uCol*glow,1.0); }` }));
    // a box around the swept volume, down to the floor
    const far = x + sunDir.x * tMax;
    m.scale.set(Math.abs(far - x) + win.w + 0.2, win.y1 + 0.1, sunDir.z * tMax + 0.1);
    m.position.set((x + far) / 2, win.y1 / 2, Z0 + (sunDir.z * tMax) / 2);
    m.renderOrder = 9; m.frustumCulled = false; scene.add(m); shafts.push(m);
  }
  const motes = (() => {
    const n = quality === 'low' ? 220 : 700, pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) { const [wx, ww, wy0, wy1] = room.windows[i % room.windows.length], x = wx + (Math.random() - 0.5) * ww, y0 = wy0 + Math.random() * (wy1 - wy0), k = Math.random() * (y0 / -sunDir.y); pos[i * 3] = x + sunDir.x * k; pos[i * 3 + 1] = Math.max(0.1, y0 + sunDir.y * k); pos[i * 3 + 2] = Z0 + sunDir.z * k; seed[i] = Math.random() * 100; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
      vertexShader: 'attribute float aSeed; uniform float uT; varying float vA; void main(){ vec3 p=position+vec3(sin(uT*0.21+aSeed),sin(uT*0.17+aSeed*1.7)*0.6,cos(uT*0.19+aSeed*2.3))*0.22; vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=(1.5+fract(aSeed)*2.5)*5.0/max(0.4,-mv.z); vA=0.5+0.5*sin(uT*0.8+aSeed*3.0); }',
      fragmentShader: 'varying float vA; void main(){ float d=length(gl_PointCoord-0.5)*2.0; gl_FragColor=vec4(vec3(1.0,0.92,0.75)*max(0.0,1.0-d)*vA*0.5,1.0); }' });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 9; scene.add(p); return m;
  })();

  // ---- pendant lamps on ball joints: a knock sets the light (and its shadows) swinging -------------------
  const ANCHOR_Y = 4.27, lamps = L.pendants.map((p, i) => {
    const spot = new THREE.SpotLight(new THREE.Color(...L.pendant_color), cd(L.pendant_power), 12, 1.15, 0.6, 2);
    spot.castShadow = i === 0 && quality !== 'low'; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0006; spot.shadow.camera.near = 0.3; spot.shadow.camera.far = 9; spot.shadow.radius = 4;
    scene.add(spot, spot.target);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(...L.pendant_color).multiplyScalar(6) })); scene.add(bulb);
    return { x: p[0], z: p[2], spot, bulb, e: null, flicker: 0 };
  });
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

  // ---- layout -----------------------------------------------------------------------------------------
  const R = world.R, P = assets.props;
  const COUNT = new Set(['wood', 'ceramic', 'glass', 'solid', 'card', 'frame']);
  const rr = (a) => (Math.random() * 2 - 1) * a;
  const put = (key, x, z, y = 0, ry = 0, o = {}) => {
    const def = P[key]; if (!def) { console.warn('no prop', key); return null; }
    const q = new THREE.Quaternion().setFromAxisAngle(UPV, ry); if (o.tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...(o.axis || [1, 0, 0])), o.tilt));
    return world.spawn(def, { pos: new THREE.Vector3(x, y + 0.003, z), quat: q, counted: o.counted ?? (COUNT.has(def.cls) || !!def.tune.explosive || isFinite(def.tune.tough)), keep: true, immune: 0.8 });
  };
  const top = (key) => P[key].size.y + P[key].min.y;
  // Free resting places inside a shelving unit, found from its real triangles: at a footprint, every vertical
  // gap tall enough for the item, resting on whatever surface is below it.
  function gaps(def, lx, lz, r) {
    const pos = def.attr.pos.array, idx = def.idx, ys = [];
    const pts = [[lx, lz], [lx - r, lz - r], [lx + r, lz - r], [lx - r, lz + r], [lx + r, lz + r]];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ax = pos[a], az = pos[a + 2], bx = pos[b], bz = pos[b + 2], cx = pos[c], cz = pos[c + 2];
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(den) < 1e-10) continue;
      for (const [x, z] of pts) {
        if (x < Math.min(ax, bx, cx) || x > Math.max(ax, bx, cx) || z < Math.min(az, bz, cz) || z > Math.max(az, bz, cz)) continue;
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
        if (u >= 0 && v >= 0 && u + v <= 1) ys.push(u * pos[a + 1] + v * pos[b + 1] + (1 - u - v) * pos[c + 1]);
      }
    }
    ys.sort((p, q) => p - q); ys.push(def.box.max.y + 0.6);
    const out = [];
    for (let i = 0; i + 1 < ys.length; i++) if (ys[i + 1] - ys[i] > 0.14) {
      let y = ys[i];          // colliders are convex hulls of the parts: rest on top of any part that covers this spot
      for (let again = true; again;) { again = false; for (const p of def.parts) if (lx + r > p.box.min.x && lx - r < p.box.max.x && lz + r > p.box.min.z && lz - r < p.box.max.z && p.box.min.y < y + 0.02 && p.box.max.y > y + 0.001) { y = p.box.max.y; again = true; } }
      if (ys[i + 1] - y < 0.14) continue;
      out.push([y, ys[i + 1] - y]);
    }
    return out;
  }
  const small = ['vase_a', 'bottle_a', 'jug', 'vase_b', 'can', 'bottle_b', 'pot', 'oiltin', 'bottle_c', 'ammo'];
  function stock(key, x, z, ry, items) {
    put(key, x, z, 0, ry);
    const def = P[key], c = Math.cos(ry), s = Math.sin(ry), w = def.size.x, n = Math.max(2, Math.floor((w - 0.16) / 0.25)), lz = def.box.getCenter(tmp).z; let k = 0;
    for (let i = 0; i < n; i++) {
      const lx = def.box.min.x + 0.08 + (i + 0.5) * (w - 0.16) / n;
      for (const [y, room] of gaps(def, lx, lz, 0.09)) {
        if (y < 0.05 || y > 2.2) continue;
        for (let tries = 0; tries < items.length; tries++) {
          const item = items[(k + tries) % items.length], d = P[item];
          if (d.size.y + 0.04 > room || Math.max(d.size.x, d.size.z) > Math.min(0.26, def.size.z * 0.9)) continue;
          put(item, x + lx * c + lz * s, z - lx * s + lz * c, y + 0.03, rr(3)); k++; break;
        }
      }
    }
  }

  // put things on a piece of furniture, at the height of whatever surface is really under each one
  function onTop(key, x, z, ry, list, o = {}) {
    put(key, x, z, 0, ry, o);
    const def = P[key], c = Math.cos(ry), s = Math.sin(ry);
    for (const [lx, lz, item] of list) {
      const g = gaps(def, lx, lz, 0.05), y = g.length ? g[g.length - 1][0] : def.box.max.y;
      put(item, x + lx * c + lz * s, z - lx * s + lz * c, y + 0.03, rr(3));
    }
  }

  function populate() {
    // shelving under the windows, loaded with breakables
    stock('rack', -5.7, Z0 + 0.62, 0, small);
    stock('rack', -4.55, Z0 + 0.62, 0, [...small].reverse());
    stock('shelves_wide', 0.0, Z0 + 0.72, 0, ['carton', 'pcrate_a', 'toolbox', 'pot', 'pcrate_b', 'oiltin', 'vase_b', 'can', 'bucket', 'jug']);
    stock('shelves', 5.3, Z0 + 0.6, 0, ['bottle_a', 'vase_a', 'bottle_b', 'jug', 'bottle_c', 'can']);
    stock('shelves', 6.05, Z0 + 0.6, 0, ['vase_a', 'bottle_c', 'jug', 'bottle_a', 'pot']);
    // crate yard, left of centre
    const cA = P.crate_a.size, cB = P.crate_b.size, cM = P.crate_mil.size;
    put('crate_mil', -3.0, -2.6, 0, 0.06); put('crate_mil', -3.05, -2.0, 0, -0.03); put('crate_mil', -3.0, -2.3, cM.y, 0.12);
    put('crate_a', -4.4, -2.2, 0, H + 0.05); put('crate_a', -4.4, -2.75, 0, H - 0.04); put('crate_a', -4.4, -2.5, cA.y, H + 0.2);
    put('crate_b', -4.45, -2.5, cA.y * 2, 0.4); put('crate_b', -1.9, -3.2, 0, 0.5); put('crate_b', -1.95, -3.15, cB.y, 0.9); put('crate_b', -3.0, -2.3, cM.y * 2, -0.3);
    // a tower right in front of the spawn
    for (let i = 0; i < 4; i++) put('crate_b', -1.75 + rr(0.012), -0.9 + rr(0.012), i * cB.y, i * 0.42);
    put('crate_a', 1.95, -0.2, 0, 0.5); put('bucket', 2.5, 0.5, 0, 1);
    // barrels along the west wall
    const wb = P.wine_barrel.size;
    for (const [x, z] of [[-6.3, 0.1], [-5.5, 0.35], [-6.25, 0.95]]) put('wine_barrel', x, z, 0, rr(3));
    put('wine_barrel', -5.85, 0.5, wb.y, rr(3)); put('bucket', -5.2, 1.3, 0, 2);
    // the table in the middle, set with things that shatter
    onTop('table', 3.1, -1.6, 0.22, [[-0.36, 0.08, 'vase_a'], [-0.14, -0.16, 'bottle_a'], [0.06, 0.12, 'jug'], [0.24, -0.14, 'vase_b'], [0.4, 0.1, 'bottle_c']]);
    put('chair', 2.85, -0.55, 0, Math.PI + 0.3); put('chair', 4.2, -2.3, 0, -1.3); put('stool', 2.0, -2.1, 0, 0.4);
    // break corner by the south wall
    onTop('ptable', 0.9, 4.3, 0.03, [[-0.8, 0.1, 'bottle_b'], [-0.5, -0.2, 'jug'], [0.0, 0.15, 'vase_c'], [0.45, -0.1, 'bottle_a'], [0.85, 0.2, 'can'], [0.2, -0.3, 'ammo']]);
    put('bench', 0.9, 3.35, 0, 0.02); put('pstool', -0.75, 4.35, 0, 0.5); put('chair', 2.55, 4.4, 0, -H); put('schoolchair', -1.9, 3.3, 0, 2.4, { counted: false });
    // explosives, placed where a chain reaction is worth it
    put('drum_red', -2.3, -1.3, 0, rr(3)); put('drum_red', 3.9, -3.5, 0, rr(3)); put('drum_red', 5.9, 2.2, 0, rr(3));
    put('propane', 3.25, -3.9, 0, rr(3)); put('propane', -5.0, -0.5, 0, rr(3)); put('lpg', 4.4, 1.5, 0, rr(3));
    // drums and tyres by the loading door
    put('drum_rust', 6.25, 0.95, 0, rr(3)); put('drum_rust', 5.6, 1.25, 0, rr(3));
    const ty = P.tyre.size.y; for (let i = 0; i < 4; i++) put('tyre', 3.1 + rr(0.02), 2.15 + rr(0.02), i * ty, rr(3), { counted: false });
    put('barrier', 3.6, 0.9, 0, 0.12); put('barrier', -1.6, -4.05, 0, -0.1); put('wetsign', 2.2, 2.9, 0, 0.6, { counted: false });
    // workshop corner (south-east)
    onTop('mdesk', 5.3, 4.55, Math.PI, [[-0.7, 0, 'toolbox'], [-0.2, 0.1, 'oiltin'], [0.1, -0.1, 'spray'], [0.4, 0.1, 'can'], [0.7, 0, 'bottle_b']]);
    put('mstool', 5.2, 3.7, 0, 0, { counted: false }); onTop('toolcart', 3.55, 4.7, 0.05, [[-0.3, 0, 'oiltin'], [0.05, 0, 'ammo'], [0.3, 0, 'can']], { counted: false });
    put('handtruck', 6.45, 3.3, 0, -H, { counted: false }); put('extinguisher', 6.6, 1.6, 0, -H, { counted: false }); put('extinguisher', X0 + 0.35, 2.4, 0, H, { counted: false });
    put('ladder', -2.6, Z1 - 0.42, 0, Math.PI, { tilt: -0.12, counted: false }); put('sledge', 2.2, Z1 - 0.2, 0, 0, { tilt: -0.14, counted: false });
    onTop('desk', 2.15, Z0 + 0.5, 0, [[-0.3, 0, 'vase_b'], [0.3, 0, 'pot']]);
    // the dock: stacked stock
    const [dx0, dx1, dz0, dh] = room.dock;
    for (let i = 0; i < 3; i++) put('cement', dx0 + 0.5, Z1 - 0.42, dh + i * P.cement.size.y, H + rr(0.06));
    for (let i = 0; i < 2; i++) put('cement', dx0 + 1.3, Z1 - 0.42, dh + i * P.cement.size.y, H + rr(0.06));
    put('crate_a', dx0 + 2.35, Z1 - 0.42, dh, H); put('crate_b', dx0 + 2.35, Z1 - 0.42, dh + cA.y, 0.2); put('crate_b', dx0 + 1.9, dz0 + 1.1, dh, 0.1);
    put('jerrycan', dx0 + 1.25, dz0 + 0.4, dh, 0.4); put('jerrycan', dx0 + 1.7, dz0 + 0.45, dh, 1.2);
    for (let i = 0; i < 3; i++) put('pcrate_b', dx1 - 0.42, Z1 - 0.4, dh + i * P.pcrate_b.size.y, rr(0.05));
    for (let i = 0; i < 3; i++) put('pcrate_a', dx1 - 0.42, Z1 - 0.95, dh + i * P.pcrate_a.size.y, rr(0.05));
    for (const [x, z, y] of [[dx0 + 0.42, dz0 + 1.25, 0], [dx0 + 0.95, dz0 + 1.3, 0], [dx0 + 0.6, dz0 + 1.27, 1]]) put('carton', x, z, dh + y * P.carton.size.y, rr(0.2));
    // loose stock on the floor in front of the dock
    put('carton', -2.6, 2.5, 0, 0.3); put('carton', -2.7, 2.55, P.carton.size.y, 0.7); put('pcrate_a', -2.0, 2.9, 0, 0.2); put('tyre', -3.0, 1.2, 0, 0, { counted: false });
    // lamps
    for (const l of lamps) {
      l.e = world.spawn('pendant', { pos: new THREE.Vector3(l.x, ANCHOR_Y, l.z), keep: true, kind: 'lamp' });
      l.e.body.setLinearDamping(0.1); l.e.body.setAngularDamping(0.5);
      world.world.createImpulseJoint(R.JointData.spherical({ x: l.x, y: ANCHOR_Y, z: l.z }, { x: 0, y: 0, z: 0 }), world.fixed, l.e.body, true);
    }
  }

  const lampLen = P.pendant.size.y;
  function update(dt, time) {
    motes.uniforms.uT.value = time; for (const m of shafts) m.material.uniforms.uT.value = time; for (const m of panes) m.uniforms.uT.value = time;
    if (blades) blades.rotation.y = time * 1.6;
    for (const l of lamps) {
      if (!l.e || l.e.dead) continue;
      const o = l.e.obj; tmp.set(0, -lampLen + 0.14, 0).applyQuaternion(o.quaternion).add(o.position);
      l.bulb.position.copy(tmp); l.spot.position.copy(tmp);
      tmp2.set(0, -1, 0).applyQuaternion(o.quaternion); l.spot.target.position.copy(tmp).add(tmp2);
      const v = l.e.body.linvel(), sp = Math.hypot(v.x, v.y, v.z);
      if (sp > 1.4) l.flicker = 0.5; l.flicker = Math.max(0, l.flicker - dt);
      l.spot.intensity = cd(L.pendant_power) * (l.flicker > 0 && Math.sin(time * 70) > 0.2 ? 0.35 : 1);
    }
  }
  return { populate, update, sun, lamps, spawn: new THREE.Vector3(-0.5, 0, 1.0), room, put, onTop, stock, fixture, addS, statics, roomMats, cd, top };
}
