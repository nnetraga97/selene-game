import * as THREE from 'three';

// three flat tones with a cool-violet shadow, like cel paint: shadow, a narrow half-tone, light
const R = [150, 132, 170], M = [212, 200, 226], L = [255, 255, 255];
const ramp = new THREE.DataTexture(new Uint8Array([R, R, R, R, M, L, L, L].flatMap((c) => [...c, 255])), 8, 1, THREE.RGBAFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;

// hard rim light on edges that face up and away, plus a hard highlight on glossy parts (the key light rides with the camera)
// uTint: colour of the light where the character stands (set by the game each frame); uRim: colour of the back light
export const toonUniforms = { uTint: { value: new THREE.Color(1, 1, 1) }, uRim: { value: new THREE.Color(1, 1, 1) } };
function stylise(m, gloss, cap = 0) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uTint = toonUniforms.uTint; s.uniforms.uRim = toonUniforms.uRim;
    s.fragmentShader = 'uniform vec3 uTint; uniform vec3 uRim;\n' + s.fragmentShader;
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      ${cap ? `outgoingLight = min(outgoingLight, diffuseColor.rgb * ${cap.toFixed(2)});` : ''}
      vec3 tn = normalize(normal), tv = normalize(vViewPosition);
      float rim = (1.0 - clamp(dot(tn, tv), 0.0, 1.0)) * smoothstep(-0.15, 0.55, tn.y + tn.x * 0.35);
      outgoingLight *= uTint;
      outgoingLight += diffuseColor.rgb * uRim * step(0.6, rim) * 0.34;
      float sp = dot(tn, normalize(normalize(vec3(-0.45, 0.65, 0.6)) + tv));
      outgoingLight += vec3(1.0, 0.97, 0.9) * step(${(1 - 0.05 * gloss).toFixed(3)}, sp) * ${(0.55 * Math.min(gloss, 1)).toFixed(2)};
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'toon' + gloss + '/' + cap;
}

// cap: upper bound on lit colour as a multiple of the painted colour, for scenes with many bright lights
export function toonify(root, { outline = 0.0035, cap = 0 } = {}) {
  const outlines = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline) return;
    const src = o.material;
    const m = new THREE.MeshToonMaterial({ color: src.color, map: src.map, gradientMap: ramp, side: src.side,
      emissive: src.emissive, emissiveIntensity: src.emissiveIntensity, emissiveMap: src.emissiveMap });
    m.name = src.name;
    stylise(m, src.roughness < 0.4 ? 1 : src.roughness < 0.56 ? 0.6 : 0, cap);
    o.material = m;
    if (o.userData.noOutline || /Whisker/.test(o.name) || new URLSearchParams(location.search).get('nohull')?.split(',').includes(o.name)) return;
    const hasCol = !!o.geometry.attributes.color;
    const om = new THREE.MeshBasicMaterial({ color: 0x150a22, side: THREE.BackSide });
    om.onBeforeCompile = (s) => {
      s.uniforms.uThick = { value: outline * (o.userData.outlineScale ?? 1) };
      s.vertexShader = 'uniform float uThick;\n' + (hasCol ? 'attribute vec4 color;\nvarying float vOutline;\n' : '') + s.vertexShader
        // push out after skinning, in real units: compressed meshes store positions in a quantised space
        .replace(o.isSkinnedMesh ? '#include <skinning_vertex>' : '#include <begin_vertex>', (m0) => m0 + '\ntransformed += normalize(' + (o.isSkinnedMesh ? 'objectNormal' : 'normal') + ') * uThick;' + (hasCol ? '\nvOutline = color.r;' : ''));
      if (hasCol) s.fragmentShader = 'varying float vOutline;\n' + s.fragmentShader.replace('void main() {', 'void main() {\nif (vOutline < 0.98) discard;');
    };
    const hull = o.isSkinnedMesh ? new THREE.SkinnedMesh(o.geometry, om) : new THREE.Mesh(o.geometry, om);
    if (o.isSkinnedMesh) hull.bind(o.skeleton, o.bindMatrix);
    hull.userData.isOutline = true; hull.frustumCulled = false; o.frustumCulled = false;
    outlines.push([o, hull]);
  });
  for (const [o, hull] of outlines) o.add(hull);
}
