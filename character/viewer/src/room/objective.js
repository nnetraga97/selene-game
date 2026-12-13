// What you do in the loft: three tide shells are hidden inside things that break. Find all three and the bar
// lifts off the sea doors; walk out along the jetty to finish. Also the one-at-a-time control prompts.
import * as THREE from 'three';

const rnd = (a = 1) => (Math.random() * 2 - 1) * a;
const PEARL = [1.0, 0.78, 0.62], CORAL = [1.0, 0.45, 0.3];

// A scallop: ribbed fan, domed, two-sided.
function shellGeometry(R = 0.15) {
  const seg = 18, rings = 6, pos = [], idx = [], spread = 1.25;
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) {
      const r = j / rings, a = (i / seg * 2 - 1) * spread, rib = 0.5 + 0.5 * Math.cos(i / seg * Math.PI * 2 * 7);
      const edge = 1 + 0.045 * rib * r;
      pos.push(Math.sin(a) * r * R * edge, (Math.cos(a) * r * edge - 0.42) * R, side * (0.3 * Math.sin(r * Math.PI * 0.85) * (0.75 + 0.25 * rib) + 0.02) * R);
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const k = base + j * (seg + 1) + i; if (side > 0) idx.push(k, k + 1, k + seg + 1, k + 1, k + seg + 2, k + seg + 1); else idx.push(k, k + seg + 1, k + 1, k + 1, k + seg + 1, k + seg + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export function buildObjective({ scene, world, fx, level, ui }) {
  const P = level.plan, [, , Z0] = P.bay;
  let player = null, hidden = new Map(), found = 0, phase = 'hunt', t = 0, seq = 0, startT = null, endStats = null;
  const shells = [], later = [];
  const geo = shellGeometry(), mat = new THREE.MeshStandardMaterial({ color: 0xffd9c4, roughness: 0.35, metalness: 0, emissive: 0xff6a3a, emissiveIntensity: 0.55 });
  const halo = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uScale: { value: 600 } },
    vertexShader: 'uniform float uScale; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=min(220.0,0.8*uScale/max(0.3,-mv.z)); }',
    fragmentShader: 'void main(){ float d=length(gl_PointCoord-0.5)*2.0; gl_FragColor=vec4(vec3(1.0,0.6,0.38)*pow(max(0.0,1.0-d),2.4)*0.8,1.0); }' }));
  halo.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9).fill(-99), 3)); halo.frustumCulled = false; halo.renderOrder = 8; scene.add(halo);
  const cine = { t: 9, dur: 0, pos: new THREE.Vector3(), look: new THREE.Vector3() };

  // ---- HUD ------------------------------------------------------------------------------------------------
  const slots = [...ui.shells.children];
  function hud() {
    slots.forEach((s, i) => s.classList.toggle('on', i < found));
    ui.obj.dataset.phase = phase;
    ui.label.textContent = phase === 'hunt' ? (found ? `${3 - found} more hidden in the loft` : 'Find the three tide shells') : phase === 'opening' ? 'The sea doors…' : 'Walk out along the jetty';
  }
  let toastT = 0;
  function toast(text, sub = '') { ui.toast.innerHTML = ''; const a = document.createElement('b'); a.textContent = text; ui.toast.appendChild(a); if (sub) { const s = document.createElement('span'); s.textContent = sub; ui.toast.appendChild(s); } ui.toast.classList.remove('on'); void ui.toast.offsetWidth; ui.toast.classList.add('on'); toastT = 3.4; }

  // control prompts: one at a time, each until it has been done once
  const used = new Set(); let prompt = null, promptT = 0, gap = 1.5, moved = 0, idleT = 0;
  const PROMPTS = [
    { id: 'move', keys: ['W', 'A', 'S', 'D'], touch: 'Left stick', text: 'Move', when: () => true, done: () => moved > 2.5 },
    { id: 'swing', keys: ['LMB'], touch: 'Swing', text: 'Swing the bat', when: () => near(3.2), done: () => used.has('swing') },
    { id: 'slam', keys: ['RMB'], touch: 'Slam', text: 'Ground slam', when: () => world.stats.wrecked >= 3 && near(3.5), done: () => used.has('smash') },
    { id: 'grab', keys: ['E'], touch: 'Grab', text: 'Lift it with the gauntlet · again to throw', when: () => world.stats.wrecked >= 5 && !!player.target, done: () => used.has('grab') },
    { id: 'blast', keys: ['Q'], touch: 'Blast', text: 'Gauntlet blast', when: () => found >= 1 && near(5), done: () => used.has('blast') },
    { id: 'sprint', keys: ['Shift'], touch: 'Push the stick far', text: 'Run', when: () => phase === 'open', done: () => player.speed > 4.4 },
  ];
  const v = new THREE.Vector3();
  function near(r) { for (const e of world.ents.values()) if (e.counted && e.intact && !e.dead && world.position(e, v).distanceTo(player.pos) < r) return true; return false; }
  function showPrompt(p) {
    prompt = p; promptT = 0; idleT = 0; ui.prompt.innerHTML = '';
    if (p) { for (const k of (ui.root.classList.contains('touch') ? [p.touch] : p.keys)) { const kb = document.createElement('kbd'); kb.textContent = k; ui.prompt.appendChild(kb); } const s = document.createElement('span'); s.textContent = p.text; ui.prompt.appendChild(s); }
    ui.prompt.classList.toggle('on', !!p);
  }
  function prompts(dt, input) {
    moved += player.speed * dt;
    if (prompt) { promptT += dt; idleT = prompt.when() ? 0 : idleT + dt; if (prompt.done() || promptT > 14) { prompt.shown = true; showPrompt(null); gap = 1.2; } else if (idleT > 2.5) { showPrompt(null); gap = 0.6; } return; }
    gap -= dt; if (gap > 0 || phase === 'opening' || phase === 'done') return;
    const p = PROMPTS.find((q) => !q.shown && !q.done() && (phase === 'hunt' || q.id === 'move' || q.id === 'sprint') && q.when()); if (p) showPrompt(p); else for (const q of PROMPTS) if (!q.shown && q.done()) q.shown = true;
  }

  // ---- shells -----------------------------------------------------------------------------------------------
  function release(c) {
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.position.copy(c); scene.add(m);
    shells.push({ m, t: 0, v: new THREE.Vector3(rnd(0.6), 4.6, rnd(0.6)), state: 'pop', spin: 9 });
    for (let i = 0; i < 26; i++) fx.glowP.emit(c, { x: rnd(2.2), y: 1 + Math.random() * 3, z: rnd(2.2) }, i % 3 ? PEARL : CORAL, 1.3, 0.05 + Math.random() * 0.05, 0.5 + Math.random() * 0.6, 3, 1.4, 0);
    fx.ring(new THREE.Vector3(c.x, Math.max(0.05, c.y - 0.2), c.z), 0.15, 1.3, 0.45, 0xffb48a); fx.flash(c.clone(), 0xff9a6a, 9, 0.5); fx.slowmo(0.22);
  }
  function collect(s) {
    found++; scene.remove(s.m); s.state = 'gone';
    const p = player.pos; for (let i = 0; i < 34; i++) { const a = Math.random() * 6.283; fx.glowP.emit({ x: p.x, y: p.y + 0.3, z: p.z }, { x: Math.cos(a) * (1 + Math.random() * 2), y: 0.5 + Math.random() * 3, z: Math.sin(a) * (1 + Math.random() * 2) }, i % 2 ? PEARL : CORAL, 1.3, 0.05, 0.6 + Math.random() * 0.5, 2, 1.6, 0); }
    fx.ring(new THREE.Vector3(p.x, p.y - player.cy + 0.06, p.z), 0.2, 1.5, 0.5, 0xffb48a);
    const slot = slots[found - 1]; slot.classList.remove('pop'); void slot.offsetWidth; slot.classList.add('pop');
    if (found >= 3) { phase = 'opening'; seq = 0; toast('The bar lifts', 'All three tide shells found'); }
    else toast(['One tide shell', 'Two tide shells'][found - 1], `${3 - found} more hidden in the loft`);
    hud();
  }

  world.onBreak = (e, point) => { if (!hidden.has(e)) return; hidden.delete(e); let c; try { c = world.position(e, new THREE.Vector3()); } catch { c = new THREE.Vector3().copy(point); } later.push(() => release(c)); };

  function populate(list) { hidden = new Map(list.filter(Boolean).map((e) => [e, Math.random() * 3])); for (const s of shells) scene.remove(s.m); shells.length = 0; found = 0; phase = 'hunt'; t = 0; seq = 0; startT = null; endStats = null; cine.t = 9; used.clear(); moved = 0; for (const q of PROMPTS) q.shown = false; showPrompt(null); gap = 1.5; ui.end.classList.remove('on'); ui.root.classList.remove('cine', 'over'); ui.toast.classList.remove('on'); hud(); }
  function bind(p) { player = p; }
  function seen(pressed) { for (const k of ['swing', 'smash', 'grab', 'blast']) if (pressed.has(k)) used.add(k); }   // call before the player consumes the presses
  function begin() { if (startT === null) startT = t; }

  function update(dt, real, input, scale) {
    while (later.length) later.shift()();
    t += dt; if (scale) halo.material.uniforms.uScale.value = scale;
    if (toastT > 0) { toastT -= real; if (toastT <= 0) ui.toast.classList.remove('on'); }
    if (!player) return;
    prompts(dt, input);
    // a hidden shell gives itself away now and then: a glint rising off whatever holds it (more often as time passes)
    const every = startT !== null && t - startT > 75 ? 1.1 : 2.8;
    for (const [e, last] of hidden) { if (e.dead) { hidden.delete(e); continue; } if (t - last > every) { hidden.set(e, t + Math.random()); world.position(e, v); for (let i = 0; i < 3; i++) fx.glowP.emit({ x: v.x + rnd(0.18), y: v.y + e.radius * 0.5 + rnd(0.1), z: v.z + rnd(0.18) }, { x: rnd(0.08), y: 0.35 + Math.random() * 0.3, z: rnd(0.08) }, PEARL, 1.5, 0.028 + Math.random() * 0.02, 0.9 + Math.random() * 0.5, -0.1, 0.6, 0); } }
    // shells in flight
    const hp = halo.geometry.attributes.position.array; hp.fill(-99);
    shells.forEach((s, i) => {
      if (s.state === 'gone') return; s.t += dt; const m = s.m;
      if (s.state === 'pop') { s.v.y -= 9 * dt; m.position.addScaledVector(s.v, dt); if (m.position.y < 0.5) { m.position.y = 0.5; s.v.y = Math.abs(s.v.y) * 0.3; } if (s.t > 0.75) { s.state = 'hover'; s.t = 0; } }
      else if (s.state === 'hover') { m.position.y += (Math.max(1.15, m.position.y) - m.position.y) * Math.min(1, dt * 4) + Math.sin(t * 4) * 0.002; s.spin += (3 - s.spin) * Math.min(1, dt * 3); if (s.t > 0.7) { s.state = 'home'; s.t = 0; } }
      else if (s.state === 'home') { v.copy(player.pos); v.y += 0.25; const d = v.sub(m.position), len = d.length(); if (len < 0.35) { collect(s); return; } m.position.addScaledVector(d.normalize(), Math.min(len, (4 + s.t * 16) * dt)); s.spin = 12; m.scale.setScalar(Math.max(0.45, Math.min(1, len / 1.2))); }
      m.rotation.y += s.spin * dt; m.rotation.x = 0.25 * Math.sin(t * 2 + i);
      if (i < 3) hp.set([m.position.x, m.position.y, m.position.z], i * 3);
      if (Math.random() < dt * 22) fx.glowP.emit(m.position, { x: rnd(0.3), y: rnd(0.3), z: rnd(0.3) }, PEARL, 1.2, 0.03, 0.45, 0, 1, 0);
    });
    halo.geometry.attributes.position.needsUpdate = true;
    // the doors
    if (phase === 'opening') {
      const d = level.door; seq += dt;
      if (cine.t > cine.dur && seq < 0.1) { cine.t = 0; cine.dur = 5.4; cine.pos.set(2.6, 1.7, 0.9); cine.look.set(0, 1.35, Z0); ui.root.classList.add('cine'); player.endAttack(true); }
      if (seq > 0.8) { const was = d.bar; d.bar = Math.min(1, d.bar + dt / 1.5); if (was < 0.55 && d.bar >= 0.55) fx.shake(0.12); if (was < 0.97 && d.bar >= 0.97) { fx.dust(new THREE.Vector3(0, 0.1, Z0 + 0.6), 14, [0.75, 0.62, 0.45], 1.2, 0.4, 0.6); fx.shake(0.3); } }
      if (seq > 2.4) { if (d.open === 0) { level.openDoor(); fx.shake(0.22); for (const x of [-1.2, -0.4, 0.4, 1.2]) fx.dust(new THREE.Vector3(x, 0.1, Z0 + 0.1), 5, [0.8, 0.68, 0.5], 0.5, 0.4, 0.5); } d.open = Math.min(1, d.open + dt / 2.6); }
      if (seq > 5.4) { phase = 'open'; ui.root.classList.remove('cine'); hud(); toast('The sea doors are open', 'Walk out along the jetty'); }
    }
    cine.t += real;
    if (phase === 'open' && player.pos.z < Z0 - 6.2 && player.grounded) {
      phase = 'done'; const secs = Math.max(0, t - (startT ?? 0)); endStats = { secs, wrecked: world.stats.wrecked, total: world.stats.total };
      ui.time.textContent = `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`; ui.broken.textContent = `${world.stats.wrecked}`; ui.of.textContent = `of ${world.stats.total}`;
      ui.lit.textContent = `${level.lanterns.filter((l) => l.e && !l.e.dead).length}`; ui.end.classList.add('on'); ui.root.classList.add('over'); showPrompt(null); hud();
    }
  }
  hud();
  return { populate, bind, begin, seen, update, cine, get phase() { return phase; }, get found() { return found; }, get hidden() { return hidden; }, get stats() { return endStats; }, shells };
}
