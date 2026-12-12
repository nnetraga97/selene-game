// Web build of the character: simplified meshes, cleaned-up animation, compressed.
//   node optimize.mjs            -> ../out/tiger.web.glb (meshopt-compressed; what the viewer loads)
//   node optimize.mjs plain.glb  -> also writes a quantised-only copy that needs no decoder
// out/tiger.glb stays the full-detail master.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplifyPrimitive, resample, prune, quantize, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const KEEP = /^(Cable|Wire|Whiskers|Lid|Eye|Gem|DialLens)/;   // thin or tiny parts that simplification wrecks
const here = new URL('.', import.meta.url).pathname;

async function build(compress) {
  const doc = await io.read(here + '../out/tiger.glb');
  await doc.transform(weld());
  let before = 0, after = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const n = prim.getIndices().getCount() / 3; before += n;
      if (!KEEP.test(mesh.getName())) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.0004 });
      after += prim.getIndices().getCount() / 3;
    }
  }
  await doc.transform(resample(), prune(), compress ? meshopt({ encoder: MeshoptEncoder, level: 'medium' }) : quantize());
  return { doc, before, after };
}

const web = await build(true);
await io.write(here + '../out/tiger.web.glb', web.doc);
console.log(`triangles ${web.before} -> ${web.after}`);
if (process.argv[2]) await io.write(process.argv[2], (await build(false)).doc);
