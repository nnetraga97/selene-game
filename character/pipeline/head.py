"""Tiger head: skull, jaw, ears, ruff fur, eyes, mouth interior, teeth, tongue, whiskers."""
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from sdf import *
from meshing import *

C = V(0.0, -0.02, 1.76)          # skull centre
JAW_PIVOT0 = C + V(0, 0.005, -0.075)
HEAD_SCALE, HEAD_PIVOT = 1.24, V(0, 0.03, 1.585)


def hs(v):
    """Unscaled head-space point -> final (enlarged) position."""
    return HEAD_PIVOT + (np.asarray(v, dtype=float) - HEAD_PIVOT) * HEAD_SCALE


JAW_PIVOT = hs(JAW_PIVOT0)
ORANGE, ORANGE_D, WHITE, NAVY = srgb("#F0791C"), srgb("#D9560F"), srgb("#F6F1E4"), srgb("#1C1136")
PINK, GUM = srgb("#E9788F"), srgb("#7A1630")


def H(x, y, z):
    return C + V(x, y, z)


def skull_sdf(p):
    q = mirror_x(p)
    d = ellipsoid(q, H(0, 0.0, 0.005), (0.128, 0.150, 0.122))
    d = smin(d, ellipsoid(q, H(0.082, -0.065, -0.045), (0.068, 0.085, 0.07)), 0.05)      # cheeks
    d = smin(d, round_cone(q, H(0, -0.07, 0.035), H(0, -0.235, -0.012), 0.062, 0.036), 0.05)  # bridge
    d = smin(d, ellipsoid(q, H(0, -0.175, -0.038), (0.066, 0.09, 0.044)), 0.035)         # upper muzzle
    d = smin(d, ellipsoid(q, H(0.034, -0.222, -0.05), (0.042, 0.045, 0.036)), 0.02)      # whisker pads
    d = smin(d, ellipsoid(q, H(0.054, -0.112, 0.05), (0.054, 0.042, 0.022), rot_matrix(0, -20, -18)), 0.03)  # brow
    d = smin(d, ellipsoid(q, H(0, -0.262, -0.014), (0.03, 0.02, 0.022)), 0.012)          # nose
    d = smax(d, -sphere(q, H(0.060, -0.146, 0.016), 0.021), 0.014)
    d = smin(d, ellipsoid(q, H(0.058, -0.138, 0.033), (0.027, 0.022, 0.011), rot_matrix(0, -22, -18)), 0.008)  # upper lid                      # eye sockets
    d = smax(d, -ellipsoid(q, H(0.014, -0.283, -0.02), (0.008, 0.012, 0.006)), 0.006)   # nostrils
    # flatten underside of muzzle so the jaw seats into it
    d = smax(d, -box(q, H(0, -0.2, -0.125), (0.2, 0.115, 0.045), 0.02), 0.012)
    # neck stub
    d = smin(d, round_cone(p, H(0, 0.04, -0.06), V(0, 0.03, 1.50), 0.100, 0.086), 0.05)
    return d


def jaw_sdf(p):
    q = mirror_x(p)
    d = ellipsoid(q, H(0, -0.15, -0.098), (0.056, 0.105, 0.026))
    d = smin(d, ellipsoid(q, H(0, -0.225, -0.1), (0.04, 0.036, 0.03)), 0.025)            # chin
    d = smin(d, round_cone(q, H(0.05, -0.1, -0.095), H(0.078, -0.02, -0.07), 0.028, 0.034), 0.03)  # ramus
    d = smax(d, -ellipsoid(q, H(0, -0.16, -0.072), (0.038, 0.09, 0.016)), 0.01)          # tongue bed
    return d


def ear_sdf(p):
    q = mirror_x(p)
    R = rot_matrix(-16, 32, 24)
    c = H(0.1, 0.048, 0.096)
    d = ellipsoid(q, c, (0.034, 0.015, 0.039), R)
    d = smax(d, -ellipsoid(q, c + R @ V(0, -0.019, 0.002), (0.027, 0.016, 0.031), R), 0.012)
    return d


RUFF = []  # (root, tip, r)
_rng = np.random.RandomState(7)
for layer, n in ((0, 11), (1, 8)):
    for i in range(n):
        t = (i + 0.5 * layer) / (n - 1 + 0.5)
        root = H(0.072 + 0.04 * np.sin(3.14 * t) - 0.012 * layer, -0.1 + 0.13 * t + 0.02 * layer, -0.105 + 0.125 * t)
        out = V(0.62 - 0.1 * layer, 0.55 + 0.2 * layer, -0.62 + 0.75 * t)
        out /= np.linalg.norm(out)
        L = 0.07 + 0.035 * _rng.rand() + 0.02 * np.sin(3.14 * t)
        RUFF.append((root, root + out * L, 0.026 + 0.008 * _rng.rand()))


for i in range(7):                                    # lower row: behind the jaw, sweeping down the neck
    t = i / 6
    root = H(0.05 + 0.045 * np.sin(3.14 * t * 0.8 + 0.4), -0.055 + 0.15 * t, -0.125 - 0.01 * t)
    out = V(0.45 + 0.25 * t, 0.15 + 0.5 * t, -0.85)
    out /= np.linalg.norm(out)
    RUFF.append((root, root + out * (0.075 + 0.03 * _rng.rand()), 0.03 + 0.006 * _rng.rand()))
for x0, L in ((0.0, 0.075), (0.03, 0.06), (0.055, 0.045)):   # throat tuft over the shirt neckline
    root = H(x0, -0.035 + x0 * 0.5, -0.175)
    out = V(0.25 * x0 / 0.055, -0.45, -0.9)
    out /= np.linalg.norm(out)
    RUFF.append((root, root + out * L, 0.03))


def ruff_sdf(p):
    q = mirror_x(p)
    d = np.full(len(p), 1e3)
    for a, b, r in RUFF:
        d = smin(d, round_cone(q, a, b, r, 0.003), 0.012)
    return d


def head_color(p, n):
    q = mirror_x(p) - C
    x, y, z = q[:, 0], q[:, 1], q[:, 2]
    fine = noise3(p, 55.0, 3) * 0.012 + noise3(p, 140.0, 5) * 0.006   # furry borders
    col = np.tile(ORANGE, (len(p), 1))
    top = np.clip((z - 0.02) / 0.1, 0, 1)[:, None]
    col = col * (1 - 0.35 * top) + ORANGE_D * 0.35 * top
    # white areas
    w = np.zeros(len(p), bool)
    w |= (y < -0.135 + fine) & (z < -0.022 + 0.25 * (-(y + 0.135)) + fine)                 # muzzle sides/pads
    w |= (z < -0.048 + fine + 0.02 * np.clip(x / 0.1, 0, 1)) & (y < 0.06)                  # cheeks / throat
    w |= ellipsoid(q, V(0.062, -0.13, 0.05), (0.036, 0.05, 0.03)) < fine * 0.6             # eye brow patch
    w |= ellipsoid(q, V(0.07, -0.125, -0.012), (0.03, 0.04, 0.022)) < fine * 0.6           # under-eye
    w |= (z < -0.085) & (y < 0.03 + fine)                                                  # throat / neck front
    w &= ~((y > 0.02) & (z > -0.11 - 0.4 * (y - 0.02)))                                    # keep back of neck orange
    col[w] = WHITE
    neck = z < -0.118                                    # below the jaw: orange with a white bib at the front
    bib = neck & (x < 0.048 + fine * 2) & (y < 0.02)
    col[neck & ~bib] = ORANGE * 0.94
    # stripes: bold, tapered at both ends, broken up by low-frequency noise
    theta = np.arctan2(x, z + 0.03)
    wob = noise3(p, 14.0, 11) * 1.3
    brk = np.clip(noise3(p, 7.0, 31) - 0.25, 0, 1) * 0.9
    s_top = np.sin(y * 168.0 + 2.0 * np.sin(theta * 2.2) + wob)
    taper = np.clip(1 - (theta - 0.12) / 0.4, 0, 1) + np.clip((theta - 1.75) / 0.5, 0, 1)
    stripe_top = (s_top > 0.2 + 0.75 * taper + brk + 0.8 * np.clip((y - 0.085) / 0.05, 0, 1)) & (theta > 0.12) & (y > -0.1) & (z > -0.03 - 0.5 * np.clip(y, 0, 1))
    # cheek stripes sweep down and back from the eye
    cz = z - y * 0.7
    s_ch = np.sin(cz * 235.0 + wob * 0.7 + 1.0)
    tap_c = np.clip((0.085 - x) / 0.02, 0, 1) + np.clip((-0.085 - y) / 0.03, 0, 1)
    stripe_ch = (s_ch > 0.3 + 0.7 * tap_c + brk) & (x > 0.07) & (y > -0.11) & (y < 0.05) & (z <= -0.03 - 0.5 * np.clip(y, 0, 1)) & (z > -0.11)
    # forehead centre marks
    s_fh = np.sin(y * 165.0 - x * 70 + 0.6)
    stripe_fh = (s_fh > 0.05 + 9.0 * np.clip(x - 0.05, 0, 1) + 0.5 * (x < 0.004)) & (y > -0.14) & (y < 0.06) & (z > 0.045) & (x < 0.05)
    # temple flicks from the outer eye corner, and short cheek bars on the white of the face (front-facing)
    fz = z + 0.55 * (x - 0.085)
    stripe_tm = (np.sin(fz * 300.0 + 0.8) > 0.45 + 22.0 * np.clip(0.078 - x, 0, 1) + brk * 0.5) & (y < -0.085) & (y > -0.15) & (z > -0.045) & (z < 0.05) & (x > 0.07)
    stripe_fh |= stripe_tm
    stripe_nk = neck & ~bib & (np.sin(z * 215.0 + wob) > 0.4 + brk)
    wrinkle = (np.abs(np.sin((y - x * 0.9) * 290.0)) < 0.13) & (x > 0.012) & (x < 0.04 - 0.25 * (-(y + 0.15))) & (y < -0.15) & (y > -0.215) & (z > -0.02)
    # back of the skull: short horizontal bars either side of the spine line
    stripe_bk = (np.sin(z * 150.0 + wob + 0.5) > 0.5 + brk + 18.0 * np.clip(0.03 - x, 0, 1) + 9.0 * np.clip(x - 0.085, 0, 1)) & (y > 0.085) & (z > -0.04) & (z < 0.1)
    stripe = stripe_bk | stripe_top | stripe_ch | stripe_fh | stripe_nk | wrinkle
    col[stripe] = NAVY
    # eye liner + tear line
    liner = np.abs(length(q - V(0.060, -0.146, 0.016)) - 0.0235) < 0.0068
    col[liner & (y < -0.12)] = NAVY
    tear = (np.abs(x - 0.052 - 0.35 * (-(y + 0.15))) < 0.0045) & (y < -0.158) & (y > -0.2) & (z > -0.03)
    col[tear] = NAVY
    # whisker dots
    for i in range(3):
        for j in range(4):
            c = V(0.02 + 0.006 * i + 0.004 * j, -0.2 - 0.014 * j, -0.035 - 0.014 * i)
            cc = c.copy()
            dd = length(q[:, 1:] - cc[1:])
            col[(dd < 0.0032) & (x > 0.02) & (y < -0.19)] = NAVY
    # nose leather + lip line
    nose = ellipsoid(q, V(0, -0.27, -0.012), (0.026, 0.018, 0.018)) < 0.0
    col[nose] = srgb("#D9657C")
    col[nose & (z < -0.019)] = NAVY
    philtrum = (x < 0.003) & (y < -0.245) & (z < -0.025) & (z > -0.075)
    col[philtrum] = NAVY
    lip = (np.abs(z + 0.079) < 0.004) & (y < -0.1)
    col[lip] = NAVY
    return col


def jaw_color(p, n):
    q = mirror_x(p) - C
    col = np.tile(WHITE, (len(p), 1))
    inside = (n[:, 2] > 0.3) & (np.abs(q[:, 0]) < 0.05) & (q[:, 1] > -0.245)
    col[inside] = GUM
    lip = (q[:, 2] > -0.082) & ~inside
    col[lip] = NAVY
    return col


def ear_color(p, n):
    q = mirror_x(p) - C
    R = rot_matrix(-16, 32, 24)
    l = (q - V(0.1, 0.048, 0.096)) @ R
    col = np.tile(NAVY, (len(p), 1))
    front = l[:, 1] < -0.004
    col[front] = WHITE
    rim = front & (length(l[:, [0, 2]] / V(0.024, 0.029)) > 1.0)
    col[rim] = ORANGE
    back_spot = (~front) & (length((l[:, [0, 2]] - V(0, 0.012)) / V(0.012, 0.012)) < 1.0)
    col[back_spot] = WHITE
    return col


def ruff_color(p, n):
    q = mirror_x(p) - C
    col = np.tile(WHITE, (len(p), 1))
    s = np.sin((q[:, 2] - q[:, 1] * 0.7) * 235.0 + noise3(p, 14.0, 11) * 0.9 + 1.0)
    col[(s > 0.68) & (q[:, 0] > 0.105)] = NAVY
    upper = (q[:, 2] > 0.0 + noise3(p, 60, 2) * 0.012) | ((q[:, 2] < -0.125) & (q[:, 1] > 0.0) & (q[:, 0] > 0.05))   # back-of-neck tufts are orange
    col[upper & ~((s > 0.68))] = ORANGE
    return col


def eye_frame(sx):
    """Eye centre, forward, up and lid axis (unscaled head space)."""
    c = H(sx * 0.057, -0.13, 0.017)
    f = V(sx * 0.42, -0.9, 0.05)
    f /= np.linalg.norm(f)
    u = V(0, 0, 1) - f * f[2]
    u /= np.linalg.norm(u)
    return c, f, u, np.cross(f, u)


def eye_color(center):
    def fn(p, n):
        l = p - center
        fwd = V(np.sign(center[0]) * 0.42, -0.9, 0.05)
        fwd /= np.linalg.norm(fwd)
        r = length(l - (l @ fwd)[:, None] * fwd)
        front = (l @ fwd) > 0
        col = np.tile(srgb("#E8E2C8"), (len(p), 1))
        col[front & (r < 0.0135)] = srgb("#A6D94A")
        col[front & (r < 0.009)] = srgb("#3FAE5A")
        col[front & (r < 0.005)] = srgb("#0B0612")
        col[front & (np.abs(r - 0.0135) < 0.0012)] = NAVY
        hl = length(l - fwd * 0.018 - V(0.004 * np.sign(center[0]), 0, 0.006))
        col[hl < 0.0028] = 1.0
        return col
    return fn


def prim(name, builder, mat):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    builder(bm)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for poly in me.polygons:
        poly.use_smooth = True
    me.materials.append(mat)
    return ob


def cone(bm, base, tip, r, seg=10, bend=None):
    """Curved fang: stack of rings from base to tip."""
    base, tip = np.asarray(base), np.asarray(tip)
    ax = tip - base
    L = np.linalg.norm(ax)
    ax /= L
    ref = V(1, 0, 0) if abs(ax[0]) < 0.9 else V(0, 1, 0)
    u = np.cross(ax, ref)
    u /= np.linalg.norm(u)
    v = np.cross(ax, u)
    rings = []
    K = 6
    for k in range(K):
        t = k / K
        c = base + ax * L * t + (np.asarray(bend) * np.sin(t * 3.14159) if bend is not None else 0)
        rr = r * (1 - t) ** 0.8
        rings.append([bm.verts.new(c + rr * (np.cos(a) * u + np.sin(a) * v)) for a in np.linspace(0, 2 * np.pi, seg, endpoint=False)])
    top = bm.verts.new(tip)
    for k in range(K - 1):
        for i in range(seg):
            bm.faces.new([rings[k][i], rings[k][(i + 1) % seg], rings[k + 1][(i + 1) % seg], rings[k + 1][i]])
    for i in range(seg):
        bm.faces.new([rings[-1][i], rings[-1][(i + 1) % seg], top])
    bm.faces.new(rings[0][::-1])


def build_head():
    """Returns {object_name: (object, binding)} where binding is a bone name or weight fn."""
    out = {}
    lo, hi = H(-0.2, -0.31, -0.3), H(0.2, 0.2, 0.16)
    skull = sdf_object("Head", skull_sdf, (lo, hi), 0.0035, tris=36000)
    unwrap(skull)
    skull.data.materials.append(image_material("M_Head", bake_position_texture(skull, head_color, 2048)))
    out["Head"] = (skull, "head_neck")

    jaw = sdf_object("Jaw", jaw_sdf, (H(-0.11, -0.28, -0.15), H(0.11, 0.02, -0.03)), 0.0025, tris=8000)
    unwrap(jaw)
    jaw.data.materials.append(image_material("M_Jaw", bake_position_texture(jaw, jaw_color, 512)))
    out["Jaw"] = (jaw, "jaw")

    ears = sdf_object("Ears", ear_sdf, (H(-0.18, -0.04, 0.03), H(0.18, 0.1, 0.2)), 0.0025, tris=8000)
    unwrap(ears)
    ears.data.materials.append(image_material("M_Ears", bake_position_texture(ears, ear_color, 512)))
    out["Ears"] = (ears, "ears")

    ruff = sdf_object("FurRuff", ruff_sdf, (H(-0.26, -0.2, -0.3), H(0.26, 0.16, 0.12)), 0.003, tris=18000)
    unwrap(ruff)
    ruff.data.materials.append(image_material("M_Fur", bake_position_texture(ruff, ruff_color, 1024)))
    out["FurRuff"] = (ruff, "ruff")

    for side, sx in (("L", 1), ("R", -1)):
        c = H(sx * 0.057, -0.13, 0.017)
        eye = prim("Eye." + side, lambda bm: bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=0.0185, calc_uvs=True, matrix=Matrix.Translation(Vector(c))), image_material("M_Eye" + side, rough=0.25))
        eye.data.materials.clear()
        unwrap(eye)
        eye.data.materials.append(image_material("M_Eye" + side, bake_position_texture(eye, eye_color(c), 256), rough=0.25))
        out["Eye." + side] = (eye, "eye." + side)

    m_lid = image_material("M_Lids", color=lin("#B8480C"), rough=0.8, double=True)

    def lids(sx):
        def build(bm):
            c, f, u, a = eye_frame(sx)
            r, nphi, nlat = 0.0198, 10, 10
            grid = []
            for i in range(nphi + 1):
                phi = np.radians(38 + (150 - 38) * i / nphi)       # open: tucked up under the brow
                row = []
                for j in range(nlat + 1):
                    lat = np.radians(-74 + 148 * j / nlat)
                    d = (np.cos(phi) * f + np.sin(phi) * u) * np.cos(lat) + a * np.sin(lat)
                    row.append(bm.verts.new(c + d * r))
                grid.append(row)
            for i in range(nphi):
                for j in range(nlat):
                    bm.faces.new([grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]])
        return build
    for side, sx in (("L", 1), ("R", -1)):
        out["Lid." + side] = (prim("Lid." + side, lids(sx), m_lid), "lid." + side)

    m_tooth = image_material("M_Teeth", color=lin("#FFF6DC"), rough=0.35)
    m_gum = image_material("M_Mouth", color=lin("#7A1630"), rough=0.5)
    m_tongue = image_material("M_Tongue", color=lin("#E0566F"), rough=0.4)

    def upper_teeth(bm):
        for sx in (1, -1):
            cone(bm, H(sx * 0.03, -0.232, -0.066), H(sx * 0.032, -0.238, -0.108), 0.0095, bend=V(0, -0.006, 0))
            for k in range(3):
                cone(bm, H(sx * (0.006 + 0.008 * k), -0.252 + 0.004 * k, -0.07), H(sx * (0.006 + 0.008 * k), -0.253 + 0.004 * k, -0.082), 0.004)
            for k in range(4):
                cone(bm, H(sx * (0.04 + 0.004 * k), -0.2 + 0.024 * k, -0.068), H(sx * (0.04 + 0.004 * k), -0.2 + 0.024 * k, -0.084), 0.007)

    def lower_teeth(bm):
        for sx in (1, -1):
            cone(bm, H(sx * 0.022, -0.238, -0.088), H(sx * 0.024, -0.244, -0.056), 0.0075, bend=V(0, -0.004, 0))
            for k in range(3):
                cone(bm, H(sx * (0.005 + 0.006 * k), -0.252, -0.086), H(sx * (0.005 + 0.006 * k), -0.254, -0.076), 0.0032)
            for k in range(4):
                cone(bm, H(sx * (0.036 + 0.004 * k), -0.195 + 0.024 * k, -0.086), H(sx * (0.036 + 0.004 * k), -0.195 + 0.024 * k, -0.074), 0.006)

    out["TeethUpper"] = (prim("TeethUpper", upper_teeth, m_tooth), "head")
    out["TeethLower"] = (prim("TeethLower", lower_teeth, m_tooth), "jaw")

    cav = sdf_object("MouthInterior", lambda p: ellipsoid(p, H(0, -0.14, -0.07), (0.045, 0.1, 0.022)), (H(-0.07, -0.26, -0.11), H(0.07, -0.02, -0.03)), 0.004, tris=1500)
    cav.data.materials.append(m_gum)
    out["MouthInterior"] = (cav, "head")

    def tongue_sdf(p):
        d = ellipsoid(p, H(0, -0.15, -0.084), (0.027, 0.075, 0.009))
        return smax(d, -capsule(p, H(0, -0.23, -0.073), H(0, -0.1, -0.073), 0.004), 0.006)
    tongue = sdf_object("Tongue", tongue_sdf, (H(-0.05, -0.25, -0.11), H(0.05, -0.05, -0.06)), 0.002, tris=2500)
    tongue.data.materials.append(m_tongue)
    out["Tongue"] = (tongue, "jaw")

    m_whisk = image_material("M_Whiskers", color=lin("#FFFFFF"), rough=0.6)

    def whiskers(bm):
        rng = np.random.RandomState(4)
        for sx in (1, -1):
            for i in range(3):
                for j in range(3):
                    a = H(sx * (0.058 + 0.004 * j), -0.21 - 0.012 * j, -0.04 - 0.012 * i)
                    d = V(sx * 1.0, -0.15 + 0.25 * j + 0.1 * rng.rand(), 0.12 - 0.2 * i + 0.08 * rng.rand())
                    d /= np.linalg.norm(d)
                    cone(bm, a, a + d * (0.1 + 0.04 * rng.rand()), 0.0016, seg=5, bend=V(0, 0, -0.012))
    out["Whiskers"] = (prim("Whiskers", whiskers, m_whisk), "head")
    for ob, _ in out.values():                      # enlarge the finished head about the neck
        for v in ob.data.vertices:
            v.co = hs(v.co)
    return out
