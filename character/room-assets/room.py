"""The Net Loft: a fisher's boathouse at sunset. Geometry, hand-painted texture sets, colliders and a baked
lightmap (Cycles).

All layout is authored in game space (x east, y up, z south; the sea is to the north), metres.
  blender-python room.py -- <out dir> [--samples N] [--size N] [--nobake]
Writes room.raw.json/.bin (packed by pack.mjs), tex/room_*.webp and tex/lightmap.webp.
"""
import bpy, bmesh, sys, os, json, math, random
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index("--") + 1:]
OUT = argv[0]
def opt(name, d): return type(d)(argv[argv.index(name) + 1]) if name in argv else d
SAMPLES = opt("--samples", 160); LM = opt("--size", 2048); NOBAKE = "--nobake" in argv
os.makedirs(os.path.join(OUT, "tex"), exist_ok=True)
PAINT = os.path.join(OUT, "paint"); os.makedirs(PAINT, exist_ok=True)

W, D = 12.0, 10.0
X0, X1, Z0, Z1 = -W / 2, W / 2, -D / 2, D / 2
EH, RH = 3.0, 6.7                                           # eaves and ridge height (the ridge runs north-south)
K = (RH - EH) / (W / 2); ANG = math.atan(K)
H = RH

# material -> (painted texture, metres per repeat, texture size)
MATS = {
    "floor":   ("planks_h", 2.4, 1024),      # honey floor boards running east-west
    "boards":  ("boards_v", 2.0, 1024),      # weathered turquoise wall boards
    "timber":  ("timber", 1.6, 512),         # dark frame: posts, beams, rafters
    "thatch":  ("thatch", 2.2, 1024),
    "cream":   ("limewash", 2.4, 512),
    "mat":     ("mat", 1.2, 512),            # woven reed
    "coral":   ("coral", 1.6, 512),          # painted accents: the bar, the boat's sheer strake
    "hull":    ("hullpaint", 1.8, 512),
    "jetty":   ("jetty", 2.4, 1024),
    "doorL":   ("boards_v", 2.0, 1024), "doorR": ("boards_v", 2.0, 1024), "bar": ("coral", 1.6, 512),
}
ALIAS = {"doorL": "boards", "doorR": "boards", "bar": "coral"}     # meshes that reuse another material's texture
INNER = {"wood": ("plywood", 512), "solid": ("concrete_debris", 512), "ceramic": ("worn_plaster_wall", 256)}

geo = {k: {"pos": [], "nor": [], "uv": [], "idx": []} for k in MATS}
colliders = []          # [cx, cy, cz, hx, hy, hz, material]

def quad(mat, p, n, uvs):
    g = geo[mat]; b = len(g["pos"])
    g["pos"] += p; g["nor"] += [n] * 4; g["uv"] += uvs; g["idx"] += [b, b + 1, b + 2, b, b + 2, b + 3]

def box(mat, c, s, collide=True, faces="xXyYzZ", rot=0.0, uvrot=False, sound=None):
    """Axis-aligned box (optionally rotated about its z axis by `rot`, for rafters and roof planes)."""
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
        if rot:  uv = [((p[0] + cx) / t, (p[1] + cy) / t) if k in "Zz" else (uvf(p)[0] / t, (uvf(p)[1] + cz) / t) for p in ps]
        else:    uv = [uvf(q) for q in wp]; uv = [(u / t, v / t) for u, v in uv]
        if uvrot: uv = [(v, u) for u, v in uv]
        quad(mat, wp, tn(*n), uv)
    if collide and not rot:
        colliders.append([round(v, 4) for v in (cx, cy, cz, hx, hy, hz)] + [sound or mat])

def cyl(mat, a, b, r, seg=10):
    """Open cylinder between two points (poles, rope, bamboo)."""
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

def extrude(mat, prof, f, a, b, closed=True, caps=False, v0=0.0):
    """Profile (list of (u, v)) swept from t = a to t = b; f(u, v, t) places a point. Faces are flat and
    wound to face away from the profile's centroid."""
    t = MATS[mat][1]; n = len(prof)
    cu = sum(p[0] for p in prof) / n; cv = sum(p[1] for p in prof) / n; per = v0
    for i in range(n if closed else n - 1):
        p, q = prof[i], prof[(i + 1) % n]
        L = math.hypot(q[0] - p[0], q[1] - p[1])
        if L < 1e-9: continue
        P = [Vector(f(p[0], p[1], a)), Vector(f(q[0], q[1], a)), Vector(f(q[0], q[1], b)), Vector(f(p[0], p[1], b))]
        nrm = (P[1] - P[0]).cross(P[3] - P[0]).normalized()
        mu, mv = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
        ex, ey = (q[0] - p[0]) / L, (q[1] - p[1]) / L; ox, oy = ey, -ex
        if ox * (mu - cu) + oy * (mv - cv) < 0: ox, oy = -ox, -oy
        out = Vector(f(mu + ox * 0.01, mv + oy * 0.01, (a + b) / 2)) - Vector(f(mu, mv, (a + b) / 2))
        uv = [(a / t, per / t), (a / t, (per + L) / t), (b / t, (per + L) / t), (b / t, per / t)]
        if nrm.dot(out) < 0: P = [P[1], P[0], P[3], P[2]]; uv = [uv[1], uv[0], uv[3], uv[2]]; nrm = -nrm
        quad(mat, [tuple(x) for x in P], tuple(nrm), uv)
        per += L
    if caps and n == 4:
        for (tt, sgn) in ((a, -1), (b, 1)):
            P = [Vector(f(p[0], p[1], tt)) for p in prof]
            nrm = (P[1] - P[0]).cross(P[3] - P[0]).normalized()
            axis = (Vector(f(cu, cv, b)) - Vector(f(cu, cv, a))).normalized() * sgn
            uv = [(p[0] / t, p[1] / t) for p in prof]
            if nrm.dot(axis) < 0: P = P[::-1]; uv = uv[::-1]; nrm = -nrm
            quad(mat, [tuple(x) for x in P], tuple(nrm), uv)

def chamfer(w, d, c):
    hw, hd = w / 2, d / 2
    return [(-hw + c, -hd), (hw - c, -hd), (hw, -hd + c), (hw, hd - c), (hw - c, hd), (-hw + c, hd), (-hw, hd - c), (-hw, -hd + c)]

def slab(mat, x0, x1, y0, y1, z0, z1, **kw):
    box(mat, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), **kw)

def post(x, z, top, base=0.0, s=0.2, mat="timber", collide=True):
    """Square timber with chamfered arrises."""
    extrude(mat, chamfer(s, s, 0.03), lambda u, v, t: (x + u, t, z + v), base, top)
    if collide: colliders.append([x, (base + top) / 2, z, s / 2, (top - base) / 2, s / 2, "timber"])

def beam_x(x0, x1, y, z, h=0.2, w=0.16, mat="timber"):
    extrude(mat, chamfer(w, h, 0.025), lambda u, v, t: (t, y + v, z + u), x0, x1)
def beam_z(z0, z1, x, y, h=0.2, w=0.16, mat="timber"):
    extrude(mat, chamfer(w, h, 0.025), lambda u, v, t: (x + u, y + v, t), z0, z1)

def wall(axis, at, a, b, y0, y1, lo, hi, holes=(), t=0.08):
    """Board wall with mid-plane `at` on `axis`. `lo` / `hi`: materials of the faces looking down / up the axis."""
    spans = []; u = a
    for (u0, u1, v0, v1) in sorted(holes):
        if u0 > u: spans.append((u, u0, y0, y1))
        if v0 > y0: spans.append((u0, u1, y0, v0))
        if v1 < y1: spans.append((u0, u1, v1, y1))
        u = u1
    if u < b: spans.append((u, b, y0, y1))
    for (u0, u1, v0, v1) in spans:
        for side, mat in ((-1, lo), (1, hi)):
            c = at + side * t / 4
            if axis == "z": box(mat, ((u0 + u1) / 2, (v0 + v1) / 2, c), (u1 - u0, v1 - v0, t / 2), collide=False, faces=("z" if side < 0 else "Z") + "xXyY")
            else:           box(mat, (c, (v0 + v1) / 2, (u0 + u1) / 2), (t / 2, v1 - v0, u1 - u0), collide=False, faces=("x" if side < 0 else "X") + "zZyY")
        if axis == "z": colliders.append([(u0 + u1) / 2, (v0 + v1) / 2, at, (u1 - u0) / 2, (v1 - v0) / 2, 0.12, "wood"])
        else:           colliders.append([at, (v0 + v1) / 2, (u0 + u1) / 2, 0.12, (v1 - v0) / 2, (u1 - u0) / 2, "wood"])

def roof_y(x): return RH - abs(x) * K

# ---------------------------------------------------------------------------- layout
# floor
slab("floor", X0 - 0.3, X1 + 0.3, -0.3, 0, Z0 - 0.3, Z1 + 0.3, faces="Y")

# ---- frame: posts, sill and wall plates, tie beams with king posts and struts, ridge, purlins, rafters
FRAMES = (-2.5, 0.0, 2.5)                                   # z of the three cross frames
for z in (Z0, -2.5, 0.0, 2.5, Z1):
    for x in (X0, X1): post(x, z, EH, s=0.24)
for x in (X0 + 0.02, X1 - 0.02):
    beam_z(Z0, Z1, x, EH, h=0.22, w=0.2)                    # wall plate
    beam_z(Z0, Z1, x, 0.09, h=0.18, w=0.14)                 # sill
for z in (Z0 + 0.02, Z1 - 0.02): beam_x(X0, X1, 0.09, z, h=0.18, w=0.14) if z > 0 else None
for z in FRAMES:
    beam_x(X0, X1, EH, z, h=0.26, w=0.2)
    post(0, z, RH - 0.1, base=EH + 0.13, s=0.18, collide=False)
    for sgn in (-1, 1):                                     # struts from the king post foot up to the rafters
        L = 2.3; a = math.radians(38) * sgn
        box("timber", (sgn * L / 2 * math.cos(a) * 1.0, EH + 0.2 + abs(L / 2 * math.sin(a)), z), (L, 0.12, 0.12), collide=False, rot=a)
    colliders.append([0, EH, z, W / 2, 0.13, 0.1, "timber"])
beam_z(Z0 - 0.6, Z1 + 0.6, 0, RH - 0.12, h=0.24, w=0.2)     # ridge
SLOPE = math.hypot(W / 2, RH - EH)
for sgn in (-1, 1):
    for f in (0.3, 0.62):                                   # purlins
        x = sgn * (W / 2) * (1 - f); beam_z(Z0 - 0.5, Z1 + 0.5, x, roof_y(x) - 0.2, h=0.16, w=0.14)
    for z in np.arange(Z0, Z1 + 0.01, 0.625):               # rafters
        box("timber", (sgn * (W / 4 + 0.2), (EH + RH) / 2 - 0.09 - 0.2 * K, float(z)), (SLOPE + 0.5, 0.1, 0.07), collide=False, rot=-sgn * ANG, faces="yzZ")
    # thatch: underside seen from inside, top and eave edge seen from the jetty
    box("thatch", (sgn * (W / 4 + 0.35), (EH + RH) / 2 + 0.1 - 0.35 * K, 0), (SLOPE + 0.85, 0.28, D + 1.4), collide=False, rot=-sgn * ANG, faces="yYzZ" + ("x" if sgn < 0 else "X"))
box("thatch", (0, RH + 0.22, 0), (0.7, 0.2, D + 1.5), collide=False, faces="xXYzZ")                           # ridge cap

# ---- side walls: boards to 1.95, then an open strip under the eaves with bamboo bars
SIDE = 1.95
for x, lo, hi in ((X0, "boards", "boards"), (X1, "boards", "boards")):
    wall("x", x, Z0, Z1, 0.18, SIDE, lo, hi)
    beam_z(Z0, Z1, x, SIDE + 0.05, h=0.1, w=0.14)
    for z in np.arange(Z0 + 0.3, Z1, 0.3):
        if min(abs(z - p) for p in (Z0, -2.5, 0.0, 2.5, Z1)) > 0.14: cyl("mat", (x, SIDE + 0.1, float(z)), (x, EH - 0.1, float(z)), 0.022, seg=6)
    colliders.append([x, (SIDE + EH) / 2, 0, 0.12, (EH - SIDE) / 2, D / 2, "wood"])

# ---- gable walls. North (the sea side): the sea doors and two window openings. Above the tie: spaced slats.
DOOR = (1.6, 3.0)                                           # half width, height
WINS = [(-3.9, 2.2, 1.0, 2.3), (3.9, 2.2, 1.0, 2.3)]       # x, width, sill, head
holes = [(-DOOR[0], DOOR[0], 0, DOOR[1])] + [(x - w / 2, x + w / 2, y0, y1) for (x, w, y0, y1) in WINS]
wall("z", Z0, X0, X1, 0.18, EH + 0.3, "boards", "boards", sorted(holes))
wall("z", Z1, X0, X1, 0.18, EH + 0.3, "boards", "boards")
for z, sgn in ((Z0, 1), (Z1, -1)):
    y = EH + 0.42
    while y < RH - 0.5:                                     # slats: gaps on the sea side let the low sun through
        hw = (RH - y - 0.12) / K - 0.12; gap = 0.075 if z < 0 else 0.0
        box("boards", (0, y + (0.17 - gap) / 2, z), (2 * hw, 0.17 - gap, 0.05), collide=False, faces="zZyY")
        y += 0.17
    colliders.append([0, (EH + RH) / 2, z, W / 2, (RH - EH) / 2, 0.1, "wood"])
    for x in (-3.0, 3.0): post(x, z, roof_y(x) - 0.12, base=0.0, s=0.2)
    for sg in (-1, 1):                                      # gable rafters and barge boards
        box("timber", (sg * (W / 4 + 0.2), (EH + RH) / 2 - 0.06 - 0.2 * K, z), (SLOPE + 0.5, 0.2, 0.14), collide=False, rot=-sg * ANG, faces="xXyYzZ")
# door posts, lintel, window frames with a sloped sill and a mullion
for x in (-DOOR[0] - 0.11, DOOR[0] + 0.11): post(x, Z0, roof_y(x) - 0.12, s=0.22)
beam_x(-DOOR[0] - 0.3, DOOR[0] + 0.3, DOOR[1] + 0.12, Z0, h=0.24, w=0.24)
for (x, w, y0, y1) in WINS:
    extrude("timber", [(-0.16, -0.08), (0.16, -0.08), (0.16, 0.0), (-0.16, 0.05)], lambda u, v, t, y0=y0: (t, y0 + v, Z0 + u), x - w / 2 - 0.1, x + w / 2 + 0.1, caps=True)
    beam_x(x - w / 2 - 0.1, x + w / 2 + 0.1, y1 + 0.05, Z0, h=0.1, w=0.16)
    for xx in (x - w / 2 - 0.04, x, x + w / 2 + 0.04): post(xx, Z0, y1, base=y0, s=0.08, collide=False)
    # reed blind, rolled up under the head
    cyl("mat", (x - w / 2 + 0.05, y1 - 0.1, Z0 + 0.1), (x + w / 2 - 0.05, y1 - 0.1, Z0 + 0.1), 0.09, seg=10)
    slab("mat", x - w / 2 + 0.05, x + w / 2 - 0.05, y1 - 0.42, y1 - 0.1, Z0 + 0.085, Z0 + 0.1, collide=False, faces="Zz")
    colliders.append([x, (y0 + y1) / 2, Z0, w / 2, (y1 - y0) / 2, 0.12, "wood"])                              # nobody climbs out of a window

# ---- sea doors (their own meshes: the game swings them), the bar across them, its brackets
LEAF = DOOR[0] - 0.02
for name, sgn in (("doorL", -1), ("doorR", 1)):
    x0, x1 = sorted((sgn * 0.015, sgn * (DOOR[0] - 0.005)))
    slab(name, x0, x1, 0.03, DOOR[1] - 0.02, Z0 - 0.035, Z0 + 0.035, collide=False)
for sgn in (-1, 1):                                         # ledges and a brace on the inside of each leaf (part of the leaf)
    name = "doorL" if sgn < 0 else "doorR"; xc = sgn * DOOR[0] / 2
    for y in (0.45, 2.55): box(name, (xc, y, Z0 + 0.06), (DOOR[0] - 0.14, 0.16, 0.05), collide=False, faces="xXyYZ")
    box(name, (xc, 1.5, Z0 + 0.06), (2.5, 0.14, 0.05), collide=False, rot=sgn * math.radians(57), faces="xXyYZ")
BAR_Y = 1.22
extrude("bar", chamfer(0.12, 0.16, 0.03), lambda u, v, t: (t, BAR_Y + v, Z0 + 0.16 + u), -DOOR[0] - 0.32, DOOR[0] + 0.32, caps=False)
for x in (-DOOR[0] - 0.16, DOOR[0] + 0.16):                 # U brackets
    for dz in (0.085, 0.235): slab("timber", x - 0.07, x + 0.07, BAR_Y - 0.14, BAR_Y + 0.14, Z0 + dz - 0.012, Z0 + dz + 0.012, collide=False)
    slab("timber", x - 0.07, x + 0.07, BAR_Y - 0.14, BAR_Y - 0.1, Z0 + 0.07, Z0 + 0.25, collide=False)

# ---- the sleeping platform (south-west): where the player starts
PX0, PX1, PZ0, PH = X0, X0 + 3.6, Z1 - 3.3, 0.54
slab("mat", PX0, PX1, PH - 0.05, PH, PZ0, Z1, faces="Y")
colliders[-1] = [(PX0 + PX1) / 2, PH / 2, (PZ0 + Z1) / 2, (PX1 - PX0) / 2, PH / 2, (Z1 - PZ0) / 2, "wood"]
beam_x(PX0, PX1 + 0.08, PH - 0.11, PZ0, h=0.22, w=0.16); beam_z(PZ0, Z1, PX1, PH - 0.11, h=0.22, w=0.16)
slab("boards", PX0, PX1, 0.18, PH - 0.2, PZ0 + 0.02, PZ0 + 0.05, collide=False, faces="z"); slab("boards", PX1 - 0.05, PX1 - 0.02, 0.18, PH - 0.2, PZ0, Z1, collide=False, faces="X")
for x in (PX0 + 1.2, PX0 + 2.4): post(x, PZ0, PH - 0.2, s=0.14, collide=False)
post(PX1, PZ0, PH + 1.0, s=0.16)
for z in (PZ0 + 1.65, Z1 - 0.1): post(PX1, z, PH + 1.0, base=0.0, s=0.14)
STEP_X = (-5.3, -3.9)
for i, h in enumerate((PH / 3, PH * 2 / 3)):
    zc = PZ0 - 0.32 * (2 - i) + 0.16
    slab("floor", STEP_X[0], STEP_X[1], h - 0.06, h, zc - 0.17, zc + 0.17, collide=False, faces="xXyYz")
    for x in (STEP_X[0] + 0.06, STEP_X[1] - 0.06): slab("timber", x - 0.04, x + 0.04, 0, h - 0.06, zc - 0.15, zc + 0.15, collide=False, faces="xXz")
    colliders.append([(STEP_X[0] + STEP_X[1]) / 2, h / 2, zc, (STEP_X[1] - STEP_X[0]) / 2, h / 2, 0.17, "wood"])
# rails: east edge full, north edge either side of the steps
def rail(p, q, posts=True):
    for y in (0.55, 0.98): cyl("mat", (p[0], PH + y, p[1]), (q[0], PH + y, q[1]), 0.03, seg=8)
    colliders.append([(p[0] + q[0]) / 2, PH + 0.5, (p[1] + q[1]) / 2, abs(q[0] - p[0]) / 2 + 0.04, 0.5, abs(q[1] - p[1]) / 2 + 0.04, "wood"])
rail((PX1, PZ0), (PX1, Z1 - 0.1)); rail((STEP_X[1] + 0.1, PZ0), (PX1, PZ0)); rail((PX0 + 0.1, PZ0), (STEP_X[0] - 0.1, PZ0))
for x in (STEP_X[0] - 0.1, STEP_X[1] + 0.1): post(x, PZ0, PH + 1.0, base=PH, s=0.1, collide=False)
# bed: low frame, mattress, folded coral blanket, bolster
BX, BZ = PX0 + 1.15, Z1 - 0.75
slab("timber", BX - 1.0, BX + 1.0, PH, PH + 0.16, BZ - 0.5, BZ + 0.5, faces="xXzZ")
slab("cream", BX - 0.96, BX + 0.96, PH + 0.16, PH + 0.3, BZ - 0.46, BZ + 0.46, collide=False, faces="xXzZY")
slab("coral", BX - 0.1, BX + 0.98, PH + 0.3, PH + 0.345, BZ - 0.48, BZ + 0.48, collide=False, faces="xXzZY")
cyl("cream", (BX - 0.8, PH + 0.39, BZ - 0.36), (BX - 0.8, PH + 0.39, BZ + 0.36), 0.1, seg=10)

# ---- shelves on the south wall (the game stocks them): three boards on brackets
SHELF = {"x": (-1.6, 3.4), "z": Z1 - 0.26, "y": (0.62, 1.22, 1.82), "d": 0.4}
for y in SHELF["y"]:
    slab("floor", SHELF["x"][0], SHELF["x"][1], y - 0.04, y, Z1 - 0.06 - SHELF["d"], Z1 - 0.06, sound="wood")
for x in (SHELF["x"][0] + 0.05, 0.9, SHELF["x"][1] - 0.05):
    post(x, Z1 - 0.08 - SHELF["d"], SHELF["y"][2] + 0.4, s=0.08, collide=False); post(x, Z1 - 0.1, SHELF["y"][2] + 0.4, s=0.08, collide=False)

# ---- net-mending bench against the east wall: thick top on trestle legs
BEN = {"x": X1 - 0.5, "z": (0.6, 3.0), "y": 0.86}
slab("floor", BEN["x"] - 0.38, BEN["x"] + 0.38, BEN["y"] - 0.07, BEN["y"], BEN["z"][0], BEN["z"][1], sound="wood")
for z in (BEN["z"][0] + 0.25, BEN["z"][1] - 0.25):
    for sg in (-1, 1): box("timber", (BEN["x"] + sg * 0.2, (BEN["y"] - 0.07) / 2, z), (0.9, 0.08, 0.08), collide=False, rot=sg * math.radians(72))
    beam_x(BEN["x"] - 0.3, BEN["x"] + 0.3, 0.3, z, h=0.07, w=0.06)
beam_z(BEN["z"][0] + 0.25, BEN["z"][1] - 0.25, BEN["x"], 0.3, h=0.07, w=0.06)

# ---- the boat, hauled out on two trestles in the middle of the floor
BOAT = {"x": 0.5, "z": -0.9, "len": 4.0, "beam": 1.36, "keel": 0.62}
def station(s):
    """Half-breadth, keel height and sheer height at s in 0..1 along the boat."""
    e = abs(2 * s - 1)
    hb = BOAT["beam"] / 2 * (1 - e ** 2.4) ** 0.62
    return hb, BOAT["keel"] + 0.2 * e ** 3, BOAT["keel"] + 0.52 + 0.2 * e ** 2
def section(s):
    hb, yk, ys = station(s); x = BOAT["x"] + (s - 0.5) * BOAT["len"]
    pts = [(0.0, yk), (hb * 0.55, yk + 0.07), (hb * 0.9, yk + (ys - yk) * 0.45), (hb, ys - 0.14), (hb * 1.01, ys)]
    return x, pts
NST = 14
for i in range(NST):
    xa, A = section(i / NST); xb, B = section((i + 1) / NST)
    for sg in (-1, 1):
        for j in range(4):
            mat = "coral" if j == 3 else "hull"
            P = [(xa, A[j][1], BOAT["z"] + sg * A[j][0]), (xb, B[j][1], BOAT["z"] + sg * B[j][0]), (xb, B[j + 1][1], BOAT["z"] + sg * B[j + 1][0]), (xa, A[j + 1][1], BOAT["z"] + sg * A[j + 1][0])]
            n = (Vector(P[1]) - Vector(P[0])).cross(Vector(P[3]) - Vector(P[0]))
            if n.length < 1e-9: n = (Vector(P[2]) - Vector(P[1])).cross(Vector(P[3]) - Vector(P[1]))
            n.normalize()
            if n.z * sg < 0: P = [P[1], P[0], P[3], P[2]]; n = -n
            t = MATS[mat][1]; uv = [(p[0] / t, p[1] / t) for p in P]
            quad(mat, P, tuple(n), uv)                                        # outside
            Q = [P[1], P[0], P[3], P[2]]; quad("timber", Q, tuple(-n), [(p[0] / 1.6, p[1] / 1.6) for p in Q])     # inside
for s in (0.3, 0.52, 0.74):                                 # thwarts
    hb, yk, ys = station(s); x = BOAT["x"] + (s - 0.5) * BOAT["len"]
    slab("floor", x - 0.11, x + 0.11, ys - 0.2, ys - 0.16, BOAT["z"] - hb * 0.97, BOAT["z"] + hb * 0.97, collide=False)
beam_x(BOAT["x"] - BOAT["len"] / 2 + 0.25, BOAT["x"] + BOAT["len"] / 2 - 0.25, BOAT["keel"] - 0.02, BOAT["z"], h=0.1, w=0.07)   # keel
for s in (0.24, 0.76):                                      # trestles
    x = BOAT["x"] + (s - 0.5) * BOAT["len"]
    beam_z(BOAT["z"] - 0.7, BOAT["z"] + 0.7, x, BOAT["keel"] - 0.12, h=0.12, w=0.12)
    for sg in (-1, 1):
        for dx in (-0.2, 0.2):
            a = math.atan2(BOAT["keel"] - 0.18, dx * 1.0)
            box("timber", (x + dx / 2, (BOAT["keel"] - 0.18) / 2, BOAT["z"] + sg * 0.6), (math.hypot(BOAT["keel"] - 0.18, dx), 0.07, 0.07), collide=False, rot=a)
colliders.append([BOAT["x"], BOAT["keel"] + 0.3, BOAT["z"], BOAT["len"] / 2 - 0.55, 0.32, BOAT["beam"] / 2 - 0.12, "wood"])
for sg in (-1, 1): colliders.append([BOAT["x"] + sg * (BOAT["len"] / 2 - 0.3), BOAT["keel"] + 0.45, BOAT["z"], 0.25, 0.25, 0.25, "wood"])
for s in (0.24, 0.76): colliders.append([BOAT["x"] + (s - 0.5) * BOAT["len"], (BOAT["keel"] - 0.06) / 2, BOAT["z"], 0.12, (BOAT["keel"] - 0.06) / 2, 0.7, "wood"])

# ---- outside: the jetty running out to sea from the doors
JET = {"x": (-2.0, 2.0), "z": (Z0 - 8.5, Z0 - 0.3)}
slab("jetty", JET["x"][0], JET["x"][1], -0.12, 0.0, JET["z"][0], JET["z"][1], faces="YxXz")
# piles: the hut and its deck stand on stilts in the shallows, cross-braced
for x in (X0 - 0.1, -2.0, 2.0, X1 + 0.1):
    for z in (Z0 - 1.3, Z0 + 0.1, -1.6, 1.6, Z1 - 0.1):
        cyl("timber", (x, -2.0, z), (x, -0.1, z), 0.11, seg=10)
for x in (X0 - 0.1, X1 + 0.1):
    for za, zb in ((Z0 + 0.1, -1.6), (-1.6, 1.6), (1.6, Z1 - 0.1)):
        cyl("timber", (x, -0.95, za), (x, -0.2, zb), 0.05, seg=6); cyl("timber", (x, -0.2, za), (x, -0.95, zb), 0.05, seg=6)
for xa, xb in ((X0 - 0.1, -2.0), (2.0, X1 + 0.1)):
    cyl("timber", (xa, -0.95, Z0 - 1.3), (xb, -0.2, Z0 - 1.3), 0.05, seg=6); cyl("timber", (xa, -0.2, Z0 - 1.3), (xb, -0.95, Z0 - 1.3), 0.05, seg=6)
slab("timber", X0 - 0.34, X1 + 0.34, -0.3, -0.12, Z0 - 1.54, Z0 - 1.4, collide=False, faces="xXyz")               # deck fascia
slab("floor", X0 - 0.3, X1 + 0.3, -0.14, -0.1, Z0 - 1.4, Z1 + 0.2, collide=False, faces="y")                     # underside of the hut floor
slab("jetty", X0 - 0.3, X1 + 0.3, -0.12, 0.0, Z0 - 1.5, Z0 - 0.3, faces="Yz")                                   # the hut's own deck
for z in np.arange(JET["z"][0] + 0.2, Z0 - 1.4, 2.05):
    for x in JET["x"]:
        cyl("timber", (x, -1.6, float(z)), (x, 0.95, float(z)), 0.09, seg=10)
        box("timber", (x, 0.96, float(z)), (0.22, 0.04, 0.22), collide=False)
        colliders.append([x, 0.45, float(z), 0.1, 0.5, 0.1, "wood"])
# the beacon arch at the jetty's end: two tall posts, a crossbeam with upswept ends, a lantern hung from it
AZ = JET["z"][0] + 0.2
for x in JET["x"]:
    post(x, AZ, 3.15, base=0.9, s=0.16, collide=False)
    box("timber", (x * 0.86, 2.55, AZ), (0.9, 0.09, 0.09), collide=False, rot=(0.7 if x < 0 else -0.7))
beam_x(JET["x"][0] - 0.55, JET["x"][1] + 0.55, 3.05, AZ, h=0.2, w=0.16)
for x in (JET["x"][0] - 0.55, JET["x"][1] + 0.55): box("coral", (x, 3.05, AZ), (0.1, 0.26, 0.22), collide=False)
for x in JET["x"]: cyl("mat", (x, 0.72, JET["z"][0] + 0.2), (x, 0.72, Z0 - 1.6), 0.025, seg=6)                    # rope rails
for x in JET["x"]: colliders.append([x, 0.45, (JET["z"][0] + Z0 - 1.5) / 2, 0.06, 0.5, (Z0 - 1.5 - JET["z"][0]) / 2, "wood"])
colliders.append([0, 0.45, JET["z"][0] - 0.1, 2.2, 0.5, 0.1, "wood"])
for x, sg in ((X0 - 0.3, -1), (X1 + 0.3, 1)):               # edges of the hut's deck
    colliders.append([x + sg * 0.1, 0.5, Z0 - 0.9, 0.1, 0.5, 0.7, "wood"])
    colliders.append([(x + sg * 0.0 + JET["x"][0 if sg < 0 else 1]) / 2, 0.5, Z0 - 1.6, abs(x - JET["x"][0 if sg < 0 else 1]) / 2, 0.5, 0.1, "wood"])

LIGHTS = {
    "sun": {"dir": [-0.33, 0.36, -0.87], "color": [1.0, 0.62, 0.36], "strength": 6.0},
    "sky": {"color": [0.42, 0.6, 0.95], "strength": 1.3},
    "skylights": [], "tubes": [], "wall": [],
    # hanging lanterns: x, y of the flame, z
    "pendants": [[0.0, 2.3, AZ], [-1.3, 2.3, 2.7], [2.6, 2.3, 1.2], [1.0, 2.35, 3.7], [-3.4, 2.3, -3.0]],
    "pendant_power": 150.0, "tube_power": 0.0, "wall_power": 0.0,
    "pendant_color": [1.0, 0.62, 0.3], "tube_color": [1, 1, 1], "wall_color": [1, 1, 1],
}
PLAN = {
    "bay": [X0, X1, Z0, Z1, RH], "eaves": EH, "ridge": RH, "slope": K, "door": [DOOR[0], DOOR[1]], "bar": BAR_Y, "side": SIDE,
    "dock": [PX0, PX1, PZ0, PH], "steps": [STEP_X[0], STEP_X[1], PZ0 - 0.64, PZ0], "shelf": SHELF, "bench": BEN, "boat": BOAT, "jetty": JET, "frames": list(FRAMES),
}
PX_DOCK = [PX0, PX1, PZ0, PH]


# ---------------------------------------------------------------------------- painted textures
def painted(name, size):
    """Flat, brushy colour: these are painted by hand-rule here, not photographed."""
    from PIL import Image, ImageDraw, ImageFilter
    rng = random.Random(hash(name) % 9999); S = size
    def strokes(im, n, base, var, length, width, ang, alpha=70, hue=0.04):
        ov = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
        for _ in range(n):
            x, y = rng.uniform(0, S), rng.uniform(0, S); a = ang + rng.gauss(0, 0.06); L = length * rng.uniform(0.4, 1.3) * S / 1024
            k = 1 + rng.gauss(0, var); c = tuple(int(max(0, min(255, base[i] * k * (1 + rng.gauss(0, hue))))) for i in range(3))
            dx, dy = math.cos(a) * L / 2, math.sin(a) * L / 2; w = max(1, int(width * rng.uniform(0.5, 1.4) * S / 1024))
            for ox in (-S, 0, S):
                for oy in (-S, 0, S):
                    if -L < x + ox < S + L and -L < y + oy < S + L: d.line([(x + ox - dx, y + oy - dy), (x + ox + dx, y + oy + dy)], fill=c + (alpha,), width=w)
        return Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
    def planks(base, n, horizontal, gap=(30, 18, 12), var=0.09, grain=1500, joint=True):
        im = Image.new("RGB", (S, S), base); d = ImageDraw.Draw(im); step = S / n
        cols = []
        for i in range(n):
            k = 1 + rng.gauss(0, var); c = tuple(int(max(0, min(255, base[j] * k * (1 + rng.gauss(0, 0.025))))) for j in range(3)); cols.append(c)
            d.rectangle([0, i * step, S, (i + 1) * step] if horizontal else [i * step, 0, (i + 1) * step, S], fill=c)
        im = strokes(im, grain, base, 0.12, 260, 9, 0 if horizontal else math.pi / 2, alpha=46)
        im = im.filter(ImageFilter.GaussianBlur(S / 700))
        d = ImageDraw.Draw(im); g = max(2, S // 300)
        for i in range(n):
            p = i * step
            hi = tuple(min(255, int(c * 1.16)) for c in cols[i])
            if horizontal: d.line([(0, p + g), (S, p + g)], fill=hi, width=max(1, g // 2)); d.line([(0, p), (S, p)], fill=gap, width=g)
            else:          d.line([(p + g, 0), (p + g, S)], fill=hi, width=max(1, g // 2)); d.line([(p, 0), (p, S)], fill=gap, width=g)
            if joint:
                q = rng.uniform(0.1, 0.9) * S
                if horizontal: d.line([(q, p), (q, p + step)], fill=gap, width=g)
                else:          d.line([(p, q), (p + step, q)], fill=gap, width=g)
        return im
    if name == "planks_h":   im = planks((196, 148, 88), 8, True)
    elif name == "jetty":    im = planks((150, 112, 80), 8, False, gap=(60, 40, 30), var=0.08)
    elif name == "boards_v":
        im = planks((84, 158, 152), 10, False, gap=(26, 52, 54), var=0.1, joint=False)
        im = strokes(im, 260, (196, 176, 140), 0.1, 90, 14, math.pi / 2, alpha=64)          # paint worn back to the wood
        im = strokes(im, 200, (60, 128, 128), 0.1, 200, 20, math.pi / 2, alpha=50)
    elif name == "timber":
        im = Image.new("RGB", (S, S), (92, 58, 38)); im = strokes(im, 900, (92, 58, 38), 0.2, 300, 10, 0, alpha=80); im = strokes(im, 120, (140, 96, 60), 0.1, 200, 5, 0, alpha=60)
    elif name == "thatch":
        im = Image.new("RGB", (S, S), (176, 142, 78)); im = strokes(im, 5200, (186, 150, 84), 0.2, 150, 5, 0, alpha=120, hue=0.06); im = strokes(im, 700, (104, 78, 44), 0.15, 110, 4, 0, alpha=110)
        im = strokes(im, 500, (226, 196, 120), 0.1, 90, 3, 0, alpha=120)
    elif name == "limewash":
        im = Image.new("RGB", (S, S), (232, 220, 196)); im = strokes(im, 500, (232, 220, 196), 0.06, 220, 40, 0.6, alpha=60); im = im.filter(ImageFilter.GaussianBlur(S / 300))
    elif name == "mat":
        im = Image.new("RGB", (S, S), (190, 160, 96)); d = ImageDraw.Draw(im); n = 16; st = S / n
        for j in range(n):
            for i in range(n):
                k = 1 + rng.gauss(0, 0.07); c = tuple(int(v * k * (0.9 if (i + j) % 2 else 1.06)) for v in (190, 160, 96))
                d.rectangle([i * st + 1, j * st + 1, (i + 1) * st - 1, (j + 1) * st - 1], fill=c)
                if (i + j) % 2: d.line([(i * st + st / 2, j * st + 2), (i * st + st / 2, (j + 1) * st - 2)], fill=tuple(int(v * 0.8) for v in c), width=1)
                else:           d.line([(i * st + 2, j * st + st / 2), ((i + 1) * st - 2, j * st + st / 2)], fill=tuple(int(v * 0.8) for v in c), width=1)
        im = im.filter(ImageFilter.GaussianBlur(S / 900))
    elif name == "coral":
        im = Image.new("RGB", (S, S), (214, 86, 62)); im = strokes(im, 500, (214, 86, 62), 0.1, 260, 14, 0, alpha=70); im = strokes(im, 60, (150, 100, 70), 0.1, 60, 6, 0, alpha=70)
    elif name == "hullpaint":
        im = Image.new("RGB", (S, S), (234, 226, 204)); im = strokes(im, 500, (234, 226, 204), 0.06, 300, 16, 0, alpha=70); im = strokes(im, 40, (150, 130, 100), 0.1, 80, 4, 0, alpha=60)
        d = ImageDraw.Draw(im)
        for i in range(5): d.line([(0, i * S / 5), (S, i * S / 5)], fill=(150, 138, 118), width=max(2, S // 256))      # strakes
    else: raise KeyError(name)
    path = os.path.join(PAINT, name + ".png"); im.save(path); return path

PAINTED = {tex: painted(tex, size) for (tex, _, size) in {v for v in MATS.values()}}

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
    tex.image = bpy.data.images.load(PAINTED[MATS[mat][0]])
    uvn = nt.nodes.new("ShaderNodeUVMap"); uvn.uv_map = "uv"; nt.links.new(uvn.outputs[0], tex.inputs[0])
    nt.links.new(tex.outputs[0], b.inputs["Base Color"]); b.inputs["Roughness"].default_value = 0.95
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
        dyn.append(lamp("wall", (p[0] + 0.2 * p[3], p[1], p[2]), LIGHTS["wall_power"], LIGHTS["wall_color"], shadow_soft_size=0.08))
    for p in LIGHTS["tubes"]:
        dyn.append(lamp("tube", p, LIGHTS["tube_power"], LIGHTS["tube_color"], shadow_soft_size=0.3))
    for (x, y, z, w_, l_) in LIGHTS["skylights"]:
        o = lamp("skylight", (x, y, z), 150.0, (0.66, 0.8, 1.0), type="AREA", shape="RECTANGLE", size=w_, size_y=l_); stat.append(o)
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
    Image.fromarray((s * 255 + 0.5).astype(np.uint8), "RGB").save(os.path.join(OUT, "tex", "lightmap.webp"), "WEBP", quality=96, method=6)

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
                           "size": [W, H, D], "windows": WINS, "dock": PX_DOCK, "plan": PLAN, "inner": {}}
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
                             "tex": "room_" + ALIAS.get(m.name, m.name)}
json.dump(man, open(os.path.join(OUT, "room.raw.json"), "w"))
open(os.path.join(OUT, "room.raw.bin"), "wb").write(blob)

if "--notex" not in argv:
    from PIL import Image
    def conv(src, dst, size, q):
        im = Image.open(src).convert("RGB")
        if im.size[0] != size: im = im.resize((size, size), Image.LANCZOS)
        im.save(dst, "WEBP", quality=q, method=6)
    flat_n = Image.new("RGB", (8, 8), (128, 128, 255)); flat_a = Image.new("RGB", (8, 8), (255, 235, 0))
    for mat, (tid, _, size) in MATS.items():
        if mat in ALIAS: continue
        Image.open(PAINTED[tid]).save(os.path.join(OUT, "tex", f"room_{mat}_d.webp"), "WEBP", quality=90, method=6)
        flat_n.save(os.path.join(OUT, "tex", f"room_{mat}_n.webp"), "WEBP", lossless=True); flat_a.save(os.path.join(OUT, "tex", f"room_{mat}_a.webp"), "WEBP", lossless=True)
    for cls, (tid, size) in INNER.items():
        for k, f, q in (("d", "diff", 86), ("n", "nor", 88)):
            conv(os.path.join(HERE, "src_tex", tid, f + ".jpg"), os.path.join(OUT, "tex", f"inner_{cls}_{k}.webp"), size, q)
print("room ok", {k: v["nv"] for k, v in man["meshes"].items()}, len(colliders), "colliders")
