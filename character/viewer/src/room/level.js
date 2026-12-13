// The Net Loft: baked boathouse shell (room-assets/room.py), sea and sky, sun, lanterns, nets and dressing,
// and the layout of everything breakable.
import * as THREE from 'three';
import { netTex, rugTex } from './decals.js';

const H = Math.PI / 2, UPV = new THREE.Vector3(0, 1, 0);
const NOISE = `float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ return noise(p)*0.55+noise(p*2.1+3.7)*0.3+noise(p*4.3+9.1)*0.15; }`;
// one sky for the dome, the sea's reflection and the fog: dusk teal overhead, peach at the horizon, a low sun
const SKY = `uniform vec3 uSun; ${NOISE}
  vec3 skyCol(vec3 d){ float h=clamp(d.y,-0.05,1.0); float s=max(0.0,dot(normalize(d),uSun));
    vec3 c=mix(vec3(0.98,0.5,0.22),vec3(0.86,0.36,0.32),smoothstep(0.0,0.11,h)); c=mix(c,vec3(0.34,0.38,0.58),smoothstep(0.05,0.3,h)); c=mix(c,vec3(0.08,0.19,0.4),smoothstep(0.26,0.85,h));
    c+=vec3(1.0,0.5,0.2)*pow(s,10.0)*0.22+vec3(1.0,0.7,0.36)*pow(s,90.0)*0.45; return c; }`;

export function buildLevel(scene, world, assets, fx, quality) {
  const room = assets.room, P = room.plan, [X0, X1, Z0, Z1, RH] = P.bay, EH = P.eaves, L = room.lights;
  const statics = new THREE.Group(); scene.add(statics);
  const toSun = new THREE.Vector3(...L.sun.dir).normalize(), sunDir = toSun.clone().negate();
  const roofY = (x) => RH - Math.abs(x) * P.slope;
  const addS = (geo, m, x, y, z, rot) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); if (rot) o.rotation.set(...rot); o.matrixAutoUpdate = false; o.updateMatrix(); statics.add(o); return o; };

  // ---- baked shell ------------------------------------------------------------------------------------
  const lightmap = assets.tex(room.lightmap.file, { srgb: true, repeat: false });
  lightmap.channel = 1; lightmap.anisotropy = 1; lightmap.generateMipmaps = false; lightmap.minFilter = THREE.LinearFilter;
  const roomMats = {}, parts = {};
  // painted surfaces: flat colour, bounced light from the bake, and a slow wash of value so no tile repeats
  const painted = (name, tex) => {
    const m = new THREE.MeshStandardMaterial({ map: assets.tex(`${tex}_d.webp`, { srgb: true }), roughness: 0.94, metalness: 0, lightMap: lightmap, lightMapIntensity: room.lightmap.range });
    m.envMapIntensity = 0.12;
    m.onBeforeCompile = (s) => {
      s.vertexShader = 'varying vec3 vWp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = `varying vec3 vWp;\n${NOISE}\n` + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { vec2 q = abs(vNormal.y) > 0.6 ? vWp.xz : vec2(vWp.x + vWp.z, vWp.y); float w = fbm(q * 0.55); diffuseColor.rgb *= mix(0.84, 1.14, w); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 0.99, 0.9), smoothstep(0.45, 0.8, fbm(q * 0.23 + 7.0))); }`);
    };
    m.customProgramCacheKey = () => 'painted';
    return m;
  };
  for (const [name, m] of Object.entries(room.meshes)) {
    const s = m.streams, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(s.uv2, 2)); g.setIndex(new THREE.BufferAttribute(s.idx, 1));
    const mat = roomMats[name] = painted(name, m.tex);
    if (name === 'thatch') mat.side = THREE.DoubleSide;
    if (name === 'doorL' || name === 'doorR') mat.color.setRGB(0.8, 0.92, 0.95);
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.castShadow = name !== 'floor' && name !== 'jetty';
    parts[name] = mesh;
    if (['doorL', 'doorR', 'bar'].includes(name)) scene.add(mesh); else { mesh.matrixAutoUpdate = false; statics.add(mesh); }
  }
  for (const [cx, cy, cz, hx, hy, hz] of room.colliders) world.addStatic(hx, hy, hz, cx, cy, cz);

  // ---- the sea doors: hinged leaves, a bar, a collider that goes when they open --------------------------
  const [DW, DHt] = P.door;
  const door = { open: 0, bar: 0, leaves: [], collider: world.addStatic(DW, DHt / 2, 0.12, 0, DHt / 2, Z0) };
  for (const [name, sgn] of [['doorL', -1], ['doorR', 1]]) {
    const m = parts[name]; m.geometry.translate(-sgn * DW, 0, -Z0); m.position.set(sgn * DW, 0, Z0); door.leaves.push({ m, sgn });
  }
  parts.bar.geometry.translate(0, -P.bar, -Z0); parts.bar.position.set(0, P.bar, Z0);

  // ---- sky, sea, islands -------------------------------------------------------------------------------
  const skyU = { uSun: { value: toSun } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...skyU, uT: { value: 0 } },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `${SKY} uniform float uT; varying vec3 vD;
      float isl(float az,float c,float w,float hgt,float seed){ float u=(az-c)/w; if(abs(u)>=1.0) return -1.0; return hgt*pow(cos(u*1.5708),0.7)*(0.62+0.25*sin(u*5.0+seed)+0.13*sin(u*13.0+seed*2.0)); }
      void main(){ vec3 d=normalize(vD); vec3 c=skyCol(d);
      vec2 q=d.xz/max(0.06,d.y+0.12); float cl=smoothstep(0.52,0.78,fbm(q*vec2(0.5,1.6)+vec2(uT*0.004,0.0)))*smoothstep(0.02,0.2,d.y)*(1.0-smoothstep(0.35,0.8,d.y));
      float s=max(0.0,dot(d,uSun)); vec3 lit=mix(vec3(0.5,0.36,0.44),vec3(1.0,0.66,0.42),pow(s,2.0)); c=mix(c,lit,cl*0.8);
      float disc=smoothstep(0.9982,0.9986,s); c=mix(c,vec3(1.0,0.9,0.66)*1.5,disc);
      // far islands: silhouettes standing in the haze along the horizon
      float az=atan(d.x,-d.z), e=d.y+0.012;
      float ih=max(max(isl(az,-0.55,0.36,0.1,1.0),isl(az,0.5,0.25,0.07,4.0)),max(max(isl(az,0.02,0.14,0.032,7.0),isl(az,1.25,0.28,0.085,2.0)),max(isl(az,-1.5,0.3,0.07,5.0),isl(az,2.6,0.4,0.09,3.0))));
      vec3 ic=mix(vec3(0.8,0.46,0.38),vec3(0.36,0.27,0.44),smoothstep(0.0,0.075,e)); c=mix(c,ic,smoothstep(ih+0.0015,ih-0.0015,e)*0.88); gl_FragColor=vec4(c,1.0); }` }));
  sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
  const SEA_Y = -1.05;
  const seaMat = new THREE.ShaderMaterial({ fog: false, uniforms: { ...skyU, uT: { value: 0 } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `${SKY} uniform float uT; varying vec3 vW;
      void main(){ vec3 v=normalize(vW-cameraPosition); float dist=length(vW.xz-cameraPosition.xz);
        vec2 p=vW.xz; float w1=fbm(p*0.6+vec2(uT*0.22,uT*0.15)), w2=fbm(p*1.7-vec2(uT*0.3,uT*0.1));
        vec3 n=normalize(vec3((w1-0.5)*0.5+(w2-0.5)*0.25,1.0,(fbm(p*0.6+5.0+uT*0.2)-0.5)*0.5+(fbm(p*1.7+9.0-uT*0.25)-0.5)*0.25));
        n=normalize(mix(n,vec3(0,1,0),smoothstep(10.0,90.0,dist)));
        vec3 r=reflect(v,n); r.y=abs(r.y); float fres=pow(1.0-max(0.0,dot(-v,n)),3.0);
        vec3 deep=vec3(0.02,0.17,0.28), shallow=vec3(0.04,0.42,0.46); vec3 c=mix(shallow,deep,smoothstep(3.0,40.0,dist));
        c*=0.82+0.3*w1;
        c=mix(c,skyCol(r)*vec3(0.9,0.85,0.9),0.06+0.5*fres);
        float sd=max(0.0,dot(r,uSun)); float sp=smoothstep(0.55,0.75,noise(p*vec2(5.0,2.2)+vec2(uT*0.7,-uT*0.5)))*smoothstep(0.4,0.6,noise(p*1.3-uT*0.3));
        c+=vec3(1.0,0.6,0.28)*(pow(sd,180.0)*1.0+pow(sd,14.0)*sp*0.5+pow(sd,5.0)*0.04);
        float f1=abs(fbm(p*0.9+vec2(uT*0.06,uT*0.04)+w2*0.35)-0.5), foam=smoothstep(0.022,0.006,f1)*smoothstep(46.0,5.0,dist); c=mix(c,vec3(0.72,0.95,0.9),foam*0.3);   // painted foam lines
        vec3 hz=skyCol(normalize(vec3(v.x,0.015,v.z))); c=mix(c,mix(hz,deep,0.35),smoothstep(70.0,300.0,dist)*0.92);
        gl_FragColor=vec4(c,1.0); }` });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), seaMat); sea.rotation.x = -H; sea.position.y = SEA_Y; sea.frustumCulled = false; scene.add(sea);

  // ---- lights -------------------------------------------------------------------------------------------
  const sun = new THREE.DirectionalLight(new THREE.Color(...L.sun.color), L.sun.strength * 0.9);
  sun.castShadow = true; const sm = quality === 'low' ? 2048 : 4096; sun.shadow.mapSize.set(sm, sm);
  { const xs = [X0 - 0.8, X1 + 0.8], zs = [P.jetty.z[0] - 0.5, Z1 + 0.8], ys = [-0.2, RH + 0.6], c = new THREE.Vector3(0, 0, (zs[0] + zs[1]) / 2);
    sun.position.copy(toSun).multiplyScalar(40).add(c); sun.target.position.copy(c); sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    const inv = new THREE.Matrix4().lookAt(sun.position, sun.target.position, UPV).invert().multiply(new THREE.Matrix4().makeTranslation(-sun.position.x, -sun.position.y, -sun.position.z)); const b = new THREE.Box3(), v = new THREE.Vector3();
    for (const x of xs) for (const y of ys) for (const z of zs) b.expandByPoint(v.set(x, y, z).applyMatrix4(inv));
    Object.assign(sun.shadow.camera, { left: b.min.x, right: b.max.x, bottom: b.min.y, top: b.max.y, near: Math.max(1, -b.max.z - 1), far: -b.min.z + 1 }); }
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04; sun.shadow.radius = 2.2;
  scene.add(sun, sun.target);
  const cd = (w) => w / (4 * Math.PI);

  // ---- sun shafts through the two sea windows and (once open) the doors ----------------------------------
  const shafts = [], shaftGeo = new THREE.BoxGeometry(1, 1, 1);
  const shaft = (x, w, y0, y1, on) => {
    const tMax = y1 / -sunDir.y, zMax = Math.min(sunDir.z * tMax, Z1 - Z0), far = x + sunDir.x * tMax;
    const m = new THREE.Mesh(shaftGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false,
      uniforms: { uLo: { value: new THREE.Vector3(x - w / 2, y0, 0) }, uHi: { value: new THREE.Vector3(x + w / 2, y1, tMax) }, uDir: { value: sunDir }, uZ0: { value: Z0 }, uCol: { value: new THREE.Color(1.0, 0.6, 0.3) }, uT: { value: 0 }, uOn: { value: on } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform vec3 uLo,uHi,uDir,uCol; uniform float uZ0,uT,uOn; varying vec3 vW;
        vec3 shear(vec3 p,float z0){ float t=(p.z-z0)/uDir.z; return vec3(p.x-t*uDir.x,p.y-t*uDir.y,t); }
        float hash(vec3 p){ return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453); }
        float noise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
        void main(){ if(uOn<=0.001) discard; vec3 ro=cameraPosition, rd=vW-ro; float L=length(rd); rd/=L;
          vec3 o=shear(ro,uZ0), d=shear(rd,0.0);
          vec3 a=(uLo-o)/d, b=(uHi-o)/d; vec3 mn=min(a,b), mx=max(a,b);
          float s0=max(max(mn.x,mn.y),max(mn.z,0.0)), s1=min(min(mx.x,mx.y),min(mx.z,L));
          float th=max(0.0,s1-s0); if(th<=0.0) discard;
          vec3 mid=ro+rd*(s0+s1)*0.5; float t=shear(mid,uZ0).z/uHi.z;
          float n=0.7+0.6*noise(mid*1.5+vec3(uT*0.05,-uT*0.03,uT*0.04));
          float glow=th*0.075*n*(1.0-0.5*t)*smoothstep(0.0,0.3,mid.y+0.05)*uOn;
          gl_FragColor=vec4(uCol*glow,1.0); }` }));
    m.scale.set(Math.abs(far - x) + w + 0.2, y1 + 0.1, zMax + 0.1); m.position.set((x + far) / 2, y1 / 2, Z0 + zMax / 2);
    m.renderOrder = 9; m.frustumCulled = false; scene.add(m); shafts.push(m); return m;
  };
  for (const [x, w, y0, y1] of room.windows) shaft(x, w, y0, y1 - 0.34, 1);
  const doorShaft = shaft(0, DW * 2, 0.05, DHt, 0);
  const motes = (() => {
    const n = quality === 'low' ? 200 : 600, pos = new Float32Array(n * 3), seed = new Float32Array(n), srcs = [...room.windows, [0, DW * 2, 0.2, DHt]];
    for (let i = 0; i < n; i++) { const [wx, ww, wy0, wy1] = srcs[i % srcs.length], x = wx + (Math.random() - 0.5) * ww, y0 = wy0 + Math.random() * (wy1 - wy0), k = Math.random() * Math.min(y0 / -sunDir.y, 9); pos[i * 3] = x + sunDir.x * k; pos[i * 3 + 1] = Math.max(0.1, y0 + sunDir.y * k); pos[i * 3 + 2] = Z0 + sunDir.z * k; seed[i] = Math.random() * 100 + (i % srcs.length === 2 ? 1000 : 0); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uDoor: { value: 0 } },
      vertexShader: 'attribute float aSeed; uniform float uT,uDoor; varying float vA; void main(){ vec3 p=position+vec3(sin(uT*0.21+aSeed),sin(uT*0.17+aSeed*1.7)*0.6,cos(uT*0.19+aSeed*2.3))*0.22; vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=(1.5+fract(aSeed)*2.5)*5.0/max(0.4,-mv.z); vA=(0.5+0.5*sin(uT*0.8+aSeed*3.0))*(aSeed>999.0?uDoor:1.0); }',
      fragmentShader: 'varying float vA; void main(){ float d=length(gl_PointCoord-0.5)*2.0; gl_FragColor=vec4(vec3(1.0,0.8,0.5)*max(0.0,1.0-d)*vA*0.6,1.0); }' });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 9; scene.add(p); return m;
  })();

  // ---- hanging lanterns: real bodies on a rope; knock one and its light swings, break it and it goes out ----
  const D = assets.props, R = world.R, LAN = D.wlantern, ROPE = 0.42;
  const glowMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uScale: { value: 600 } },
    vertexShader: 'attribute float aK; uniform float uT,uScale; varying float vK; void main(){ vK=aK*(0.86+0.14*sin(uT*9.0+position.x*7.0)); vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=min(160.0,0.55*uScale/max(0.3,-mv.z)); }',
    fragmentShader: 'varying float vK; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=pow(max(0.0,1.0-d),2.6)*0.9+smoothstep(0.16,0.0,d)*1.6; gl_FragColor=vec4(vec3(1.0,0.62,0.26)*a*vK,1.0); }' });
  const lanterns = L.pendants.map(([x, y, z]) => {
    if (z < Z0) y = 2.02;                                        // the beacon hangs from the jetty arch, not the roof
    const light = new THREE.PointLight(new THREE.Color(...L.pendant_color), cd(L.pendant_power), 8.5, 1.8); scene.add(light);
    return { x, z, base: y - 0.26, top: y - 0.26 + LAN.size.y + ROPE, light, e: null, k: 1 };
  });
  const glowGeo = new THREE.BufferGeometry(); glowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lanterns.length * 3), 3)); glowGeo.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(lanterns.length), 1));
  { const p = new THREE.Points(glowGeo, glowMat); p.frustumCulled = false; p.renderOrder = 8; scene.add(p); }
  const ropeGeo = new THREE.BufferGeometry(); ropeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lanterns.length * 6), 3));
  { const l = new THREE.LineSegments(ropeGeo, new THREE.LineBasicMaterial({ color: 0x3a2a1c })); l.frustumCulled = false; scene.add(l); }
  const ropeTex = assets.tex('room_mat_d.webp', { srgb: true });
  const ropeMat = new THREE.MeshStandardMaterial({ map: ropeTex, roughness: 1, color: 0xd9c9a4 });
  for (const l of lanterns) {                                    // a short hanger from the roof timber down to the rope's knot
    const y1 = l.z < Z0 ? 2.96 : roofY(l.x) - 0.3; if (y1 - l.top > 0.05) addS(new THREE.CylinderGeometry(0.012, 0.012, y1 - l.top, 5), ropeMat, l.x, (y1 + l.top) / 2, l.z);
  }

  // ---- dressing that never moves: nets with glass floats, the drying line, oars, rope coils, a rug ---------
  const net = new THREE.MeshStandardMaterial({ map: netTex(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 1, color: 0xcdbb94 });
  const drape = (a, b, drop, sag, rep) => {                       // a net hung from two points, bellying between them
    const nx = 14, ny = 6, pos = [], uv = [], idx = [], len = a.distanceTo(b);
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const u = i / nx, v = j / ny, p = new THREE.Vector3().lerpVectors(a, b, u); p.y -= sag * 4 * u * (1 - u) * (0.4 + 0.6 * v) + drop * v; const out = Math.sin(v * Math.PI) * 0.16 * Math.sin(u * Math.PI); p.x += out * (b.z - a.z) / len; p.z -= out * (b.x - a.x) / len; pos.push(p.x, p.y, p.z); uv.push(u * rep, v * rep * drop / len); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * (nx + 1) + i; idx.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, net); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; statics.add(m);
    return (u) => { const p = new THREE.Vector3().lerpVectors(a, b, u); p.y -= sag * 4 * u * (1 - u) + drop; return p; };
  };
  const glass = [0x2f9c92, 0x3f8fb0, 0x62b08a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.12, metalness: 0, emissive: c, emissiveIntensity: 0.18, envMapIntensity: 1.6 }));
  const floatGeo = new THREE.SphereGeometry(0.105, 14, 10), bandGeo = new THREE.TorusGeometry(0.108, 0.011, 5, 16);
  const glassFloat = (p, i) => { addS(floatGeo, glass[i % 3], p.x, p.y, p.z).castShadow = true; addS(bandGeo, ropeMat, p.x, p.y, p.z, [H, 0, i]); addS(bandGeo, ropeMat, p.x, p.y, p.z, [0, i * 1.3, 0]); };
  { const e1 = drape(new THREE.Vector3(X1 - 0.18, EH - 0.12, -2.4), new THREE.Vector3(X1 - 0.18, EH - 0.12, 0.1), 1.25, 0.22, 7);
    [0.12, 0.3, 0.5, 0.72, 0.9].forEach((u, i) => glassFloat(e1(u).add(new THREE.Vector3(-0.06, -0.06, 0)), i));
    const e2 = drape(new THREE.Vector3(-2.6, EH - 0.16, 2.5), new THREE.Vector3(1.6, EH - 0.16, 2.5), 0.95, 0.3, 11);
    [0.15, 0.4, 0.62, 0.86].forEach((u, i) => glassFloat(e2(u).add(new THREE.Vector3(0, -0.07, 0)), i + 1));
    drape(new THREE.Vector3(X0 + 0.18, EH - 0.12, -4.6), new THREE.Vector3(X0 + 0.18, EH - 0.12, -2.7), 1.5, 0.15, 6); }
  { // the day's catch, split and hung to dry across the north-west corner
    const sh = new THREE.Shape(); sh.moveTo(-0.2, 0); sh.bezierCurveTo(-0.1, 0.085, 0.06, 0.08, 0.15, 0.015); sh.lineTo(0.235, 0.075); sh.lineTo(0.215, 0); sh.lineTo(0.235, -0.075); sh.lineTo(0.15, -0.015); sh.bezierCurveTo(0.06, -0.08, -0.1, -0.085, -0.2, 0);
    const fg = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 8 }); fg.rotateZ(-H); fg.translate(0, -0.22, -0.011);
    const fm = [0xc9d2cf, 0xb7c6c9, 0xd6c8a8].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.1 }));
    const a = new THREE.Vector3(X0 + 0.14, 2.28, -1.6), b = new THREE.Vector3(-3.0, 2.28, Z0 + 0.14), n = 8;
    addS(new THREE.CylinderGeometry(0.008, 0.008, a.distanceTo(b), 4), ropeMat, (a.x + b.x) / 2, a.y, (a.z + b.z) / 2, [H, 0, Math.atan2(b.x - a.x, b.z - a.z)].slice(0)).rotation.set(0, 0, 0);
    const line = statics.children[statics.children.length - 1]; line.quaternion.setFromUnitVectors(UPV, b.clone().sub(a).normalize()); line.updateMatrix();
    for (let i = 0; i < n; i++) { const p = new THREE.Vector3().lerpVectors(a, b, (i + 0.7) / (n + 0.4)); const f = addS(fg, fm[i % 3], p.x, p.y, p.z, [0, Math.atan2(b.x - a.x, b.z - a.z) + H + (i % 2 ? 0.25 : -0.2), (i % 3 - 1) * 0.07]); f.castShadow = true; f.scale.setScalar(0.85 + (i * 37 % 10) * 0.035); f.updateMatrix(); } }
  { // oars leaning in the north-east corner
    const wood = new THREE.MeshStandardMaterial({ map: assets.tex('room_floor_d.webp', { srgb: true }), roughness: 0.9, color: 0xe6c9a0 }), tip = new THREE.MeshStandardMaterial({ map: assets.tex('room_coral_d.webp', { srgb: true }), roughness: 0.9 });
    const bl = new THREE.Shape(); bl.moveTo(-0.03, 0); bl.lineTo(-0.085, 0.12); bl.lineTo(-0.075, 0.62); bl.quadraticCurveTo(0, 0.7, 0.075, 0.62); bl.lineTo(0.085, 0.12); bl.lineTo(0.03, 0);
    const blade = new THREE.ExtrudeGeometry(bl, { depth: 0.014, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1 }); blade.translate(0, 1.05, -0.007);
    const shaftG = new THREE.CylinderGeometry(0.022, 0.026, 2.1, 8); shaftG.translate(0, 0.02, 0); const grip = new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8); grip.translate(0, -0.98, 0);
    for (const [x, z, ry, lean] of [[X1 - 0.5, Z0 + 0.66, 0.5, 0.2], [X1 - 0.75, Z0 + 0.6, -0.3, 0.24], [X1 - 0.42, Z0 + 1.0, 0.9, 0.17]]) {
      const g = new THREE.Group(); g.position.set(x, 1.08, z); g.rotation.set(-lean * Math.cos(ry), ry, lean * 0.6);
      for (const [geo, mat] of [[shaftG, wood], [grip, tip], [blade, tip]]) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; g.add(m); }
      statics.add(g); g.updateMatrixWorld(true); g.traverse((o) => { o.matrixAutoUpdate = false; });
    }
    world.addStatic(0.35, 1.1, 0.4, X1 - 0.5, 1.1, Z0 + 0.6); }
  const coil = (x, z, r = 0.3, turns = 4) => { for (let i = 0; i < turns; i++) { const m = addS(new THREE.TorusGeometry(r - i * 0.012 * (i % 2), 0.034, 6, 22), ropeMat, x + (i % 2) * 0.012, 0.036 + i * 0.058, z, [H, 0, i * 0.7]); m.castShadow = true; m.receiveShadow = true; } world.addStatic(r, turns * 0.03, r, x, turns * 0.03, z); };
  coil(2.9, -3.3); coil(-5.2, -0.3, 0.26, 3);
  { const rug = new THREE.MeshStandardMaterial({ map: rugTex(), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, lightMap: null });
    const m = addS(new THREE.PlaneGeometry(2.6, 1.7), rug, -1.2, 0.006, 2.9, [-H, 0, 0.06]); m.receiveShadow = true; }

  // ---- layout -----------------------------------------------------------------------------------------
  const COUNT = new Set(['wood', 'ceramic', 'glass']);
  const rr = (a) => (Math.random() * 2 - 1) * a;
  const put = (key, x, z, y = 0, ry = 0, o = {}) => {
    const def = D[key]; if (!def) { console.warn('no prop', key); return null; }
    const q = new THREE.Quaternion().setFromAxisAngle(UPV, ry); if (o.tilt) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...(o.axis || [1, 0, 0])), o.tilt));
    return world.spawn(def, { pos: new THREE.Vector3(x, y + 0.003, z), quat: q, counted: o.counted ?? COUNT.has(def.cls), keep: true, immune: 0.8 });   // nothing breaks while the layout settles
  };
  const tmp = new THREE.Vector3();
  // surfaces of a piece of furniture under a point, from its real triangles
  function topAt(def, lx, lz) {
    const pos = def.attr.pos.array, idx = def.idx; let best = -1;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ax = pos[a], az = pos[a + 2], bx = pos[b], bz = pos[b + 2], cx = pos[c], cz = pos[c + 2];
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(den) < 1e-10) continue;
      const u = ((bz - cz) * (lx - cx) + (cx - bx) * (lz - cz)) / den, v = ((cz - az) * (lx - cx) + (ax - cx) * (lz - cz)) / den;
      if (u >= 0 && v >= 0 && u + v <= 1) best = Math.max(best, u * pos[a + 1] + v * pos[b + 1] + (1 - u - v) * pos[c + 1]);
    }
    return best < 0 ? def.box.max.y : best;
  }
  function onTop(key, x, z, ry, list, o = {}) {
    const base = put(key, x, z, 0, ry, o), def = D[key], c = Math.cos(ry), s = Math.sin(ry), out = [];
    for (const [lx, lz, item] of list) out.push(put(item, x + lx * c + lz * s, z - lx * s + lz * c, topAt(def, lx, lz) + 0.006, rr(3)));
    return [base, ...out];
  }

  // Returns the three containers that hide a shell.
  function populate() {
    const hide = [];
    const bw = D.wine_barrel.size, cA = D.crate_a.size, cB = D.crate_b.size, cM = D.crate_mil.size;
    // 1. by the foot of the steps, in the first sun patch: the first thing you meet. Pots, a bucket, a small crate stack.
    put('crate_b', -2.5, -0.55, 0, 0.3); hide.push(put('crate_b', -2.48, -0.52, cB.y, 0.75)); put('bucket', -3.25, -0.2, 0, 1.0);
    put('vase_b', -1.9, 0.15, 0, 0); put('pot', -2.2, 0.5, 0, 1); put('vase_a', -1.75, -0.35, 0, 2); put('jug', -2.75, 0.35, 0, 0.6);
    // 2. the fisher's table, south of the boat under a lantern
    onTop('table', -0.9, 2.75, 0.08, [[-0.44, 0.06, 'jug'], [-0.14, -0.13, 'bottle_a'], [0.14, 0.12, 'vase_b'], [0.44, -0.05, 'pot']]);
    put('stool', -1.75, 2.9, 0, 0.4); put('stool', -0.2, 3.35, 0, 1.1); put('pstool', -0.75, 1.95, 0, 0.2);
    // 3. shelves on the south wall: rows of ceramics. The tall vase on the top shelf holds a shell.
    { const S = P.shelf, z = S.z, rows = [['vase_a', 'pot', 'vase_c', 'jug', 'vase_b', 'bottle_b', 'pot', 'vase_a', 'jug'], ['jug', 'vase_b', 'pot', 'bottle_a', 'vase_c', 'pot', 'vase_b', 'bottle_c'], ['vase_b', 'vase_c', 'pot', 'vase_a', 'jug', 'vase_c', 'pot']];
      rows.forEach((row, j) => row.forEach((k, i) => { const x = S.x[0] + 0.3 + i * (S.x[1] - S.x[0] - 0.6) / (row.length - 1) + rr(0.03); const e = put(k, x, z + rr(0.03), S.y[j] + 0.004, rr(3)); if (j === 2 && i === 3) hide.push(e); })); }
    // 4. the net bench on the east wall, with crates stowed beside it
    { const B = P.bench; for (const [dz, k] of [[0.35, 'bucket'], [0.95, 'jug'], [1.4, 'lantern'], [1.85, 'bottle_b'], [2.15, 'vase_a']]) put(k, B.x + rr(0.1), B.z[0] + dz, B.y + 0.004, rr(3), { counted: k !== 'lantern' ? undefined : false });
      put('crate_a', X1 - 0.55, 3.75, 0, 0.04); put('crate_a', X1 - 0.6, 3.72, cA.y, -0.08); put('crate_b', X1 - 1.3, 4.3, 0, H + 0.1); }
    // 5. the north-east corner, beyond the boat: barrels of salt fish. One holds a shell.
    put('wine_barrel', 4.9, -3.9, 0, rr(3)); put('wine_barrel', 4.05, -4.2, 0, rr(3)); hide.push(put('wine_barrel', 4.75, -3.0, 0, rr(3))); put('wine_barrel', 4.5, -4.0, bw.y, rr(3));
    put('bucket', 3.8, -3.2, 0, 2);
    // 6. under the west window: sea chests and stores
    put('crate_mil', -4.6, -4.3, 0, 0.05); put('crate_mil', -4.55, -4.32, cM.y, -0.06); put('crate_a', -3.2, -4.3, 0, H + 0.1); put('crate_b', -5.3, -3.2, 0, 1.2); put('wine_barrel', -5.3, -1.9, 0, rr(3));
    put('vase_c', -4.2, -4.3, cM.y * 2, 0); put('pot', -4.9, -4.3, cM.y * 2, 0);
    // 7. on the platform by the bed: a chest and a water jug
    { const [, , , ph] = P.dock; put('crate_b', X0 + 2.9, Z1 - 0.5, ph, 0.05); put('jug', X0 + 2.85, Z1 - 0.5, ph + cB.y, 1); put('wlantern', X0 + 0.35, Z1 - 1.75, ph, 0.4, { counted: false }); }
    // 8. loose about the floor: an upturned bucket by the doors, chairs at the bench
    put('chair', X1 - 1.35, 1.2, 0, -H - 0.3); put('bucket', 1.9, -4.3, 0, 0.5); put('pstool', 2.4, 2.2, 0, 0.9);
    // lanterns
    for (const l of lanterns) {
      l.e = world.spawn(LAN, { pos: new THREE.Vector3(l.x, l.base, l.z), keep: true, kind: 'lamp', counted: false }); l.k = 1;
      l.e.body.setLinearDamping(0.12); l.e.body.setAngularDamping(0.8);
      l.joint = world.world.createImpulseJoint(R.JointData.spherical({ x: l.x, y: l.top, z: l.z }, { x: 0, y: LAN.size.y + ROPE, z: 0 }), world.fixed, l.e.body, true);
    }
    door.open = 0; door.bar = 0; if (!door.collider) door.collider = world.addStatic(DW, DHt / 2, 0.12, 0, DHt / 2, Z0);
    return hide;
  }

  function openDoor() { if (door.collider) { world.world.removeCollider(door.collider, true); door.collider = null; } }

  function update(dt, time, scale) {
    sky.material.uniforms.uT.value = time; seaMat.uniforms.uT.value = time; motes.uniforms.uT.value = time; glowMat.uniforms.uT.value = time; if (scale) glowMat.uniforms.uScale.value = scale;
    for (const m of shafts) m.material.uniforms.uT.value = time;
    // doors: the bar lifts out and drops, then the leaves swing out to sea
    const b = door.bar, bar = parts.bar; bar.position.set(0, P.bar + Math.min(1, b * 2.2) * 0.34 - Math.max(0, b - 0.5) * 2 * (P.bar + 0.26), Z0 + Math.max(0, b - 0.3) * 0.5); bar.rotation.z = Math.max(0, b - 0.45) * 0.5; bar.rotation.x = Math.max(0, b - 0.5) * 1.2; bar.visible = b < 0.999;
    const e = door.open, k = 1 - Math.pow(1 - e, 3), over = Math.sin(Math.min(1, e * 1.15) * Math.PI) * 0.05;
    for (const l of door.leaves) l.m.rotation.y = -l.sgn * (k * 1.92 + over) * (l.sgn < 0 ? 1 : 0.94);
    doorShaft.material.uniforms.uOn.value = k; motes.uniforms.uDoor.value = k;
    // lanterns
    const gp = glowGeo.attributes.position.array, gk = glowGeo.attributes.aK.array, rp = ropeGeo.attributes.position.array;
    lanterns.forEach((l, i) => {
      const alive = l.e && !l.e.dead; if (!alive) l.k = Math.max(0, l.k - dt * 6);
      if (alive) { const o = l.e.obj; tmp.set(0, 0.26, 0).applyQuaternion(o.quaternion).add(o.position); l.light.position.copy(tmp); gp.set([tmp.x, tmp.y, tmp.z], i * 3);
        tmp.set(0, LAN.size.y, 0).applyQuaternion(o.quaternion).add(o.position); rp.set([l.x, l.top, l.z, tmp.x, tmp.y, tmp.z], i * 6); }
      else rp.set([l.x, l.top, l.z, l.x, l.top - ROPE * 0.8, l.z], i * 6);
      gk[i] = l.k; l.light.intensity = cd(L.pendant_power) * l.k * (0.9 + 0.07 * Math.sin(time * 9 + i * 2) + 0.05 * Math.sin(time * 23.7 + i));
    });
    glowGeo.attributes.position.needsUpdate = true; glowGeo.attributes.aK.needsUpdate = true; ropeGeo.attributes.position.needsUpdate = true;
  }
  const [px0, px1, pz0, ph] = P.dock;
  return { populate, update, openDoor, door, sun, toSun, lanterns, spawn: new THREE.Vector3(px0 + 2.5, ph, pz0 + 1.25), spawnYaw: Math.atan2(0.72, -0.7), room, plan: P, put, statics, roomMats, cd, SEA_Y };
}
