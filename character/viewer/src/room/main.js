import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { loadModel } from '../model.js';
import { toonify } from '../toon.js';
import { Assets } from './assets.js';
import { World } from './world.js';
import { Fx } from './fx.js';
import { buildLevel } from './level.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { buildHideout } from './hideout.js';
import { buildHub } from './hub.js';
import { InkPass } from './ink.js';

const q = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const coarse = matchMedia('(pointer: coarse)').matches;
let quality = q.get('q') || (coarse || Math.min(innerWidth, innerHeight) < 520 ? 'low' : 'high');
const say = (t) => { $('go').textContent = t; };
const nextFrame = () => new Promise((r) => setTimeout(r, 0));

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: q.has('shot') });
let pixelRatio = Math.min(devicePixelRatio, quality === 'low' ? 1.25 : 1.5);
renderer.setPixelRatio(pixelRatio); renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.92;
document.body.insertBefore(renderer.domElement, document.body.firstChild);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x14181b); scene.fog = new THREE.FogExp2(0x1a2430, 0.026);
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.08, 60);

say('Loading physics…'); await RAPIER.init();
say('Unpacking the room…');
const assets = new Assets(renderer, quality);
{ const packs = +(document.querySelector('meta[name="texture-packs"]')?.content || 0); if (packs) { say('Unpacking textures…'); await assets.unpack(packs, (d, t) => say(`Unpacking textures… ${d} / ${t}`)); } }
await assets.load();
const fx = new Fx(scene);
const world = new World(RAPIER, scene, assets, fx, { maxDebris: quality === 'low' ? 170 : 400 });
say('Building the room…'); await nextFrame();
const level = buildLevel(scene, world, assets, fx, quality);
const hideout = buildHideout({ scene, camera, renderer, world, assets, fx, level, quality, ui: { tasks: $('tasks'), count: $('tcount'), toast: $('toast'), nums: $('nums'), juggle: $('juggle'), over: $('over') } });
level.populate(); hideout.populate(); world.settle();
assets.onProgress = (d, t) => say(`Loading textures… ${Math.round(100 * d / t)}%`);
await assets.ready();
// reflections come from the room itself
{
  const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType }), cc = new THREE.CubeCamera(0.1, 40, rt); cc.position.set(0, 2.3, 0.5); camera.position.set(0, 2, 0);
  scene.updateMatrixWorld(true); level.update(0, 0); cc.update(renderer, scene);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromCubemap(rt.texture).texture; scene.environmentIntensity = 0.5; rt.dispose(); pm.dispose();
}
say('Waking the tiger…');
const gltf = await loadModel();
toonify(gltf.scene, { cap: 1.0 });
gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = !o.userData.isOutline; o.receiveShadow = false; } });
scene.add(gltf.scene);
const player = new Player(gltf, world, fx, level.spawn); hideout.bind(player);
const input = new Input(renderer.domElement, { root: $('ui'), stick: $('stick'), knob: $('knob') });
input.onFirst = () => { $('gate').classList.add('off'); };
world.onDetonate = (p) => { const d = p.distanceTo(player.pos); fx.shake(Math.max(0, 0.6 - d * 0.06)); };

// post
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality === 'low' ? 0 : 4 }));
composer.setPixelRatio(pixelRatio); composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bufW = () => Math.round(innerWidth * pixelRatio), bufH = () => Math.round(innerHeight * pixelRatio);
const ink = new InkPass(scene, camera, bufW(), bufH());
composer.addPass(ink);
let gtao = null;
if (quality === 'high' && !q.has('noao')) { gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
  // it reads the ink pass's normal + depth buffer instead of drawing the room a second time
  gtao._renderGBuffer = false; gtao.depthTexture = ink.depthTexture; gtao.normalTexture = ink.normalTexture; for (const m of [gtao.gtaoMaterial, gtao.pdMaterial]) { m.uniforms.tNormal.value = ink.normalTexture; m.uniforms.tDepth.value = ink.depthTexture; }
  gtao.blendIntensity = 0.85; gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.2, thickness: 1.2, scale: 1.1, samples: 8 }); composer.addPass(gtao); }
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.55, 0.95); composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uHit: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; uniform float uT; uniform float uHit; varying vec2 vUv; void main(){ vec2 d=vUv-0.5; float r=length(d); vec2 o=d*r*uHit*0.011; vec4 c=vec4(texture2D(tDiffuse,vUv+o).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-o).b,1.0); float lu=dot(c.rgb,vec3(0.3,0.59,0.11)); c.rgb=mix(vec3(lu),c.rgb,1.12); c.rgb*=mix(vec3(0.86,0.97,1.1),vec3(1.06,1.0,0.92),smoothstep(0.12,0.7,lu)); c.rgb=mix(c.rgb,c.rgb*c.rgb*(3.0-2.0*c.rgb),0.35); c.rgb*=mix(0.62,1.0,smoothstep(0.86,0.28,r)); float n=fract(sin(dot(vUv*vec2(1733.0,977.0)+uT,vec2(12.9898,78.233)))*43758.5453); c.rgb+=(n-0.5)*0.022; gl_FragColor=c; }' });
composer.addPass(grade);

// camera rig
const cam = { yaw: 0, pitch: 0.1, dist: 3.5, pos: new THREE.Vector3(level.spawn.x, 1.45, level.spawn.z), fwd: new THREE.Vector3(), t: 0 };
const tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), tv3 = new THREE.Vector3();
const CAM_BALL = new RAPIER.Ball(0.24), CAM_ROT = { x: 0, y: 0, z: 0, w: 1 };
function updateCamera(dt, real) {
  const l = input.look(); cam.yaw -= l.x * 0.0024; cam.pitch = THREE.MathUtils.clamp(cam.pitch + l.y * 0.002, -0.55, 1.15); cam.dist = THREE.MathUtils.clamp(cam.dist + l.zoom * 0.35, 1.8, 5.5);
  const cp = Math.cos(cam.pitch); cam.fwd.set(-Math.sin(cam.yaw) * cp, -Math.sin(cam.pitch), -Math.cos(cam.yaw) * cp);
  const right = tv.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  const target = tv2.copy(gltf.scene.position); target.y += 1.42; target.addScaledVector(right, 0.34);
  cam.pos.lerp(target, 1 - Math.exp(-real * 16));
  let d = cam.dist; const dir = tv3.copy(cam.fwd).multiplyScalar(-1);
  // a ball swept back from the shoulder, against walls and fixtures only: the lens never sits inside a pillar or peeks through a wall
  const hit = world.world.castShape(cam.pos, CAM_ROT, dir, CAM_BALL, 0, d, true, undefined, (15 << 16) | 1);
  if (hit) d = Math.max(0.45, Math.min(d, (hit.time_of_impact ?? hit.toi ?? d) - 0.05));
  camera.position.copy(cam.pos).addScaledVector(dir, d);
  gltf.scene.visible = d > 0.7;                                   // squeezed against a wall: do not fill the screen with his back
  cam.t += real; const s = fx.trauma * fx.trauma;
  camera.position.x += Math.sin(cam.t * 47) * 0.07 * s; camera.position.y += Math.sin(cam.t * 61 + 1) * 0.07 * s; camera.position.z += Math.sin(cam.t * 53 + 2) * 0.05 * s;
  camera.lookAt(tv.copy(camera.position).add(cam.fwd)); camera.rotateZ(Math.sin(cam.t * 39) * 0.025 * s);
  const fov = 58 + (player.speed > 4.2 ? 4 : 0); if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, real * 5); camera.updateProjectionMatrix(); }
  grade.uniforms.uHit.value = s * 1.1; grade.uniforms.uT.value = cam.t % 10;
}

const mark = $('mark'), mv = new THREE.Vector3();
function marker() {
  const e = player.target; let on = false;
  if (e && !e.dead) { world.position(e, mv); mv.y += Math.min(0.5, e.radius * 0.5); mv.project(camera); if (mv.z < 1 && Math.abs(mv.x) < 0.95 && Math.abs(mv.y) < 0.95) { on = true; mark.style.transform = `translate(${((mv.x + 1) * innerWidth / 2).toFixed(1)}px,${((1 - mv.y) * innerHeight / 2).toFixed(1)}px)`; } }
  if (on !== marker.on) { marker.on = on; mark.style.opacity = on ? 1 : 0; }
}
function reset() { world.clear(); for (const d of fx.decals) d.visible = false; level.populate(); hideout.populate(); hub.populate(); world.settle(); player.reset(); player.over = false; }
let shown = '';
function hud() { const s = `${world.stats.wrecked} / ${world.stats.total}`; if (s !== shown) { shown = s; $('score').textContent = s; $('sub').textContent = world.stats.wrecked >= world.stats.total && world.stats.total ? '· all of it, R resets' : 'wrecked'; $('bar').style.transform = `scaleX(${world.stats.total ? world.stats.wrecked / world.stats.total : 0})`; } }

// viewing mode: the room holds still and the camera flies free
const photo = { on: false, pos: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 58 };
function togglePhoto() {
  photo.on = !photo.on; $('ui').classList.toggle('photo', photo.on); for (const k of [...input.pressed]) input.pressed.delete(k);
  if (photo.on) { photo.pos.copy(camera.position); photo.yaw = cam.yaw; photo.pitch = cam.pitch; photo.fov = 58; gltf.scene.visible = true; mark.style.opacity = 0; marker.on = false; }
  else { camera.fov = 58; camera.updateProjectionMatrix(); }
}
function photoStep(real) {
  const l = input.look(), ax = input.axis(); photo.yaw -= l.x * 0.0022; photo.pitch = THREE.MathUtils.clamp(photo.pitch + l.y * 0.002, -1.45, 1.45); photo.fov = THREE.MathUtils.clamp(photo.fov + l.zoom * 3, 18, 95);
  const cp = Math.cos(photo.pitch), f = tv.set(-Math.sin(photo.yaw) * cp, -Math.sin(photo.pitch), -Math.cos(photo.yaw) * cp), r = tv2.set(Math.cos(photo.yaw), 0, -Math.sin(photo.yaw));
  const sp = (input.sprint ? 9 : 3.5) * real, up = (input.keys.has('Space') || input.keys.has('KeyE') ? 1 : 0) - (input.keys.has('KeyC') || input.keys.has('KeyQ') ? 1 : 0);
  photo.pos.addScaledVector(f, ax.y * sp).addScaledVector(r, ax.x * sp); photo.pos.y += up * sp;
  const P = level.room.plan; photo.pos.x = THREE.MathUtils.clamp(photo.pos.x, P.lounge[0] + 0.2, P.secret[1] - 0.2); photo.pos.z = THREE.MathUtils.clamp(photo.pos.z, P.bay[2] + 0.2, P.bay[3] - 0.2); photo.pos.y = THREE.MathUtils.clamp(photo.pos.y, 0.15, 5.0);
  camera.position.copy(photo.pos); camera.lookAt(tv3.copy(photo.pos).add(f)); if (camera.fov !== photo.fov) { camera.fov = photo.fov; camera.updateProjectionMatrix(); }
  for (const k of [...input.pressed]) if (k !== 'photo') input.pressed.delete(k);
  const scale = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360); simTime += real * 0.25; level.update(0, simTime); hideout.update(0, simTime, scale); fx.update(0, real, scale); grade.uniforms.uHit.value = 0;
}
let acc = 0, simTime = 0;
const IDLE = { axis: () => ({ x: 0, y: 0 }), sprint: false, take: () => false, keys: new Set(), pressed: new Set() };
const hub = buildHub({ scene, world, assets, fx, level, hideout, input, cam, reset, enterPhoto: () => { if (!photo.on) togglePhoto(); },
  ui: { toast: $('toast'), scrap: $('scrap'), prompt: $('prompt'), panel: $('panel'), mode: $('mode'), fade: $('fade') } });
hub.bind(player); reset();                 // lay the room out once everything that owns colliders exists
function step(real) {
  input.poll(real);
  if (input.take('photo')) togglePhoto();
  if (photo.on) { photoStep(real); return; }
  if (input.take('tasks')) { $('ui').classList.toggle('alltasks'); if (innerWidth <= 700) $('ui').classList.toggle('showtasks'); }
  if (input.take('reset')) reset();
  if (input.take('help')) $('ui').classList.toggle('nohelp');
  const dt = real * fx.timeScale; simTime += dt;
  const busy = hub.pre();
  player.control(busy ? IDLE : input, cam.yaw, dt);
  acc = Math.min(acc + dt, 0.1);
  while (acc >= world.h) { player.tick(world.h); world.tick(); acc -= world.h; }
  const alpha = acc / world.h;
  world.sync(alpha, dt);
  tv.copy(cam.fwd); player.frame(dt, alpha, tv);
  level.update(dt, simTime);
  updateCamera(dt, real);
  const scale = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360);
  hideout.update(dt, simTime, scale); hub.update(dt, simTime, real);
  fx.update(dt, real, scale);
  hud(); marker();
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
say(coarse ? 'Touch to start' : 'Click or press any key to start');
if (q.has('auto')) $('gate').classList.add('off');
Object.assign(window, { __game: { hub, hideout, photo, world, player, fx, input, cam, level, scene, camera, renderer, composer, step, reset, render: () => composer.render(1 / 60), THREE } });
frame();
