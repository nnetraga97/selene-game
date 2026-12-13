// Compress the raw geometry streams written by the Blender scripts (meshopt) and wrap them in JSON
// (the artifact host serves images and JSON, but not arbitrary binaries).
//   node pack.mjs <raw.json> <out.json>
import fs from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer';
const [, , src, dst] = process.argv;
await MeshoptEncoder.ready;
const man = JSON.parse(fs.readFileSync(src));
const raw = fs.readFileSync(src.replace(/\.json$/, '.bin'));
const chunks = []; let size = 0;
const STREAMS = { pos: 8, nor: 4, uv: 4, uv2: 4 };
function put(buf) { const o = size; chunks.push(buf); size += buf.length; return [o, buf.length]; }
for (const group of ['props', 'meshes']) {
  for (const m of Object.values(man[group] || {})) {
    for (const [k, stride] of Object.entries(STREAMS)) {
      if (m[k] === undefined) continue;
      const view = new Uint8Array(raw.buffer, raw.byteOffset + m[k], m.nv * stride);
      m[k] = put(MeshoptEncoder.encodeVertexBuffer(view, m.nv, stride));
    }
    const idx = new Uint8Array(raw.buffer, raw.byteOffset + m.idx, m.ni * 4);
    m.idx = put(MeshoptEncoder.encodeIndexBuffer(idx, m.ni, 4));
  }
}
const all = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.length)));
man.data = all.toString('base64');
fs.writeFileSync(dst, JSON.stringify(man));
console.log(`${dst}: raw ${(raw.length / 1e6).toFixed(2)} MB -> ${(all.length / 1e6).toFixed(2)} MB, json ${(fs.statSync(dst).size / 1e6).toFixed(2)} MB`);
