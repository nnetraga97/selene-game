"""Scanned props -> pre-fractured web library.

Each Poly Haven model is welded, optionally decimated, split into structural parts (its own
loose shells, or Voronoi cells) and every part is cut into shards with capped interior faces.
Output: <out>/props.raw.json + props.raw.bin (quantised streams, see pack.mjs) and webp textures.

  blender-python build_props.py -- <out dir> [prop keys...]
"""
import bpy, bmesh, sys, os, json, math, random
import numpy as np
from mathutils import Vector, Matrix
from mathutils.kdtree import KDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from catalog import PROPS, CLASSES

argv = sys.argv[sys.argv.index("--") + 1:]
OUT = argv[0]; ONLY = argv[1:]
os.makedirs(os.path.join(OUT, "tex"), exist_ok=True)

DIRS = []
for x in (-1, 0, 1):
    for y in (-1, 0, 1):
        for z in (-1, 0, 1):
            if x or y or z: DIRS.append(Vector((x, y, z)).normalized())
for a in range(8):
    for h in (-0.45, 0.45):
        t = a * math.pi / 4 + 0.39
        DIRS.append(Vector((math.cos(t), math.sin(t), h)).normalized())

def support(points, limit=24):
    """A small point set with (nearly) the same convex hull: extreme points along fixed directions."""
    P = np.asarray(points, dtype=np.float64)
    if len(P) == 0: return []
    D = np.array([list(d) for d in DIRS])
    idx = set(np.argmax(P @ D.T, axis=0).tolist())
    pts = [P[i] for i in sorted(idx)][:limit]
    return [[round(float(c), 4) for c in p] for p in pts]

def load(cfg):
    if cfg.get("gen"):
        import gen
        objs = [gen.make(cfg)]; src = cfg["gen"]
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        src = cfg["src"]
        bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "src", src, src + ".gltf"))
        objs = [o for o in bpy.data.objects if o.type == "MESH"]
    if cfg.get("objs"):
        objs = [o for o in objs if any(o.name == n or o.name.startswith(n + ".") for n in cfg["objs"])]
    if cfg.get("skip"):
        objs = [o for o in objs if not any(s in o.name for s in cfg["skip"])]
    assert objs, "no objects for " + src
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    # keep world transforms but drop parents, then bake transforms
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if cfg.get("gather"):       # sub-objects laid out side by side: bring each to the origin
        for o in objs: o.location = (0, 0, o.location.z if cfg["gather"] == "xy" else 0)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(objs) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    me = ob.data
    if cfg.get("rot"):
        me.transform(Matrix.Rotation(math.radians(cfg["rot"]), 4, "Z"))
    if cfg.get("tilt"):
        me.transform(Matrix.Rotation(math.radians(cfg["tilt"]), 4, "X"))
    if cfg.get("scale"):
        me.transform(Matrix.Scale(cfg["scale"], 4))
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    target = cfg.get("tris", 6000)
    if me.shape_keys: ob.shape_key_clear()
    if tris > target * 1.15:
        m = ob.modifiers.new("dec", "DECIMATE"); m.ratio = target / tris; m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)
        me = ob.data
    # origin: centre of the footprint, resting on z = 0 (or hanging from z = 0)
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    mn, mx = co.min(0), co.max(0)
    anchor = cfg.get("anchor", "base")
    off = Vector((-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2]))
    if anchor == "top": off.z = -mx[2]
    elif anchor == "centre": off.z = -(mn[2] + mx[2]) / 2
    elif anchor == "back": off = Vector((-(mn[0] + mx[0]) / 2, -mx[1], -(mn[2] + mx[2]) / 2))
    elif anchor == "keep": off = Vector((0, 0, 0))
    me.transform(Matrix.Translation(off))
    return ob

def to_bmesh(ob):
    me = ob.data
    n = len(me.loops)
    nor = np.empty(n * 3, dtype=np.float32)
    me.corner_normals.foreach_get("vector", nor)
    att = me.attributes.new("nrm", "FLOAT_VECTOR", "CORNER")
    att.data.foreach_set("vector", nor)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
    bm.faces.layers.int.new("cap")
    bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table()
    return bm

def islands(bm):
    seen = set(); out = []
    for f in bm.faces:
        if f.index in seen: continue
        st = [f]; seen.add(f.index); grp = []
        while st:
            a = st.pop(); grp.append(a)
            for v in a.verts:
                for b in v.link_faces:
                    if b.index not in seen: seen.add(b.index); st.append(b)
        out.append(grp)
    return out

def bounds(faces):
    pts = np.array([list(v.co) for f in faces for v in f.verts])
    return pts.min(0), pts.max(0), pts

def sub_bmesh(bm, faces):
    """Copy a face set into a new bmesh, keeping loop layers."""
    nb = bmesh.new()
    uv = bm.loops.layers.uv.active; nuv = nb.loops.layers.uv.new("uv")
    nr = bm.loops.layers.float_vector["nrm"]; nnr = nb.loops.layers.float_vector.new("nrm")
    ncap = nb.faces.layers.int.new("cap"); cap = bm.faces.layers.int["cap"]
    vm = {}
    for f in faces:
        vs = []
        for v in f.verts:
            if v.index not in vm: vm[v.index] = nb.verts.new(v.co)
            vs.append(vm[v.index])
        try: nf = nb.faces.new(vs)
        except ValueError: continue
        nf.material_index = f.material_index; nf[ncap] = f[cap]
        for l, nl in zip(f.loops, nf.loops):
            nl[nuv].uv = l[uv].uv; nl[nnr] = l[nr]
    nb.verts.ensure_lookup_table(); nb.faces.ensure_lookup_table()
    return nb

def is_closed(bm):
    return all(len(e.link_faces) == 2 for e in bm.edges)

def cut(bm, co, no, caps):
    """Keep the side opposite to `no`; optionally cap the cut."""
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    r = bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=co, plane_no=no, clear_outer=True, clear_inner=False)
    if not caps: return
    edges = [e for e in r["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
    if len(edges) < 3: return
    deg = {}
    for e in edges:
        for v in e.verts: deg[v] = deg.get(v, 0) + 1
    if any(d != 2 for d in deg.values()): return      # open or branching outline: leave uncapped
    f = bmesh.ops.triangle_fill(bm, edges=edges, use_beauty=True, use_dissolve=False, normal=no)
    cap = bm.faces.layers.int["cap"]
    for g in f["geom"]:
        if isinstance(g, bmesh.types.BMFace):
            g[cap] = 1
            if g.normal.dot(no) < 0: g.normal_flip()

def pca(pts):
    c = pts.mean(0); u, s, vt = np.linalg.svd(pts - c, full_matrices=False)
    ext = (pts - c) @ vt.T
    return c, vt, ext.min(0), ext.max(0)

def voronoi(bm_src, n, rng, grain, caps, style):
    """Cut a shell into up to n cells. Returns a list of bmeshes."""
    pts = np.array([list(v.co) for v in bm_src.verts])
    if n <= 1 or len(pts) < 12: return [bm_src]
    c, axes, lo, hi = pca(pts)
    size = hi - lo
    # anisotropic metric: stretch cells along the longest axis (wood grain)
    w = np.ones(3)
    if grain > 1: w[0] = 1.0 / (grain * grain)
    M = axes.T @ np.diag(w) @ axes
    sites = []
    for i in range(n):
        if style == "long":      # stagger along the length, scatter across it
            t = (i + 0.5 + rng.uniform(-0.35, 0.35)) / n
            e = np.array([lo[0] + size[0] * t, rng.uniform(lo[1], hi[1]), rng.uniform(lo[2], hi[2])])
        else:                    # farthest-point sample of the surface, nudged inward
            if not sites: j = rng.randrange(len(pts)); dmin = np.full(len(pts), 1e18)
            else:
                dmin = np.minimum(dmin, np.sum((pts - last) ** 2, axis=1)); j = int(np.argmax(dmin * np.array([rng.uniform(0.6, 1.0) for _ in range(1)])[0]))
            last = pts[j]
            sites.append(last + (c - last) * rng.uniform(0.0, 0.15) + np.array([rng.uniform(-1, 1) for _ in range(3)]) * size.max() * 0.03)
            continue
        sites.append(c + e @ axes)
    out = []
    for i, p in enumerate(sites):
        b = bm_src.copy()
        order = sorted((j for j in range(n) if j != i), key=lambda j: float((sites[j] - p) @ M @ (sites[j] - p)))
        for j in order:
            if not b.faces: break
            q = sites[j]; no = M @ (q - p); ln = np.linalg.norm(no)
            if ln < 1e-9: continue
            cut(b, Vector((p + q) / 2), Vector(no / ln), caps)
        if len(b.faces) >= 2: out.append(b)
        else: b.free()
    bm_src.free()
    return out or []

def tri_data(b, cap_scale):
    """-> list of (material, cap, [3 x (pos, nrm, uv)])"""
    bmesh.ops.triangulate(b, faces=b.faces)
    uv = b.loops.layers.uv.active; nr = b.loops.layers.float_vector["nrm"]; cap = b.faces.layers.int["cap"]
    b.normal_update()
    tris = []
    for f in b.faces:
        if f.calc_area() < 1e-10: continue
        if f[cap]:
            n = f.normal.copy()
            t = n.cross(Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))).normalized(); s = n.cross(t)
            vs = [(tuple(l.vert.co), tuple(n), (l.vert.co.dot(t) * cap_scale, l.vert.co.dot(s) * cap_scale)) for l in f.loops]
        else:
            vs = []
            for l in f.loops:
                nn = Vector(l[nr])
                nn = nn.normalized() if nn.length > 1e-6 else f.normal
                vs.append((tuple(l.vert.co), tuple(nn), tuple(l[uv].uv)))
        tris.append((f.material_index, int(f[cap]), vs))
    return tris

def hull_volume(points):
    b = bmesh.new()
    for p in points: b.verts.new(p)
    try:
        bmesh.ops.convex_hull(b, input=b.verts)
        v = abs(b.calc_volume()) if b.faces else 0.0
    except Exception:
        v = 0.0
    b.free(); return v

def export_textures(ob, key, cfg):
    """One texture set per material slot -> webp. Returns material descriptors."""
    from PIL import Image
    mats = []
    size = cfg.get("tex", 1024)
    for mi, slot in enumerate(ob.material_slots):
        m = slot.material; d = {"name": m.name}
        imgs = {}
        if m.use_nodes:
            bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            def src(sock):
                if not bsdf or not bsdf.inputs[sock].is_linked: return None
                n = bsdf.inputs[sock].links[0].from_node
                for _ in range(4):
                    if n.type == "TEX_IMAGE": return n.image
                    ins = [i for i in n.inputs if i.is_linked]
                    if not ins: return None
                    n = ins[0].links[0].from_node
                return None
            imgs["d"] = src("Base Color"); imgs["n"] = src("Normal"); imgs["a"] = src("Roughness") or src("Metallic")
            imgs["e"] = src("Emission Color")
            if bsdf:
                d["color"] = [round(c, 3) for c in bsdf.inputs["Base Color"].default_value[:3]]
                d["rough"] = round(bsdf.inputs["Roughness"].default_value, 3); d["metal"] = round(bsdf.inputs["Metallic"].default_value, 3)
        glass = "glass" in m.name.lower() or m.blend_method == "BLEND" if hasattr(m, "blend_method") else "glass" in m.name.lower()
        if "glass" in m.name.lower(): d["glass"] = 1
        for k, img in imgs.items():
            if not img: continue
            path = bpy.path.abspath(img.filepath)
            if not os.path.exists(path): continue
            name = f"{key}_{mi}{k}.webp"
            im = Image.open(path)
            im = im.convert("RGBA" if (k == "d" and im.mode in ("RGBA", "LA", "P")) else "RGB")
            s = size if k != "e" else max(256, size // 2)
            if im.size[0] > s: im = im.resize((s, s), Image.LANCZOS)
            if im.mode == "RGBA" and im.getextrema()[3][0] > 250: im = im.convert("RGB")
            if im.mode == "RGBA": d["alpha"] = 1
            im.save(os.path.join(OUT, "tex", name), "WEBP", quality={"d": 86, "n": 88, "a": 84, "e": 80}[k], method=6)
            d[k] = name
        mats.append(d)
    return mats

def build(key, cfg):
    cls = CLASSES[cfg["cls"]]
    rng = random.Random(hash(key) & 0xffff if False else sum(map(ord, key)))
    ob = load(cfg)
    mats = export_textures(ob, cfg.get("texkey", key), cfg)
    bm = to_bmesh(ob)
    allmn, allmx, allpts = bounds(bm.faces)
    diag = float(np.linalg.norm(allmx - allmn))
    isl = islands(bm)
    info = []
    for g in isl:
        mn, mx, pts = bounds(g)
        info.append({"faces": g, "mn": mn, "mx": mx, "c": pts.mean(0), "d": float(np.linalg.norm(mx - mn)), "n": len(g)})
    info.sort(key=lambda a: -a["d"])
    frac = cfg.get("part_min", cls.get("part_min", 0.16))
    mode = cfg.get("parts", cls.get("parts", "islands"))
    if mode == "one":
        big = [{"faces": [f for a in info for f in a["faces"]], "c": allpts.mean(0), "d": diag, "single": True}]
        small = []
    else:
        big = [a for a in info if a["d"] >= diag * frac and a["n"] >= 8] or info[:1]
        small = [a for a in info if a not in big]
    # small shells ride on the nearest big one
    if small:
        kd_pts = []
        for bi, a in enumerate(big):
            vs = {v.index: v.co for f in a["faces"] for v in f.verts}
            step = max(1, len(vs) // 400)
            kd_pts += [(co, bi) for co in list(vs.values())[::step]]
        kd = KDTree(len(kd_pts))
        for i, (co, bi) in enumerate(kd_pts): kd.insert(co, i)
        kd.balance()
        for a in small:
            _, i, _ = kd.find(Vector(a["c"]))
            big[kd_pts[i][1]].setdefault("extra", []).append(a["faces"])

    pieces = []      # {part, tris, pts}
    parts = []
    want_parts = cfg.get("cells", cls.get("cells", 0))
    shards = cfg.get("shards", cls.get("shards", 1))
    caps = cfg.get("caps", cls.get("caps", False))
    grain = cfg.get("grain", cls.get("grain", 1))
    cap_scale = cls.get("cap_scale", 2.0)
    style = cls.get("style", "long")

    def add_part(cells, extra):
        pi = len(parts); mine = []
        for b in cells:
            t = tri_data(b, cap_scale); b.free()
            if not t: continue
            pieces.append({"part": pi, "tris": t}); mine.append(pieces[-1])
        if not mine: return
        parts.append({"pieces": mine})
        for faces in extra:        # attach small shells to the nearest shard of this part
            b = sub_bmesh(bm, faces); t = tri_data(b, cap_scale); b.free()
            if not t: continue
            c = np.mean([v[0] for tri in t for v in tri[2]], axis=0)
            best = min(mine, key=lambda p: min(np.sum((np.array(tri[2][0][0]) - c) ** 2) for tri in p["tris"][::max(1, len(p["tris"]) // 60)]))
            best["tris"] += t

    for a in big:
        b = sub_bmesh(bm, a["faces"])
        closed = is_closed(b)
        extra = a.get("extra", [])
        if (len(big) == 1 or a.get("single")) and want_parts > 1:
            # one shell: structural cells first, then shards inside each
            cells = voronoi(b, want_parts, rng, 1, caps and closed, "blob")
            share = [extra if i == 0 else [] for i in range(len(cells))]
            # spread the small shells over cells by proximity
            if extra and len(cells) > 1:
                share = [[] for _ in cells]
                cents = [np.mean([list(v.co) for v in c.verts], axis=0) for c in cells]
                for faces in extra:
                    c = np.mean([list(v.co) for f in faces for v in f.verts], axis=0)
                    share[int(np.argmin([np.sum((x - c) ** 2) for x in cents]))].append(faces)
            for c, ex in zip(cells, share):
                sub = voronoi(c, shards, rng, grain, caps and closed, style) if shards > 1 else [c]
                add_part(sub, ex)
        else:
            n = shards
            if n > 1:
                rel = a["d"] / diag
                n = max(1, min(shards, int(round(shards * min(1.0, rel * 1.6)))))
            cells = voronoi(b, n, rng, grain, caps and closed, style) if n > 1 else [b]
            add_part(cells, extra)
    bm.free()

    # ---- streams -------------------------------------------------------------------------
    nm = len(mats)                          # material index nm = interior
    V = {}; pos = []; nor = []; uvs = []
    idx = []
    out_pieces = []
    for p in pieces:
        v0 = len(pos); runs = []
        V.clear()
        buckets = {}
        for mi, cap, vs in p["tris"]:
            buckets.setdefault(nm if cap else mi, []).append(vs)
        pts = []
        for mat in sorted(buckets):
            i0 = len(idx)
            for vs in buckets[mat]:
                for (co, n, uv) in vs:
                    k = (round(co[0], 5), round(co[1], 5), round(co[2], 5), round(n[0], 2), round(n[1], 2), round(n[2], 2), round(uv[0], 4), round(uv[1], 4), mat == nm)
                    j = V.get(k)
                    if j is None:
                        j = V[k] = len(pos); pos.append(co); nor.append(n); uvs.append(uv)
                    idx.append(j)
            runs.append([mat, i0, len(idx) - i0])
        P = np.array(pos[v0:])
        hull = support(P)
        vol = hull_volume([tuple(h) for h in hull])
        out_pieces.append({"part": p["part"], "v": [v0, len(pos) - v0], "runs": runs, "hull": hull,
                           "c": [round(float(x), 4) for x in P.mean(0)], "vol": round(vol, 6),
                           "mn": [round(float(x), 4) for x in P.min(0)], "mx": [round(float(x), 4) for x in P.max(0)]})
    return {"key": key, "cls": cfg["cls"], "mats": mats, "pieces": out_pieces, "nparts": len(parts),
            "pos": np.array(pos, dtype=np.float32), "nor": np.array(nor, dtype=np.float32), "uv": np.array(uvs, dtype=np.float32),
            "idx": np.array(idx, dtype=np.uint32), "opts": {k: cfg[k] for k in ("role", "hp", "boom", "collider", "mass", "hang", "emissive", "label") if k in cfg}}

def zup_to_yup(a):
    return np.stack([a[:, 0], a[:, 2], -a[:, 1]], axis=1)

def main():
    blob = bytearray(); manifest = {"props": {}}
    def push(arr):
        while len(blob) % 4: blob.append(0)
        o = len(blob); blob.extend(arr.tobytes()); return o
    keys = ONLY or list(PROPS)
    prev = {}
    for key in keys:
        cfg = PROPS[key]
        try:
            r = build(key, cfg)
        except Exception as e:
            import traceback; traceback.print_exc(); print("FAIL", key, e); continue
        pos = zup_to_yup(r["pos"]); nor = zup_to_yup(r["nor"]); uv = r["uv"].copy(); uv[:, 1] = 1.0 - uv[:, 1]
        mn = pos.min(0); mx = pos.max(0); ext = np.maximum(mx - mn, 1e-6)
        q = np.zeros((len(pos), 4), dtype=np.uint16); q[:, :3] = np.round((pos - mn) / ext * 65535).astype(np.uint16)
        ln = np.linalg.norm(nor, axis=1, keepdims=True); nor = nor / np.maximum(ln, 1e-9)
        qn = np.zeros((len(nor), 4), dtype=np.int8); qn[:, :3] = np.round(nor * 127).astype(np.int8)
        umn = uv.min(0); umx = uv.max(0); uext = np.maximum(umx - umn, 1e-6)
        qu = np.round((uv - umn) / uext * 65535).astype(np.uint16)
        for p in r["pieces"]:
            for k in ("c", "mn", "mx"):
                x, y, z = p[k]; p[k] = [x, z, -y]
            if k == "mn": pass
            a, b = p["mn"], p["mx"]
            p["mn"] = [min(a[0], b[0]), min(a[1], b[1]), min(a[2], b[2])]; p["mx"] = [max(a[0], b[0]), max(a[1], b[1]), max(a[2], b[2])]
            p["hull"] = [[h[0], h[2], -h[1]] for h in p["hull"]]
        manifest["props"][key] = {
            "cls": r["cls"], "mats": r["mats"], "pieces": r["pieces"], "nparts": r["nparts"], **r["opts"],
            "nv": len(pos), "ni": len(r["idx"]),
            "mn": [round(float(x), 5) for x in mn], "ext": [round(float(x), 5) for x in ext],
            "umn": [round(float(x), 5) for x in umn], "uext": [round(float(x), 5) for x in uext],
            "pos": push(q), "nor": push(qn), "uv": push(qu), "idx": push(r["idx"]),
        }
        print(f"OK {key}: {len(pos)} v, {len(r['idx'])//3} t, {r['nparts']} parts, {len(r['pieces'])} pieces, size {np.round(ext,2).tolist()}", flush=True)
    suffix = ("." + "_".join(ONLY))[:40] if ONLY else ""
    json.dump(manifest, open(os.path.join(OUT, f"props.raw{suffix}.json"), "w"))
    open(os.path.join(OUT, f"props.raw{suffix}.bin"), "wb").write(blob)

main()
