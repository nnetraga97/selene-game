import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { loadModel } from '../model.js';
import { toonify, toonUniforms } from '../toon.js';
import { Assets } from './assets.js';
import { World } from './world.js';
import { Fx } from './fx.js';
import { buildLevel } from './level.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { buildObjective } from './objective.js';

const q = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const coarse = matchMedia('(pointer: coarse)').matches;
let quality = q.get('q') || (coarse || Math.min(innerWidth, innerHeight) < 520 ? 'low' : 'high');
const say = (t) => { $('go').textContent = t; };
const nextFrame = () => new Promise((r) => setTimeout(r, 0));
const clamp = THREE.MathUtils.clamp, ease = (x) => x * x * (3 - 2 * x);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: q.has('shot') });
let pixelRatio = Math.min(devicePixelRatio, quality === 'low' ? 1.25 : 1.5);
renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
document.body.insertBefore(renderer.domElement, document.body.firstChild);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x2a1c18); scene.fog = new THREE.FogExp2(0xd99a78, 0.008);
const FOV = 56, camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 0.08, 700);

say('Loading physics…'); await RAPIER.init();
say('Unpacking the loft…');
const assets = new Assets(renderer, quality);
{ const packs = +(document.querySelector('meta[name="texture-packs"]')?.content || 0); if (packs) { say('Unpacking textures…'); await assets.unpack(packs, (d, t) => say(`Unpacking textures… ${d} / ${t}`)); } }
await assets.load();
const fx = new Fx(scene);
const world = new World(RAPIER, scene, assets, fx, { maxDebris: quality === 'low' ? 170 : 400 });
say('Raising the roof…'); await nextFrame();
const level = buildLevel(scene, world, assets, fx, quality);
const P = level.plan, [X0, X1, Z0, Z1] = P.bay;
// dusk sky fill for everything that is not baked: props and the tiger
const hemi = new THREE.HemisphereLight(0x8fb0cc, 0xc98a5a, 0.55); scene.add(hemi);
const ui = $('ui');
const objective = buildObjective({ scene, world, fx, level, ui: { root: ui, obj: $('obj'), shells: $('shells'), label: $('label'), toast: $('toast'), prompt: $('prompt'), end: $('end'), time: $('etime'), broken: $('ebroken'), of: $('eof'), lit: $('elit') } });
objective.populate(level.populate()); world.settle();
assets.onProgress = (d, t) => say(`Loading textures… ${Math.round(100 * d / t)}%`);
await assets.ready();
// reflections come from the room itself
{
  const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType }), cc = new THREE.CubeCamera(0.1, 400, rt); cc.position.set(0, 1.9, 0.5); camera.position.set(0, 2, 0);
  scene.updateMatrixWorld(true); level.update(0, 0); cc.update(renderer, scene);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromCubemap(rt.texture).texture; scene.environmentIntensity = 0.55; rt.dispose(); pm.dispose();
}
say('Waking the tiger…');
const gltf = await loadModel();
toonify(gltf.scene, { cap: 1.0 });
gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = !o.userData.isOutline; o.receiveShadow = !o.userData.isOutline; } });
toonUniforms.uRim.value.setRGB(1.9, 1.15, 0.6);
scene.add(gltf.scene);
const player = new Player(gltf, world, fx, level.spawn, level.spawnYaw); objective.bind(player);
const input = new Input(renderer.domElement, { root: ui, stick: $('stick'), knob: $('knob') });
const idle = { axis: () => ({ x: 0, y: 0 }), sprint: false, take: () => false, keys: new Set(), pressed: new Set() };
let started = q.has('auto'), introT = started ? 9 : 0;
input.onFirst = () => { if (started) return; started = true; $('gate').classList.add('off'); ui.classList.remove('pre'); objective.begin(); input.pressed.clear(); };
world.onDetonate = (p) => { const d = p.distanceTo(player.pos); fx.shake(Math.max(0, 0.6 - d * 0.06)); };

// the tiger's contact shadow: the bake cannot see him, so a soft blob keeps his feet on the boards out of the sun
const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uA: { value: 0.5 } }, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'uniform float uA; varying vec2 vUv; void main(){ float d=length(vUv-0.5)*2.0; float a=pow(max(0.0,1.0-d),1.6); gl_FragColor=vec4(0.16,0.07,0.1,a*uA); }' }));
blob.rotation.x = -Math.PI / 2; blob.renderOrder = 3; scene.add(blob);
const DOWN = { x: 0, y: -1, z: 0 };
function ground() {
  const p = gltf.scene.position, hit = world.world.castRay(new RAPIER.Ray({ x: p.x, y: p.y + 0.5, z: p.z }, DOWN), 6, true, undefined, undefined, player.collider);
  if (!hit) { blob.visible = false; return; }
  const d = (hit.timeOfImpact ?? hit.toi) - 0.5, k = clamp(1 - d / 2.2, 0, 1); blob.visible = true;
  blob.position.set(p.x, p.y - d + 0.012, p.z); blob.scale.setScalar(0.95 + d * 0.5); blob.material.uniforms.uA.value = 0.62 * k * k;
  // colour of the light where he stands: warm lantern dusk inside, full sunset on the jetty
  const out = clamp((Z0 + 0.4 - p.z) / 1.6, 0, 1), t = toonUniforms.uTint.value; t.setRGB(0.93 + 0.17 * out, 0.86 + 0.1 * out, 0.84 + 0.0 * out);
}

// post
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality === 'low' ? 0 : 4 }));
composer.setPixelRatio(pixelRatio); composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
let gtao = null;
if (quality === 'high' && !q.has('noao')) { gtao = new GTAOPass(scene, camera, innerWidth, innerHeight); gtao.blendIntensity = 0.8; gtao.updateGtaoMaterial({ radius: 0.4, distanceExponent: 1.2, thickness: 1.2, scale: 1.1, samples: 8 }); composer.addPass(gtao); }
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.34, 0.6, 0.92); composer.addPass(bloom);
composer.addPass(new OutputPass());
// one grade over everything: teal into the shadows, peach into the lights, a soft vignette
const grade = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uHit: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uT; uniform float uHit; varying vec2 vUv;
    void main(){ vec2 d=vUv-0.5; float r=length(d); vec2 o=d*r*uHit*0.011;
      vec3 c=vec3(texture2D(tDiffuse,vUv+o).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-o).b);
      float l=dot(c,vec3(0.299,0.587,0.114));
      c=mix(c,c*vec3(0.86,1.0,1.1),(1.0-smoothstep(0.0,0.42,l))*0.55); c=mix(c,c*vec3(1.06,1.0,0.9),smoothstep(0.5,1.0,l)*0.6);
      c=mix(vec3(l),c,1.1); c=(c-0.5)*1.05+0.5;
      c*=mix(0.7,1.0,smoothstep(0.9,0.3,r));
      float n=fract(sin(dot(vUv*vec2(1733.0,977.0)+uT,vec2(12.9898,78.233)))*43758.5453); c+=(n-0.5)*0.014; gl_FragColor=vec4(c,1.0); }` });
composer.addPass(grade);

// camera rig
const cam = { yaw: level.spawnYaw - Math.PI, pitch: 0.16, dist: 3.6, pos: new THREE.Vector3(level.spawn.x, level.spawn.y + 1.45, level.spawn.z), fwd: new THREE.Vector3(), t: 0, cineK: 0, endT: 0 };
const tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), tv3 = new THREE.Vector3(), gp = new THREE.Vector3(), gl = new THREE.Vector3(), cl = new THREE.Vector3();
const INTRO = { pos: new THREE.Vector3(4.7, 2.35, 4.3), look: new THREE.Vector3(-0.6, 1.25, -1.6) };
function updateCamera(dt, real) {
  const frozen = !started || objective.phase === 'opening' || objective.phase === 'done';
  const l = input.look(); if (!frozen) { cam.yaw -= l.x * 0.0024; cam.pitch = clamp(cam.pitch + l.y * 0.002, -0.55, 1.15); cam.dist = clamp(cam.dist + l.zoom * 0.35, 1.8, 5.5); }
  const cp = Math.cos(cam.pitch); cam.fwd.set(-Math.sin(cam.yaw) * cp, -Math.sin(cam.pitch), -Math.cos(cam.yaw) * cp);
  const right = tv.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  const target = tv2.copy(gltf.scene.position); target.y += 1.42; target.addScaledVector(right, 0.34);
  cam.pos.lerp(target, 1 - Math.exp(-real * 16));
  let d = cam.dist; const dir = tv3.copy(cam.fwd).multiplyScalar(-1);
  const hit = world.world.castRay(new RAPIER.Ray(cam.pos, dir), d + 0.3, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
  if (hit) d = Math.max(0.5, Math.min(d, (hit.timeOfImpact ?? hit.toi) - 0.25));
  gp.copy(cam.pos).addScaledVector(dir, d); gl.copy(gp).add(cam.fwd);
  gltf.scene.visible = d > 0.7 || frozen;                         // squeezed against a wall: do not fill the screen with his back
  cam.t += real;
  // authored shots take the camera over and hand it back: the title, the doors opening, the ending
  const C = objective.cine; let k = 0, cpos = null;
  if (!started || introT < 1.6) { if (started) introT += real; k = 1 - ease(clamp(introT / 1.6, 0, 1)); cpos = tv.copy(INTRO.pos); cpos.x += Math.sin(cam.t * 0.16) * 0.35; cpos.y += Math.sin(cam.t * 0.11) * 0.08; cl.copy(INTRO.look); }
  else if (C.t < C.dur + 0.9) { k = ease(clamp(C.t / 0.9, 0, 1)) * (1 - ease(clamp((C.t - C.dur) / 0.9, 0, 1))); cpos = tv.copy(C.pos); cpos.z += C.t * 0.12; cl.copy(C.look); }
  else if (objective.phase === 'done') { cam.endT += real; k = ease(clamp(cam.endT / 2.5, 0, 1)); const p = gltf.scene.position; cpos = tv.set(p.x - 0.5, p.y + 1.25 + cam.endT * 0.04, p.z + 3.3 + cam.endT * 0.08); cl.set(p.x - 1.5, p.y + 1.35, p.z - 4); }
  else cam.endT = 0;
  if (cpos) { gp.lerp(cpos, k); gl.lerp(cl, k); }
  camera.position.copy(gp);
  const s = fx.trauma * fx.trauma;
  camera.position.x += Math.sin(cam.t * 47) * 0.07 * s; camera.position.y += Math.sin(cam.t * 61 + 1) * 0.07 * s; camera.position.z += Math.sin(cam.t * 53 + 2) * 0.05 * s;
  camera.lookAt(gl); camera.rotateZ(Math.sin(cam.t * 39) * 0.025 * s);
  const fov = FOV + (player.speed > 4.2 ? 4 : 0) - 8 * (cpos ? k : 0) * (started && objective.phase !== 'done' ? 1 : 0.4); if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, real * 5); camera.updateProjectionMatrix(); }
  grade.uniforms.uHit.value = s * 1.1; grade.uniforms.uT.value = cam.t % 10;
}

const mark = $('mark'), mv = new THREE.Vector3();
function marker() {
  const e = player.target; let on = false;
  if (e && !e.dead && started && objective.phase !== 'opening' && objective.phase !== 'done') { world.position(e, mv); mv.y += Math.min(0.5, e.radius * 0.5); mv.project(camera); if (mv.z < 1 && Math.abs(mv.x) < 0.95 && Math.abs(mv.y) < 0.95) { on = true; mark.style.transform = `translate(${((mv.x + 1) * innerWidth / 2).toFixed(1)}px,${((1 - mv.y) * innerHeight / 2).toFixed(1)}px)`; } }
  if (on !== marker.on) { marker.on = on; mark.style.opacity = on ? 1 : 0; }
}
function reset() { world.clear(); for (const d of fx.decals) d.visible = false; objective.populate(level.populate()); world.settle(); player.reset(); cam.yaw = level.spawnYaw - Math.PI; cam.pitch = 0.16; cam.endT = 0; if (started) objective.begin(); }

// viewing mode: the room holds still and the camera flies free
const photo = { on: false, pos: new THREE.Vector3(), yaw: 0, pitch: 0, fov: FOV };
function togglePhoto() {
  photo.on = !photo.on; ui.classList.toggle('photo', photo.on); input.pressed.clear();
  if (photo.on) { photo.pos.copy(camera.position); photo.yaw = cam.yaw; photo.pitch = cam.pitch; photo.fov = FOV; gltf.scene.visible = true; mark.style.opacity = 0; marker.on = false; }
  else { camera.fov = FOV; camera.updateProjectionMatrix(); }
}
function photoStep(real) {
  const l = input.look(), ax = input.axis(); photo.yaw -= l.x * 0.0022; photo.pitch = clamp(photo.pitch + l.y * 0.002, -1.45, 1.45); photo.fov = clamp(photo.fov + l.zoom * 3, 18, 95);
  const cp = Math.cos(photo.pitch), f = tv.set(-Math.sin(photo.yaw) * cp, -Math.sin(photo.pitch), -Math.cos(photo.yaw) * cp), r = tv2.set(Math.cos(photo.yaw), 0, -Math.sin(photo.yaw));
  const sp = (input.sprint ? 9 : 3.5) * real, up = (input.keys.has('Space') || input.keys.has('KeyE') ? 1 : 0) - (input.keys.has('KeyC') || input.keys.has('KeyQ') ? 1 : 0);
  photo.pos.addScaledVector(f, ax.y * sp).addScaledVector(r, ax.x * sp); photo.pos.y += up * sp;
  photo.pos.x = clamp(photo.pos.x, X0 - 6, X1 + 6); photo.pos.z = clamp(photo.pos.z, Z0 - 14, Z1 - 0.3); photo.pos.y = clamp(photo.pos.y, -0.6, 8);
  camera.position.copy(photo.pos); camera.lookAt(tv3.copy(photo.pos).add(f)); if (camera.fov !== photo.fov) { camera.fov = photo.fov; camera.updateProjectionMatrix(); }
  for (const k of [...input.pressed]) if (k !== 'photo') input.pressed.delete(k);
  const scale = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360); simTime += real * 0.25; level.update(0, simTime, scale); fx.update(0, real, scale); grade.uniforms.uHit.value = 0;
}
let acc = 0, simTime = 0;
function step(real) {
  input.poll(real);
  if (input.take('photo') && started) togglePhoto();
  if (photo.on) { photoStep(real); return; }
  if (input.take('reset') && started) reset();
  if (input.take('help')) ui.classList.toggle('help');
  const dt = real * fx.timeScale; simTime += dt;
  const live = started && introT > 0.5 && objective.phase !== 'opening' && objective.phase !== 'done';
  if (!live) input.pressed.clear(); else objective.seen(input.pressed);
  player.control(live ? input : idle, cam.yaw, dt);
  acc = Math.min(acc + dt, 0.1);
  while (acc >= world.h) { player.tick(world.h); world.tick(); acc -= world.h; }
  const alpha = acc / world.h;
  world.sync(alpha, dt);
  tv.copy(cam.fwd); player.frame(dt, alpha, tv);
  ground();
  const scale = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360);
  objective.update(dt, real, live ? input : idle, scale);
  level.update(dt, simTime, scale);
  updateCamera(dt, real);
  fx.update(dt, real, scale);
  marker();
}

// if the frame rate cannot hold, shed the costly passes first, then resolution
let slow = 0, frames = 0, level2 = 0;
function adapt(real) {
  frames++; if (frames < 120 || q.has('q')) return;
  slow = slow * 0.97 + (real > 0.03 ? 1 : 0) * 0.03;
  if (slow > 0.6 && level2 < 3) { slow = 0; frames = 60; level2++;
    if (level2 === 1 && gtao) gtao.enabled = false; else if (level2 <= 2) { pixelRatio = Math.max(1, pixelRatio * 0.75); renderer.setPixelRatio(pixelRatio); composer.setPixelRatio(pixelRatio); composer.setSize(innerWidth, innerHeight); } else { level.sun.shadow.mapSize.set(1024, 1024); level.sun.shadow.map?.dispose(); level.sun.shadow.map = null; bloom.enabled = false; } }
}

const clock = new THREE.Clock();
function frame() {
  const real = Math.min(clock.getDelta(), 0.05);
  step(real); adapt(real);
  composer.render(real);
  window.__ready = true;
  if (!q.has('manual')) requestAnimationFrame(frame);
}
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
$('go').classList.add('ready'); say(coarse ? 'Touch to begin' : 'Click or press any key');
if (started) { $('gate').classList.add('off'); ui.classList.remove('pre'); objective.begin(); }
Object.assign(window, { __game: { objective, photo, world, player, fx, input, cam, level, scene, camera, renderer, composer, step, reset, hemi, grade, bloom, render: () => composer.render(1 / 60), THREE } });
frame();
