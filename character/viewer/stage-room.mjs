// Stage the destruction room as a self-contained folder (dist-room/) for hosts that only serve html/js/json:
//   npx vite build && node optimize.mjs plain.glb && node stage-room.mjs plain.glb
import fs from 'fs';
const here = new URL('.', import.meta.url).pathname, out = here + 'dist-room/', glb = process.argv[2];
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out + 'assets', { recursive: true });
const html = fs.readFileSync(here + 'dist/room.html', 'utf8'); fs.writeFileSync(out + 'index.html', html.replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="model-wrapped" content="1">'));
const need = new Set([...html.matchAll(/assets\/([\w.\-]+)/g)].map((m) => m[1]));
for (let grew = true; grew;) { grew = false; for (const f of [...need]) for (const m of fs.readFileSync(here + 'dist/assets/' + f, 'utf8').matchAll(/["']\.\/([\w.\-]+\.js)["']/g)) if (!need.has(m[1]) && fs.existsSync(here + 'dist/assets/' + m[1])) { need.add(m[1]); grew = true; } }
for (const f of need) fs.copyFileSync(here + 'dist/assets/' + f, out + 'assets/' + f);
fs.writeFileSync(out + 'tiger.b64.json', JSON.stringify({ data: fs.readFileSync(glb).toString('base64') }));
fs.cpSync(here + '../out/room', out + 'room', { recursive: true });
console.log([...need].join(' '), fs.statSync(out + 'tiger.b64.json').size);
