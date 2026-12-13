// The hub side of the hideout: stations you walk up to and use (deploy board, moves, viewing, news, records, shop),
// scrap and the upgrades it buys, timed runs, the teleporter pair, the vents into the hidden room, the trophy shelf.
import * as THREE from 'three';

const H = Math.PI / 2, UP = new THREE.Vector3(0, 1, 0);
const rnd = (a = 1) => (Math.random() * 2 - 1) * a;
const SAVE = 'bay03.hub.v1';
const ITEMS = [
  { k: 'power', name: 'Weighted bat', what: 'every hit lands 20% harder per level', cost: [15, 30, 50] },
  { k: 'speed', name: 'Quick feet', what: 'run 8% faster per level', cost: [10, 25, 40] },
  { k: 'jump', name: 'Spring heels', what: 'jump higher per level', cost: [10, 25, 40] },
];
const MODES = { wreck: { name: 'Wreck run', secs: 60, unit: 'wrecked' }, rush: { name: 'Target rush', secs: 45, unit: 'targets' } };
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function buildHub({ scene, world, assets, fx, level, hideout, input, ui, reset, enterPhoto, cam }) {
  const P = level.room.plan, D = assets.props;
  const propMesh = (def) => { const m = new THREE.Mesh(world.geometry(def, def.pieces.map((_, i) => i), { caps: false }), assets.materials(def)); m.castShadow = true; return m; };
  const [X0, X1, Z0, Z1] = P.bay, [RX0, RX1, RZ0] = P.range, [LX0, LX1, LZ0, LZ1] = P.lounge, [SX0, SX1, SZ0, SZ1, , SY] = P.secret;
  let player = null, time = 0;
  const save = { scrap: 0, lv: { power: 0, speed: 0, jump: 0 }, best: { wreck: 0, rush: 0, juggle: 0, burst: 0 } };
  try { const s = JSON.parse(localStorage.getItem(SAVE) || 'null'); if (s) { save.scrap = s.scrap | 0; Object.assign(save.lv, s.lv); Object.assign(save.best, s.best); } } catch { /* storage not available here */ }
  const store = () => { try { localStorage.setItem(SAVE, JSON.stringify(save)); } catch { /* not persisted */ } };
  const toast = hideout.toast;

  // ---- scrap ---------------------------------------------------------------------------------------------
  let shownScrap = -1;
  function earn(n, at) {
    save.scrap += n; store();
    if (at) for (let i = 0; i < Math.min(8, n + 1); i++) fx.glowP.emit(at, { x: rnd(1.5), y: 2 + Math.random() * 2, z: rnd(1.5) }, [1, 0.78, 0.25], 1.3, 0.04, 0.6, 5, 1.2, 0);
    ui.scrap.classList.remove('bump'); void ui.scrap.offsetWidth; ui.scrap.classList.add('bump');
  }
  function applyMods() { if (player) player.mod = { power: 1 + 0.2 * save.lv.power, speed: 1 + 0.08 * save.lv.speed, jump: 0.55 * save.lv.jump }; }
  world.onScore = (e) => earn(1, world.position(e, new THREE.Vector3()));
  hideout.hooks.target = (t) => { earn(2, t.pos); if (mode?.k === 'rush') mode.score++; };
  hideout.hooks.dummy = (dmg, at) => { dmgBank += dmg; while (dmgBank >= 150) { dmgBank -= 150; earn(1, at); } }; let dmgBank = 0;
  hideout.hooks.task = () => { earn(10); trophies(); };

  // ---- stations: built once, used with E ---------------------------------------------------------------------
  const stations = [];
  const steel = level.roomMats.steel;
  function screenTex(title, sub, accent = '#e3b23c') {
    const c = document.createElement('canvas'); c.width = 512; c.height = 320; const g = c.getContext('2d');
    g.fillStyle = '#0c1211'; g.fillRect(0, 0, 512, 320); g.strokeStyle = accent; g.lineWidth = 6; g.strokeRect(10, 10, 492, 300);
    g.fillStyle = accent; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 84px ui-sans-serif,system-ui,sans-serif'; g.fillText(title, 256, 130, 460);
    g.fillStyle = '#d9d2bd'; g.font = '600 34px ui-sans-serif,system-ui,sans-serif'; g.fillText(sub, 256, 232, 460);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  // a floor kiosk: pedestal and a lit screen, facing ry
  function kiosk(key, title, sub, x, z, ry, prompt, use, accent) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.06, 0.44), steel); base.position.y = 0.03; g.add(base);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.96, 0.12), steel); post.position.y = 0.5; post.castShadow = true; g.add(post);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.56, 0.06), steel); back.position.set(0, 1.18, 0.05); back.rotation.x = -0.3; back.castShadow = true; g.add(back);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.49), new THREE.MeshBasicMaterial({ map: screenTex(title, sub, accent), color: new THREE.Color(1.5, 1.5, 1.5) })); scr.position.set(0, 1.19, 0.085); scr.rotation.x = -0.3; g.add(scr);
    world.addStatic(0.3, 0.7, 0.14, x, 0.7, z, new THREE.Quaternion().setFromAxisAngle(UP, ry));
    const s = { key, prompt, use, pos: new THREE.Vector3(x + Math.sin(ry) * 0.7, 0, z + Math.cos(ry) * 0.7), r: 1.25, on: true, scr }; stations.push(s); return s;
  }
  // a board hung on a wall
  function board(key, title, sub, x, y, z, ry, prompt, use, accent) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.98, 0.05), steel); g.add(fr);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.875), new THREE.MeshBasicMaterial({ map: screenTex(title, sub, accent), color: new THREE.Color(1.3, 1.3, 1.3) })); scr.position.z = 0.03; g.add(scr);
    const s = { key, prompt, use, pos: new THREE.Vector3(x + Math.sin(ry) * 1.0, 0, z + Math.cos(ry) * 1.0), r: 1.6, on: true, scr }; stations.push(s); return s;
  }
  kiosk('deploy', 'DEPLOY', 'pick a run', 0.1, -2.95, 0, 'Deploy board', () => open('deploy'));
  board('news', 'NEWS', 'what is in the hideout', X1 - 0.04, 1.75, 2.55, -H, 'Read the news', () => open('news'), '#7fd1e8');
  board('records', 'RECORDS', 'your bests', X0 + 0.04, 1.75, 1.85, H, 'Records', () => open('records'), '#c98cff');
  kiosk('shop', 'SHOP', 'spend scrap', X1 - 0.75, -4.0, -H, 'Shop', () => open('shop'), '#6fe08a');
  kiosk('moves', 'MOVES', 'how to fight', P.fireplace[0] - 1.75, 1.2, Math.PI, 'Learn the moves', () => open('moves'), '#ffb46a');
  kiosk('watch', 'WATCH', 'viewing mode', -10.8, LZ0 + 0.8, 0, 'Viewing mode', () => { enterPhoto(); }, '#7fd1e8');

  // teleporter pair: far end of the range <-> the lounge
  const TP = [new THREE.Vector3(10.45, 0, RZ0 + 0.75), new THREE.Vector3(LX1 - 0.95, 0, 0.35)];
  const tpMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
    vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform float uT; varying vec2 vP; void main(){ float r=length(vP)/0.55; if(r>1.0) discard; float a=atan(vP.y,vP.x); float sw=0.5+0.5*sin(a*3.0+uT*3.0-r*6.0); float e=smoothstep(0.8,1.0,r)+sw*(1.0-r)*0.9; gl_FragColor=vec4(vec3(0.85,0.35,1.0)*e*1.5,1.0); }' });
  for (const p of TP) { const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.66, 0.06, 28), level.roomMats.plate || steel); base.position.set(p.x, 0.03, p.z); base.receiveShadow = true; scene.add(base);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), tpMat); top.rotation.x = -H; top.position.set(p.x, 0.068, p.z); top.renderOrder = 3; scene.add(top);
    const l = new THREE.PointLight(0xc060ff, 1.2, 3.5, 2); l.position.set(p.x, 0.5, p.z); scene.add(l); }
  let tpArmed = true;

  // vents: one in the hall behind a grate that has to come off, one inside the hidden room
  const VENT_HALL = new THREE.Vector3(X1 - 0.03, 0.45, 4.75), VENT_ROOM = new THREE.Vector3(SX1 - 0.03, SY + 0.45, (SZ0 + SZ1) / 2);
  const dark = new THREE.MeshBasicMaterial({ color: 0x020303 });
  function ventAt(p) { const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.7), dark); hole.position.copy(p); hole.rotation.y = -H; scene.add(hole);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.8, 0.9), steel); fr.position.copy(p); fr.position.x += 0.035; scene.add(fr); return hole; }
  ventAt(VENT_HALL); ventAt(VENT_ROOM);
  const grate = new THREE.Group(); { for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.84), steel); s.position.set(0, -0.3 + i * 0.12, 0); s.rotation.z = 0.5; grate.add(s); } grate.position.copy(VENT_HALL); grate.position.x -= 0.03; scene.add(grate); }
  const ventHall = { key: 'vent', prompt: 'Crawl into the vent', pos: new THREE.Vector3(VENT_HALL.x - 0.8, 0, VENT_HALL.z), r: 1.2, on: false, use: () => warp(SX1 - 1.0, SY, VENT_ROOM.z, H) };
  const ventRoom = { key: 'vent2', prompt: 'Crawl back through the vent', pos: new THREE.Vector3(VENT_ROOM.x - 0.8, SY, VENT_ROOM.z), r: 1.2, on: true, use: () => warp(VENT_HALL.x - 1.1, 0, VENT_HALL.z, H) };
  stations.push(ventHall, ventRoom);

  // strongbox: hit it for scrap; it pays out a jackpot and locks for a while
  const BOX = new THREE.Vector3(13.25, 0, 0.35);
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x3a3f3c, metalness: 0.8, roughness: 0.45 }), boxGlow = new THREE.MeshBasicMaterial({ color: 0xffc040 });
  const boxG = new THREE.Group(); boxG.position.copy(BOX); scene.add(boxG);
  { const b = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.2, 0.5), boxMat); b.position.y = 0.6; b.castShadow = true; boxG.add(b); const s = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.07, 0.52), boxGlow); s.position.y = 0.98; boxG.add(s); const d = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.53, 16), boxGlow); d.rotation.x = H; d.position.y = 0.6; boxG.add(d); }
  let boxHits = 0, boxLock = 0, boxKick = 0;

  // trophy shelf in the lounge: one trinket per finished task
  const shelfG = new THREE.Group(); scene.add(shelfG); const trophyG = new THREE.Group(); scene.add(trophyG);
  const SHX = LX1 - 0.16, SHZ = [-4.95, -3.25], SHY = [1.5, 1.98];
  for (const y of SHY) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.035, SHZ[1] - SHZ[0]), new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.8 })); b.position.set(SHX, y, (SHZ[0] + SHZ[1]) / 2); b.castShadow = true; shelfG.add(b); }
  const TRINKETS = ['duck', 'bauble_r', 'mclock', 'candy', 'horse', 'bauble_g', 'can', 'vase_c', 'bauble_b', 'jug', 'star'];
  function trophies() {
    trophyG.clear(); const keys = hideout.taskKeys;
    keys.forEach((k, i) => { if (!hideout.done.has(k)) return; const def = D[TRINKETS[i % TRINKETS.length]] || D.duck; const m = propMesh(def); const s = 0.2 / Math.max(def.size.x, def.size.y, def.size.z);
      m.scale.setScalar(Math.min(1, s)); const row = i < 6 ? 0 : 1, n = row ? keys.length - 6 : 6, j = row ? i - 6 : i; m.position.set(SHX, SHY[row] + 0.02, SHZ[0] + (j + 0.5) * (SHZ[1] - SHZ[0]) / n); m.rotation.y = -H + rnd(0.3); trophyG.add(m); });
  }

  // ---- panel ---------------------------------------------------------------------------------------------
  let panel = null, opts = [];
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  function render(title, body, options, foot = 'E or Esc to close') {
    opts = options; ui.panel.innerHTML = `<h3>${esc(title)}</h3>${body}` + (options.length ? '<ol>' + options.map((o, i) => `<li><button data-n="${i}"${o.off ? ' disabled' : ''}><kbd>${i + 1}</kbd><b>${esc(o.name)}</b><span>${esc(o.what || '')}</span><em>${esc(o.tag || '')}</em></button></li>`).join('') + '</ol>' : '') + `<p class="foot">${esc(foot)}</p>`;
    ui.panel.classList.add('on');
  }
  ui.panel.addEventListener('click', (e) => { const b = e.target.closest('button[data-n]'); if (b) pick(+b.dataset.n); else if (e.target.closest('.foot')) close(); });
  function pick(i) { const o = opts[i]; if (o && !o.off) o.go(); }
  function close() { panel = null; ui.panel.classList.remove('on'); }
  function open(k) {
    panel = k; try { document.exitPointerLock?.(); } catch { /* nothing held */ }
    if (k === 'deploy') render('Deploy', '<p>Timed runs. The room resets when a wreck run starts.</p>', [
      { name: MODES.wreck.name, what: `${MODES.wreck.secs} seconds, wreck as much as you can`, tag: `best ${save.best.wreck}`, go: () => start('wreck') },
      { name: MODES.rush.name, what: `${MODES.rush.secs} seconds on the range, every hit raises another`, tag: `best ${save.best.rush}`, go: () => start('rush') },
      { name: 'Free roam', what: mode ? 'end the current run' : 'no timer', tag: mode ? '' : 'now', go: () => { if (mode) finish(true); close(); } }]);
    else if (k === 'shop') render('Shop', `<p>Scrap: <b class="gold">${save.scrap}</b> — earned by wrecking things, hitting targets, the strongbox and finishing tasks.</p>`, [
      ...ITEMS.map((it) => { const lv = save.lv[it.k], c = it.cost[lv]; return { name: `${it.name} ${'●'.repeat(lv)}${'○'.repeat(3 - lv)}`, what: it.what, tag: lv >= 3 ? 'max' : `${c} scrap`, off: lv >= 3 || save.scrap < c, go: () => { save.scrap -= c; save.lv[it.k]++; store(); applyMods(); toast(`${it.name} level ${save.lv[it.k]}`, true); open('shop'); } }; }),
      { name: 'Refund everything', what: 'get all spent scrap back', tag: '', off: !ITEMS.some((it) => save.lv[it.k]), go: () => { for (const it of ITEMS) { for (let i = 0; i < save.lv[it.k]; i++) save.scrap += it.cost[i]; save.lv[it.k] = 0; } store(); applyMods(); open('shop'); } }], 'B opens the shop anywhere · E or Esc to close');
    else if (k === 'records') { const S = hideout.state; save.best.juggle = Math.max(save.best.juggle, S.bestJ | 0); save.best.burst = Math.max(save.best.burst, Math.round(S.best3)); store();
      render('Records', `<table><tr><td>Wreck run</td><td>${save.best.wreck} wrecked</td></tr><tr><td>Target rush</td><td>${save.best.rush} targets</td></tr><tr><td>Best juggle</td><td>${save.best.juggle}</td></tr><tr><td>Best 3 seconds on a dummy</td><td>${save.best.burst}</td></tr><tr><td>Tasks</td><td>${hideout.done.size} / ${hideout.taskKeys.length}</td></tr><tr><td>Scrap</td><td>${save.scrap}</td></tr></table>`, []); }
    else if (k === 'moves') render('Moves', '<table><tr><td>Swing</td><td>LMB / J — press again for the backhand</td></tr><tr><td>Slam</td><td>RMB / K — in the air it becomes a plunge</td></tr><tr><td>Blast</td><td>Q — a cone from the gauntlet, pushes and breaks</td></tr><tr><td>Grab / throw</td><td>E on a marked object, E or LMB to throw</td></tr><tr><td>Snowball</td><td>E while standing in the snow under the hatch</td></tr><tr><td>Juggle</td><td>run into the ball to flick it up, then bat it before it lands</td></tr><tr><td>Rope</td><td>jump onto it, W / S to climb, Space to leap off</td></tr></table>', []);
    else if (k === 'news') render('Hideout news', '<ul><li><b>Hall</b> — deploy board, shop, records, and a vent behind a grate by the workshop desk.</li><li><b>Range</b> — dummies (the green one is friendly), target rounds, jump pad, rope, overcharge switch, fireworks, the ball, a strongbox that pays scrap.</li><li><b>Lounge</b> — fireplace, the moves stand, viewing mode, the trophy shelf, a teleporter to the range.</li><li><b>Somewhere above the range</b> — a room that is boarded up. There are two ways in.</li></ul>', []);
  }

  // ---- timed runs ------------------------------------------------------------------------------------------
  let mode = null;
  function start(k) {
    close(); if (mode) finish(true);
    if (k === 'wreck') reset(); else { warp(12.6, 0, -1.3, -H, true); hideout.rush(true); }
    mode = { k, t: MODES[k].secs, score: 0, base: world.stats.wrecked }; ui.mode.classList.add('on'); toast(`${MODES[k].name} — go`, true);
  }
  function finish(quiet) {
    const m = mode; mode = null; ui.mode.classList.remove('on'); hideout.rush(false); if (!m || quiet) return;
    const best = m.score > save.best[m.k]; if (best) save.best[m.k] = m.score; earn(Math.round(m.score / 2)); store();
    toast(`${MODES[m.k].name}: ${m.score} ${MODES[m.k].unit}${best ? ' · new best' : ''}`, true);
  }

  // ---- moving the player ------------------------------------------------------------------------------------
  let fade = 0, fadeDir = 0, pending = null;
  function warp(x, y, z, yaw, instant) { const go = () => { player.warp(x, y, z, yaw); cam.yaw = yaw + Math.PI; tpArmed = false; }; if (instant) go(); else { pending = go; fadeDir = 1; } }

  function populate() {
    ventHall.on = false; grate.visible = true; grate.position.set(VENT_HALL.x - 0.03, VENT_HALL.y, VENT_HALL.z); grate.rotation.set(0, 0, 0);
    world.addProxy({ pos: new THREE.Vector3(VENT_HALL.x - 0.08, VENT_HALL.y, VENT_HALL.z), half: [0.06, 0.4, 0.44], kind: 'grate', sound: 'metal', onHit: (J, p, d, o) => { if (J < 8 || o?.contact || ventHall.on) return; ventHall.on = true; grate.visible = false; fx.sparks(p, new THREE.Vector3(-1, 0.3, 0), 16); fx.chips(p, new THREE.Vector3(-1, 0.4, 0), [0.4, 0.42, 0.4], 12, 4); toast('The grate is off — there is a way through'); } });
    boxHits = 0; boxLock = 0;
    world.addProxy({ pos: new THREE.Vector3(BOX.x, 0.6, BOX.z), half: [0.31, 0.6, 0.25], kind: 'strongbox', sound: 'metal', onHit: (J, p, d, o) => { if (J < 8 || o?.contact || time - boxKick < 0.25) return; boxKick = time; const at = new THREE.Vector3(BOX.x, 1.3, BOX.z);
      if (boxLock > 0) { fx.sparks(p, UP, 4); return; } boxHits++; fx.sparks(p, UP, 10, [1, 0.8, 0.3], 4);
      if (boxHits >= 6) { boxHits = 0; boxLock = 20; earn(12, at); fx.ring(new THREE.Vector3(BOX.x, 0.06, BOX.z), 0.2, 2, 0.5, 0xffc040); fx.shake(0.3); toast('Strongbox jackpot · +12 scrap', true); } else earn(1, at); } });
    trophies();
  }

  // called before the player reads input: returns true while the player should stand still
  function pre() {
    if (input.take('shop')) { if (panel === 'shop') close(); else open('shop'); }
    if (panel) {
      for (let i = 0; i < 4; i++) if (input.take('n' + (i + 1))) pick(i);
      if (panel && (input.take('back') || input.take('grab'))) close();
      for (const k of [...input.pressed]) if (!['photo', 'reset', 'help', 'tasks'].includes(k)) input.pressed.delete(k);
      return true;
    }
    input.take('back'); for (let i = 1; i <= 4; i++) input.take('n' + i);
    let near = null, best = 9;
    if (player && !player.held && !pending) for (const s of stations) { if (!s.on) continue; const dy = (player.pos.y - player.cy) - s.pos.y; if (Math.abs(dy) > 1.2) continue; const d = Math.hypot(player.pos.x - s.pos.x, player.pos.z - s.pos.z); if (d < s.r && d < best) { best = d; near = s; } }
    if (near !== pre.near) { pre.near = near; ui.prompt.innerHTML = near ? `<kbd>E</kbd>${esc(near.prompt)}` : ''; ui.prompt.classList.toggle('on', !!near); }
    if (near && input.pressed.has('grab')) { input.pressed.delete('grab'); near.use(); return !!panel; }
    return false;
  }

  function update(dt, t, real) {
    time = t; tpMat.uniforms.uT.value = t;
    if (save.scrap !== shownScrap) { shownScrap = save.scrap; ui.scrap.textContent = save.scrap; }
    if (fadeDir) { fade = Math.max(0, Math.min(1, fade + fadeDir * real * 5)); ui.fade.style.opacity = fade; if (fade >= 1 && pending) { pending(); pending = null; fadeDir = -1; } else if (fade <= 0) fadeDir = 0; }
    if (!player) return;
    const p = player.pos, feet = p.y - player.cy;
    // teleporter
    let onPad = -1; for (let i = 0; i < 2; i++) if (feet < 0.3 && Math.hypot(p.x - TP[i].x, p.z - TP[i].z) < 0.5) onPad = i;
    if (onPad < 0) tpArmed = true; else if (tpArmed && !pending && player.grounded) { const o = TP[1 - onPad]; fx.ring(new THREE.Vector3(TP[onPad].x, 0.1, TP[onPad].z), 0.3, 1.6, 0.4, 0xc060ff); warp(o.x, 0, o.z, onPad ? H : -H); }
    // strongbox
    if (boxLock > 0) { boxLock -= dt; if (boxLock <= 0) toast('The strongbox is loaded again'); } boxGlow.color.setHex(boxLock > 0 ? 0x30261a : 0xffc040);
    const k = Math.max(0, 1 - (t - boxKick) * 6); boxG.scale.set(1 + 0.08 * k, 1 - 0.1 * k, 1 + 0.08 * k);
    // runs
    if (mode) { mode.t -= dt; if (mode.k === 'wreck') mode.score = world.stats.wrecked - mode.base; ui.mode.innerHTML = `<b>${MODES[mode.k].name}</b><span>${fmt(Math.max(0, mode.t))}</span><i>${mode.score}</i>`; if (mode.t <= 0) finish(false); }
  }

  function bind(p) { player = p; applyMods(); }
  return { pre, update, populate, bind, open, close, start, save, stations, earn, tp: TP, ventHall, ventRoom, box: BOX, get panel() { return panel; }, get mode() { return mode; } };
}
