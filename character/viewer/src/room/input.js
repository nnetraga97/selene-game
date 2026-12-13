// Keyboard + mouse (pointer lock when the host allows it, drag otherwise) and touch (left stick, right drag, buttons).
export class Input {
  constructor(el, ui) {
    this.keys = new Set(); this.dx = 0; this.dy = 0; this.zoom = 0; this.pressed = new Set(); this.move = { x: 0, y: 0 }; this.locked = false; this.touch = false; this.sprintTouch = false;
    this.onFirst = () => {}; let first = false; const kick = this.kick = () => { if (!first) { first = true; this.onFirst(); } };
    const MAP = { KeyJ: 'swing', KeyK: 'smash', KeyQ: 'blast', KeyE: 'grab', KeyF: 'grab', Space: 'jump', KeyR: 'reset', KeyM: 'mute', KeyH: 'help', KeyP: 'photo', KeyT: 'tasks', KeyB: 'shop', Escape: 'back', Digit1: 'n1', Digit2: 'n2', Digit3: 'n3', Digit4: 'n4' };
    addEventListener('keydown', (e) => { if (e.repeat) return; kick(); this.keys.add(e.code); if (MAP[e.code]) { this.pressed.add(MAP[e.code]); } if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    let down = 0;
    el.addEventListener('mousedown', (e) => {
      kick(); down |= 1 << e.button;
      if (!this.locked) { try { const p = el.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* not allowed here: dragging still turns the camera */ } }
      if (e.button === 0) this.pressed.add('swing'); if (e.button === 2) this.pressed.add('smash'); if (e.button === 1) this.pressed.add('blast');
      e.preventDefault();
    });
    addEventListener('mouseup', (e) => { down &= ~(1 << e.button); });
    addEventListener('mousemove', (e) => { if (this.locked || down) { this.dx += e.movementX || 0; this.dy += e.movementY || 0; } });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => { this.zoom += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; });
    document.addEventListener('pointerlockerror', () => { this.locked = false; });

    // touch
    const stick = ui.stick, knob = ui.knob; let sid = null, lid = null, sx = 0, sy = 0, lx = 0, ly = 0;
    const tstart = (e) => {
      kick(); this.touch = true; ui.root.classList.add('touch');
      for (const t of e.changedTouches) {
        if (t.target.closest?.('button')) continue;
        if (t.clientX < innerWidth * 0.45 && sid === null) { sid = t.identifier; sx = t.clientX; sy = t.clientY; stick.style.display = 'block'; stick.style.left = sx - 55 + 'px'; stick.style.top = sy - 55 + 'px'; knob.style.transform = ''; }
        else if (lid === null) { lid = t.identifier; lx = t.clientX; ly = t.clientY; }
      }
      e.preventDefault();
    };
    const tmove = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === sid) { let x = (t.clientX - sx) / 50, y = (t.clientY - sy) / 50; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } this.move.x = x; this.move.y = -y; this.sprintTouch = l > 1.5; knob.style.transform = `translate(${x * 34}px,${y * 34}px)`; }
        else if (t.identifier === lid) { this.dx += (t.clientX - lx) * 2.2; this.dy += (t.clientY - ly) * 2.2; lx = t.clientX; ly = t.clientY; }
      }
      e.preventDefault();
    };
    const tend = (e) => { for (const t of e.changedTouches) { if (t.identifier === sid) { sid = null; this.move.x = this.move.y = 0; this.sprintTouch = false; stick.style.display = 'none'; } if (t.identifier === lid) lid = null; } };
    el.addEventListener('touchstart', tstart, { passive: false }); el.addEventListener('touchmove', tmove, { passive: false }); el.addEventListener('touchend', tend); el.addEventListener('touchcancel', tend);
    for (const b of ui.root.querySelectorAll('button[data-act]')) {
      const fire = (e) => { kick(); this.pressed.add(b.dataset.act); e.preventDefault(); e.stopPropagation(); };
      b.addEventListener('touchstart', fire, { passive: false }); b.addEventListener('mousedown', fire);
    }
  }
  // gamepad: left stick move, right stick look, A jump, X swing, Y slam, B grab, RB/RT blast, LT or stick click sprint, Start reset
  poll(dt) {
    const gp = [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected && g.axes.length >= 4); this.pad = null; if (!gp) return;
    const dz = (v) => Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84, b = (i) => !!gp.buttons[i]?.pressed || (gp.buttons[i]?.value || 0) > 0.5;
    this.pad = { x: dz(gp.axes[0]), y: -dz(gp.axes[1]), sprint: b(6) || b(10) };
    const rx = dz(gp.axes[2]), ry = dz(gp.axes[3]); this.dx += rx * Math.abs(rx) * 1100 * dt; this.dy += ry * Math.abs(ry) * 800 * dt;
    const map = { 0: 'jump', 2: 'swing', 3: 'smash', 1: 'grab', 5: 'blast', 7: 'blast', 9: 'reset' }, prev = this.padPrev || {}; this.padPrev = {};
    for (const i in map) { const d = b(+i); this.padPrev[i] = d; if (d && !prev[i]) { this.pressed.add(map[i]); if (!this.padUsed) { this.padUsed = true; this.kick(); } } }
  }
  axis() {
    const k = this.keys; let x = this.move.x + (this.pad?.x || 0), y = this.move.y + (this.pad?.y || 0);
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1; if (k.has('KeyS') || k.has('ArrowDown')) y -= 1; if (k.has('KeyD') || k.has('ArrowRight')) x += 1; if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    const l = Math.hypot(x, y); return l > 1 ? { x: x / l, y: y / l } : { x, y };
  }
  get sprint() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.sprintTouch || !!this.pad?.sprint; }
  take(name) { const h = this.pressed.has(name); this.pressed.delete(name); return h; }
  look() { const r = { x: this.dx, y: this.dy, zoom: this.zoom }; this.dx = this.dy = this.zoom = 0; return r; }
}
