import * as THREE from 'three';

// two flat tones with a cool-violet shadow, like cel paint
const ramp = new THREE.DataTexture(new Uint8Array([150, 132, 170, 255, 150, 132, 170, 255, 255, 255, 255, 255, 255, 255, 255, 255]), 4, 1, THREE.RGBAFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;

export function toonify(root, { outline = 0.0035 } = {}) {
  const outlines = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline) return;
    const src = o.material;
    const m = new THREE.MeshToonMaterial({ color: src.color, map: src.map, gradientMap: ramp, side: src.side,
      emissive: src.emissive, emissiveIntensity: src.emissiveIntensity, emissiveMap: src.emissiveMap });
    m.name = src.name;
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
