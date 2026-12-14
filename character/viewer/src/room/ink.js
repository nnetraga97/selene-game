// Ink lines on the environment, so the room is drawn with the same hand as the character: one normal + depth
// buffer per frame (shared with the ambient occlusion pass), edges found where depth bends or normals turn.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export class InkPass extends Pass {
  constructor(scene, camera, w, h) {
    super(); this.scene = scene; this.camera = camera; this.frame = 0;
    this.depthTexture = new THREE.DepthTexture(); this.depthTexture.format = THREE.DepthStencilFormat; this.depthTexture.type = THREE.UnsignedInt248Type;
    this.target = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType, depthTexture: this.depthTexture });
    this.normalTexture = this.target.texture;
    this.normalMat = new THREE.MeshNormalMaterial(); this.normalMat.blending = THREE.NoBlending;
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null }, tDepth: { value: this.depthTexture }, tNormal: { value: this.normalTexture }, uPx: { value: new THREE.Vector2(1 / w, 1 / h) }, uNear: { value: camera.near }, uFar: { value: camera.far }, uK: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse,tDepth,tNormal; uniform vec2 uPx; uniform float uNear,uFar,uK; varying vec2 vUv;
        float lin(vec2 uv){ float z=texture2D(tDepth,uv).x*2.0-1.0; return 2.0*uNear*uFar/(uFar+uNear-z*(uFar-uNear)); }
        vec3 nrm(vec2 uv){ return texture2D(tNormal,uv).xyz*2.0-1.0; }
        void main(){ vec4 c=texture2D(tDiffuse,vUv); float d=lin(vUv); vec2 o=uPx*1.25;
          float dl=lin(vUv-vec2(o.x,0.0)),dr=lin(vUv+vec2(o.x,0.0)),du=lin(vUv+vec2(0.0,o.y)),dd=lin(vUv-vec2(0.0,o.y));
          float de=(abs(dl+dr-2.0*d)+abs(du+dd-2.0*d))/d;                       // flat surfaces at any angle give zero
          vec3 n=nrm(vUv); float ne=max(max(1.0-dot(n,nrm(vUv-vec2(o.x,0.0))),1.0-dot(n,nrm(vUv+vec2(o.x,0.0)))),max(1.0-dot(n,nrm(vUv+vec2(0.0,o.y))),1.0-dot(n,nrm(vUv-vec2(0.0,o.y)))));
          float e=max(smoothstep(0.012,0.04,de),smoothstep(0.35,0.8,ne)*0.8); e*=min(min(texture2D(tNormal,vUv).a,texture2D(tNormal,vUv-vec2(o.x,0.0)).a),min(min(texture2D(tNormal,vUv+vec2(o.x,0.0)).a,texture2D(tNormal,vUv+vec2(0.0,o.y)).a),texture2D(tNormal,vUv-vec2(0.0,o.y)).a));
          e*=smoothstep(34.0,9.0,d)*uK;                                              // lines thin out with distance instead of turning to noise
          gl_FragColor=vec4(mix(c.rgb,c.rgb*vec3(0.13,0.1,0.15),e*0.82),c.a); }` });
    this.quad = new FullScreenQuad(this.mat); this.hidden = []; this.cut = []; this.masks = new Map();
  }
  setSize(w, h) { this.target.setSize(w, h); this.mat.uniforms.uPx.value.set(1 / w, 1 / h); }
  // anything see-through or not a surface (glow planes, particles, wires, labels) must not draw a line
  // cut-out surfaces (foliage, wreaths) are drawn into the buffer with their own alpha and flagged, so nothing behind them inks through
  mask(m) { let k = this.masks.get(m); if (!k) { k = new THREE.MeshBasicMaterial({ map: m.map, alphaTest: m.alphaTest, side: m.side, blending: THREE.NoBlending }); k.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor = vec4(0.5, 0.5, 1.0, 0.0);'); }; this.masks.set(m, k); } return k; }
  sweep() { this.hidden.length = 0; this.cut.length = 0; this.scene.traverse((o) => { if (o.isMesh && o.visible && o.material && !o.isInstancedMesh && !o.isSkinnedMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; if (ms.some((x) => x.alphaTest > 0 && x.map) && ms.every((x) => !x.transparent)) { o.layers.enable(5); this.cut.push(o); } } const m = o.material; if ((o.isPoints || o.isLine || o.isSprite || (o.isMesh && m && (m.transparent || m.alphaTest > 0 || m.blending === THREE.AdditiveBlending || m.userData?.noInk || (Array.isArray(m) && m.some((x) => x.alphaTest > 0 || x.transparent))))) && o.visible) this.hidden.push(o); }); }
  render(renderer, writeBuffer, readBuffer) {
    if (this.frame++ % 20 === 0) this.sweep();
    const hid = this.hidden.filter((o) => o.visible); for (const o of hid) o.visible = false;
    const bg = this.scene.background, ov = this.scene.overrideMaterial, rt = renderer.getRenderTarget(), sh = renderer.shadowMap.autoUpdate;
    this.scene.background = null; this.scene.overrideMaterial = this.normalMat; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target); renderer.setClearColor(0x7777ff, 1); renderer.clear(); renderer.render(this.scene, this.camera);
    if (this.cut.length) { const lm = this.camera.layers.mask, ac = renderer.autoClear, keep = []; this.scene.overrideMaterial = null; renderer.autoClear = false; this.camera.layers.set(5);
      for (const o of this.cut) { if (!hid.includes(o)) continue; keep.push([o, o.material]); o.material = Array.isArray(o.material) ? o.material.map((x) => this.mask(x)) : this.mask(o.material); o.visible = true; }
      renderer.render(this.scene, this.camera); for (const [o, m] of keep) { o.material = m; o.visible = false; } this.camera.layers.mask = lm; renderer.autoClear = ac; }
    this.scene.background = bg; this.scene.overrideMaterial = ov; renderer.shadowMap.autoUpdate = sh; for (const o of hid) o.visible = true;
    this.mat.uniforms.tDiffuse.value = readBuffer.texture; this.mat.uniforms.uNear.value = this.camera.near; this.mat.uniforms.uFar.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer); renderer.setRenderTarget(rt);
  }
}
