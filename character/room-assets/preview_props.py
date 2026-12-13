"""Render the built library back from its exported streams: intact next to an exploded view.
   blender-python preview_props.py -- <lib dir> <raw json> <out dir> [keys...]"""
import bpy, sys, os, json, math
import numpy as np
from mathutils import Vector
argv = sys.argv[sys.argv.index("--") + 1:]
LIB, RAW, OUT = argv[:3]; ONLY = argv[3:]
os.makedirs(OUT, exist_ok=True)
man = json.load(open(RAW)); blob = open(RAW[:-5] + ".bin", "rb").read()
INNER = {"wood": (0.72, 0.52, 0.30), "solid": (0.55, 0.53, 0.5), "ceramic": (0.75, 0.6, 0.5)}

def material(name, tex, color, inner=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    if tex and not inner:
        t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(os.path.join(LIB, "tex", tex))
        m.node_tree.links.new(t.outputs[0], b.inputs["Base Color"])
    else:
        b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = 0.7
    return m

def render(key, p):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    nv, ni = p["nv"], p["ni"]
    q = np.frombuffer(blob, dtype=np.uint16, count=nv * 4, offset=p["pos"]).reshape(-1, 4)[:, :3].astype(np.float64)
    pos = q / 65535 * np.array(p["ext"]) + np.array(p["mn"])
    uv = np.frombuffer(blob, dtype=np.uint16, count=nv * 2, offset=p["uv"]).reshape(-1, 2) / 65535 * np.array(p["uext"]) + np.array(p["umn"])
    idx = np.frombuffer(blob, dtype=np.uint32, count=ni, offset=p["idx"])
    pos_b = np.stack([pos[:, 0], -pos[:, 2], pos[:, 1]], 1)       # back to z-up
    mats = [material(f"m{i}", m.get("d"), m.get("color", (0.6, 0.6, 0.6))) for i, m in enumerate(p["mats"])]
    mats.append(material("inner", None, INNER.get(p["cls"], (0.2, 0.2, 0.2)), True))
    size = np.array(p["ext"]); R = float(np.linalg.norm(size)) * 0.5
    centre = np.array([0, 0, size[1] / 2])
    for side, spread in ((-1, 0.0), (1, 0.55)):
        for pc in p["pieces"]:
            tris = []; tm = []
            for mat, i0, n in pc["runs"]:
                if spread == 0 and mat == len(p["mats"]): continue
                tris.append(idx[i0:i0 + n].reshape(-1, 3)); tm += [mat] * (n // 3)
            if not tris: continue
            tris = np.concatenate(tris)
            used, inv = np.unique(tris, return_inverse=True)
            me = bpy.data.meshes.new("p")
            me.from_pydata(pos_b[used].tolist(), [], inv.reshape(-1, 3).tolist())
            for m in mats: me.materials.append(m)
            me.polygons.foreach_set("material_index", tm)
            l = me.uv_layers.new(name="uv")
            lu = uv[used][inv.reshape(-1)]; lu[:, 1] = 1 - lu[:, 1]
            l.data.foreach_set("uv", lu.reshape(-1))
            me.update()
            ob = bpy.data.objects.new("p", me); sc.collection.objects.link(ob)
            c = np.array([pc["c"][0], -pc["c"][2], pc["c"][1]])
            ob.location = Vector((side * R * 1.6, 0, 0)) + Vector((c - centre) * spread * (1.6 if len(p["pieces"]) > 1 else 0))
    cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co
    co.location = Vector((R * 1.2, -R * 7.2, R * 3.2 + size[1] / 2)); cam.lens = 60
    d = Vector((0, 0, size[1] / 2)) - co.location; co.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sun = bpy.data.lights.new("s", "SUN"); sun.energy = 4; so = bpy.data.objects.new("s", sun); sc.collection.objects.link(so); so.rotation_euler = (0.9, 0.1, 0.5)
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.35, 0.37, 0.4, 1)
    sc.render.engine = "CYCLES"; sc.cycles.samples = 12; sc.cycles.use_denoising = False
    sc.render.resolution_x = 560; sc.render.resolution_y = 320; sc.render.filepath = os.path.join(OUT, key + ".png")
    bpy.ops.render.render(write_still=True)

for key, p in man["props"].items():
    if ONLY and key not in ONLY: continue
    render(key, p)
