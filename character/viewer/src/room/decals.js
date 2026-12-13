// Painted markings and impact decals (drawn at start-up; everything else in the room is scanned).
import * as THREE from 'three';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export const stencil = (text, { w = 512, h = 128, color = '#d9d2bd', font = 86, alpha = 0.8 } = {}) => canvasTex(w, h, (g) => {
  g.font = `900 ${font}px "Arial Narrow", Impact, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; g.globalAlpha = alpha;
  g.fillText(text, w / 2, h / 2 + 4);
  g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 1;
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.5})`; g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 7, 1 + Math.random() * 3); }
});
export const hazardTex = () => canvasTex(256, 64, (g, w, h) => {
  g.fillStyle = '#d6a416'; g.fillRect(0, 0, w, h); g.fillStyle = '#15130f';
  for (let x = -h; x < w + h; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 32 + h, 0); g.lineTo(x + h, 0); g.fill(); }
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.45})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 9, 1 + Math.random() * 2); }
});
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
