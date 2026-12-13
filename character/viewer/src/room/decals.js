// Textures drawn at start-up: nets, the rug, far islands, impact decals.
import * as THREE from 'three';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// knotted net: diamond mesh with alpha
export const netTex = () => { const t = canvasTex(256, 256, (g, w) => {
  g.clearRect(0, 0, w, w); g.strokeStyle = '#e9dcc0'; g.lineWidth = 5; g.lineCap = 'round'; const n = 4, s = w / n;
  for (let i = -n; i <= n * 2; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s + w, w); g.stroke(); g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s - w, w); g.stroke(); }
  g.fillStyle = '#c9b68e'; for (let j = 0; j <= n * 2; j++) for (let i = 0; i <= n * 2; i++) if ((i + j) % 2 === 0) { g.beginPath(); g.arc(i * s / 2, j * s / 2, 6, 0, 7); g.fill(); }
}); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
// woven floor rug: cream field, coral and teal bands, fringe at the short ends
export const rugTex = () => canvasTex(512, 336, (g, w, h) => {
  g.fillStyle = '#d9c9a0'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 4) { g.fillStyle = `rgba(${90 + Math.random() * 40},${70 + Math.random() * 30},40,${0.05 + Math.random() * 0.08})`; g.fillRect(0, y, w, 2); }
  const band = (x, bw, c) => { g.fillStyle = c; g.fillRect(x, 14, bw, h - 28); g.fillRect(w - x - bw, 14, bw, h - 28); };
  band(34, 26, '#c9553c'); band(68, 8, '#2e8f88'); band(84, 14, '#e8dcc0'); band(106, 8, '#c9553c');
  g.strokeStyle = '#2e8f88'; g.lineWidth = 5; for (let i = 0; i < 5; i++) { const cx = w / 2 + (i - 2) * 46; g.beginPath(); g.moveTo(cx, h / 2 - 54); g.lineTo(cx + 23, h / 2); g.lineTo(cx, h / 2 + 54); g.lineTo(cx - 23, h / 2); g.closePath(); g.stroke(); }
  g.fillStyle = '#c9553c'; for (let i = 0; i < 5; i++) { const cx = w / 2 + (i - 2) * 46; g.beginPath(); g.moveTo(cx, h / 2 - 20); g.lineTo(cx + 9, h / 2); g.lineTo(cx, h / 2 + 20); g.lineTo(cx - 9, h / 2); g.fill(); }
  g.strokeStyle = 'rgba(60,40,20,0.35)'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
  g.globalCompositeOperation = 'destination-out'; for (let y = 0; y < h; y += 7) { g.fillStyle = 'rgba(0,0,0,1)'; g.fillRect(0, y, 9 + Math.random() * 3, 3); g.fillRect(w - 9 - Math.random() * 3, y, 14, 3); }
});
// four island silhouettes side by side, fading into haze at the waterline
export function decalTextures() {
  return {
    crack: canvasTex(512, 512, (g, w) => {
      g.translate(w / 2, w / 2);
      const grad = g.createRadialGradient(0, 0, 4, 0, 0, w * 0.48); grad.addColorStop(0, 'rgba(8,7,6,0.85)'); grad.addColorStop(0.25, 'rgba(10,9,8,0.4)'); grad.addColorStop(1, 'rgba(10,9,8,0)');
      g.fillStyle = grad; g.fillRect(-w / 2, -w / 2, w, w);
      g.strokeStyle = 'rgba(5,4,4,0.92)'; g.lineCap = 'round';
      for (let i = 0; i < 13; i++) {
        let a = (i / 13) * Math.PI * 2 + Math.random() * 0.4, r = 0, x = 0, y = 0; const len = w * (0.25 + 0.22 * Math.random());
        g.beginPath(); g.moveTo(0, 0);
        while (r < len) { r += 10 + Math.random() * 16; a += (Math.random() - 0.5) * 0.7; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineWidth = Math.max(0.6, 5 * (1 - r / len)); g.lineTo(x, y); g.stroke(); g.beginPath(); g.moveTo(x, y);
          if (Math.random() < 0.18) { g.lineWidth = 1; g.lineTo(x + Math.cos(a + 1.2) * 26, y + Math.sin(a + 1.2) * 26); g.stroke(); g.beginPath(); g.moveTo(x, y); } }
      }
      for (let k = 0; k < 3; k++) { g.beginPath(); g.lineWidth = 1.2; const R = w * (0.1 + 0.1 * k); for (let a = 0; a < 6.3; a += 0.25) { const rr = R * (0.85 + 0.3 * Math.random()); if (Math.random() < 0.6) g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.stroke(); }
    }),
    scorch: canvasTex(256, 256, (g, w) => {
      const grad = g.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2); grad.addColorStop(0, 'rgba(4,3,2,0.95)'); grad.addColorStop(0.35, 'rgba(8,6,5,0.75)'); grad.addColorStop(0.7, 'rgba(14,11,9,0.3)'); grad.addColorStop(1, 'rgba(14,11,9,0)');
      g.fillStyle = grad; g.fillRect(0, 0, w, w);
      for (let i = 0; i < 26; i++) { const a = Math.random() * 6.3, r = w * (0.2 + 0.28 * Math.random()); g.strokeStyle = 'rgba(6,5,4,0.35)'; g.lineWidth = 2 + Math.random() * 5; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 20, w / 2 + Math.sin(a) * 20); g.lineTo(w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r); g.stroke(); }
    }),
  };
}
