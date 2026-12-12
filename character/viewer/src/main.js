import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { toonify } from './toon.js';
import { Physics } from './physics.js';

const q = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(q.get('bg') || '#D62B62');
scene.add(new THREE.AmbientLight(0xffffff, 0.55));
const key = new THREE.DirectionalLight(0xffffff, 2.9); key.position.set(2.2, 3, -2.2); scene.add(key);
const camera = new THREE.PerspectiveCamera(28, innerWidth / innerHeight, 0.05, 50);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Load the GLB directly; hosts that cannot serve .glb get the same bytes base64-wrapped in JSON.
// ?full loads the full-detail master instead of the compressed web build
async function loadModel() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  for (const url of q.has('full') ? ['./tiger.glb'] : ['./tiger.web.glb', './tiger.glb']) {
    try {
      const r = await fetch(url);
      const buf = r.ok ? await r.arrayBuffer() : null;
      if (buf && new DataView(buf).getUint32(0, true) === 0x46546c67) return await loader.parseAsync(buf, './');
    } catch { /* fall through */ }
  }
  const { data } = await (await fetch('./tiger.b64.json')).json();
  const str = atob(data), bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i);
  return loader.parseAsync(bytes.buffer, './');
}
const gltf = await loadModel();
scene.add(gltf.scene);
if (q.has('hide')) for (const n of q.get('hide').split(',')) gltf.scene.traverse((o) => { if (o.isMesh && o.name.startsWith(n)) o.visible = false; });   // debugging aid
if (!q.has('raw')) toonify(gltf.scene);
const mixer = new THREE.AnimationMixer(gltf.scene);
const clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
const physics = q.has('nophys') ? null : new Physics(gltf.scene);
let action = null;
function play(name, { loop = true, fade = 0.25 } = {}) {
  const clip = clips[name]; if (!clip) return null;
  const next = mixer.clipAction(clip);
  next.reset(); next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); next.clampWhenFinished = true;
  if (action && action !== next) next.crossFadeFrom(action, fade, false);
  next.play(); action = next; return next;
}
play(q.get('anim') || 'Idle');
mixer.addEventListener('finished', () => play('Idle', { fade: 0.01 }));

let center = new THREE.Vector3(0, 1.02, 0), size = 1;
if (q.has('focus')) { const [x, y, z, s] = q.get('focus').split(',').map(Number); center.set(x, y, z); size = s; }

const views = { front: [0, 0.1, 1], left: [1, 0.05, 0.02], back: [0, 0.1, -1], right: [-1, 0.05, 0.02], fl: [0.7, 0.2, 0.7], fr: [-0.7, 0.2, 0.7], br: [-0.7, 0.25, -0.75], poster: [0.42, 0.06, -0.9], top: [0.01, 1, 0.3], cam: [0.12, 0.12, -1] };
// ?follow=handR&size=0.25 centres every view on a bone (for close-ups of a moving character)
const followBone = q.has('follow') ? gltf.scene.getObjectByName(q.get('follow')) : null;
if (followBone && q.has('size')) size = +q.get('size');
// ?rel also turns the view with that bone, so "front" stays on the face whatever the body does
gltf.scene.updateMatrixWorld(true);
const followRest = followBone && q.has('rel') ? followBone.getWorldQuaternion(new THREE.Quaternion()).invert() : null;
function setView(name) { if (followBone) followBone.getWorldPosition(center); const dist = size * (q.has('d') ? +q.get('d') : 4.6);  const v = new THREE.Vector3(...views[name]).normalize(); if (followRest) v.applyQuaternion(followBone.getWorldQuaternion(new THREE.Quaternion()).multiply(followRest)); camera.position.copy(center).addScaledVector(v, dist); controls.target.copy(center); controls.update(); }
setView(q.get('view') || 'poster');

// deterministic evaluation for screenshots: run animation + physics up to time t
function simTo(t) {
  physics?.reset();
  const t0 = Math.max(0, t - 1.5), h = 1 / 60;
  for (let s = t0; s <= t + 1e-6; s += h) { action.time = s; mixer.update(0); physics?.update(h); }
}
window.__simTo = simTo;

const times = q.get('times') ? q.get('times').split(',').map(Number) : null;
const sheet = times ? times.map(() => q.get('view') || 'fl') : q.get('sheet') ? q.get('sheet').split(',') : null;
if (q.has('t')) simTo(+q.get('t'));
const frozen = q.has('t') || !!times;

if (!sheet && !q.has('noui')) {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:0;right:0;bottom:16px;display:flex;gap:8px;justify-content:center;font:600 14px system-ui';
  for (const [label, fn] of [['Idle', () => play('Idle')], ['Heavy smash', () => play('HeavySmash', { loop: false, fade: 0.15 })]]) {
    const b = document.createElement('button'); b.textContent = label;
    b.style.cssText = 'padding:10px 16px;border:2px solid #150a22;border-radius:8px;background:#F6F1E4;color:#150a22;cursor:pointer;font:inherit';
    b.onclick = fn; bar.appendChild(b);
  }
  document.body.appendChild(bar);
}

window.__ready = false;
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!frozen) { mixer.update(dt); physics?.update(dt); controls.update(); }
  const w = innerWidth, h = innerHeight;
  if (sheet) {
    renderer.setScissorTest(true);
    const cols = sheet.length > 5 ? Math.ceil(sheet.length / 2) : sheet.length, rows = Math.ceil(sheet.length / cols);
    sheet.forEach((name, i) => {
      const cw = w / cols, ch = h / rows, x = (i % cols) * cw, y = h - ch - Math.floor(i / cols) * ch;
      renderer.setViewport(x, y, cw, ch); renderer.setScissor(x, y, cw, ch);
      camera.aspect = cw / ch; camera.updateProjectionMatrix();
      if (times) simTo(times[i]);
      setView(name); renderer.render(scene, camera);
    });
  } else { renderer.render(scene, camera); }
  window.__ready = true;
  if (!times) requestAnimationFrame(frame);
}
frame();
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
Object.assign(window, { __scene: scene, __gltf: gltf, __mixer: mixer, __play: play });
