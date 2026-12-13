"""Thumbnail + stats for every downloaded model (Cycles CPU)."""
import bpy, os, sys, json, math
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[sys.argv.index("--") + 1]
os.makedirs(OUT, exist_ok=True); stats = {}
for aid in sorted(os.listdir(os.path.join(HERE, "src"))):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "src", aid, aid + ".gltf"))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    lo, hi, tris = Vector((1e9,) * 3), Vector((-1e9,) * 3), 0
    for o in meshes:
        o.data.calc_loop_triangles(); tris += len(o.data.loop_triangles)
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c); lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    size = hi - lo; c = (lo + hi) / 2; r = size.length / 2
    stats[aid] = {"size": [round(v, 3) for v in size], "min": [round(v, 3) for v in lo], "tris": tris, "objects": [(o.name, len(o.data.loop_triangles)) for o in meshes][:40], "mats": sorted({m.name for o in meshes for m in o.data.materials if m})}
    s = bpy.context.scene; s.render.engine = "CYCLES"; s.cycles.samples = 12; s.cycles.use_denoising = True; s.render.resolution_x = s.render.resolution_y = 240
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); s.collection.objects.link(cam); s.camera = cam
    d = Vector((1.0, -1.25, 0.7)).normalized(); cam.location = c + d * r * 2.9; cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = 50
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.78, 0.82, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 1.0
    sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); sun.data.energy = 3; sun.rotation_euler = (0.9, 0, 0.6); s.collection.objects.link(sun)
    s.render.filepath = os.path.join(OUT, aid + ".png"); bpy.ops.render.render(write_still=True)
json.dump(stats, open(os.path.join(OUT, "stats.json"), "w"), indent=1)
