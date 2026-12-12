"""Build the tiger character and export out/tiger.glb.
Usage: python build.py [--no-anim] [--anim-only]   (--anim-only reuses the rig from the last full build)"""
import sys, os, time, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy
BLEND = os.path.join(os.environ.get("TMPDIR", "/tmp"), "tiger_rig.blend")
t0 = time.time()
if "--anim-only" in sys.argv and os.path.exists(BLEND):
    # reuse the meshed, rigged character from the last full build and only re-author the clips
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    arm = bpy.data.objects["Tiger"]
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import head, body, rig
    parts = {}
    parts.update(head.build_head())
    print("head", round(time.time() - t0, 1))
    parts.update(body.build_body())
    print("body", round(time.time() - t0, 1))
    arm = rig.build_armature()
    rig.bind_all(parts, arm)
    rig.add_ik(arm)
    print("rig", round(time.time() - t0, 1))
    for img in bpy.data.images:                 # baked textures live only in memory until packed
        if img.has_data and not img.packed_file:
            img.pack()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
clips = {}
if "--no-anim" not in sys.argv:
    import anim
    clips = anim.author(arm)
    print("anim", round(time.time() - t0, 1))
out = os.path.join(HERE, "..", "out")
bpy.ops.export_scene.gltf(filepath=os.path.join(out, "tiger.glb"), export_yup=True, export_def_bones=True,
                          export_animations=bool(clips), export_animation_mode="ACTIVE_ACTIONS" if clips else "ACTIONS",
                          export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=False,
                          export_skins=True, export_vertex_color="ACTIVE", export_active_vertex_color_when_no_material=False, export_influence_nb=4, export_image_format="AUTO")
if clips:
    import split_clips
    split_clips.split(os.path.join(out, "tiger.glb"), clips)
if os.path.exists(os.path.join(out, "tiger.clips.json")):
    os.remove(os.path.join(out, "tiger.clips.json"))
tris = sum(len(o.data.loop_triangles) or sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
print("meshes", len([o for o in bpy.data.objects if o.type == "MESH"]), "tris", tris, "bones", len(arm.data.bones), "time", round(time.time() - t0, 1))
