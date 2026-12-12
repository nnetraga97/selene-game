"""Body parts, clothing and props. Every piece is its own mesh object."""
import bpy
import bmesh
import numpy as np
from sdf import *
from meshing import *
from skeleton import *
import decals

SH, EL, WR = J["shoulder"], J["elbow"], J["wrist"]
ARM_DIR = (EL - SH) / np.linalg.norm(EL - SH)
FORE_DIR = (WR - EL) / np.linalg.norm(WR - EL)
ARM_OUT = V(0.7071, 0, 0.7071)

C_JACKET, C_JACKET_D = srgb("#3A2C1E"), srgb("#231A14")
C_PANTS, C_PANTS_D = srgb("#6E8F66"), srgb("#4C6B4E")
C_SHIRT = srgb("#F1EDE2")
C_FUR, C_FUR_Y = srgb("#F0791C"), srgb("#F6B21E")
NAVY = srgb("#1C1136")


def torso_sdf(p):
    q = mirror_x(p)
    d = ellipsoid(q, V(0, 0.02, 1.34), (0.178, 0.118, 0.17))
    d = smin(d, capsule(q, V(0, 0.02, 1.452), V(0.165, 0.02, 1.452), 0.072), 0.05)
    d = smin(d, ellipsoid(q, V(0, 0.015, 1.13), (0.142, 0.102, 0.13)), 0.06)
    d = smin(d, ellipsoid(q, V(0, 0.02, 0.99), (0.165, 0.115, 0.11)), 0.06)
    d = smin(d, round_cone(q, V(0, 0.03, 1.44), V(0, 0.025, 1.56), 0.115, 0.085), 0.05)
    return d


def upperarm_sdf(q):
    d = round_cone(q, SH, EL, 0.068, 0.052)
    return smin(d, sphere(q, SH + V(0.01, 0, 0.005), 0.078), 0.03)


def forearm_sdf(q, r1=0.052, r2=0.036):
    d = round_cone(q, EL, WR, r1, r2)
    mid = EL + (WR - EL) * 0.3
    return smin(d, ellipsoid(q, mid, (0.058, 0.05, 0.058)) + (0.052 - r1) * 0.5, 0.03)


def hand_sdf(q, fat=0.0, k=1.0):
    """q is mirrored to the left side. k scales the whole hand."""
    W, f, n = WR, ARM_F, PALM_N
    R = np.stack([np.cross(f, n) * -1, f, n], 1)  # columns: side, fwd, normal
    palm_c = W + f * 0.05 * k
    d = box(q, palm_c, V(0.042 * k + fat, 0.048 * k + fat, 0.017 * k + fat * 0.8), 0.014 * k + fat * 0.5, R)
    d = smin(d, capsule(q, W - f * 0.02, W + f * 0.01, 0.034 * k + fat), 0.02)
    for nm, (a, b, c) in hand_pts(1, k).items():
        r = (0.0125 if nm != "thumb" else 0.014) * k + fat
        d = smin(d, round_cone(q, (a - f * 0.01 * k) if nm != "thumb" else a, b, r, r * 0.95), 0.012)
        d = smin(d, round_cone(q, b, c, r * 0.95, r * 0.82), 0.006)
    return d


# ---------------- right arm (bare fur + glove) ----------------
def arm_r_sdf(p):
    q = mirror_x(p)
    d = smin(forearm_sdf(q), hand_sdf(q), 0.02)
    t = (q - EL) @ FORE_DIR
    return smax(d, -(t + 0.045), 0.01)


def arm_r_color(p, n):
    q = mirror_x(p)
    t = (q - EL) @ FORE_DIR
    L = np.linalg.norm(WR - EL)
    col = np.tile(C_FUR, (len(p), 1))
    k = np.clip(t / L, 0, 1)[:, None]
    col = col * (1 - k) + C_FUR_Y * k
    s = np.sin(t * 150 + noise3(p, 16, 3) * 1.4)
    outer = (q - EL - np.outer(t, FORE_DIR)) @ ARM_OUT
    col[(s > 0.6 + 0.5 * np.clip((0.012 - outer) / 0.03, 0, 1)) & (t < L - 0.02)] = NAVY
    h = (q - WR) @ ARM_F
    glove = (h > -0.035) & (h < 0.098 + 0.004 * np.sin(q[:, 1] * 300))
    col[glove] = srgb("#5B4A4A")
    col[glove & (np.abs(h + 0.02) < 0.012)] = srgb("#2B2228")
    col[glove & ((q - WR) @ PALM_N < -0.012) & (np.abs(h - 0.05) < 0.028) & (np.abs(q[:, 1]) < 0.03)] = srgb("#8A6F5E")
    col[h >= 0.1] = C_FUR_Y
    col[(h >= 0.165) & (((q - WR) @ PALM_N) < 0.0)] = srgb("#2B2228")  # claws hint
    return col


def upper_arms_sdf(p):
    """Fur upper arms inside the sleeves, running past the elbow so no forearm ever shows an open end."""
    q = mirror_x(p)
    d = round_cone(q, SH + ARM_DIR * 0.03, EL, 0.060, 0.0545)
    return smin(d, round_cone(q, EL, EL + FORE_DIR * 0.07, 0.0545, 0.05), 0.02)


def upper_arms_color(p, n):
    q = mirror_x(p)
    t = (q - SH) @ ARM_DIR
    col = np.tile(C_FUR, (len(p), 1))
    s = np.sin(t * 135 + noise3(p, 16, 5) * 1.4)
    outer = (q - SH - np.outer(t, ARM_DIR)) @ ARM_OUT
    col[s > 0.62 + 0.5 * np.clip((0.012 - outer) / 0.03, 0, 1)] = NAVY
    return col


def wraps_sdf(p):
    q = mirror_x(p)
    t = (q - EL) @ FORE_DIR
    d = forearm_sdf(q) - 0.007 - 0.002 * np.sin(t * 260 + 6 * np.arctan2(q[:, 1] - EL[1], (q - EL) @ ARM_OUT))
    d = smax(d, -(t - 0.015), 0.004)
    d = smax(d, t - 0.135, 0.004)
    band = smax(smax(forearm_sdf(q) - 0.008, -(t - 0.15), 0.003), t - 0.178, 0.003)
    return np.minimum(d, band)


def wraps_color(p, n):
    q = mirror_x(p)
    t = (q - EL) @ FORE_DIR
    col = np.tile(srgb("#C8BE9A"), (len(p), 1))
    ang = np.arctan2(q[:, 1] - EL[1], (q - EL) @ ARM_OUT)
    col[np.sin(t * 260 + 6 * ang) < -0.8] = srgb("#8F8468")
    col[t > 0.143] = srgb("#D4F03A")
    return col


# ---------------- gauntlet (left) ----------------
GAUNT_PLATES = []


def gauntlet_sdf(p):
    q, G = p, GAUNT
    t = (q - EL) @ FORE_DIR
    d = smin(forearm_sdf(q, 0.066, 0.054), hand_sdf(q, 0.006, G), 0.02)
    d = smax(d, -(t - 0.01), 0.008)
    # flared cuff near elbow
    cuff = smax(smax(round_cone(q, EL, WR, 0.08, 0.064), -(t - 0.0), 0.006), t - 0.09, 0.006)
    d = smin(d, cuff, 0.008)
    # wrist ring
    ring = smax(round_cone(q, EL, WR, 0.064, 0.062), np.abs(t - 0.235) - 0.018, 0.005)
    d = smin(d, ring, 0.006)
    # knuckle guard + back-of-hand plate
    f, n = ARM_F, PALM_N
    R = np.stack([-np.cross(f, n), f, n], 1)
    d = smin(d, box(q, WR + (f * 0.05 - n * 0.026) * G, V(0.044, 0.04, 0.008) * G, 0.006, R), 0.006)
    d = smin(d, box(q, WR + (f * 0.098 - n * 0.022) * G, V(0.05, 0.014, 0.012) * G, 0.008, R), 0.006)
    for nm, (a, b, c) in hand_pts(1).items():
        if nm == "thumb":
            continue
        d = smin(d, box(q, (a + b) / 2 - n * 0.017 * G + f * 0.006, V(0.012, 0.017, 0.006) * G, 0.004, R), 0.004)
        d = smin(d, box(q, (b + c) / 2 - n * 0.015 * G, V(0.011, 0.012, 0.005) * G, 0.004, R), 0.004)
    return d


def gauntlet_color(p, n):
    q, G = p, GAUNT
    t = (q - EL) @ FORE_DIR
    red, org, yel, grey, dark = srgb("#E2472A"), srgb("#F07A1C"), srgb("#F6BE2A"), srgb("#B9AFA6"), srgb("#2A1B2A")
    col = np.tile(red, (len(p), 1))
    k = np.clip((0.2 - t) / 0.2, 0, 1)[:, None]
    col = col * (1 - k) + (org * (1 - k) + yel * k) * k
    col[(t < 0.095)] = yel * 0.5 + org * 0.5
    col[(t < 0.095) & (np.abs(t - 0.047) < 0.006)] = dark
    col[np.abs(t - 0.235) < 0.02] = dark
    back = (q - WR) @ PALM_N / G
    h = (q - WR) @ ARM_F / G
    plate = (back < -0.027) & (h > 0.008) & (h < 0.092)
    col[plate] = grey
    col[plate & (np.abs(np.sin((h * G + q[:, 1]) * 110)) < 0.22)] = dark
    col[(back < -0.024) & (h > 0.088) & (h < 0.114)] = org
    fing = h > 0.118
    col[fing & (back < -0.0165)] = org
    for nm, (a, b, c) in hand_pts(1).items():
        col[length(q - b) < 0.0125 * G] = dark
        col[length(q - a) < 0.012 * G] = dark
    col[(back > 0.012) & (h > 0.0) & (h < 0.1)] = dark
    return col


def gem_objects():
    """Emissive knuckle gems + wrist dial lens. Returns [(object, bone)]"""
    out = []
    glow = image_material("M_Gem", color=lin("#B4F03C"), rough=0.2, emission=lin("#9CEB3C"))
    lens = image_material("M_Lens", color=lin("#7A3CC8"), rough=0.2, emission=lin("#8A3CE0"))
    dark = image_material("M_Dial", color=lin("#1E1422"), rough=0.4)
    n, f = PALM_N, ARM_F
    R = np.stack([-np.cross(f, n), f, n], 1)
    for i, nm in enumerate(FINGERS):
        a, b, c = hand_pts(1)[nm]
        ctr = (a + b) / 2 - n * 0.0235 * GAUNT + f * 0.006
        ob = sdf_object("Gem_" + nm, lambda p, ctr=ctr: ellipsoid(p, ctr, V(0.0125, 0.0185, 0.0075) * GAUNT, R), (ctr - 0.04, ctr + 0.04), 0.0015, tris=600, smooth_iters=1)
        ob.data.materials.append(glow)
        out.append((ob, f"{nm}1.L"))
    # wrist dial on the outer/back side of the forearm
    dc = EL + FORE_DIR * 0.235 + ARM_OUT * 0.062 + V(0, 0.012, 0)
    ob = sdf_object("Dial", lambda p: cylinder(p, dc - ARM_OUT * 0.02, dc + ARM_OUT * 0.014, 0.036, 0.006), (dc - 0.06, dc + 0.06), 0.002, tris=1500, smooth_iters=1)
    ob.data.materials.append(dark)
    out.append((ob, "forearm.L"))
    lc = dc + ARM_OUT * 0.012
    ob = sdf_object("DialLens", lambda p: ellipsoid(p, lc, (0.022, 0.022, 0.008), np.stack([V(0, 1, 0), np.cross(ARM_OUT, V(0, 1, 0)), ARM_OUT], 1)), (lc - 0.04, lc + 0.04), 0.0015, tris=600, smooth_iters=1)
    ob.data.materials.append(lens)
    out.append((ob, "forearm.L"))
    return out


# ---------------- shirt / jacket ----------------
def shirt_sdf(p):
    d = torso_sdf(p) + 0.012 - 0.018 * np.clip((1.13 - p[:, 2]) / 0.06, 0, 1)
    d = smax(d, p[:, 2] - 1.49, 0.012)
    d = smax(d, np.abs(p[:, 0]) - 0.135 - 0.4 * np.clip(1.25 - p[:, 2], 0, 1), 0.02)   # nothing under the sleeves
    d = smax(d, 0.985 - p[:, 2] + 0.012 * np.sin(p[:, 0] * 60) * np.cos(p[:, 1] * 50), 0.006)
    return d


def shirt_color(p, n):
    col = np.tile(C_SHIRT, (len(p), 1))
    fold = noise3(p * V(1, 1, 0.35), 30, 4)
    col[fold > 0.45] = srgb("#D8D2C4")
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    rib = (np.abs(np.sin(np.arctan2(x, -(y - 0.02)) * 46)) < 0.12) & (z < 1.44)
    col[rib] = srgb("#DCD6C8")
    col[z > 1.462] = NAVY                                               # neck trim
    col[(z > 1.452) & (z <= 1.462)] = srgb("#E0B23C")
    col[z < 1.012] = srgb("#BDB5A4")                                     # hem band
    col[np.abs(z - 1.015) < 0.003] = srgb("#8E8676")
    front = y < 0.0
    for k in range(3):                                                  # three claw slashes across the chest
        u = (x + 0.012 * (z - 1.3) / 0.1) - (-0.035 + 0.035 * k)
        v = (z - 1.315) / 0.085
        w = 0.0085 * np.clip(1 - v * v, 0, 1) ** 0.7
        slash = front & (np.abs(u - 0.03 * v) < w) & (np.abs(v) < 1)
        col[slash] = srgb("#C8262E")
        col[front & (np.abs(u - 0.03 * v) < w + 0.0028) & (np.abs(v) < 1.03) & ~slash] = NAVY
    crease = (np.abs(np.sin(z * 190 + 3.0 * noise3(p, 9, 21) + x * 30)) < 0.07) & (z < 1.16) & (z > 1.03) & (noise3(p, 12, 4) > 0.15)
    col[crease] = srgb("#8E8676")
    return col


def _jacket_field(p):
    """Signed distance to the jacket's mid-surface (positive outside)."""
    q = mirror_x(p)
    z, y = p[:, 2], p[:, 1]
    base = smin(torso_sdf(p), upperarm_sdf(q), 0.035)
    flare = np.clip((1.26 - z) / 0.17, 0, 1) ** 1.5
    off = 0.026 + flare * (0.034 * np.clip(y / 0.06, 0.25, 1.0))
    off = off + 0.003 * noise3(p * V(1, 1, 0.5), 22, 9)                 # cloth folds
    return base, off


def jacket_sdf(p):
    q = mirror_x(p)
    z, y = p[:, 2], p[:, 1]
    base, off = _jacket_field(p)
    d = np.abs(base - off) - 0.0065
    d = smax(d, 1.092 + 0.012 * np.sin(q[:, 0] * 30) - z, 0.008)        # cropped hem
    t = (q - SH) @ ARM_DIR
    d = smax(d, t - 0.275, 0.006)                                       # sleeve end (rolled above elbow)
    roll = smax(np.abs(upperarm_sdf(q) - 0.03) - 0.012, np.abs(t - 0.255) - 0.024, 0.008)
    d = smin(d, roll, 0.008)
    d = smax(d, -round_cone(p, V(0, 0.028, 1.42), V(0, 0.02, 1.62), 0.098, 0.105), 0.01)   # neck hole
    hw = 0.03 + 0.32 * np.clip(z - 1.22, 0, 1)                           # open front, lapel V
    gap = np.maximum(np.abs(p[:, 0]) - hw, y + 0.0)
    d = smax(d, -gap, 0.01)
    # stand collar
    col = np.abs(round_cone(p, V(0, 0.03, 1.47), V(0, 0.03, 1.56), 0.118, 0.128)) - 0.007
    col = smax(col, np.abs(z - 1.525 - 0.03 * np.clip(y / 0.1, -1, 1)) - 0.035, 0.008)
    col = smax(col, -np.maximum(np.abs(p[:, 0]) - 0.075, y + 0.02), 0.01)
    d = smin(d, col, 0.012)
    # waistband
    wb = smax(np.abs(base - off) - 0.0095, np.abs(z - 1.112) - 0.018, 0.006)
    wb = smax(wb, -gap, 0.008)
    d = smin(d, wb, 0.006)
    return d


_BACK = _SLEEVE = None


def jacket_color(p, n):
    global _BACK, _SLEEVE
    if _BACK is None:
        _BACK, _SLEEVE = decals.back_panel(), decals.sleeve_strip()
    q = mirror_x(p)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    col = np.tile(C_JACKET, (len(p), 1))
    shade = noise3(p * V(1, 1, 0.5), 22, 9)
    col[shade > 0.55] = srgb("#46362A")
    col[shade < -0.6] = C_JACKET_D
    t = (q - SH) @ ARM_DIR
    col[(z < 1.132)] = C_JACKET_D                                        # waistband
    col[(np.abs(t - 0.255) < 0.026) & (q[:, 0] > 0.3)] = srgb("#5A4630") # rolled cuff
    seam = (np.abs(q[:, 0] - 0.165) < 0.004) & (y > 0.05) & (z < 1.42)
    col[seam] = C_JACKET_D
    crease = (np.abs(np.sin(t * 150 + 2.5 * noise3(p, 10, 8))) < 0.1) & (t > 0.12) & (t < 0.23) & (q[:, 0] > 0.26) & (noise3(p, 14, 6) > 0.0)
    col[crease] = srgb("#150E0C")
    side = (np.abs(np.sin(z * 85 + 3.0 * noise3(p, 8, 3))) < 0.07) & (q[:, 0] > 0.1) & (q[:, 0] < 0.17) & (y > 0.04) & (z < 1.36) & (z > 1.15) & (noise3(p, 12, 9) > 0.1)
    col[side] = srgb("#150E0C")
    stitch = (np.abs(z - 1.137) < 0.0025) & (np.sin(np.arctan2(p[:, 0], p[:, 1]) * 120) > 0.0)
    col[stitch] = srgb("#8A744A")
    # back panel
    back = (n[:, 1] > 0.05) & (np.abs(x) < 0.18)
    rgba = decals.sample(_BACK, (0.172 - x) / 0.344, (z - 1.10) / 0.44)
    rgba[~back, 3] = 0
    col = decals.composite(col, rgba)
    # left sleeve patches (outer face of left upper arm)
    face = ARM_OUT * 0.8 + V(0, 0.6, 0)                                 # outer-back of the sleeve, toward a viewer behind his left shoulder
    left = (x > 0.14) & ((n @ face) > 0.25)
    rgba = decals.sample(_SLEEVE, ((y - 0.062) + 0.062) / 0.124, 1.0 - (t + 0.03) / 0.29)
    rgba[~left, 3] = 0
    col = decals.composite(col, rgba)
    front = y < 0.02
    hw = 0.03 + 0.32 * np.clip(z - 1.22, 0, 1)
    e = np.abs(x) - hw                                                  # distance in from the opening edge
    tape = front & (e > 0.004) & (e < 0.016) & (z > 1.135)
    col[tape] = srgb("#15100E")
    col[tape & (np.abs(e - 0.01) < 0.0035) & (np.sin(z * 520) > 0)] = srgb("#C9C2B0")   # zip teeth
    col[front & (np.abs(e - 0.024) < 0.0016) & (z > 1.135) & (np.sin(z * 300) > -0.3)] = srgb("#8A744A")   # stitch line
    yoke = front & (np.abs(z - 1.405 + 0.25 * np.abs(q[:, 0] - 0.1)) < 0.0028) & (e > 0.02) & (q[:, 0] < 0.2)
    col[yoke] = srgb("#120C0A")
    # chest pocket with a flap and snap (both sides)
    px, pz = q[:, 0] - 0.118, z - 1.275
    pk = front & (np.abs(px) < 0.036) & (np.abs(pz) < 0.04) & (e > 0.02)
    edge = pk & ((np.abs(np.abs(px) - 0.034) < 0.0022) | (np.abs(pz + 0.038) < 0.0022) | (np.abs(pz - 0.016 + 0.012 * (1 - np.abs(px) / 0.036)) < 0.0024))
    col[pk & (pz > 0.016 - 0.012 * (1 - np.abs(px) / 0.036))] = srgb("#46362A")
    col[edge] = srgb("#120C0A")
    col[front & (length(np.stack([px, pz - 0.012], -1)) < 0.0055) & (e > 0.02)] = srgb("#E0B23C")
    # shoulder seam and a worn highlight along the top of the shoulders
    col[(np.abs(q[:, 0] - 0.19) < 0.003) & (z > 1.4) & (t < 0.06)] = srgb("#120C0A")
    worn = (n[:, 2] > 0.75) & (noise3(p, 40, 17) > 0.25) & (z > 1.44)
    col[worn] = srgb("#5A4630")
    # collar lining + snaps
    col[(z > 1.5) & (length(p[:, :2] - V(0, 0.03)) < 0.118)] = srgb("#6A5230")
    for zz in (1.14, 1.2, 1.26):
        col[(length(np.stack([q[:, 0] - 0.05 - 0.32 * max(zz - 1.22, 0), z - zz], -1)) < 0.008) & (y < -0.06)] = srgb("#E0B23C")
    return col


# ---------------- pants / belt / boots ----------------
HIP, KN, AN = J["hip"], J["knee"], J["ankle"]


def pants_sdf(p):
    q = mirror_x(p)
    z = p[:, 2]
    d = ellipsoid(q, V(0, 0.02, 0.995), (0.172, 0.126, 0.125))
    d = smin(d, round_cone(q, HIP + V(0.008, 0, 0), KN, 0.108, 0.086), 0.04)
    d = smin(d, round_cone(q, KN, AN + V(0, 0, 0.1), 0.084, 0.08), 0.03)
    d = smin(d, box(q, V(0.215, 0.0, 0.70), V(0.02, 0.068, 0.085), 0.012, rot_matrix(0, 2.5, 0)), 0.012)   # cargo pocket
    d = smin(d, box(q, V(0.222, 0.0, 0.765), V(0.014, 0.072, 0.03), 0.01, rot_matrix(0, 2.5, 0)), 0.006)   # flap
    d = d - 0.004 * noise3(p * V(1, 1, 0.45), 26, 2) - 0.004 * np.exp(-((z - 0.5) / 0.08) ** 2) * np.sin(z * 150)
    d = smax(d, z - 1.072, 0.008)
    d = smax(d, 0.215 - z, 0.01)
    return d


def pants_color(p, n):
    q = mirror_x(p)
    z = p[:, 2]
    col = np.tile(C_PANTS, (len(p), 1))
    fold = noise3(p * V(1, 1, 0.45), 26, 2)
    col[fold < -0.55] = C_PANTS_D
    col[fold > 0.7] = srgb("#7E9E72")
    pocket = (q[:, 0] > 0.2) & (np.abs(q[:, 1]) < 0.07) & (z > 0.61) & (z < 0.8)
    edge = pocket & ((np.abs(np.abs(q[:, 1]) - 0.064) < 0.004) | (np.abs(z - 0.735) < 0.004) | (np.abs(z - 0.618) < 0.004))
    col[edge] = srgb("#33482F")
    col[(np.abs(q[:, 0] - 0.0) < 0.003) & (z > 0.9)] = srgb("#33482F")      # fly/centre seam
    ang = np.arctan2(q[:, 1] - 0.0, q[:, 0] - 0.115)
    wav = z * 120 + 2.2 * np.sin(ang * 2 + 1.0) + 2.0 * noise3(p, 9, 14)
    zone = np.exp(-((z - 0.5) / 0.1) ** 2) + np.exp(-((z - 0.3) / 0.07) ** 2) + 0.7 * np.exp(-((z - 0.9) / 0.05) ** 2)
    ink = (np.abs(np.sin(wav)) < 0.11 * zone) & (noise3(p, 13, 5) > -0.15) & ~pocket
    col[ink] = srgb("#2E4630")
    fr = n[:, 1] < -0.25
    kx, kz = (q[:, 0] - 0.118) / 0.062, (z - 0.535) / 0.085
    kr = np.sqrt(kx * kx + kz * kz)
    col[fr & (kr < 1.0) & ~ink] = srgb("#5E7F5A")                        # knee patch
    col[fr & (np.abs(kr - 1.0) < 0.05)] = srgb("#2E4630")
    col[fr & (np.abs(kr - 0.86) < 0.025) & (np.sin(np.arctan2(kz, kx) * 26) > 0)] = srgb("#C9C79A")   # patch stitching
    col[(np.abs(q[:, 1] - 0.018) < 0.0028) & (q[:, 0] > 0.13) & ~pocket & (z < 0.95)] = srgb("#33482F")   # outer seam
    col[(np.abs(q[:, 1] - 0.026) < 0.0016) & (q[:, 0] > 0.13) & ~pocket & (z < 0.95) & (np.sin(z * 260) > 0)] = srgb("#C9C79A")
    bk = n[:, 1] > 0.3
    bx, bz = q[:, 0] - 0.085, z - 0.93
    bp = bk & (np.abs(bx) < 0.055) & (bz > -0.07 + 0.02 * (1 - np.abs(bx) / 0.055)) & (bz < 0.05)
    bedge = bk & (np.abs(bx) < 0.058) & (bz < 0.053) & (bz > -0.074 + 0.02 * (1 - np.abs(bx) / 0.055)) & ~bp
    bedge |= bp & ((np.abs(bx) > 0.05) | (bz > 0.045) | (np.abs(bz - 0.028) < 0.002))
    col[bedge] = srgb("#33482F")
    fly = fr & (np.abs(q[:, 0] - 0.03 + 0.03 * np.clip((0.86 - z) / 0.05, 0, 1) ** 2) < 0.002) & (z > 0.82) & (z < 1.04) & (p[:, 0] > 0) & (np.sin(z * 300) > -0.2)
    col[fly] = srgb("#C9C79A")
    col[(np.abs(z - 0.25) < 0.03)] = C_PANTS_D
    col[(length(np.stack([q[:, 1], z - 0.775], -1)) < 0.009) & (q[:, 0] > 0.2)] = srgb("#E0B23C")
    return col


def belt_sdf(p):
    z = p[:, 2]
    band = np.abs(ellipsoid(p, V(0, 0.02, 1.055), (0.168, 0.124, 0.3))) - 0.007
    d = smax(band, np.abs(z - 1.052) - 0.024, 0.005)
    d = smin(d, box(p, V(0, -0.108, 1.052), V(0.036, 0.012, 0.03), 0.006), 0.004)       # buckle
    strap = smax(np.abs(ellipsoid(p, V(0, 0.02, 1.02), (0.176, 0.132, 0.3))) - 0.004, np.abs(z - 1.018 + 0.05 * p[:, 0]) - 0.011, 0.003)
    return np.minimum(d, strap)


def belt_color(p, n):
    z = p[:, 2]
    ang = np.arctan2(p[:, 0], -(p[:, 1] - 0.02))
    col = np.tile(srgb("#EDE8DC"), (len(p), 1))
    chk = (np.floor(ang * 14) + np.floor((z - 1.03) / 0.0115)) % 2 == 0
    col[chk] = srgb("#2A2030")
    col[np.abs(z - 1.052) > 0.019] = srgb("#2A2030")
    strap = np.abs(z - 1.018 + 0.05 * p[:, 0]) < 0.013
    outer = ellipsoid(p, V(0, 0.02, 1.02), (0.176, 0.132, 0.3)) > -0.006
    col[strap & outer & (z < 1.035 + 0.0)] = srgb("#D8402E")
    bk = box(p, V(0, -0.108, 1.052), V(0.036, 0.012, 0.03), 0.006) < 0.002
    col[bk] = srgb("#E0B23C")
    return col


def boots_sdf(p):
    q = mirror_x(p)
    d = round_cone(q, AN + V(0, 0, 0.17), AN + V(0, 0.005, -0.03), 0.09, 0.074)
    d = smin(d, ellipsoid(q, V(0.118, -0.065, 0.068), (0.068, 0.15, 0.062)), 0.03)
    d = smin(d, ellipsoid(q, V(0.118, -0.165, 0.062), (0.064, 0.06, 0.056)), 0.02)       # toe cap
    sole = box(q, V(0.118, -0.06, 0.016), V(0.074, 0.165, 0.018), 0.012)
    d = smin(d, sole, 0.008)
    d = smin(d, smax(np.abs(round_cone(q, AN + V(0, 0, 0.17), AN, 0.094, 0.08)) - 0.006, np.abs(p[:, 2] - 0.27) - 0.018, 0.005), 0.006)
    d = smax(d, -p[:, 2], 0.004)
    d = smax(d, p[:, 2] - 0.295, 0.006)
    return d


def boots_color(p, n):
    q = mirror_x(p)
    z = p[:, 2]
    col = np.tile(srgb("#3B2A2E"), (len(p), 1))
    col[z < 0.036] = srgb("#E9E2D0")
    col[(z < 0.036) & (np.sin(q[:, 1] * 160) > 0.5)] = srgb("#BDB6A6")
    col[(q[:, 1] < -0.15) & (z > 0.036)] = srgb("#231A1E")
    col[np.abs(z - 0.27) < 0.02] = srgb("#D8402E")
    lace = (np.abs(q[:, 0] - 0.118) < 0.03) & (q[:, 1] < -0.02) & (z > 0.09) & (np.sin(z * 190) > 0.55)
    col[lace] = srgb("#E9E2D0")
    return col


# ---------------- hanging props ----------------
# two canisters clipped to the belt over the right-back hip: (centre, yaw so the flat face lies against the hip)
CANS = ((V(-0.146, 0.150, 0.905), 50.0), (V(-0.205, 0.104, 0.90), 68.0))
CAN_HALF = V(0.031, 0.026, 0.082)


def _can_local(p, i):
    c, yaw = CANS[i]
    return (p - c) @ rot_matrix(0, 0, yaw)          # world -> canister-local (x across, y out, z up)


def canisters_sdf(p):
    d = np.full(len(p), 1e3)
    for i, (c, yaw) in enumerate(CANS):
        R = rot_matrix(0, 0, yaw)
        b = box(p, c, CAN_HALF, 0.01, R)
        b = smin(b, box(p, c + V(0, 0, 0.092), V(0.021, 0.018, 0.014), 0.006, R), 0.005)          # cap
        b = smin(b, capsule(p, c + V(0, 0, 0.1), c + V(0.03, -0.035, 0.15) * V(1 if i == 0 else 0.4, 1, 1), 0.0055), 0.003)   # clip strap up to the belt
        d = np.minimum(d, b)
    return d


def canisters_color(p, n):
    l0, l1 = _can_local(p, 0), _can_local(p, 1)
    first = box(p, CANS[0][0], CAN_HALF, 0.01, rot_matrix(0, 0, CANS[0][1])) < box(p, CANS[1][0], CAN_HALF, 0.01, rot_matrix(0, 0, CANS[1][1]))
    l = np.where(first[:, None], l0, l1)
    k = np.clip((l[:, 2] + 0.08) / 0.16, 0, 1)[:, None]
    a = srgb("#F6C62A") * (1 - k) + srgb("#F0661C") * k
    b = srgb("#F06AB4") * (1 - k) + srgb("#B23CC8") * k
    col = np.where(first[:, None], a, b)
    band = np.abs(l[:, 2] + 0.004) < 0.034                                # dark label band with a pale barcode
    col[band] = srgb("#2A1B2A")
    col[band & (np.abs(l[:, 2] + 0.004) < 0.025) & (np.sin(l[:, 0] * 520) > 0.1) & (np.abs(l[:, 0]) < 0.022)] = srgb("#E9E2D0")
    col[l[:, 2] > 0.074] = srgb("#2A1B2A")                                # cap and clip
    return col


def charm_sdf(p):
    a, b = V(0.182, -0.070, 0.985), V(0.200, -0.088, 0.735)
    d = round_cone(p, a, b, 0.0155, 0.0175)
    for e, sg in ((a, 1), (b, -1)):
        for o in (V(0.016, 0.008, 0), V(-0.016, -0.008, 0)):
            d = smin(d, sphere(p, e + o + V(0, 0, 0.005 * sg), 0.0215), 0.012)
    d = smin(d, capsule(p, a + V(0, 0, 0.012), V(0.172, -0.06, 1.035), 0.0045), 0.004)
    return d


def strap_sdf(p):
    return box(p, V(-0.062, 0.137, 0.94), V(0.016, 0.004, 0.085), 0.003, rot_matrix(-6, 0, 0))


def bat_sdf(p):
    pc = palm_center(-1)
    a = pc - SIDE * BAT_KNOB
    ax = SIDE
    P = lambda t: a + ax * t
    d = ellipsoid(p, P(0.012), (0.027, 0.014, 0.027))
    d = smin(d, capsule(p, P(0.0), P(0.3), 0.0145), 0.01)
    d = smin(d, round_cone(p, P(0.3), P(0.62), 0.0145, 0.034), 0.02)
    d = smin(d, round_cone(p, P(0.62), P(BAT_LEN - 0.034), 0.034, 0.033), 0.01)
    t = (p - a) @ ax
    wrap = smax(capsule(p, P(0.03), P(0.26), 0.0165 + 0.0), np.abs(t - 0.145) - 0.115, 0.002)
    wrap = wrap - 0.0012 * np.sin(t * 420)
    d = np.minimum(d, wrap)
    cord = smax(round_cone(p, P(0.3), P(0.62), 0.0165, 0.036), np.abs(t - 0.6) - 0.022, 0.002) - 0.001 * np.sin(t * 900)
    return np.minimum(d, cord)


def bat_color(p, n):
    a = palm_center(-1) - SIDE * BAT_KNOB
    t = (p - a) @ SIDE
    col = np.tile(srgb("#B9773A"), (len(p), 1))
    grain = np.sin(p[:, 0] * 420 + 3 * np.sin(t * 22))
    col[grain > 0.82] = srgb("#8E5527")
    col[t > BAT_LEN - 0.06] = srgb("#DDB98C")
    w = (t > 0.03) & (t < 0.26)
    col[w] = srgb("#3A2A32")
    col[w & (np.sin(t * 420) > 0.6)] = srgb("#5B4650")
    col[t < 0.028] = srgb("#5A3418")
    c = np.abs(t - 0.6) < 0.023
    col[c] = srgb("#EFEADC")
    col[c & (np.sin(t * 900) < -0.5)] = srgb("#B9B2A2")
    return col


def rope_object(name, prefix, start, ax, length, n, radius, color):
    """Tube skinned 1:1 to a bone chain (prefix00..); simulated as a rope at runtime."""
    rings, seg_n = n * 3, 8
    u = np.cross(ax, V(0, 0, 1))
    u /= np.linalg.norm(u)
    v = np.cross(ax, u)
    verts, faces, wts = [], [], []
    for i in range(rings + 1):
        t = i / rings
        c = start + ax * length * t
        f = t * n - 0.5
        b0 = int(np.clip(np.floor(f), 0, n - 1))
        b1 = int(np.clip(b0 + 1, 0, n - 1))
        w1 = float(np.clip(f - b0, 0, 1))
        for k in range(seg_n):
            a = 2 * np.pi * k / seg_n
            verts.append(c + radius * (np.cos(a) * u + np.sin(a) * v))
            wts.append(((f"{prefix}{b0:02d}", 1 - w1), (f"{prefix}{b1:02d}", w1)))
    for i in range(rings):
        for k in range(seg_n):
            a, b = i * seg_n + k, i * seg_n + (k + 1) % seg_n
            faces.append((a, b, b + seg_n, a + seg_n))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(x) for x in verts], [], faces)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for poly in me.polygons:
        poly.use_smooth = True
    me.materials.append(image_material("M_" + name, color=lin(color), rough=0.5, double=True))
    for i, pairs in enumerate(wts):
        for bone, w in pairs:
            if w > 0:
                (ob.vertex_groups.get(bone) or ob.vertex_groups.new(name=bone)).add([i], w, "ADD")
    return ob


def build_body():
    """Returns {name: (object, binding)}; binding = bone name (rigid) or list of bones (auto weights)."""
    out = {}

    def part(name, fn, bounds, voxel, tris, color, tex, binding, rough=0.8, double=False):
        ob = sdf_object(name, fn, bounds, voxel, tris=tris)
        unwrap(ob)
        ob.data.materials.append(image_material("M_" + name, bake_position_texture(ob, color, tex), rough=rough, double=double))
        out[name] = (ob, binding)
        return ob

    Lf = ["index", "middle", "ring", "pinky", "thumb"]
    fing = lambda S: [f"{n}{i}.{S}" for n in Lf for i in (1, 2)]
    part("ArmR", arm_r_sdf, (V(-0.82, -0.12, 0.86), V(-0.33, 0.12, 1.34)), 0.0028, 22000, arm_r_color, 1024, ["forearm.R", "hand.R"] + fing("R"))
    part("Wraps", wraps_sdf, (V(-0.6, -0.1, 1.02), V(-0.34, 0.12, 1.32)), 0.0025, 9000, wraps_color, 512, "forearm.R")
    part("Gauntlet", gauntlet_sdf, (V(0.3, -0.15, 0.78), V(0.9, 0.15, 1.36)), 0.0028, 30000, gauntlet_color, 1024, ["forearm.L", "hand.L"] + fing("L"), rough=0.45)
    for ob, bone in gem_objects():
        out[ob.name] = (ob, bone)
    lo, hi = np.minimum(SH, EL + FORE_DIR * 0.07) - 0.09, np.maximum(SH, EL) + 0.09
    part("UpperArms", upper_arms_sdf, (V(-hi[0], lo[1], lo[2]), V(hi[0], hi[1], hi[2])), 0.004, 8000, upper_arms_color, 512,
         ["upperarm.L", "upperarm.R", "forearm.L", "forearm.R"])
    part("Shirt", shirt_sdf, (V(-0.3, -0.16, 0.95), V(0.3, 0.2, 1.52)), 0.005, 12000, shirt_color, 512, ["hips", "spine", "chest", "clav.L", "clav.R", "upperarm.L", "upperarm.R"])
    hems = ["hemB.L", "hemB.R", "hemB.C", "hemF.L", "hemF.R", "collar.L", "collar.R"]
    part("Jacket", jacket_sdf, (V(-0.5, -0.2, 1.04), V(0.5, 0.26, 1.64)), 0.0035, 60000, jacket_color, 2048, ["spine", "chest", "clav.L", "clav.R", "upperarm.L", "upperarm.R"] + hems, double=True)
    jk = out["Jacket"][0]                                  # outline weight: 0 on the lining so hulls never poke through
    co = np.array([v.co[:] for v in jk.data.vertices])
    base, off = _jacket_field(co)
    qq = mirror_x(co)
    # Cloth under the arm folds flat against the body when the arm drops; outlines there would poke through.
    ua, inner = upperarm_sdf(qq), V(-0.7071, 0, -0.7071)
    under_sleeve = (ua < 0.075) & (((qq - SH) @ inner) > 0.0)
    side_panel = (qq[:, 0] > 0.12) & (co[:, 2] < 1.41) & (co[:, 2] > 1.1) & (ua > 0.02)
    pit = under_sleeve | side_panel
    wgt = ((base - off > -0.003) & ~pit).astype(np.float32)
    attr = jk.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", np.repeat(wgt[:, None], 4, 1).ravel())
    jk.data.color_attributes.active_color = attr
    part("Pants", pants_sdf, (V(-0.3, -0.17, 0.19), V(0.3, 0.19, 1.1)), 0.0045, 26000, pants_color, 1024, ["hips", "thigh.L", "thigh.R", "shin.L", "shin.R"])
    part("Belt", belt_sdf, (V(-0.22, -0.16, 0.97), V(0.22, 0.19, 1.1)), 0.0025, 10000, belt_color, 512, "hips", rough=0.5)
    part("Boots", boots_sdf, (V(-0.24, -0.26, -0.02), V(0.24, 0.15, 0.32)), 0.004, 16000, boots_color, 512, ["shin.L", "shin.R", "foot.L", "foot.R", "toe.L", "toe.R"], rough=0.5)
    part("Canisters", canisters_sdf, (V(-0.29, 0.02, 0.79), V(-0.07, 0.22, 1.08)), 0.002, 7000, canisters_color, 512, "canisters", rough=0.35)
    ob = sdf_object("Charm", charm_sdf, (V(0.13, -0.14, 0.69), V(0.25, -0.02, 1.06)), 0.002, tris=3000)
    ob.data.materials.append(image_material("M_Bone", color=lin("#EADFB8"), rough=0.6))
    out["Charm"] = (ob, "charm")
    ob = sdf_object("Strap", strap_sdf, (V(-0.1, 0.1, 0.83), V(-0.02, 0.17, 1.05)), 0.002, tris=1200)
    ob.data.materials.append(image_material("M_Strap", color=lin("#D8402E"), rough=0.6))
    out["Strap"] = (ob, "strap")
    pc = palm_center(-1)
    part("Bat", bat_sdf, (pc + V(-0.06, -(BAT_LEN - BAT_KNOB) - 0.03, -0.06), pc + V(0.06, BAT_KNOB + 0.03, 0.06)), 0.0025, 9000, bat_color, 512, "bat", rough=0.5)
    out["Cable"] = (rope_object("Cable", "cable", CABLE_START, CABLE_DIR, CABLE_LEN, CABLE_N, 0.0062, "#E8452E"), None)
    out["Wire"] = (rope_object("Wire", "wire", WIRE_START, WIRE_DIR, WIRE_LEN, WIRE_N, 0.0036, "#7ED24A"), None)
    return out
