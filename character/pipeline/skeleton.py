"""Joint positions (A-pose) and bone table shared by modelling and rigging.
Z up, facing -Y, character's left is +X."""
import numpy as np
from sdf import V
from head import JAW_PIVOT, hs, eye_frame, C as HEAD_C

J = {
    "root": V(0, 0, 0),
    "hips": V(0, 0.01, 1.00), "spine": V(0, 0.015, 1.12), "chest": V(0, 0.02, 1.28),
    "neck": V(0, 0.025, 1.50), "head": V(0, 0.02, 1.63), "head_end": V(0, 0.02, 1.98),
    "clav": V(0.03, 0.02, 1.46), "shoulder": V(0.195, 0.02, 1.46),
    "elbow": V(0.405, 0.035, 1.25), "wrist": V(0.60, 0.0, 1.055),
    "hip": V(0.10, 0.01, 0.97), "knee": V(0.118, -0.015, 0.53), "ankle": V(0.118, 0.025, 0.11),
    "ball": V(0.118, -0.12, 0.035), "toe": V(0.118, -0.21, 0.035),
}
ARM_F = V(0.7071, 0, -0.7071)     # hand forward (left side)
PALM_N = V(-0.7071, 0, -0.7071)   # palm normal (left side)
SIDE = V(0, -1, 0)                # thumb side
FINGERS = ["index", "middle", "ring", "pinky"]


def mx(v, s):
    return V(v[0] * s, v[1], v[2])


def jp(name, s=1):
    return mx(J[name], s)


GAUNT = 1.3   # the gauntlet hand is oversized


def hand_pts(s, k=None):
    """Finger joints for side s (+1 left, -1 right): {name: (base, mid, tip)}. k scales the hand."""
    k = (GAUNT if s > 0 else 1.0) if k is None else k
    W, f, sd = jp("wrist", s), mx(ARM_F, s), SIDE
    out = {}
    for i, nm in enumerate(FINGERS):
        ln = (0.95, 1.0, 0.95, 0.8)[i]
        base = W + (f * (0.092 - 0.004 * abs(i - 1)) + sd * (0.034 - 0.0225 * i)) * k
        mid = base + f * 0.044 * ln * k
        out[nm] = (base, mid, mid + f * 0.038 * ln * k)
    d = f * 0.62 + sd * 0.78
    d /= np.linalg.norm(d)
    base = W + (f * 0.028 + sd * 0.038) * k
    out["thumb"] = (base, base + d * 0.042 * k, base + d * 0.08 * k)
    return out


def palm_center(s):
    return jp("wrist", s) + mx(ARM_F, s) * 0.066 + mx(PALM_N, s) * 0.03


BAT_LEN, BAT_KNOB = 0.86, 0.15   # total length, length behind the palm

# cable: back of collar -> gauntlet dial
CABLE_START = V(0.178, 0.128, 1.42)      # back of the left shoulder, clear of the back artwork
CABLE_N, CABLE_LEN = 14, 0.70
_cd = (J["wrist"] + V(0, 0.05, 0)) - CABLE_START
CABLE_DIR = _cd / np.linalg.norm(_cd)
CABLE_ANCHOR = J["wrist"] + V(-0.035, 0.04, 0.04)


# thin green wire: back of collar -> behind the right ear
WIRE_START = V(-0.07, 0.115, 1.5)
WIRE_ANCHOR = hs(HEAD_C + V(-0.1, 0.075, 0.02))
WIRE_N, WIRE_LEN = 6, 0.36
_wd = WIRE_ANCHOR - WIRE_START
WIRE_DIR = _wd / np.linalg.norm(_wd)


# face control bones: centre relative to the skull centre (left side), see rig.bind_custom for their falloff
FACE = {"brow": V(0.054, -0.118, 0.046), "snarl": V(0.042, -0.222, -0.052)}
FACE_RADIUS = {"brow": 0.047, "snarl": 0.036}


def bones():
    """[(name, head, tail, parent, deform, roll_ref)]"""
    B = []
    up, fw = V(0, 0, 1), V(0, -1, 0)
    B.append(("root", V(0, 0, 0), V(0, 0.2, 0), None, True, up))
    B.append(("hips", J["hips"], J["spine"], "root", True, fw))
    B.append(("spine", J["spine"], J["chest"], "hips", True, fw))
    B.append(("chest", J["chest"], J["neck"], "spine", True, fw))
    B.append(("neck", J["neck"], J["head"], "chest", True, fw))
    B.append(("head", J["head"], J["head_end"], "neck", True, fw))
    B.append(("jaw", JAW_PIVOT, JAW_PIVOT + V(0, -0.2, -0.03), "head", True, up))
    for s, S in ((1, "L"), (-1, "R")):
        e0 = HEAD_C + V(0.09 * s, 0.035, 0.07)
        B.append(("ear." + S, hs(e0), hs(e0 + V(0.03 * s, 0.012, 0.075)), "head", True, fw))
        r0 = HEAD_C + V(0.085 * s, -0.03, -0.05)
        B.append(("ruff." + S, hs(r0), hs(r0 + V(0.075 * s, 0.07, -0.06)), "head", True, fw))
        ec, ef, eu, ea = eye_frame(s)
        B.append(("lid." + S, hs(ec), hs(ec + ea * 0.03), "head", True, eu))
        B.append(("eye." + S, hs(ec), hs(ec + ef * 0.03), "head", True, eu))
        for nm, c0 in FACE.items():                       # brow and upper-lip controls
            c = HEAD_C + c0 * V(s, 1, 1)
            B.append((f"{nm}.{S}", hs(c), hs(c + V(0, 0, 0.03)), "head", True, fw))
        B.append(("clav." + S, jp("clav", s), jp("shoulder", s), "chest", True, up))
        B.append(("upperarm." + S, jp("shoulder", s), jp("elbow", s), "clav." + S, True, V(0, 1, 0)))
        B.append(("forearm." + S, jp("elbow", s), jp("wrist", s), "upperarm." + S, True, V(0, 1, 0)))
        # half-rotation helper: follows the upper arm at 50% so cloth at the shoulder keeps its volume
        B.append(("armfix." + S, jp("shoulder", s), jp("shoulder", s) + 0.35 * (jp("elbow", s) - jp("shoulder", s)), "clav." + S, True, V(0, 1, 0)))
        n = mx(PALM_N, s)
        B.append(("hand." + S, jp("wrist", s), jp("wrist", s) + mx(ARM_F, s) * 0.09 * (GAUNT if s > 0 else 1.0), "forearm." + S, True, n))
        for nm, (a, b, c) in hand_pts(s).items():
            roll = n if nm != "thumb" else (n * 0.5 - SIDE * 0.86)
            B.append((f"{nm}1.{S}", a, b, "hand." + S, True, roll))
            B.append((f"{nm}2.{S}", b, c, f"{nm}1.{S}", True, roll))
        B.append(("thigh." + S, jp("hip", s), jp("knee", s), "hips", True, fw))
        B.append(("shin." + S, jp("knee", s), jp("ankle", s), "thigh." + S, True, fw))
        B.append(("foot." + S, jp("ankle", s), jp("ball", s), "shin." + S, True, up))
        B.append(("toe." + S, jp("ball", s), jp("toe", s), "foot." + S, True, up))
        # jacket hem jiggle
        B.append(("hemB." + S, V(0.09 * s, 0.125, 1.25), V(0.1 * s, 0.17, 1.08), "chest", True, V(0, 1, 0)))
        B.append(("hemF." + S, V(0.12 * s, -0.11, 1.25), V(0.125 * s, -0.14, 1.09), "chest", True, fw))
        B.append(("collar." + S, V(0.07 * s, 0.02, 1.50), V(0.13 * s, 0.0, 1.56), "chest", True, up))
    B.append(("hemB.C", V(0, 0.135, 1.25), V(0, 0.185, 1.08), "chest", True, V(0, 1, 0)))
    # hanging props
    B.append(("canisters", V(-0.155, 0.10, 1.04), V(-0.176, 0.127, 0.83), "hips", True, fw))
    B.append(("charm", V(0.172, -0.06, 1.035), V(0.2, -0.088, 0.735), "hips", True, fw))
    B.append(("strap", V(-0.06, 0.125, 1.02), V(-0.065, 0.14, 0.86), "hips", True, V(0, 1, 0)))
    pc = palm_center(-1)
    B.append(("bat", pc - SIDE * BAT_KNOB, pc + SIDE * (BAT_LEN - BAT_KNOB), "hand.R", True, up))
    seg = CABLE_LEN / CABLE_N
    for i in range(CABLE_N):
        B.append((f"cable{i:02d}", CABLE_START + CABLE_DIR * seg * i, CABLE_START + CABLE_DIR * seg * (i + 1), "chest" if i == 0 else f"cable{i - 1:02d}", True, up))
    B.append(("cable_anchor", CABLE_ANCHOR, CABLE_ANCHOR + V(0, 0.05, 0), "forearm.L", True, up))
    seg = WIRE_LEN / WIRE_N
    for i in range(WIRE_N):
        B.append((f"wire{i:02d}", WIRE_START + WIRE_DIR * seg * i, WIRE_START + WIRE_DIR * seg * (i + 1), "chest" if i == 0 else f"wire{i - 1:02d}", True, up))
    B.append(("wire_anchor", WIRE_ANCHOR, WIRE_ANCHOR + V(0, 0.05, 0), "head", True, up))
    return B
