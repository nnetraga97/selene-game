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
const key = new THREE.DirectionalLight(0xffffff, 2.9); scene.add(key, key.target);
// the key light rides above the camera's left shoulder, so every angle is lit like a turnaround sheet
function aimLight() {
  const d = camera.position.distanceTo(controls.target);
  key.target.position.copy(controls.target);
  key.position.copy(camera.position).add(new THREE.Vector3(-0.55 * d, 0.75 * d, 0).applyQuaternion(camera.quaternion));
  key.target.updateMatrixWorld(); key.updateMatrixWorld();
}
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
// soft contact shadow that follows the hips
const blob = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  gr.addColorStop(0, 'rgba(60,8,50,0.6)'); gr.addColorStop(0.55, 'rgba(60,8,50,0.38)'); gr.addColorStop(1, 'rgba(60,8,50,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.003; m.scale.set(0.95, 0.7, 1); scene.add(m); return m;
})();
let hipsBone = null; gltf.scene.traverse((o) => { if (o.isBone && o.name === 'hips') hipsBone = o; });
const tmpV = new THREE.Vector3();
function placeShadow() { if (!hipsBone) return; hipsBone.getWorldPosition(tmpV); blob.position.x = tmpV.x; blob.position.z = tmpV.z; const k = 1 + (1 - tmpV.y) * 0.5; blob.scale.set(0.95 * k, 0.7 * k, 1); }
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
const LOOPS = new Set(['Idle', 'Walk', 'APose']);
let onPlay = () => {};
function show(name) { play(name, LOOPS.has(name) ? { fade: 0.3 } : { loop: false, fade: 0.2 }); onPlay(name); }
play(q.get('anim') || 'Idle');
mixer.addEventListener('finished', () => show('Idle'));

let center = new THREE.Vector3(0, 1.02, 0), size = 1;
if (q.has('focus')) { const [x, y, z, s] = q.get('focus').split(',').map(Number); center.set(x, y, z); size = s; }

const views = { hero: [0.42, 0.12, 1], front: [0, 0.1, 1], left: [1, 0.05, 0.02], back: [0, 0.1, -1], right: [-1, 0.05, 0.02], fl: [0.7, 0.2, 0.7], fr: [-0.7, 0.2, 0.7], br: [-0.7, 0.25, -0.75], poster: [0.58, 0.06, -0.8], top: [0.01, 1, 0.3], cam: [0.12, 0.12, -1] };
// ?follow=handR&size=0.25 centres every view on a bone (for close-ups of a moving character)
const followBone = q.has('follow') ? gltf.scene.getObjectByName(q.get('follow')) : null;
if (followBone && q.has('size')) size = +q.get('size');
// ?rel also turns the view with that bone, so "front" stays on the face whatever the body does
gltf.scene.updateMatrixWorld(true);
const followRest = followBone && q.has('rel') ? followBone.getWorldQuaternion(new THREE.Quaternion()).invert() : null;
function setView(name) { if (followBone) followBone.getWorldPosition(center); const dist = size * (q.has('d') ? +q.get('d') : 4.6) * (q.has('times') || q.has('sheet') ? 1 : Math.max(1, 0.95 / camera.aspect));  const v = new THREE.Vector3(...views[name]).normalize(); if (followRest) v.applyQuaternion(followBone.getWorldQuaternion(new THREE.Quaternion()).multiply(followRest)); camera.position.copy(center).addScaledVector(v, dist); controls.target.copy(center); controls.update(); aimLight(); }
setView(q.get('view') || 'hero');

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
  bar.style.cssText = 'position:fixed;left:0;right:0;bottom:12px;padding:0 10px;display:flex;flex-wrap:wrap;gap:6px;justify-content:center;font:600 13px system-ui';
  const LABELS = { APose: 'A-pose', Idle: 'Idle', Walk: 'Walk', Taunt: 'Roar', GauntletCheck: 'Gauntlet check', ShoulderRest: 'Shoulder rest', Swing: 'Swing', HeavySmash: 'Heavy smash', SignaturePose: 'Signature pose' };
  const btns = {};
  for (const name of Object.keys(LABELS)) {
    if (!clips[name]) continue;
    const b = btns[name] = document.createElement('button'); b.textContent = LABELS[name];
    b.style.cssText = 'padding:9px 13px;border:2px solid #150a22;border-radius:8px;background:#F6F1E4;color:#150a22;cursor:pointer;font:inherit';
    b.onclick = () => show(name); bar.appendChild(b);
  }
  onPlay = (name) => { for (const [n, b] of Object.entries(btns)) { b.style.background = n === name ? '#150a22' : '#F6F1E4'; b.style.color = n === name ? '#F6F1E4' : '#150a22'; } };
  onPlay(q.get('anim') || 'Idle');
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
      setView(name); placeShadow(); renderer.render(scene, camera);
    });
  } else { aimLight(); placeShadow(); renderer.render(scene, camera); }
  window.__ready = true;
  if (!times) requestAnimationFrame(frame);
}
frame();
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
Object.assign(window, { __scene: scene, __gltf: gltf, __mixer: mixer, __play: play });
