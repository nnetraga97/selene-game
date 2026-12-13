"""The static room: geometry, PBR texture sets, colliders and a baked lightmap (Cycles).

All layout is authored in game space (x right, y up, z towards the camera's default back wall), metres.
  blender-python room.py -- <out dir> [--samples N] [--size N] [--nobake]
Writes room.raw.json/.bin (packed by pack.mjs), tex/room_*.webp and tex/lightmap.webp.
"""
import bpy, bmesh, sys, os, json, math
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index("--") + 1:]
OUT = argv[0]
def opt(name, d): return type(d)(argv[argv.index(name) + 1]) if name in argv else d
SAMPLES = opt("--samples", 192); LM = opt("--size", 2048); NOBAKE = "--nobake" in argv
os.makedirs(os.path.join(OUT, "tex"), exist_ok=True)

W, D, H = 14.0, 11.0, 5.2
X0, X1, Z0, Z1 = -W / 2, W / 2, -D / 2, D / 2

# material -> (Poly Haven texture set, metres per repeat, texture size)
MATS = {
    "floor":    ("concrete_floor_worn_001", 3.2, 2048),
    "brick":    ("red_brick_plaster_patch_02", 2.4, 2048),
    "concrete": ("concrete_wall_008", 2.6, 1024),
    "paint":    ("painted_concrete", 2.2, 1024),
    "roof":     ("corrugated_iron_02", 2.0, 1024),
    "steel":    ("green_metal_rust", 1.6, 1024),
    "oxide":    ("rusty_painted_metal", 1.6, 1024),
    "shutter":  ("painted_metal_shutter", 1.5, 1024),
    "plate":    ("metal_plate", 1.0, 1024),
}
INNER = {"wood": ("plywood", 512), "solid": ("concrete_debris", 512), "ceramic": ("worn_plaster_wall", 256)}

geo = {k: {"pos": [], "nor": [], "uv": [], "idx": []} for k in MATS}
colliders = []          # [cx, cy, cz, hx, hy, hz, material]

def quad(mat, p, n, uvs):
    g = geo[mat]; b = len(g["pos"])
    g["pos"] += p; g["nor"] += [n] * 4; g["uv"] += uvs; g["idx"] += [b, b + 1, b + 2, b, b + 2, b + 3]

def box(mat, c, s, collide=True, faces="xXyYzZ", rot=0.0, uvrot=False, sound=None):
    """Axis-aligned box (optionally rotated about its z axis by `rot`, for truss diagonals)."""
    cx, cy, cz = c; hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2
    t = MATS[mat][1]
    cr, sr = math.cos(rot), math.sin(rot)
    def tf(x, y, z):
        return (cx + x * cr - y * sr, cy + x * sr + y * cr, cz + z)
    def tn(x, y, z):
        return (x * cr - y * sr, x * sr + y * cr, z)
    F = {
        "X": ((1, 0, 0), [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)], lambda p: (-p[2], p[1])),
        "x": ((-1, 0, 0), [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)], lambda p: (p[2], p[1])),
        "Y": ((0, 1, 0), [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)], lambda p: (p[0], -p[2])),
        "y": ((0, -1, 0), [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)], lambda p: (p[0], p[2])),
        "Z": ((0, 0, 1), [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)], lambda p: (p[0], p[1])),
        "z": ((0, 0, -1), [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)], lambda p: (-p[0], p[1])),
    }
    for k in faces:
        n, ps, uvf = F[k]
        wp = [tf(*p) for p in ps]
        if rot:  uv = [((p[0] + cx) / t, (p[1] + cy) / t) if k in "Zz" else (uvf(p)[0] / t, uvf(p)[1] / t) for p in ps]
        else:    uv = [uvf(q) for q in wp]; uv = [(u / t, v / t) for u, v in uv]
        if uvrot: uv = [(v, u) for u, v in uv]
        quad(mat, wp, tn(*n), uv)
    if collide and not rot:
        colliders.append([round(v, 4) for v in (cx, cy, cz, hx, hy, hz)] + [sound or mat])

def cyl(mat, a, b, r, seg=14, collide=False):
    """Capped-less cylinder between two points (pipes, conduit)."""
    a = Vector(a); b = Vector(b); ax = (b - a); L = ax.length; ax.normalize()
    u = ax.cross(Vector((0, 1, 0)) if abs(ax.y) < 0.9 else Vector((1, 0, 0))).normalized(); v = ax.cross(u)
    t = MATS[mat][1]
    for i in range(seg):
        a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
        n0 = u * math.cos(a0) + v * math.sin(a0); n1 = u * math.cos(a1) + v * math.sin(a1)
        g = geo[mat]; base = len(g["pos"])
        g["pos"] += [tuple(a + n0 * r), tuple(a + n1 * r), tuple(b + n1 * r), tuple(b + n0 * r)]
        g["nor"] += [tuple(n0), tuple(n1), tuple(n1), tuple(n0)]
        c0, c1 = r * a0 / t, r * a1 / t
        g["uv"] += [(0, c0), (0, c1), (L / t, c1), (L / t, c0)]
        g["idx"] += [base, base + 1, base + 2, base, base + 2, base + 3]

# ---------------------------------------------------------------------------- layout
T = 0.3
box("floor", (0, -0.15, 0), (W + 2 * T, 0.3, D + 2 * T), faces="Y")
box("roof", (0, H + 0.1, 0), (W + 2 * T, 0.2, D + 2 * T), faces="y")
# skylight wells are just bright panels (game side); the roof stays closed for the bake

WIN = dict(xs=(-4.4, 0.0, 4.4), w=2.9, y0=2.05, y1=4.35)
# north wall (z = Z0) with window openings
box("brick", (0, WIN["y0"] / 2, Z0 - T / 2), (W + 2 * T, WIN["y0"], T), faces="Z")
box("brick", (0, (WIN["y1"] + H) / 2, Z0 - T / 2), (W + 2 * T, H - WIN["y1"], T), faces="Z")
edges = [X0 - T] + [e for x in WIN["xs"] for e in (x - WIN["w"] / 2, x + WIN["w"] / 2)] + [X1 + T]
for i in range(0, len(edges), 2):
    a, b = edges[i], edges[i + 1]
    box("brick", ((a + b) / 2, (WIN["y0"] + WIN["y1"]) / 2, Z0 - T / 2), (b - a, WIN["y1"] - WIN["y0"], T), faces="ZxX", collide=False)
colliders.append([0, H / 2, Z0 - T / 2, W / 2 + T, H / 2, T / 2, "brick"])
colliders[:] = [c for c in colliders if not (c[6] == "brick" and c[4] < H / 2 - 0.01 and abs(c[2] - (Z0 - T / 2)) < 1e-6)] + []
for x in WIN["xs"]:
    y0, y1, w = WIN["y0"], WIN["y1"], WIN["w"]
    box("concrete", (x, y0 - 0.04, Z0 + 0.03), (w + 0.3, 0.1, 0.36), collide=False)                 # sill
    box("concrete", (x, y1 + 0.09, Z0 - 0.05), (w + 0.3, 0.18, 0.24), collide=False)               # lintel
    zf = Z0 - 0.13
    for i in range(5):                                                                               # mullions
        box("steel", (x - w / 2 + w * i / 4, (y0 + y1) / 2, zf), (0.06 if i in (0, 4) else 0.04, y1 - y0, 0.06), collide=False)
    for j in range(4):
        box("steel", (x, y0 + (y1 - y0) * j / 3, zf), (w, 0.06 if j in (0, 3) else 0.04, 0.06), collide=False)

box("brick", (0, H / 2, Z1 + T / 2), (W + 2 * T, H, T), faces="z")
box("brick", (X0 - T / 2, H / 2, 0), (T, H, D), faces="X")
box("brick", (X1 + T / 2, H / 2, 0), (T, H, D), faces="x")

# painted dado with a cap rail
DADO = 1.05
for (c, s) in (((0, DADO / 2, Z0 + 0.03), (W, DADO, 0.06)), ((0, DADO / 2, Z1 - 0.03), (W, DADO, 0.06)),
               ((X0 + 0.03, DADO / 2, 0), (0.06, DADO, D)), ((X1 - 0.03, DADO / 2, 0), (0.06, DADO, D))):
    box("paint", c, s, collide=False)
    box("concrete", (c[0], DADO + 0.03, c[2]), (s[0] + (0.04 if s[0] < 1 else 0), 0.06, s[2] + (0.04 if s[2] < 1 else 0)), collide=False)

# concrete piers carrying the trusses
TRUSS_Z = (-3.6, 0.0, 3.6)
for z in TRUSS_Z:
    for x in (X0 + 0.2, X1 - 0.2):
        box("concrete", (x, 2.2, z), (0.4, 4.4, 0.5))
        box("concrete", (x + (0.08 if x < 0 else -0.08), 4.47, z), (0.56, 0.14, 0.66), collide=False)
for x in (-2.2, 2.2):
    box("concrete", (x, H / 2, Z0 + 0.14), (0.5, H, 0.28))
for x in (-4.6, 0.0, 4.6):
    box("concrete", (x, H / 2, Z1 - 0.14), (0.5, H, 0.28))

# steel roof trusses (Pratt), purlins
YB, YT = 4.34, 5.02
for z in TRUSS_Z:
    box("steel", (0, YB, z), (W, 0.14, 0.16), collide=False)
    box("steel", (0, YT, z), (W, 0.12, 0.16), collide=False)
    n = 8; step = W / n
    for i in range(n + 1):
        x = X0 + i * step
        if 0 < i < n: box("steel", (x, (YB + YT) / 2, z), (0.07, YT - YB - 0.12, 0.1), collide=False)
    for i in range(n):
        xa, xb = X0 + i * step, X0 + (i + 1) * step
        up = i < n // 2
        ang = math.atan2((YT - YB) * (1 if up else -1), step)
        L = math.hypot(step, YT - YB) - 0.12
        box("steel", ((xa + xb) / 2, (YB + YT) / 2, z), (L, 0.06, 0.08), collide=False, rot=ang)
    colliders.append([0, (YB + YT) / 2, z, W / 2, (YT - YB) / 2 + 0.07, 0.08, "steel"])
for x in np.linspace(X0 + 0.9, X1 - 0.9, 7):
    box("oxide", (float(x), 5.13, 0), (0.1, 0.12, D), collide=False)

# loading dock: raised slab with steps, steel nosing
PX0, PX1, PZ0, PH = X0, X0 + 3.6, Z1 - 2.7, 0.62
box("concrete", ((PX0 + PX1) / 2, PH / 2, (PZ0 + Z1) / 2), (PX1 - PX0, PH, Z1 - PZ0), faces="XYz")
box("plate", ((PX0 + PX1) / 2, PH + 0.006, PZ0 + 0.2), (PX1 - PX0, 0.012, 0.4), collide=False, faces="YzX")
box("plate", (PX1 - 0.2, PH + 0.006, (PZ0 + 0.4 + Z1) / 2), (0.4, 0.012, Z1 - PZ0 - 0.4), collide=False, faces="YX")
for i, h in enumerate((0.21, 0.42)):
    box("concrete", (PX1 + 0.3 * (2 - i) - 0.15, h / 2, Z1 - 0.8), (0.3, h, 1.6), faces="XYz")

# sliding loading door on the east wall, in a steel frame
DZ, DW, DH = -1.2, 3.4, 3.5
box("shutter", (X1 - 0.05, DH / 2, DZ), (0.1, DH, DW), collide=False, faces="x", uvrot=False)
for z in (DZ - DW / 2 - 0.08, DZ + DW / 2 + 0.08):
    box("steel", (X1 - 0.08, DH / 2 + 0.05, z), (0.16, DH + 0.1, 0.16), collide=False)
box("steel", (X1 - 0.08, DH + 0.13, DZ), (0.16, 0.2, DW + 0.5), collide=False)
box("oxide", (X1 - 0.12, DH + 0.3, DZ), (0.06, 0.08, DW * 2), collide=False)          # track
colliders.append([X1 - 0.07, DH / 2, DZ, 0.09, DH / 2 + 0.2, DW / 2 + 0.2, "shutter"])

# pipe run along the south wall + riser
for y, r, m in ((3.55, 0.075, "oxide"), (3.82, 0.05, "steel"), (3.3, 0.035, "oxide")):
    cyl(m, (X0, y, Z1 - 0.2 - r), (X1, y, Z1 - 0.2 - r), r)
    for x in np.arange(X0 + 0.8, X1, 2.3):
        cyl(m, (float(x) - 0.03, y, Z1 - 0.2 - r), (float(x) + 0.03, y, Z1 - 0.2 - r), r * 1.45, seg=12)
for x in np.arange(X0 + 1.4, X1, 2.3):
    box("steel", (float(x), 3.55, Z1 - 0.08), (0.05, 0.75, 0.16), collide=False)
cyl("oxide", (5.9, 0, Z1 - 0.3), (5.9, 3.55, Z1 - 0.3), 0.075)
box("steel", (5.9, 1.3, Z1 - 0.3), (0.22, 0.22, 0.22), collide=False)
colliders.append([0, 3.55, Z1 - 0.2, W / 2, 0.4, 0.2, "steel"])
colliders.append([5.9, 1.8, Z1 - 0.3, 0.1, 1.8, 0.1, "steel"])
# conduit on the west wall
for y in (2.9, 3.0):
    cyl("steel", (X0 + 0.05, y, Z0 + 0.5), (X0 + 0.05, y, PZ0 - 0.3), 0.022, seg=8)

LIGHTS = {
    "sun": {"dir": [0.36, 0.66, -0.66], "color": [1.0, 0.86, 0.68], "strength": 4.6},
    "sky": {"color": [0.62, 0.76, 1.0], "strength": 1.1},
    "skylights": [[-3.3, H - 0.02, 0.2, 1.3, 3.0], [3.3, H - 0.02, 0.2, 1.3, 3.0]],
    "pendants": [[-2.8, 3.0, -0.9], [2.6, 3.0, 1.3]],
    "tubes": [[-5.2, 4.2, 3.6], [0.6, 4.2, 3.6], [5.0, 4.2, -3.6]],
    "wall": [[X1 - 0.2, 2.9, 2.6], [X0 + 0.2, 2.9, -2.2]],
    "pendant_power": 330.0, "tube_power": 90.0, "wall_power": 45.0,
    "pendant_color": [1.0, 0.72, 0.42], "tube_color": [0.8, 0.92, 1.0], "wall_color": [1.0, 0.62, 0.32],
}

# ---------------------------------------------------------------------------- blender scene
def g2b(p): return (p[0], -p[2], p[1])

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
mesh_objs = {}
for mat, g in geo.items():
    if not g["pos"]: continue
    me = bpy.data.meshes.new(mat)
    nq = len(g["pos"]) // 4
    idx = np.arange(nq * 4).reshape(-1, 4)
    me.from_pydata([g2b(p) for p in g["pos"]], [], idx.tolist())
    uv = me.uv_layers.new(name="uv"); arr = np.array(g["uv"])[idx.reshape(-1)]
    uv.data.foreach_set("uv", arr.reshape(-1).astype(np.float32))
    me.uv_layers.new(name="lm")
    m = bpy.data.materials.new(mat); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    src = os.path.join(HERE, "src_tex", MATS[mat][0])
    tex.image = bpy.data.images.load(os.path.join(src, "diff.jpg"))
    uvn = nt.nodes.new("ShaderNodeUVMap"); uvn.uv_map = "uv"; nt.links.new(uvn.outputs[0], tex.inputs[0])
    nt.links.new(tex.outputs[0], b.inputs["Base Color"]); b.inputs["Roughness"].default_value = 0.85
    me.materials.append(m)
    ob = bpy.data.objects.new(mat, me); sc.collection.objects.link(ob); mesh_objs[mat] = ob
    g["vn"] = np.array(g["nor"])

# join for a shared lightmap atlas
bpy.ops.object.select_all(action="DESELECT")
for o in mesh_objs.values(): o.select_set(True)
first = list(mesh_objs.values())[0]; bpy.context.view_layer.objects.active = first
order = [o.name for o in mesh_objs.values()]
bpy.ops.object.join()
room = bpy.context.view_layer.objects.active; me = room.data
me.uv_layers.active = me.uv_layers["lm"]
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.lightmap_pack(PREF_CONTEXT="ALL_FACES", PREF_PACK_IN_ONE=True, PREF_NEW_UVLAYER=False, PREF_BOX_DIV=24, PREF_MARGIN_DIV=0.25)
bpy.ops.object.mode_set(mode="OBJECT")

def bake():
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6; sc.cycles.diffuse_bounces = 5
    sc.render.bake.margin = 6; sc.render.bake.use_clear = True
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*LIGHTS["sky"]["color"], 1); bg.inputs[1].default_value = LIGHTS["sky"]["strength"]
    sun = bpy.data.lights.new("sun", "SUN"); sun.energy = LIGHTS["sun"]["strength"]; sun.color = LIGHTS["sun"]["color"]; sun.angle = math.radians(2.5)
    so = bpy.data.objects.new("sun", sun); sc.collection.objects.link(so)
    d = Vector(g2b(LIGHTS["sun"]["dir"])).normalized()
    so.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    dyn = [so]; stat = []
    def lamp(kind, pos, power, color, **kw):
        l = bpy.data.lights.new(kind, kw.pop("type", "POINT")); l.energy = power; l.color = color
        for k, v in kw.items(): setattr(l, k, v)
        o = bpy.data.objects.new(kind, l); sc.collection.objects.link(o); o.location = g2b(pos); return o
    for p in LIGHTS["pendants"]:
        o = lamp("pendant", p, LIGHTS["pendant_power"], LIGHTS["pendant_color"], type="SPOT", spot_size=math.radians(140), spot_blend=0.6, shadow_soft_size=0.12); dyn.append(o)
    for p in LIGHTS["wall"]:
        dyn.append(lamp("wall", p, LIGHTS["wall_power"], LIGHTS["wall_color"], shadow_soft_size=0.08))
    for p in LIGHTS["tubes"]:
        dyn.append(lamp("tube", p, LIGHTS["tube_power"], LIGHTS["tube_color"], shadow_soft_size=0.3))
    for (x, y, z, w_, l_) in LIGHTS["skylights"]:
        o = lamp("skylight", (x, y, z), 230.0, (0.72, 0.84, 1.0), type="AREA", shape="RECTANGLE", size=w_, size_y=l_); stat.append(o)
    imgs = {}
    for name in ("ind", "dir"):
        imgs[name] = bpy.data.images.new("lm_" + name, LM, LM, float_buffer=True, alpha=False)
    nodes = []
    for m in me.materials:
        n = m.node_tree.nodes.new("ShaderNodeTexImage"); m.node_tree.nodes.active = n; nodes.append(n)
    bpy.ops.object.select_all(action="DESELECT"); room.select_set(True); bpy.context.view_layer.objects.active = room
    def run(img, flt, hide):
        for n in nodes: n.image = imgs[img]
        for o in dyn + stat: o.hide_render = o in hide
        bpy.ops.object.bake(type="DIFFUSE", pass_filter=flt, uv_layer="lm", margin=6)
    run("ind", {"INDIRECT"}, [])
    run("dir", {"DIRECT"}, dyn)
    out = np.zeros((LM, LM, 3), dtype=np.float32)
    for k in imgs:
        a = np.empty(LM * LM * 4, dtype=np.float32); imgs[k].pixels.foreach_get(a)
        out += a.reshape(LM, LM, 4)[:, :, :3]
    out = out[::-1] * math.pi                 # top row first; radiance -> irradiance
    np.save(os.path.join(OUT, "lightmap.npy"), out.astype(np.float16))
    return out

RANGE = 8.0
def save_lightmap(lin):
    from PIL import Image
    v = np.clip(lin / RANGE, 0, 1)
    s = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - 0.055)
    Image.fromarray((s * 255 + 0.5).astype(np.uint8), "RGB").save(os.path.join(OUT, "tex", "lightmap.webp"), "WEBP", lossless=True, method=6)

if not NOBAKE:
    lin = bake(); save_lightmap(lin)
    print("lightmap mean", lin.mean(axis=(0, 1)), "max", lin.max(), "p99", np.percentile(lin, 99))

# ---------------------------------------------------------------------------- export
me = room.data
nl = len(me.loops)
co = np.empty(len(me.vertices) * 3, dtype=np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
lv = np.empty(nl, dtype=np.int32); me.loops.foreach_get("vertex_index", lv)
uv = np.empty(nl * 2, dtype=np.float32); me.uv_layers["uv"].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
lm = np.empty(nl * 2, dtype=np.float32); me.uv_layers["lm"].data.foreach_get("uv", lm); lm = lm.reshape(-1, 2)
cn = np.empty(nl * 3, dtype=np.float32); me.corner_normals.foreach_get("vector", cn); cn = cn.reshape(-1, 3)
pm = np.empty(len(me.polygons), dtype=np.int32); me.polygons.foreach_get("material_index", pm)
ps = np.empty(len(me.polygons), dtype=np.int32); me.polygons.foreach_get("loop_start", ps)
# flat normals from geometry (boxes) but smooth for pipes: reuse authoring normals by nearest match is overkill;
# polygons are triangles here, loops are unique corners
blob = bytearray(); man = {"meshes": {}, "colliders": colliders, "lights": LIGHTS, "lightmap": {"file": "lightmap.webp", "range": RANGE},
                           "size": [W, H, D], "windows": WIN, "dock": [PX0, PX1, PZ0, PH], "door": [DZ, DW, DH], "inner": {}}
def push(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return o
for mi, m in enumerate(me.materials):
    polys = np.nonzero(pm == mi)[0]
    loops = (ps[polys][:, None] + np.array([0, 1, 2, 0, 2, 3])[None]).reshape(-1)
    P = co[lv[loops]]; P = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1)
    # authoring normals: match by position order (join keeps per-object vertex order)
    g = geo[m.name]
    N = np.array(g["nor"], dtype=np.float32)[(np.arange(len(g["pos"]) // 4)[:, None] * 4 + np.array([0, 1, 2, 0, 2, 3])[None]).reshape(-1)]
    assert len(N) == len(P), (m.name, len(N), len(P))
    U = uv[loops].copy(); U[:, 1] = 1 - U[:, 1]
    L = lm[loops].copy(); L[:, 1] = 1 - L[:, 1]
    key = np.concatenate([np.round(P, 4), np.round(N, 2), np.round(U, 4), np.round(L, 5)], 1)
    _, first_i, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    P, N, U, L = P[first_i], N[first_i], U[first_i], L[first_i]
    mn = P.min(0); ext = np.maximum(P.max(0) - mn, 1e-6)
    q = np.zeros((len(P), 4), dtype=np.uint16); q[:, :3] = np.round((P - mn) / ext * 65535)
    qn = np.zeros((len(P), 4), dtype=np.int8); qn[:, :3] = np.round(N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9) * 127)
    umn = U.min(0); uext = np.maximum(U.max(0) - umn, 1e-6)
    qu = np.round((U - umn) / uext * 65535).astype(np.uint16)
    ql = np.round(np.clip(L, 0, 1) * 65535).astype(np.uint16)
    man["meshes"][m.name] = {"nv": len(P), "ni": len(inv), "mn": mn.round(5).tolist(), "ext": ext.round(5).tolist(),
                             "umn": umn.round(5).tolist(), "uext": uext.round(5).tolist(),
                             "pos": push(q), "nor": push(qn), "uv": push(qu), "uv2": push(ql), "idx": push(inv.astype(np.uint32)),
                             "tex": "room_" + m.name}
json.dump(man, open(os.path.join(OUT, "room.raw.json"), "w"))
open(os.path.join(OUT, "room.raw.bin"), "wb").write(blob)

if "--notex" not in argv:
    from PIL import Image
    def conv(src, dst, size, q):
        im = Image.open(src).convert("RGB")
        if im.size[0] != size: im = im.resize((size, size), Image.LANCZOS)
        im.save(dst, "WEBP", quality=q, method=6)
    for mat, (tid, _, size) in MATS.items():
        for k, f, q in (("d", "diff", 88), ("n", "nor", 90), ("a", "arm", 86)):
            conv(os.path.join(HERE, "src_tex", tid, f + ".jpg"), os.path.join(OUT, "tex", f"room_{mat}_{k}.webp"), size, q)
    for cls, (tid, size) in INNER.items():
        for k, f, q in (("d", "diff", 86), ("n", "nor", 88)):
            conv(os.path.join(HERE, "src_tex", tid, f + ".jpg"), os.path.join(OUT, "tex", f"inner_{cls}_{k}.webp"), size, q)
print("room ok", {k: v["nv"] for k, v in man["meshes"].items()}, len(colliders), "colliders")
