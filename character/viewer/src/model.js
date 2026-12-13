import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Load the character GLB; hosts that cannot serve .glb get the same bytes base64-wrapped in JSON.
export async function loadModel(urls = ['./tiger.web.glb', './tiger.glb']) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  if (document.querySelector('meta[name="model-wrapped"]')) urls = [];        // staged build: only the wrapped copy exists
  for (const url of urls) {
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
