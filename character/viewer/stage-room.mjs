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
fs.mkdirSync(out + 'room'); fs.copyFileSync(here + '../out/room/room.json', out + 'room/room.json');
// textures go into a few packs: far fewer files and requests
const packs = [{}], LIMIT = 9e6; let size = 0;
// only what the shipped props and room refer to
const pj = JSON.parse(fs.readFileSync(here + '../out/room/props.json', 'utf8'));
{ // ship only the props the level places
  const src = fs.readFileSync(here + 'src/room/level.js', 'utf8');
  for (const name of Object.keys(pj.props)) if (!new RegExp(`['"]${name}['"]|\\bD\\.${name}\\b`).test(src)) delete pj.props[name];
  fs.writeFileSync(out + 'room/props.json', JSON.stringify(pj)); console.log('props:', Object.keys(pj.props).join(' ')); }
const rj = JSON.parse(fs.readFileSync(here + '../out/room/room.json', 'utf8')), used = new Set([rj.lightmap.file]);
for (const p of Object.values(pj.props)) for (const m of p.mats) for (const k of ['d', 'n', 'a', 'e']) if (m[k]) used.add(m[k]);
for (const m of Object.values(rj.meshes)) for (const k of 'dna') used.add(`${m.tex}_${k}.webp`);
for (const f of fs.readdirSync(here + '../out/room/tex')) if (/^(inner_|x_)/.test(f)) used.add(f);
for (const f of fs.readdirSync(here + '../out/room/tex').sort()) { if (!used.has(f)) continue; const b = fs.readFileSync(here + '../out/room/tex/' + f); if (size + b.length > LIMIT && size) { packs.push({}); size = 0; } packs[packs.length - 1][f] = b.toString('base64'); size += b.length; }
packs.forEach((files, i) => fs.writeFileSync(out + `room/tex${i}.json`, JSON.stringify({ files })));
fs.writeFileSync(out + 'index.html', fs.readFileSync(out + 'index.html', 'utf8').replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta name="texture-packs" content="${packs.length}">`));
console.log([...need].join(' '), fs.statSync(out + 'tiger.b64.json').size);
