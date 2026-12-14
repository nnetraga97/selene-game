// Loads the scanned library (props.json), the baked room (room.json) and their textures.
// Geometry streams are meshopt-compressed and carried as base64 inside JSON.
import * as THREE from 'three';
import { MeshoptDecoder } from 'meshoptimizer/decoder';

const BASE = './room/';

function b64(s) {
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decode(data, m, withUv2) {
  const vb = (k, stride) => { const t = new Uint8Array(m.nv * stride); MeshoptDecoder.decodeVertexBuffer(t, m.nv, stride, data.subarray(m[k][0], m[k][0] + m[k][1])); return t; };
  const qp = new Uint16Array(vb('pos', 8).buffer), qn = new Int8Array(vb('nor', 4).buffer), qu = new Uint16Array(vb('uv', 4).buffer);
  const pos = new Float32Array(m.nv * 3), nor = new Int8Array(m.nv * 3), uv = new Float32Array(m.nv * 2);
  for (let i = 0; i < m.nv; i++) {
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = qp[i * 4 + k] / 65535 * m.ext[k] + m.mn[k]; nor[i * 3 + k] = qn[i * 4 + k]; }
    uv[i * 2] = qu[i * 2] / 65535 * m.uext[0] + m.umn[0]; uv[i * 2 + 1] = qu[i * 2 + 1] / 65535 * m.uext[1] + m.umn[1];
  }
  const ib = new Uint8Array(m.ni * 4); MeshoptDecoder.decodeIndexBuffer(ib, m.ni, 4, data.subarray(m.idx[0], m.idx[0] + m.idx[1]));
  const out = { pos, nor, uv, idx: new Uint32Array(ib.buffer) };
  if (withUv2) { const q2 = new Uint16Array(vb('uv2', 4).buffer); out.uv2 = new Float32Array(m.nv * 2); for (let i = 0; i < m.nv * 2; i++) out.uv2[i] = q2[i] / 65535; }
  return out;
}

export class Assets {
  constructor(renderer, quality) {
    this.renderer = renderer; this.quality = quality; this.loader = new THREE.TextureLoader();
    this.cache = new Map(); this.pending = []; this.done = 0; this.total = 0; this.onProgress = () => {};
    this.aniso = Math.min(quality === 'low' ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
    this.props = {}; this.room = null; this.inner = {};
  }

  // A staged build ships its textures in a few packs (base64 in JSON) instead of hundreds of files.
  async unpack(n, say) {
    this.packed = new Map(); let got = 0;
    await Promise.all(Array.from({ length: n }, async (_, i) => {
      const { files } = await (await fetch(`${BASE}tex${i}.json`)).json();
      for (const name in files) { const s = atob(files[name]), b = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) b[k] = s.charCodeAt(k); this.packed.set(name, URL.createObjectURL(new Blob([b], { type: 'image/webp' }))); }
      say?.(++got, n);
    }));
  }

  tex(file, { srgb = false, repeat = true } = {}) {
    if (!file) return null;
    let t = this.cache.get(file);
    if (t) return t;
    this.total++;
    const p = new Promise((res) => {
      t = this.loader.load(this.packed?.get(file) || BASE + 'tex/' + file, () => { this.done++; this.onProgress(this.done, this.total); res(); }, undefined, () => { console.warn('texture missing', file); this.done++; res(); });
    });
    this.pending.push(p);
    t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = this.aniso;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    this.cache.set(file, t);
    return t;
  }

  // the room's shared paint treatment; also used for anything modelled in code so it sits in the same picture
  ink(m) {
      m.onBeforeCompile = (sh) => { sh.uniforms.uBand = { value: m.userData.band ?? 0.7 }; sh.fragmentShader = 'uniform float uBand;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          #ifdef USE_MAP
          { vec3 soft = texture2D(map, vMapUv, 3.0).rgb; vec3 k = pow(mix(sampledDiffuseColor.rgb, soft, 0.75), vec3(0.72)); float l = dot(k, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(vec3(l), k, 1.3) * (diffuseColor.rgb / max(sampledDiffuseColor.rgb, vec3(1e-3))); }
          #endif`)
        .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );',
          `vec2 lpx = 1.6 / vec2(textureSize(lightMap, 0)); vec4 lightMapTexel = texture2D(lightMap, vLightMapUv) * 0.2;                 // the bake is grainy: a small tent filter takes the speckle out
           for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; lightMapTexel += texture2D(lightMap, vLightMapUv + vec2(cos(a), sin(a)) * lpx * (1.0 + float(i & 1))) * 0.1; }`))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.9, 0.75);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor *= 0.2;')
        .replace('#include <opaque_fragment>', `{ vec3 irr = outgoingLight / max(diffuseColor.rgb, vec3(0.03)); float l = max(dot(irr, vec3(0.3, 0.59, 0.11)), 1e-4); float s = log2(l) * 1.35 + 0.5;
            float qz = floor(s) + smoothstep(0.3, 0.7, fract(s)); outgoingLight *= mix(1.0, exp2((qz - 0.5) / 1.35) / l, uBand); }
          #include <opaque_fragment>`); };
      m.customProgramCacheKey = () => 'ink'; return m;
  }

  // PBR material from a d/n/a(/e) texture set
  pbr(d, { glass = false, normalScale = 1, env = 1 } = {}) {
    const m = new THREE.MeshStandardMaterial({ color: d.d ? 0xffffff : new THREE.Color(...(d.color || [0.6, 0.6, 0.6])), roughness: d.a ? 1 : d.rough ?? 0.7, metalness: d.a ? 1 : d.metal ?? 0 });
    if (d.d) m.map = this.tex(d.d, { srgb: true });
    if (d.n && this.quality !== 'low') { m.normalMap = this.tex(d.n); m.normalScale.setScalar(normalScale); }
    if (d.a) { const a = this.tex(d.a); m.roughnessMap = a; m.metalnessMap = a; m.aoMap = a; m.aoMapIntensity = 0.8; }
    if (d.e) { m.emissiveMap = this.tex(d.e, { srgb: true }); m.emissive.set(0xffffff); m.emissiveIntensity = 3; }
    if (d.alpha) { m.alphaTest = 0.5; m.side = THREE.DoubleSide; }
    // One look for the whole room, matched to the cel-shaded character: scans lose their photo grain (broad, lifted colour),
    // surfaces go matte, and the light falling on them is stepped into bands instead of a smooth gradient.
    if (d.alpha) m.userData.noInk = true;
    if (!(d.glass || glass) && !d.e) { m.normalScale.multiplyScalar(0.35); m.aoMapIntensity *= 0.5; this.ink(m); }
    if (d.glass || glass) { m.transparent = true; m.opacity = 0.42; m.roughness = 0.08; m.metalness = 0; m.roughnessMap = m.metalnessMap = m.aoMap = null; m.depthWrite = false; }
    m.envMapIntensity = env;
    return m;
  }

  async load() {
    await MeshoptDecoder.ready;
    const [pj, rj] = await Promise.all([fetch(BASE + 'props.json').then((r) => r.json()), fetch(BASE + 'room.json').then((r) => r.json())]);
    const pdata = b64(pj.data); delete pj.data;
    for (const cls of ['wood', 'solid', 'ceramic']) {
      this.inner[cls] = this.pbr({ d: `inner_${cls}_d.webp`, n: `inner_${cls}_n.webp`, rough: cls === 'ceramic' ? 0.75 : 0.9 });
      this.inner[cls].roughness = cls === 'ceramic' ? 0.7 : 0.92; this.inner[cls].metalness = 0;
    }
    this.inner.none = new THREE.MeshStandardMaterial({ color: 0x1c1b1a, roughness: 0.9 });
    for (const [key, m] of Object.entries(pj.props)) {
      const s = decode(pdata, m);
      const pos = new THREE.BufferAttribute(s.pos, 3), nor = new THREE.BufferAttribute(s.nor, 3, true), uv = new THREE.BufferAttribute(s.uv, 2);
      const thin = ['shell', 'glass', 'card'].includes(m.cls);
      const def = { key, ...m, attr: { pos, nor, uv }, idx: s.idx, thin, materials: null, _mats: m.mats, size: new THREE.Vector3(...m.ext), min: new THREE.Vector3(...m.mn) };
      for (const p of def.pieces) {
        p.c = new THREE.Vector3(...p.c); p.box = new THREE.Box3(new THREE.Vector3(...p.mn), new THREE.Vector3(...p.mx));
        p.hull = new Float32Array(p.hull.flat()); p.dim = p.box.getSize(new THREE.Vector3());
      }
      // structural parts and which of them touch
      def.parts = Array.from({ length: m.nparts }, () => ({ pieces: [], box: new THREE.Box3(), vol: 0 }));
      def.pieces.forEach((p, i) => { const part = def.parts[p.part]; part.pieces.push(i); part.box.union(p.box); part.vol += p.vol; });
      def.parts = def.parts.filter((p) => p.pieces.length);
      def.parts.forEach((p, i) => { p.i = i; for (const k of p.pieces) def.pieces[k].part = i; p.link = []; });
      const g = 0.012;
      for (const a of def.parts) for (const b of def.parts) {
        if (a.i >= b.i) continue;
        if (a.box.min.x - g <= b.box.max.x && b.box.min.x - g <= a.box.max.x && a.box.min.y - g <= b.box.max.y && b.box.min.y - g <= a.box.max.y && a.box.min.z - g <= b.box.max.z && b.box.min.z - g <= a.box.max.z) { a.link.push(b.i); b.link.push(a.i); }
      }
      this.props[key] = def;
    }
    const rdata = b64(rj.data); delete rj.data;
    for (const m of Object.values(rj.meshes)) m.streams = decode(rdata, m, true);
    this.room = rj;
  }

  // materials are made on first use so that only textures of props in the level get fetched
  materials(def) {
    if (def.materials) return def.materials;
    const list = def._mats.map((d) => this.pbr(d, { glass: def.cls === 'glass' }));
    if (def.thin) for (const m of list) m.side = THREE.DoubleSide;
    if (def.cls === 'glass') for (const m of list) { m.opacity = 0.78; m.depthWrite = true; m.color.set(0x8fb89a); }
    list.push(this.inner[def.cls] || this.inner.none);
    return (def.materials = list);
  }

  ready() { return Promise.all(this.pending); }
}
