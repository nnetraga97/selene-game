"""Props that are authored here rather than scanned: the tree, presents, candy canes, baubles, the toy train.
Each generator returns one Blender mesh object (z up, metres, resting on z = 0) with textured or flat materials;
build_props.py then welds, cuts and exports it exactly like a scanned model."""
import bpy, bmesh, os, math, random
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
TEXDIR = os.path.join(HERE, "build", "gen")


# ------------------------------------------------------------------------------- textures
def _img(name, draw, size=512, mode="RGB"):
    from PIL import Image, ImageDraw
    os.makedirs(TEXDIR, exist_ok=True)
    path = os.path.join(TEXDIR, name + ".png")
    im = Image.new(mode, (size, size), (0, 0, 0, 0) if mode == "RGBA" else (0, 0, 0))
    draw(im, ImageDraw.Draw(im), size)
    im.save(path)
    return path


def tex_paper(name, base, ink, kind, seed=1):
    def draw(im, d, s):
        rng = random.Random(seed)
        d.rectangle([0, 0, s, s], fill=base)
        if kind == "dots":
            n = 6; step = s / n
            for j in range(n * 2):
                for i in range(n):
                    x = (i + (0.5 if j % 2 else 0)) * step; y = j * step / 2; r = step * 0.13
                    for ox in (-s, 0, s): d.ellipse([x - r + ox, y - r, x + r + ox, y + r], fill=ink)
        elif kind == "stripes":
            w = s // 8
            for i in range(-8, 16):
                d.polygon([(i * w * 2, 0), (i * w * 2 + w, 0), (i * w * 2 + w + s, s), (i * w * 2 + s, s)], fill=ink)
        elif kind == "stars":
            n = 5; step = s / n
            for j in range(n):
                for i in range(n):
                    cx, cy = (i + 0.5 + (0.25 if j % 2 else -0.25)) * step, (j + 0.5) * step; r = step * 0.24
                    for a in range(3):
                        t = a * math.pi / 3
                        d.line([(cx - r * math.cos(t), cy - r * math.sin(t)), (cx + r * math.cos(t), cy + r * math.sin(t))], fill=ink, width=max(2, s // 110))
        elif kind == "kraft":
            px = im.load()
            for y in range(s):
                for x in range(s):
                    k = rng.randint(-9, 9) + int(6 * math.sin(y * 0.9))
                    px[x, y] = tuple(max(0, min(255, c + k)) for c in base)
        # paper grain
        px = im.load()
        for _ in range(s * s // 6):
            x, y = rng.randrange(s), rng.randrange(s); k = rng.randint(-10, 10)
            px[x, y] = tuple(max(0, min(255, c + k)) for c in px[x, y])
    return _img(name, draw)


def tex_cane(name):
    def draw(im, d, s):
        d.rectangle([0, 0, s, s], fill=(244, 240, 236))
        w = s // 4
        for i in range(-4, 8):
            x = i * w
            d.polygon([(x, 0), (x + w * 0.5, 0), (x + w * 0.5 + s, s), (x + s, s)], fill=(196, 22, 30))
            d.polygon([(x + w * 0.68, 0), (x + w * 0.76, 0), (x + w * 0.76 + s, s), (x + w * 0.68 + s, s)], fill=(30, 130, 60))
    return _img(name, draw)


def tex_bough(name):
    """A fir bough on a transparent card: a stem along +u with side twigs and needles."""
    def draw(im, d, s):
        rng = random.Random(7)
        def needles(x0, y0, x1, y1, ln, dens):
            L = math.hypot(x1 - x0, y1 - y0); ux, uy = (x1 - x0) / L, (y1 - y0) / L
            for i in range(int(L * dens)):
                t = i / (L * dens); px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
                for side in (-1, 1):
                    a = math.atan2(uy, ux) + side * rng.uniform(0.55, 1.05)
                    l = ln * rng.uniform(0.6, 1.0) * (1 - 0.5 * t)
                    g = rng.randint(70, 150)
                    d.line([(px, py), (px + math.cos(a) * l, py + math.sin(a) * l)], fill=(rng.randint(18, 46), g, rng.randint(30, 62), 255), width=max(1, s // 256))
        mid = s / 2
        twigs = []
        for i in range(9):
            t = 0.1 + 0.84 * i / 8; x = s * t
            for side in (-1, 1):
                ln = s * 0.36 * (1 - 0.55 * t) * rng.uniform(0.8, 1.05)
                twigs.append((x, mid, x + ln * 0.62, mid + side * ln * 0.78))
        for tw in twigs: needles(*tw, s * 0.05, 0.9)
        needles(0, mid, s * 0.99, mid, s * 0.075, 1.2)
        for (x0, y0, x1, y1) in twigs: d.line([(x0, y0), (x1, y1)], fill=(74, 52, 30, 255), width=max(2, s // 200))
        d.line([(0, mid), (s * 0.97, mid)], fill=(70, 48, 28, 255), width=max(3, s // 110))
    return _img(name, draw, 1024, "RGBA")


# ------------------------------------------------------------------------------- mesh helpers
class Builder:
    def __init__(self, name):
        self.bm = bmesh.new(); self.uv = self.bm.loops.layers.uv.new("UVMap"); self.mats = []; self.name = name

    def mat(self, name, color=(0.8, 0.8, 0.8), rough=0.6, metal=0.0, image=None, alpha=False):
        m = bpy.data.materials.new(name); m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
        if image:
            t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(image)
            m.node_tree.links.new(t.outputs[0], b.inputs["Base Color"])
            if alpha: m.node_tree.links.new(t.outputs[1], b.inputs["Alpha"])
        self.mats.append(m); return len(self.mats) - 1

    def _take(self, geom, mi, M, boxuv=None, smooth=False):
        verts = [g for g in geom if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.transform(self.bm, matrix=M, verts=verts)
        faces = {f for v in verts for f in v.link_faces}
        for f in faces:
            f.material_index = mi; f.smooth = smooth
            if boxuv:
                n = f.normal; ax = max(range(3), key=lambda i: abs(n[i]))
                for l in f.loops:
                    c = l.vert.co; u, v = [c[i] for i in range(3) if i != ax]
                    l[self.uv].uv = (u / boxuv, v / boxuv)
        return faces

    def box(self, mi, c, s, rot=None, boxuv=None):
        g = bmesh.ops.create_cube(self.bm, size=1.0, calc_uvs=True)["verts"]
        M = Matrix.Translation(c) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((*s, 1))
        return self._take(g, mi, M, boxuv)

    def cyl(self, mi, c, r, h, axis="z", seg=16, r2=None, smooth=True):
        g = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h, calc_uvs=True)["verts"]
        R = {"z": Matrix.Identity(4), "x": Matrix.Rotation(math.pi / 2, 4, "Y"), "y": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
        return self._take(g, mi, Matrix.Translation(c) @ R, smooth=smooth)

    def ball(self, mi, c, r, scale=(1, 1, 1), seg=16):
        g = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=seg // 2, radius=r, calc_uvs=True)["verts"]
        return self._take(g, mi, Matrix.Translation(c) @ Matrix.Diagonal((*scale, 1)), smooth=True)

    def tube(self, mi, pts, r, seg=10, vscale=1.0):
        """Closed tube along a polyline, u around, v along (for the candy stripe)."""
        rings = []; L = 0.0; up = Vector((0, 1, 0))
        for i, p in enumerate(pts):
            p = Vector(p); a = Vector(pts[max(i - 1, 0)]); b = Vector(pts[min(i + 1, len(pts) - 1)])
            t = (b - a).normalized(); n = t.cross(up).normalized(); bnm = t.cross(n)
            if i: L += (p - Vector(pts[i - 1])).length
            rings.append(([self.bm.verts.new(p + (n * math.cos(2 * math.pi * k / seg) + bnm * math.sin(2 * math.pi * k / seg)) * r) for k in range(seg)], L))
        for (ra, la), (rb, lb) in zip(rings, rings[1:]):
            for k in range(seg):
                f = self.bm.faces.new((ra[k], ra[(k + 1) % seg], rb[(k + 1) % seg], rb[k])); f.material_index = mi; f.smooth = True
                for l, (u, v) in zip(f.loops, ((k / seg, la), ((k + 1) / seg, la), ((k + 1) / seg, lb), (k / seg, lb))): l[self.uv].uv = (u, v * vscale)
        for ring, flip in ((rings[0][0], True), (rings[-1][0], False)):
            f = self.bm.faces.new(ring[::-1] if flip else ring); f.material_index = mi
            for l in f.loops: l[self.uv].uv = (0.5, 0.5)

    def card(self, mi, o, u, v, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
        """Quad from origin o spanning vectors u and v (v centred)."""
        o, u, v = Vector(o), Vector(u), Vector(v)
        vs = [self.bm.verts.new(p) for p in (o - v / 2, o + u - v / 2, o + u + v / 2, o + v / 2)]
        f = self.bm.faces.new(vs); f.material_index = mi; f.smooth = True
        for l, t in zip(f.loops, uv): l[self.uv].uv = t
        return f

    def done(self):
        me = bpy.data.meshes.new(self.name); self.bm.normal_update(); self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(m)
        ob = bpy.data.objects.new(self.name, me); bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob; ob.select_set(True)
        return ob


# ------------------------------------------------------------------------------- generators
def present(cfg):
    w, d, h = cfg["dims"]; base, ink, kind, ribbon = cfg["paper"]
    b = Builder("present")
    paper = b.mat("paper", rough=0.55, image=tex_paper("paper_" + cfg["id"], base, ink, kind, seed=len(cfg["id"]) + int(w * 100)))
    rib = b.mat("ribbon", color=ribbon, rough=0.3, metal=0.35)
    b.box(paper, (0, 0, h / 2), (w, d, h), boxuv=0.34)
    b.box(paper, (0, 0, h - 0.035), (w + 0.024, d + 0.024, 0.07), boxuv=0.34)          # lid lip
    rw = min(w, d) * 0.16; e = 0.012
    b.box(rib, (0, 0, h / 2), (rw, d + 0.024 + e, h + e))
    b.box(rib, (0, 0, h / 2), (w + 0.024 + e, rw, h + e))
    for s in (-1, 1):                                                                    # bow loops and tails
        b.ball(rib, (s * rw * 0.95, 0, h + rw * 0.45), rw * 0.75, (1.25, 0.55, 0.62), 10)
        b.box(rib, (s * rw * 1.5, rw * 0.5, h + 0.012), (rw * 1.6, rw * 0.6, 0.012), rot=Matrix.Rotation(s * 0.5, 4, "Z"))
    b.ball(rib, (0, 0, h + rw * 0.4), rw * 0.42, (1, 1, 0.8), 8)
    return b.done()


def candy(cfg):
    H, r = cfg["height"], cfg["radius"]; R = H * 0.17
    b = Builder("candy")
    m = b.mat("candy", rough=0.22, image=tex_cane("cane"))
    pts = [(0, 0, z) for z in [H * (1 - 0.17 * 1.0) * i / 8 for i in range(9)]]
    top = pts[-1][2]
    for i in range(1, 13):
        a = math.pi * 1.12 * i / 12
        pts.append((R - R * math.cos(a), 0, top + R * math.sin(a)))
    b.tube(m, pts, r, seg=12, vscale=1.0 / (r * 9))
    ob = b.done()
    if cfg.get("lying"):
        ob.data.transform(Matrix.Rotation(math.pi / 2, 4, "Y"))
    return ob


def bauble(cfg):
    r = cfg.get("radius", 0.075)
    b = Builder("bauble")
    m = b.mat("ball", color=cfg["color"], rough=0.16, metal=0.85)
    cap = b.mat("cap", color=(0.83, 0.68, 0.3), rough=0.3, metal=1.0)
    b.ball(m, (0, 0, r), r, seg=20)
    b.cyl(cap, (0, 0, 2 * r + 0.008), r * 0.24, 0.03, seg=10)
    return b.done()


def board(cfg):
    L, w, t = cfg.get("dims", (1.5, 0.15, 0.028))
    b = Builder("board")
    m = b.mat("wood", rough=0.85, image=os.path.join(HERE, "src_tex", "rough_wood", "diff.jpg"))
    b.box(m, (0, 0, w / 2), (L, t, w), boxuv=0.9)
    return b.done()


def train(cfg):
    kind = cfg["kind"]
    b = Builder("train")
    body = b.mat("body", color=cfg["color"], rough=0.32, metal=0.1)
    dark = b.mat("dark", color=(0.035, 0.035, 0.04), rough=0.45, metal=0.3)
    gold = b.mat("gold", color=(0.86, 0.66, 0.24), rough=0.25, metal=1.0)
    trim = b.mat("trim", color=cfg.get("trim", (0.9, 0.88, 0.8)), rough=0.4)
    L, Wd, wr = 0.62, 0.26, 0.075
    def wheels(xs, r=wr):
        for x in xs:
            for s in (-1, 1):
                b.cyl(dark, (x, s * (Wd / 2 + 0.012), r), r, 0.035, axis="y", seg=14)
                b.cyl(gold, (x, s * (Wd / 2 + 0.032), r), r * 0.35, 0.012, axis="y", seg=8)
    b.box(dark, (0, 0, wr + 0.035), (L, Wd * 0.8, 0.05))                                 # chassis
    b.box(dark, (L / 2 + 0.03, 0, wr + 0.03), (0.07, 0.05, 0.03)); b.box(dark, (-L / 2 - 0.03, 0, wr + 0.03), (0.07, 0.05, 0.03))   # couplers
    z0 = wr + 0.06
    if kind == "loco":
        b.cyl(body, (0.08, 0, z0 + 0.115), 0.115, 0.42, axis="x", seg=18)               # boiler
        b.cyl(dark, (0.3, 0, z0 + 0.115), 0.118, 0.03, axis="x", seg=18)
        b.cyl(dark, (0.2, 0, z0 + 0.3), 0.04, 0.16, seg=12, r2=0.058)                    # stack
        b.ball(gold, (0.04, 0, z0 + 0.23), 0.05, (1, 1, 0.8), 10)                         # dome
        b.box(trim, (-0.2, 0, z0 + 0.15), (0.2, Wd, 0.3)); b.box(body, (-0.2, 0, z0 + 0.315), (0.26, Wd + 0.05, 0.035))   # cab + roof
        b.box(dark, (-0.2, 0, z0 + 0.2), (0.12, Wd + 0.006, 0.1))                          # windows
        b.box(body, (0.36, 0, wr * 0.7), (0.1, Wd * 0.9, 0.07), rot=Matrix.Rotation(-0.6, 4, "Y"))                       # cow catcher
        b.ball(gold, (0.335, 0, z0 + 0.115), 0.035, seg=8)                                 # lamp
        wheels((-0.2, 0.02, 0.22))
    elif kind == "tender":
        b.box(body, (0, 0, z0 + 0.09), (L * 0.9, Wd, 0.18)); b.box(trim, (0, 0, z0 + 0.185), (L * 0.92, Wd + 0.02, 0.02))
        for i in range(5): b.ball(dark, (-0.2 + i * 0.1, (i % 2 - 0.5) * 0.08, z0 + 0.2), 0.06, (1, 1, 0.7), 8)        # coal
        wheels((-0.17, 0.17))
    elif kind == "gifts":
        b.box(body, (0, 0, z0 + 0.05), (L * 0.9, Wd, 0.1)); b.box(trim, (0, 0, z0 + 0.105), (L * 0.92, Wd + 0.02, 0.015))
        for i, (c, s) in enumerate((((0.75, 0.08, 0.1), 0.15), ((0.1, 0.42, 0.2), 0.12), ((0.12, 0.25, 0.6), 0.13))):
            mm = b.mat("gift%d" % i, color=c, rough=0.5)
            b.box(mm, (-0.18 + i * 0.18, 0.02 * (i - 1), z0 + 0.11 + s / 2), (s, s, s), rot=Matrix.Rotation(0.3 * i, 4, "Z"))
            b.box(gold, (-0.18 + i * 0.18, 0.02 * (i - 1), z0 + 0.11 + s / 2), (s * 0.18, s * 1.02, s * 1.02), rot=Matrix.Rotation(0.3 * i, 4, "Z"))
        wheels((-0.17, 0.17))
    else:                                                                                  # caboose
        b.box(body, (0, 0, z0 + 0.13), (L * 0.86, Wd, 0.26)); b.box(trim, (0, 0, z0 + 0.275), (L * 0.95, Wd + 0.05, 0.03))
        b.box(body, (0, 0, z0 + 0.33), (0.2, Wd * 0.7, 0.09)); b.box(trim, (0, 0, z0 + 0.385), (0.24, Wd * 0.8, 0.02))
        b.box(dark, (0, 0, z0 + 0.16), (0.3, Wd + 0.006, 0.09))
        wheels((-0.17, 0.17))
    return b.done()


def tree(cfg):
    """A full Christmas fir: tiers of drooping bough cards round a trunk, in a wooden stand."""
    Ht = cfg.get("height", 3.7); R0 = cfg.get("radius", 1.4); rng = random.Random(11)
    b = Builder("tree")
    bark = b.mat("bark", color=(0.2, 0.13, 0.08), rough=0.9)
    fir = b.mat("fir", rough=0.75, image=tex_bough("bough"), alpha=True)
    stand = b.mat("stand", rough=0.8, image=os.path.join(HERE, "src_tex", "rough_wood", "diff.jpg"))
    b.cyl(bark, (0, 0, Ht * 0.47), 0.085, Ht * 0.94, seg=10, r2=0.012)
    b.box(stand, (0, 0, 0.13), (0.62, 0.62, 0.26), boxuv=0.8)
    b.box(stand, (0, 0, 0.275), (0.7, 0.7, 0.03), boxuv=0.8)
    tiers = 15
    for ti in range(tiers):
        t = ti / (tiers - 1)
        z = 0.5 + (Ht - 0.62) * (t ** 0.92)
        rad = R0 * (1 - t) ** 0.85 + 0.1
        n = max(5, int(round(15 * (1 - t) + 5)))
        for k in range(n):
            a = 2 * math.pi * (k + 0.5 * (ti % 2) + rng.uniform(-0.18, 0.18)) / n
            droop = 0.42 - 0.5 * t + rng.uniform(-0.08, 0.08)                               # low boughs hang, top ones reach up
            ln = rad * rng.uniform(0.86, 1.08)
            out = Vector((math.cos(a), math.sin(a), 0)); side = Vector((-math.sin(a), math.cos(a), 0))
            u = (out * math.cos(droop) - Vector((0, 0, 1)) * math.sin(droop)) * ln
            wdt = ln * 0.72
            o = Vector((0, 0, z + rng.uniform(-0.04, 0.04))) + out * 0.03
            b.card(fir, o, u, side * wdt)
            up = u.cross(side).normalized()
            b.card(fir, o + up * 0.02, u * 0.96, (side * 0.55 + up * 0.6).normalized() * wdt * 0.8)
            if t < 0.7:                                                                     # an inner filler bough so the trunk does not show
                b.card(fir, o - Vector((0, 0, 0.1)), u * 0.6 - Vector((0, 0, 0.12)), side * wdt * 0.9)
    for k in range(5):                                                                      # leader
        a = 2 * math.pi * k / 5
        b.card(fir, (0, 0, Ht - 0.42), Vector((math.cos(a) * 0.09, math.sin(a) * 0.09, 0.42)), Vector((-math.sin(a), math.cos(a), 0)) * 0.26)
    ob = b.done()
    # shade the foliage as one soft volume: normals point away from the trunk and a little up
    me = ob.data
    nors = []
    for l in me.loops:
        c = me.vertices[l.vertex_index].co
        n = Vector((c.x, c.y, 0.35 * max(c.length, 0.2))); nors.append(n.normalized() if n.length > 1e-6 else Vector((0, 0, 1)))
    poly_mat = [p.material_index for p in me.polygons for _ in p.loop_indices]
    for i, p in enumerate(me.polygons):
        if p.material_index != fir:
            for li in p.loop_indices: nors[li] = p.normal.copy()
    me.normals_split_custom_set(nors)
    return ob


def wreath(cfg):
    R = cfg.get("radius", 0.34); rng = random.Random(3)
    b = Builder("wreath")
    fir = b.mat("fir", rough=0.75, image=tex_bough("bough"), alpha=True)
    red = b.mat("bow", color=(0.7, 0.05, 0.07), rough=0.35)
    gold = b.mat("gold", color=(0.86, 0.66, 0.24), rough=0.25, metal=1.0)
    n = 30
    for k in range(n):
        a = 2 * math.pi * k / n
        o = Vector((math.cos(a) * R, 0.04, math.sin(a) * R)); tan = Vector((-math.sin(a), 0, math.cos(a)))
        for j in range(3):
            tilt = rng.uniform(-0.5, 0.5); u = (tan + Vector((math.cos(a), 0, math.sin(a))) * tilt * 0.6).normalized() * 0.3
            v = Vector((math.cos(a) * 0.5, 0.75 * (j - 1), math.sin(a) * 0.5)).normalized() * 0.2
            b.card(fir, o + Vector((0, 0.02 * j, 0)), u, v)
    for s in (-1, 1):
        b.ball(red, (s * 0.07, 0.09, -R - 0.0), 0.06, (1.3, 0.5, 0.8), 10)
        b.box(red, (s * 0.06, 0.08, -R - 0.12), (0.05, 0.012, 0.2), rot=Matrix.Rotation(s * 0.3, 4, "Y"))
    b.ball(red, (0, 0.1, -R), 0.035, seg=8)
    for k in range(7):
        a = 2 * math.pi * (k + 0.3) / 7
        b.ball(gold, (math.cos(a) * R, 0.1, math.sin(a) * R), 0.03, seg=8)
    ob = b.done()
    ob.data.transform(Matrix.Translation((0, 0, R + 0.2)))
    return ob


def tex_target(name):
    def draw(im, d, s):
        d.rectangle((0, 0, s, s), fill=(226, 218, 200))
        for r, c in ((0.48, (176, 30, 34)), (0.38, (236, 230, 214)), (0.28, (176, 30, 34)), (0.18, (236, 230, 214)), (0.08, (222, 168, 40))):
            d.ellipse((s * (0.5 - r), s * (0.5 - r), s * (0.5 + r), s * (0.5 + r)), fill=c)
        rs = random.Random(5)
        for _ in range(500):
            x, y = rs.random() * s, rs.random() * s; g = rs.randint(60, 120); d.line((x, y, x + rs.uniform(-9, 9), y + rs.uniform(-9, 9)), fill=(g, g - 8, g - 20), width=1)
    return _img(name, draw)

def tex_burlap(name, base=(150, 122, 82)):
    def draw(im, d, s):
        d.rectangle((0, 0, s, s), fill=base); rs = random.Random(9)
        for i in range(0, s, 4):
            k = rs.randint(-22, 22); c = tuple(max(0, min(255, v + k)) for v in base)
            d.line((i, 0, i, s), fill=c, width=2)
            k = rs.randint(-26, 14); c = tuple(max(0, min(255, v + k)) for v in base)
            d.line((0, i + 2, s, i + 2), fill=c, width=1)
    return _img(name, draw, 256)


def snowball(cfg):
    b = Builder("snowball"); m = b.mat("snow", color=(0.92, 0.95, 1.0), rough=0.9)
    r = cfg.get("radius", 0.1); b.ball(m, (0, 0, r), r, scale=(1, 1, 0.94), seg=12)
    return b.done()


def snowman(cfg):
    b = Builder("snowman"); m = b.mat("snow", color=(0.92, 0.95, 1.0), rough=0.9)
    coal = b.mat("coal", color=(0.03, 0.03, 0.035), rough=0.6); nose = b.mat("carrot", color=(0.9, 0.36, 0.05), rough=0.6)
    wood = b.mat("twig", color=(0.2, 0.12, 0.07), rough=0.9); scarf = b.mat("scarf", color=(0.62, 0.05, 0.07), rough=0.85)
    b.ball(m, (0, 0, 0.36), 0.42, scale=(1, 1, 0.9)); b.ball(m, (0, 0, 0.94), 0.31, scale=(1, 1, 0.92)); b.ball(m, (0, 0, 1.4), 0.22)
    for x in (-0.08, 0.08): b.ball(coal, (x, -0.19, 1.46), 0.026, seg=8)
    for i in range(5): a = -0.5 + i * 0.25; b.ball(coal, (math.sin(a) * 0.12, -0.2, 1.34 - math.cos(a) * 0.04 + 0.02), 0.016, seg=6)
    for z in (0.82, 0.96, 1.1): b.ball(coal, (0, -0.3, z), 0.026, seg=8)
    b.cyl(nose, (0, -0.3, 1.4), 0.03, 0.2, axis="y", seg=8, r2=0.002)
    b.cyl(scarf, (0, 0, 1.2), 0.2, 0.07, seg=14); b.box(scarf, (0.13, -0.2, 1.08), (0.09, 0.03, 0.28))
    for sx in (-1, 1):
        b.cyl(wood, (sx * 0.5, 0, 1.06), 0.016, 0.5, axis="x", seg=6); b.cyl(wood, (sx * 0.68, 0, 1.13), 0.011, 0.16, axis="z", seg=5)
    hat = b.mat("hat", color=(0.04, 0.04, 0.045), rough=0.5)
    b.cyl(hat, (0, 0, 1.6), 0.2, 0.02, seg=16); b.cyl(hat, (0, 0, 1.72), 0.13, 0.24, seg=16)
    return b.done()


def mortar(cfg):
    """A rack of firework tubes."""
    b = Builder("mortar"); wood = b.mat("wood", rough=0.85, image=os.path.join(HERE, "src_tex", "rough_wood", "diff.jpg"))
    cols = ((0.7, 0.08, 0.1), (0.1, 0.25, 0.6), (0.85, 0.62, 0.12), (0.1, 0.42, 0.2), (0.5, 0.12, 0.5), (0.8, 0.8, 0.82))
    b.box(wood, (0, 0, 0.04), (0.86, 0.6, 0.08), boxuv=0.9)
    for x in (-0.4, 0.4): b.box(wood, (x, 0, 0.26), (0.05, 0.6, 0.38), boxuv=0.9)
    for y in (-0.27, 0.27): b.box(wood, (0, y, 0.36), (0.86, 0.05, 0.06), boxuv=0.9)
    k = 0
    for iy in range(2):
        for ix in range(3):
            c = cols[k]; k += 1; m = b.mat("tube%d" % k, color=c, rough=0.55)
            b.cyl(m, (-0.25 + ix * 0.25, -0.13 + iy * 0.26, 0.37), 0.085, 0.58, seg=14)
    dark = b.mat("bore", color=(0.02, 0.02, 0.02), rough=0.9)
    for iy in range(2):
        for ix in range(3): b.cyl(dark, (-0.25 + ix * 0.25, -0.13 + iy * 0.26, 0.662), 0.07, 0.004, seg=14)
    return b.done()


def dummy(cfg):
    """Training dummy: a sack torso and head on a sprung post. Origin at the base, faces -y."""
    b = Builder("dummy"); wood = b.mat("wood", rough=0.85, image=os.path.join(HERE, "src_tex", "rough_wood", "diff.jpg"))
    sack = b.mat("sack", rough=0.95, image=tex_burlap("burlap")); col = cfg.get("color", (0.62, 0.05, 0.07))
    band = b.mat("band", color=col, rough=0.7); tgt = b.mat("target", rough=0.8, image=tex_target("target"))
    b.cyl(wood, (0, 0, 0.45), 0.055, 0.9, seg=10)
    b.cyl(wood, (0, 0, 1.38), 0.03, 0.56, axis="x", seg=8)
    f = b.cyl(sack, (0, 0, 1.2), 0.24, 0.72, seg=18, r2=0.27)
    b.ball(sack, (0, 0, 1.2 + 0.36), 0.27, scale=(1, 1, 0.45)); b.ball(sack, (0, 0, 0.84), 0.24, scale=(1, 1, 0.4))
    b.ball(sack, (0, 0, 1.82), 0.17, scale=(1, 1, 1.12)); b.cyl(band, (0, 0, 1.64), 0.11, 0.07, seg=12)
    for sx in (-1, 1): b.ball(sack, (sx * 0.34, 0, 1.38), 0.085, scale=(1.5, 1, 1))
    b.cyl(band, (0, 0, 0.98), 0.262, 0.06, seg=18); b.cyl(band, (0, 0, 1.46), 0.268, 0.06, seg=18)
    b.card(tgt, (0, -0.275, 1.04), (0, 0, 0.36), (0.36, 0, 0))
    return b.done()


def target(cfg):
    """Round plate target; origin at its centre, face towards -y."""
    b = Builder("target"); face = b.mat("face", rough=0.7, image=tex_target("target")); steel = b.mat("steel", color=(0.16, 0.17, 0.18), rough=0.45, metal=0.9)
    r = cfg.get("radius", 0.3)
    b.cyl(steel, (0, 0.012, 0), r, 0.024, axis="y", seg=28, smooth=False)
    b.card(face, (0, -0.002, -r * 0.98), (0, 0, r * 1.96), (r * 1.96, 0, 0))
    return b.done()


def machine(cfg):
    """Switch cabinet with one large mushroom button on a sloped top. Origin at the base, front towards -y."""
    b = Builder("machine"); body = b.mat("body", color=(0.2, 0.24, 0.22), rough=0.5, metal=0.6); trim = b.mat("trim", color=(0.75, 0.6, 0.12), rough=0.5, metal=0.3)
    red = b.mat("button", color=(0.75, 0.03, 0.03), rough=0.3); dark = b.mat("dark", color=(0.04, 0.04, 0.045), rough=0.6, metal=0.5)
    b.box(body, (0, 0, 0.5), (0.62, 0.46, 1.0)); b.box(dark, (0, 0, 0.03), (0.66, 0.5, 0.06)); b.box(trim, (0, -0.235, 0.62), (0.5, 0.01, 0.1))
    R = Matrix.Rotation(math.radians(-28), 4, "X")
    b.box(body, (0, -0.02, 1.07), (0.62, 0.5, 0.16), rot=R); b.box(dark, (0, -0.06, 1.16), (0.3, 0.3, 0.04), rot=R)
    b.cyl(red, (0, -0.085, 1.215), 0.115, 0.07, seg=20); bm = b.bm
    for sx in (-0.2, 0.2): b.cyl(dark, (sx, 0.12, 1.14), 0.035, 0.06, seg=10)
    b.cyl(dark, (0.36, 0, 0.7), 0.03, 0.5, seg=8); b.box(dark, (0.33, 0, 0.5), (0.06, 0.1, 0.06))
    return b.done()


def stocking(cfg):
    b = Builder("stocking"); c = b.mat("felt", color=cfg.get("color", (0.6, 0.04, 0.06)), rough=0.95); w = b.mat("cuff", color=(0.9, 0.9, 0.88), rough=0.95)
    b.box(c, (0, 0, -0.2), (0.15, 0.06, 0.26)); b.ball(c, (0.05, 0, -0.36), 0.085, scale=(1.5, 0.42, 0.82)); b.ball(c, (0.14, 0, -0.37), 0.075, scale=(1.0, 0.42, 0.8))
    b.box(w, (0, 0, -0.04), (0.17, 0.075, 0.09)); b.cyl(w, (-0.06, 0, 0.03), 0.008, 0.07, seg=5)
    return b.done()


def star(cfg):
    b = Builder("star"); m = b.mat("gold", color=(0.95, 0.7, 0.2), rough=0.25, metal=1.0); bm = b.bm
    R, r, t = cfg.get("radius", 0.2), cfg.get("radius", 0.2) * 0.42, 0.045
    ring = [bm.verts.new((math.sin(i * math.pi / 5) * (R if i % 2 == 0 else r), 0, math.cos(i * math.pi / 5) * (R if i % 2 == 0 else r) + R)) for i in range(10)]
    for y in (-t, t):
        c = bm.verts.new((0, y, R))
        for i in range(10):
            f = bm.faces.new((ring[i], ring[(i + 1) % 10], c) if y < 0 else (ring[(i + 1) % 10], ring[i], c)); f.material_index = m
    b.cyl(m, (0, 0, 0.0), 0.02, 0.12, seg=6)
    return b.done()



GEN = {"present": present, "candy": candy, "bauble": bauble, "board": board, "train": train, "tree": tree, "wreath": wreath, "snowball": snowball, "snowman": snowman, "mortar": mortar,
       "dummy": dummy, "target": target, "machine": machine, "stocking": stocking, "star": star}


def make(cfg):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return GEN[cfg["gen"]](cfg)
