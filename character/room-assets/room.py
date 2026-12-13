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
SAMPLES = opt("--samples", 160); LM = opt("--size", 3072); NOBAKE = "--nobake" in argv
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
    "woodfloor": ("wood_floor_worn", 2.2, 2048),
    "plaster":  ("plastered_wall_04", 2.4, 1024),
    "planks":   ("wood_planks", 1.6, 1024),
}
# extra texture sets used by the game for things it builds itself
EXTRA = {"snow": ("snow_02", 1024), "carpet": ("dirty_carpet", 1024), "velvet": ("velour_velvet", 512)}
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
# Four spaces: the storage bay (origin), a range hall to the east through the loading door, a lounge to the
# west through a doorway, and a small room behind the range's east wall that is only reached from the catwalk.
T = 0.3
RX0, RX1, RZ1 = X1 + T, X1 + T + 9.0, 3.0                  # range hall
LX0, LX1, LZ1, LH = X0 - T - 8.0, X0 - T, 2.5, 4.6         # lounge
SX0, SX1, SZ1, SY = RX1 + T, RX1 + T + 3.0, -2.9, 2.7      # hidden room (floor at catwalk height)
DZ, DW, DH = -1.75, 2.9, 3.5                               # loading door, bay <-> range
LD = (-2.9, -0.9, 2.6)                                     # lounge doorway: z0, z1, height
SD = (-4.9, -3.9, 4.8)                                     # hidden room doorway: z0, z1, top
HOLE = (9.5, 11.5, -1.5, 0.5)                              # open roof hatch over the range: x0, x1, z0, z1
CAT = (RX1 - 1.4, SY)                                      # catwalk: west edge x, deck height
STAIR = (9.8, CAT[0], 1.9, RZ1)                            # stair flight: x0 (foot), x1 (top), z0, z1

def slab(mat, x0, x1, y0, y1, z0, z1, **kw):
    box(mat, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), **kw)

def wall(axis, at, a, b, y0, y1, lo, hi, holes=(), t=T):
    """Wall with mid-plane `at` on `axis`, spanning a..b on the other horizontal axis. `lo` / `hi` are the
    materials of the faces looking down / up the axis (None: never seen). holes: (u0, u1, v0, v1)."""
    spans = []; u = a
    for (u0, u1, v0, v1) in sorted(holes):
        if u0 > u: spans.append((u, u0, y0, y1))
        if v0 > y0: spans.append((u0, u1, y0, v0))
        if v1 < y1: spans.append((u0, u1, v1, y1))
        u = u1
    if u < b: spans.append((u, b, y0, y1))
    for (u0, u1, v0, v1) in spans:
        both = lo and hi
        for side, mat in ((-1, lo), (1, hi)):
            if not mat: continue
            th = t / 2 if both else t; c = at + side * t / 4 if both else at
            if axis == "z": box(mat, ((u0 + u1) / 2, (v0 + v1) / 2, c), (u1 - u0, v1 - v0, th), collide=False, faces=("z" if side < 0 else "Z") + "xXyY")
            else:           box(mat, (c, (v0 + v1) / 2, (u0 + u1) / 2), (th, v1 - v0, u1 - u0), collide=False, faces=("x" if side < 0 else "X") + "zZyY")
        if axis == "z": colliders.append([(u0 + u1) / 2, (v0 + v1) / 2, at, (u1 - u0) / 2, (v1 - v0) / 2, t / 2, "brick"])
        else:           colliders.append([at, (v0 + v1) / 2, (u0 + u1) / 2, t / 2, (v1 - v0) / 2, (u1 - u0) / 2, "brick"])

# floors
slab("floor", X0 - T, X1 + T, -0.3, 0, Z0 - T, Z1 + T, faces="Y")
slab("floor", RX0, RX1 + T, -0.3, 0, Z0 - T, RZ1 + T, faces="Y")
slab("woodfloor", LX0 - T, LX1, -0.3, 0, Z0 - T, LZ1 + T, faces="Y", uvrot=True)
slab("planks", RX1, SX1 + T, SY - 0.25, SY, Z0 - T, SZ1 + T, faces="Y")
# roofs
slab("roof", X0 - T, X1 + T, H, H + 0.2, Z0 - T, Z1 + T, faces="y")
hx0, hx1, hz0, hz1 = HOLE
for (a, b, c, d) in ((RX0, RX1 + T, Z0 - T, hz0), (RX0, RX1 + T, hz1, RZ1 + T), (RX0, hx0, hz0, hz1), (hx1, RX1 + T, hz0, hz1)):
    slab("roof", a, b, H, H + 0.2, c, d, faces="y")
for (c, s, f) in ((((hx0 + hx1) / 2, H + 0.4, hz0 - 0.04), (hx1 - hx0, 0.8, 0.08), "Z"), (((hx0 + hx1) / 2, H + 0.4, hz1 + 0.04), (hx1 - hx0, 0.8, 0.08), "z"),
                  ((hx0 - 0.04, H + 0.4, (hz0 + hz1) / 2), (0.08, 0.8, hz1 - hz0), "X"), ((hx1 + 0.04, H + 0.4, (hz0 + hz1) / 2), (0.08, 0.8, hz1 - hz0), "x")):
    box("oxide", c, s, collide=False, faces=f)                                                     # hatch curb
slab("planks", LX0 - T, LX1, LH, LH + 0.2, Z0 - T, LZ1 + T, faces="y")
slab("roof", SX0, SX1 + T, H, H + 0.2, Z0 - T, SZ1 + T, faces="y")

# windows: x, width, sill, head, room
WINS = [(-4.4, 2.9, 2.05, 4.35), (0.0, 2.9, 2.05, 4.35), (4.4, 2.9, 2.05, 4.35), (13.0, 2.9, 2.05, 4.35), (-10.6, 2.4, 1.05, 3.25)]
def holes_in(a, b): return [(x - w / 2, x + w / 2, y0, y1) for (x, w, y0, y1) in WINS if a < x < b]
ZN = Z0 - T / 2
wall("z", ZN, X0 - T, X1 + T, 0, H, None, "brick", holes_in(X0, X1))
wall("z", ZN, RX0, RX1 + T, 0, H, None, "brick", holes_in(RX0, RX1))
wall("z", ZN, LX0 - T, LX1, 0, LH, None, "plaster", holes_in(LX0, LX1))
wall("z", ZN, SX0, SX1 + T, SY, H, None, "plaster")
for (x, w, y0, y1) in WINS:
    lounge = x < X0
    box("planks" if lounge else "concrete", (x, y0 - 0.04, Z0 + 0.03), (w + 0.3, 0.1, 0.36), collide=False)      # sill
    if not lounge: box("concrete", (x, y1 + 0.09, Z0 - 0.05), (w + 0.3, 0.18, 0.24), collide=False)             # lintel
    zf = Z0 - 0.13; nx, ny = (4, 3) if not lounge else (3, 3)
    for i in range(nx + 1):
        box("steel", (x - w / 2 + w * i / nx, (y0 + y1) / 2, zf), (0.06 if i in (0, nx) else 0.04, y1 - y0, 0.06), collide=False)
    for j in range(ny + 1):
        box("steel", (x, y0 + (y1 - y0) * j / ny, zf), (w, 0.06 if j in (0, ny) else 0.04, 0.06), collide=False)

wall("z", Z1 + T / 2, X0 - T, X1 + T, 0, H, "brick", None)
# bay | lounge
XW = X0 - T / 2
wall("x", XW, Z0, LZ1 + T, 0, LH, "plaster", "brick", [(LD[0], LD[1], 0, LD[2])])
wall("x", XW, Z0, LZ1 + T, LH, H, None, "brick")
wall("x", XW, LZ1 + T, Z1, 0, H, None, "brick")
# bay | range
XE = X1 + T / 2
wall("x", XE, Z0, RZ1, 0, H, "brick", "brick", [(DZ - DW / 2, DZ + DW / 2, 0, DH)])
wall("x", XE, RZ1, Z1, 0, H, "brick", None)
wall("z", RZ1 + T / 2, RX0, RX1 + T, 0, H, "brick", None)
# range | hidden room
XS = RX1 + T / 2
wall("x", XS, Z0, SZ1, SY, H, "brick", "plaster", [(SD[0], SD[1], SY, SD[2])])
wall("x", XS, Z0, SZ1, 0, SY, "brick", None)
wall("x", XS, SZ1, RZ1, 0, H, "brick", None)
wall("z", SZ1 + T / 2, SX0, SX1 + T, SY, H, "plaster", None)
wall("x", SX1 + T / 2, Z0, SZ1, SY, H, "plaster", None)
# lounge outer walls
wall("x", LX0 - T / 2, Z0, LZ1, 0, LH, None, "plaster")
wall("z", LZ1 + T / 2, LX0 - T, LX1, 0, LH, "plaster", None)

# painted dado with a cap rail (bay), cut at the two doorways
DADO = 1.05
def dado(c, s):
    box("paint", c, s, collide=False)
    box("concrete", (c[0], DADO + 0.03, c[2]), (s[0] + (0.04 if s[0] < 1 else 0), 0.06, s[2] + (0.04 if s[2] < 1 else 0)), collide=False)
dado((0, DADO / 2, Z0 + 0.03), (W, DADO, 0.06)); dado((0, DADO / 2, Z1 - 0.03), (W, DADO, 0.06))
for (x, cuts) in ((X0 + 0.03, (LD[0], LD[1])), (X1 - 0.03, (DZ - DW / 2 - 0.2, DZ + DW / 2 + 0.2))):
    for (a, b) in ((Z0, cuts[0]), (cuts[1], Z1)): dado((x, DADO / 2, (a + b) / 2), (0.06, DADO, b - a))
# lounge: plank wainscot, door casing, ceiling beams
WAIN = 1.0
def wains(x0, x1, z0, z1):
    slab("planks", x0, x1, 0, WAIN, z0, z1, collide=False, uvrot=abs(x1 - x0) > abs(z1 - z0))
    slab("planks", x0 - 0.015, x1 + 0.015, WAIN, WAIN + 0.05, z0 - 0.015, z1 + 0.015, collide=False)
wains(LX0, LX1, Z0, Z0 + 0.04); wains(LX0, LX0 + 0.04, Z0, LZ1)
wains(LX1 - 0.04, LX1, Z0, LD[0] - 0.12); wains(LX1 - 0.04, LX1, LD[1] + 0.12, LZ1)
wains(LX0, -12.6, LZ1 - 0.04, LZ1); wains(-10.0, LX1, LZ1 - 0.04, LZ1)
for z in (LD[0] - 0.06, LD[1] + 0.06): slab("planks", LX1 - 0.07, X0 + 0.05, 0, LD[2] + 0.12, z - 0.06, z + 0.06, collide=False)
slab("planks", LX1 - 0.07, X0 + 0.05, LD[2], LD[2] + 0.12, LD[0], LD[1], collide=False)
for z in (-3.6, -1.5, 0.6):
    slab("planks", LX0, LX1, LH - 0.26, LH, z - 0.11, z + 0.11, collide=False, faces="yzZ")
for x in (LX0 + 2.0, LX0 + 6.0):
    slab("planks", x - 0.09, x + 0.09, LH - 0.2, LH, Z0, LZ1, collide=False, faces="yxX", uvrot=True)

# fireplace on the lounge's south wall: brick chimney breast, firebox, hearth, mantel
FX, FW, FD = -11.3, 2.4, 0.6
fz = LZ1 - FD
slab("brick", FX - FW / 2, FX - 0.6, 0, 1.0, fz, LZ1, faces="xXz"); slab("brick", FX + 0.6, FX + FW / 2, 0, 1.0, fz, LZ1, faces="xXz")
slab("brick", FX - FW / 2, FX + FW / 2, 1.0, LH, fz, LZ1, faces="xXzy")
slab("brick", FX - 0.6, FX + 0.6, 0, 1.0, LZ1 - 0.12, LZ1, faces="z", collide=False)
slab("concrete", FX - 0.6, FX + 0.6, 0, 0.03, fz, LZ1 - 0.12, faces="Y", collide=False)
slab("concrete", FX - FW / 2 - 0.2, FX + FW / 2 + 0.2, 0, 0.07, fz - 0.75, fz, faces="YxXz")
slab("planks", FX - FW / 2 - 0.14, FX + FW / 2 + 0.14, 1.3, 1.4, fz - 0.24, fz + 0.02, uvrot=True)
for x in (FX - 0.95, FX + 0.95): slab("planks", x - 0.07, x + 0.07, 1.1, 1.3, fz - 0.16, fz, collide=False)
slab("steel", FX - 0.6, FX + 0.6, 0.98, 1.04, fz - 0.02, fz + 0.03, collide=False)

# concrete piers carrying the trusses; steel roof trusses (Pratt), purlins
TRUSS_Z = (-3.6, 0.0, 3.6)
YB, YT = 4.34, 5.02
def pier(x, z, inward):
    box("concrete", (x, 2.2, z), (0.4, 4.4, 0.5))
    box("concrete", (x + 0.08 * inward, 4.47, z), (0.56, 0.14, 0.66), collide=False)
def truss(xa, xb, z, n):
    w = xb - xa; cx = (xa + xb) / 2
    box("steel", (cx, YB, z), (w, 0.14, 0.16), collide=False)
    box("steel", (cx, YT, z), (w, 0.12, 0.16), collide=False)
    step = w / n
    for i in range(1, n): box("steel", (xa + i * step, (YB + YT) / 2, z), (0.07, YT - YB - 0.12, 0.1), collide=False)
    for i in range(n):
        up = i < n // 2; ang = math.atan2((YT - YB) * (1 if up else -1), step)
        box("steel", (xa + (i + 0.5) * step, (YB + YT) / 2, z), (math.hypot(step, YT - YB) - 0.12, 0.06, 0.08), collide=False, rot=ang)
    colliders.append([cx, (YB + YT) / 2, z, w / 2, (YT - YB) / 2 + 0.07, 0.08, "steel"])
for z in TRUSS_Z:
    pier(X0 + 0.2, z, 1); pier(X1 - 0.2, z, -1); truss(X0, X1, z, 8)
for z in TRUSS_Z[:2]:
    pier(RX0 + 0.2, z, 1); pier(RX1 - 0.2, z, -1); truss(RX0, RX1, z, 6)
for x in (-2.2, 2.2): box("concrete", (x, H / 2, Z0 + 0.14), (0.5, H, 0.28))
for x in (-4.6, 0.0, 4.6): box("concrete", (x, H / 2, Z1 - 0.14), (0.5, H, 0.28))
for x in np.linspace(X0 + 0.9, X1 - 0.9, 7): box("oxide", (float(x), 5.13, 0), (0.1, 0.12, D), collide=False)
for x in (RX0 + 0.9, RX0 + 3.6, RX0 + 5.4, RX1 - 0.9):
    box("oxide", (x, 5.13, (Z0 + RZ1) / 2), (0.1, 0.12, RZ1 - Z0), collide=False)

# loading dock: raised slab with steps, steel nosing
PX0, PX1, PZ0, PH = X0, X0 + 3.6, Z1 - 2.7, 0.62
box("concrete", ((PX0 + PX1) / 2, PH / 2, (PZ0 + Z1) / 2), (PX1 - PX0, PH, Z1 - PZ0), faces="XYz")
box("plate", ((PX0 + PX1) / 2, PH + 0.006, PZ0 + 0.2), (PX1 - PX0, 0.012, 0.4), collide=False, faces="YzX")
box("plate", (PX1 - 0.2, PH + 0.006, (PZ0 + 0.4 + Z1) / 2), (0.4, 0.012, Z1 - PZ0 - 0.4), collide=False, faces="YX")
for i, h in enumerate((0.21, 0.42)):
    box("concrete", (PX1 + 0.3 * (2 - i) - 0.15, h / 2, Z1 - 0.8), (0.3, h, 1.6), faces="XYz")

# loading door: steel frame, the shutter rolled up into its housing
for z in (DZ - DW / 2 - 0.08, DZ + DW / 2 + 0.08):
    box("steel", (X1 - 0.08, DH / 2 + 0.05, z), (0.16, DH + 0.1, 0.16), collide=False)
box("steel", (X1 - 0.08, DH + 0.13, DZ), (0.16, 0.2, DW + 0.5), collide=False)
box("shutter", (X1 - 0.24, DH + 0.5, DZ), (0.44, 0.5, DW + 0.4), faces="xyYzZ")
box("shutter", (X1 - 0.05, DH - 0.13, DZ), (0.05, 0.3, DW), collide=False, faces="xXy")
box("plate", (XE, 0.004, DZ), (T, 0.008, DW), collide=False, faces="Y")                       # threshold
box("planks", (XW, 0.004, (LD[0] + LD[1]) / 2), (T, 0.008, LD[1] - LD[0]), collide=False, faces="Y")

# pipe run along the bay's south wall + riser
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
for y in (2.9, 3.0):                                                                           # conduit, west wall
    cyl("steel", (X0 + 0.05, y, Z0 + 0.5), (X0 + 0.05, y, PZ0 - 0.3), 0.022, seg=8)
for y, r in ((3.7, 0.06), (3.95, 0.04)):                                                       # range: pipes on the south wall
    cyl("oxide", (RX0, y, RZ1 - 0.15 - r), (RX1, y, RZ1 - 0.15 - r), r)

# range: catwalk along the east wall, reached by a stair flight on the south wall
CX, CY = CAT
slab("plate", CX, RX1, CY - 0.05, CY, Z0, RZ1, faces="Yyx")
slab("steel", CX, CX + 0.1, CY - 0.26, CY - 0.05, Z0, RZ1, collide=False, faces="xXy")
for z in np.arange(Z0 + 0.7, RZ1, 1.4): slab("steel", CX + 0.1, RX1, CY - 0.19, CY - 0.05, float(z) - 0.04, float(z) + 0.04, collide=False, faces="zZy")
for z in (-5.3, -1.75, 1.7): slab("steel", CX, CX + 0.14, 0, CY - 0.26, z - 0.07, z + 0.07)
RAILS = [(Z0, -3.3), (-2.1, -0.7), (0.7, STAIR[2])]            # guard rail, open at the rope and above the jump pad
for (a, b) in RAILS:
    n = max(1, round((b - a) / 0.95))
    for i in range(n + 1): slab("steel", CX + 0.02, CX + 0.07, CY, CY + 1.05, a + (b - a) * i / n - 0.025, a + (b - a) * i / n + 0.025, collide=False)
    for y in (0.55, 1.05): slab("oxide", CX + 0.02, CX + 0.07, CY + y - 0.025, CY + y + 0.025, a, b, collide=False)
    colliders.append([CX + 0.045, CY + 0.53, (a + b) / 2, 0.035, 0.53, (b - a) / 2, "steel"])
sx0, sx1, sz0, sz1 = STAIR
NSTEP = 15; RISE = CY / NSTEP; RUN = (sx1 - sx0) / NSTEP
for i in range(NSTEP):
    slab("plate", sx0 + i * RUN - 0.02, sx0 + (i + 1) * RUN, (i + 1) * RISE - 0.04, (i + 1) * RISE, sz0, sz1, collide=False, faces="YyxX")
ang = math.atan2(CY, sx1 - sx0); L = math.hypot(CY, sx1 - sx0)
for z in (sz0 + 0.03, sz1 - 0.03):
    box("steel", ((sx0 + sx1) / 2 + 0.06, CY / 2 - 0.1, z), (L, 0.22, 0.05), collide=False, rot=ang)
for y in (0.55, 1.05):
    box("oxide", ((sx0 + sx1) / 2, CY / 2 + y + 0.06, sz0 + 0.03), (L, 0.05, 0.05), collide=False, rot=ang)
for i in range(0, NSTEP + 1, 3):
    x = sx0 + i * RUN; slab("steel", x - 0.025, x + 0.025, i * RISE, i * RISE + 1.12, sz0 + 0.005, sz0 + 0.055, collide=False)
nrm = (-math.sin(ang), math.cos(ang))
colliders.append([(sx0 + sx1) / 2 - nrm[0] * 0.1, CY / 2 - nrm[1] * 0.1, (sz0 + sz1) / 2, L / 2, 0.1, (sz1 - sz0) / 2, "plate", ang])
colliders.append([(sx0 + sx1) / 2 + nrm[0] * 0.55, CY / 2 + nrm[1] * 0.55, sz0 + 0.03, L / 2, 0.55, 0.035, "steel", ang])
# hidden room doorway: timber frame
for z in (SD[0] - 0.05, SD[1] + 0.05): slab("planks", RX1 - 0.04, SX0 + 0.04, SY, SD[2] + 0.1, z - 0.05, z + 0.05, collide=False)
slab("planks", RX1 - 0.04, SX0 + 0.04, SD[2], SD[2] + 0.1, SD[0], SD[1], collide=False)

LIGHTS = {
    "sun": {"dir": [0.36, 0.60, -0.72], "color": [1.0, 0.84, 0.66], "strength": 4.0},
    "sky": {"color": [0.56, 0.72, 1.0], "strength": 1.15},
    "skylights": [[-3.3, H - 0.02, 0.2, 1.3, 3.0], [3.3, H - 0.02, 0.2, 1.3, 3.0]],
    "pendants": [[-2.8, 3.0, -0.9], [2.6, 3.0, 1.3]],
    "tubes": [[-5.2, 4.2, 3.6], [0.6, 4.2, 3.6], [5.0, 4.2, -3.6], [9.2, 4.2, -3.6], [13.2, 4.2, 0.0]],
    # wall lamps: x, y, z, facing (+1: the lamp looks down +x)
    "wall": [[X1, 2.9, 2.6, -1], [X0, 2.9, -1.9, 1], [RX1, 1.95, -0.4, -1], [LX0, 2.5, -0.9, 1], [LX1, 2.5, 1.3, -1], [SX1, 4.3, -4.2, -1]],
    "fire": [FX, 0.45, fz + 0.2], "tree": [-13.2, 1.9, -3.3],
    "pendant_power": 330.0, "tube_power": 90.0, "wall_power": 45.0, "fire_power": 240.0, "tree_power": 70.0,
    "pendant_color": [1.0, 0.72, 0.42], "tube_color": [0.8, 0.92, 1.0], "wall_color": [1.0, 0.62, 0.32], "fire_color": [1.0, 0.46, 0.16], "tree_color": [1.0, 0.7, 0.4],
}
PLAN = {
    "bay": [X0, X1, Z0, Z1, H], "range": [RX0, RX1, Z0, RZ1, H], "lounge": [LX0, LX1, Z0, LZ1, LH], "secret": [SX0, SX1, Z0, SZ1, H, SY],
    "door": [DZ, DW, DH], "loungeDoor": list(LD), "secretDoor": list(SD), "hole": list(HOLE), "catwalk": [CX, CY], "stair": list(STAIR), "rails": RAILS,
    "fireplace": [FX, FW, fz, 1.2, 1.0], "mantel": 1.4, "trussZ": list(TRUSS_Z), "trussY": YB,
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
        dyn.append(lamp("wall", (p[0] + 0.2 * p[3], p[1], p[2]), LIGHTS["wall_power"], LIGHTS["wall_color"], shadow_soft_size=0.08))
    dyn.append(lamp("fire", LIGHTS["fire"], LIGHTS["fire_power"], LIGHTS["fire_color"], shadow_soft_size=0.25))
    dyn.append(lamp("tree", LIGHTS["tree"], LIGHTS["tree_power"], LIGHTS["tree_color"], shadow_soft_size=0.9))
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
                           "size": [W, H, D], "windows": WINS, "dock": [PX0, PX1, PZ0, PH], "door": [DZ, DW, DH], "plan": PLAN, "inner": {}}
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
    for name, (tid, size) in EXTRA.items():
        for k, f, q in (("d", "diff", 86), ("n", "nor", 88), ("a", "arm", 84)):
            conv(os.path.join(HERE, "src_tex", tid, f + ".jpg"), os.path.join(OUT, "tex", f"x_{name}_{k}.webp"), size, q)
    for cls, (tid, size) in INNER.items():
        for k, f, q in (("d", "diff", 86), ("n", "nor", 88)):
            conv(os.path.join(HERE, "src_tex", tid, f + ".jpg"), os.path.join(OUT, "tex", f"inner_{cls}_{k}.webp"), size, q)
print("room ok", {k: v["nv"] for k, v in man["meshes"].items()}, len(colliders), "colliders")
