"""Procedurally authored animation. Poses are described in character space
(facing -Y, left = +X) and baked to keyframes at 30 fps; IK is resolved on export."""
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from sdf import V, rot_matrix
from skeleton import FINGERS, BAT_KNOB, GAUNT

FPS = 30
PALM_F, PALM_Z = 0.066, 0.03      # wrist -> palm centre offsets along hand fwd / palm normal


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def frame(x, y):
    """Orthonormal frame with X=x exactly, Y as close to y as possible."""
    x = unit(x)
    y = unit(np.asarray(y, float) - x * (x @ np.asarray(y, float)))
    return x, y, np.cross(x, y)


# A pose is a flat dict of numpy vectors so poses can be blended numerically.
def pose(**kw):
    p = dict(
        root_pos=V(0, 0, 0), root_yaw=V(0),
        hips_pos=V(0, 0, 0), hips=V(0, 0, 0), spine=V(0, 0, 0), chest=V(0, 0, 0), neck=V(0, 0, 0), head=V(0, 0, 0),
        jaw=V(0), ears=V(0, 0), blink=V(0), fw=V(0), brow=V(0), snarl=V(0), gaze=V(0, 0),   # brow/snarl 0..1; gaze = yaw(+left), pitch(+up) in degrees
        clavL=V(0, 0, 0), clavR=V(0, 0, 0),
        # right hand holds the bat: grip point (palm centre), bat direction, hand forward
        grip=V(-0.36, 0.05, 0.9), bat=V(-0.7, 0.4, -0.5), fwdR=V(0.2, -0.1, -1.0), poleR=V(-0.7, 0.6, 1.1),
        # left hand: wrist position, forward and palm normal; lgrip>0.5 snaps it onto the bat handle
        handL=V(0.3, 0.04, 1.0), fwdL=V(-0.15, -0.1, -1.0), palmL=V(0, -1, 0), poleL=V(0.7, 0.6, 1.2), lgrip=V(0),
        fwdLg=V(0, -0.3, -1.0),
        footL=V(0.13, 0.025, 0.11), footR=V(-0.13, 0.025, 0.11), yawL=V(12), yawR=V(-12), pitchL=V(0), pitchR=V(0),
        curlL=V(18), curlR=V(68),
    )
    for k, v in kw.items():
        assert k in p, k
        p[k] = np.atleast_1d(np.asarray(v, float))
    return p


def blend(a, b, t):
    return {k: a[k] * (1 - t) + b[k] * t for k in a}


EASE = {
    "lin": lambda t: t,
    "io": lambda t: t * t * (3 - 2 * t),
    "in": lambda t: t ** 2.6,
    "out": lambda t: 1 - (1 - t) ** 2.6,
    "back": lambda t: 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,   # overshoot settle
}


def timeline(keys):
    """keys: [(time, pose, ease_into)] -> fn(t)"""
    def fn(t):
        if t <= keys[0][0]:
            return keys[0][1]
        for (t0, p0, _), (t1, p1, e) in zip(keys, keys[1:]):
            if t <= t1:
                return blend(p0, p1, EASE[e]((t - t0) / (t1 - t0)))
        return keys[-1][1]
    return fn


# ------------------------------------------------------------------ helpers
def bump(t, c, w):
    return float(np.exp(-((t - c) / w) ** 2))


def blinks(t, times, w=0.055):
    return max(bump(t, c, w) for c in times)


def env(t, a, b, c, d):
    """0 before a, ramps to 1 at b, holds to c, back to 0 at d."""
    return float(np.clip((t - a) / (b - a), 0, 1) * np.clip((d - t) / (d - c), 0, 1))


def rot_xy(xy, deg):
    c, s = np.cos(np.radians(deg)), np.sin(np.radians(deg))
    return (c * xy[0] - s * xy[1], s * xy[0] + c * xy[1])


START_FEET = {"L": ((0.13, 0.025), 12.0), "R": ((-0.13, 0.025), -12.0)}


def stepper(steps, start=START_FEET, A=0.11):
    """Feet planted in world space that only move during explicit steps.
    steps = {"L": [(t0, t1, (x, y), yaw, lift), ...], "R": [...]}"""
    def foot(S, t):
        xy, yw, z = np.array(start[S][0], float), float(start[S][1]), A
        for t0, t1, txy, tyaw, lift in steps.get(S, []):
            if t >= t1:
                xy, yw = np.array(txy, float), float(tyaw)
            elif t > t0:
                u = (t - t0) / (t1 - t0)
                e = u * u * (3 - 2 * u)
                z = A + lift * np.sin(np.pi * u)
                xy, yw = xy * (1 - e) + np.array(txy, float) * e, yw * (1 - e) + tyaw * e
                break
            else:
                break
        return V(xy[0], xy[1], z), yw

    def apply(p, t):
        for S in ("L", "R"):
            pos, yw = foot(S, t)
            p["foot" + S], p["yaw" + S] = pos, V(yw)
        p["fw"] = V(1)
        return p
    return apply


# ------------------------------------------------------------------ poses
# Neutral stance: every clip starts and ends here, so any clip can follow any other.
NEUTRAL = pose(
    hips_pos=(0, 0, -0.012), chest=(-2, 0, 0),
    grip=(-0.295, -0.03, 0.875), bat=(-0.25, -0.85, -0.45), fwdR=(0.0, 0.2, -1.0), poleR=(-0.75, 0.6, 1.1),
    handL=(0.3, 0.0, 0.93), fwdL=(0.06, -0.12, -0.99), palmL=(-1.0, -0.15, 0.0), poleL=(0.75, 0.6, 1.2),
    curlL=20, brow=0.15,
)
# The stance from the reference picture: seen from behind his left shoulder, head in profile.
POSTER = pose(
    hips_pos=(-0.025, 0.0, -0.012), hips=(0, -6, 0), spine=(2, 8, 0), chest=(-3, 10, 0), neck=(4, 30, 0), head=(6, 42, 0),
    grip=(-0.375, 0.085, 0.90), bat=(-0.62, 0.42, -0.66), fwdR=(0.42, -0.1, -0.9), poleR=(-0.8, 0.7, 1.15),
    handL=(0.365, -0.07, 0.985), fwdL=(0.05, -0.42, -0.9), palmL=(-0.8, -0.55, 0.0), poleL=(0.95, 0.6, 1.2),
    footL=(0.15, 0.02, 0.11), footR=(-0.12, 0.05, 0.11), yawL=22, yawR=-14, curlL=14, clavL=(0, 0, 6), brow=0.3,
)
N = NEUTRAL


def idle(t, dur=6.0):
    w = 2 * np.pi * t / dur
    br = np.sin(2 * w)                                   # two breaths per loop
    p = dict(N)
    p["chest"] = N["chest"] + V(-1.6 * br, 1.2 * np.sin(w), 0)
    p["spine"] = N["spine"] + V(-0.8 * br, 0, 0.8 * np.sin(w))
    p["hips_pos"] = N["hips_pos"] + V(0.012 * np.sin(w), 0, -0.004 * (0.5 + 0.5 * br))     # slow weight shift
    p["hips"] = V(0, 0, -1.5 * np.sin(w))
    look = env(t, 1.6, 2.0, 3.0, 3.5) - env(t, 4.2, 4.6, 5.1, 5.6) * 0.6                    # glance left, then a shorter one right
    p["head"] = V(1.5 * np.sin(2 * w + 2.0), 22 * look, 1.5 * np.sin(w))
    p["neck"] = V(0.8 * br, 9 * look, 0)
    p["gaze"] = V(14 * (env(t, 1.45, 1.6, 2.9, 3.2) - 0.6 * env(t, 4.05, 4.2, 5.0, 5.3)), 2 * np.sin(w + 0.5))
    p["clavL"] = V(0, 0, 1.5 * br)
    p["clavR"] = V(0, 0, 1.5 * br)
    p["grip"] = N["grip"] + V(0.004 * np.sin(w + 1), 0.006 * np.sin(w), 0.006 * br)
    p["bat"] = N["bat"] + V(0.06 * np.sin(w + 0.8), 0, 0.06 * np.sin(2 * w))
    p["handL"] = N["handL"] + V(0.003 * br, 0.004 * np.sin(w), 0.005 * br)
    p["curlL"] = N["curlL"] + 10 * max(0.0, np.sin(w * 2 + 1.0)) ** 2                      # fingers flex
    tw = bump(t, 0.9, 0.09) + bump(t, 3.9, 0.09)
    p["ears"] = V(-22 * bump(t, 0.9, 0.09) - 6 * bump(t, 3.9, 0.09), -8 * bump(t, 0.9, 0.09) - 24 * bump(t, 3.9, 0.09))
    p["jaw"] = V(1.5 + 1.5 * br)
    p["blink"] = V(blinks(t, (1.45, 4.05, 4.3)))
    p["brow"] = V(0.15 + 0.15 * abs(look))
    return p


def walk(t, period=1.0, stride=0.30):
    """In-place walk cycle (root stays put; an engine or the page moves the character)."""
    ph = (t / period) % 1.0
    c, s_ = np.cos(2 * np.pi * ph), np.sin(2 * np.pi * ph)
    p = dict(N)

    def foot(f, side):
        if f < 0.5:                                      # stance: planted foot slides back under the body
            u = f / 0.5
            return V(0.105 * side, -stride / 2 + stride * u, 0.11), 10.0 * max(0.0, u - 0.7) / 0.3
        u = (f - 0.5) / 0.5
        e = u * u * (3 - 2 * u)
        return V(0.105 * side, stride / 2 - stride * e, 0.11 + 0.075 * np.sin(np.pi * u) ** 1.3), 10.0 + 22.0 * np.sin(np.pi * u) * (1 - u) - 16.0 * u ** 3
    (p["footL"], pl), (p["footR"], pr) = foot(ph, 1), foot((ph + 0.5) % 1.0, -1)
    p["pitchL"], p["pitchR"], p["yawL"], p["yawR"] = V(pl), V(pr), V(8), V(-8)
    p["hips_pos"] = V(0.016 * s_, -0.01, -0.028 + 0.014 * np.cos(4 * np.pi * ph))
    p["hips"] = V(3, -6 * c, 2.5 * s_)
    p["spine"] = V(2, 5 * c, -1.5 * s_)
    p["chest"] = V(0, 8 * c, -1.0 * s_)
    p["neck"] = V(0, -4 * c, 0)
    p["head"] = V(-2 + 1.2 * np.cos(4 * np.pi * ph), -3 * c, 0)
    p["grip"] = N["grip"] + V(0.01, -0.11 * c, 0.02 + 0.02 * abs(c))      # arms swing against the legs
    p["bat"] = N["bat"] + V(0, 0, 0.12 * c)
    p["handL"] = N["handL"] + V(0.01, 0.13 * c, 0.02 + 0.03 * max(0, c))
    p["fwdL"] = N["fwdL"] + V(0, -0.25 * c, 0)
    p["clavL"], p["clavR"] = V(0, 0, 2), V(0, 0, 2)
    p["ears"] = V(-4 * abs(s_), -4 * abs(s_))
    p["brow"] = V(0.3)
    p["jaw"] = V(2)
    return p


def run(t, period=0.64, stride=0.84):
    """In-place run cycle: longer reach, heel kick, forward lean and a pumping bat arm."""
    ph = (t / period) % 1.0
    c, s_ = np.cos(2 * np.pi * ph), np.sin(2 * np.pi * ph)
    p = dict(N)
    ST = 0.42                                            # stance share of the cycle; the rest is flight and swing

    def foot(f, side):
        if f < ST:
            u = f / ST
            return V(0.085 * side, -stride / 2 + stride * u, 0.11 + 0.03 * max(0.0, u - 0.75) / 0.25), -6.0 + 26.0 * max(0.0, u - 0.55) / 0.45
        u = (f - ST) / (1 - ST)
        e = u * u * (3 - 2 * u)
        lift = 0.21 * np.sin(np.pi * min(1.0, u * 1.25)) ** 1.2 + 0.03 * (1 - u)
        return V(0.085 * side, stride / 2 - stride * e, 0.11 + lift), 20.0 + 38.0 * np.sin(np.pi * u) * (1 - u) - 26.0 * u ** 2
    (p["footL"], pl), (p["footR"], pr) = foot(ph, 1), foot((ph + 0.5) % 1.0, -1)
    p["pitchL"], p["pitchR"], p["yawL"], p["yawR"] = V(pl), V(pr), V(4), V(-4)
    p["hips_pos"] = V(0.012 * s_, -0.05, -0.075 + 0.035 * np.cos(4 * np.pi * ph + 0.6))
    p["hips"] = V(11, -10 * c, 3.0 * s_)
    p["spine"] = V(5, 7 * c, -2.0 * s_)
    p["chest"] = V(4, 13 * c, -1.5 * s_)
    p["neck"] = V(-6, -7 * c, 0)
    p["head"] = V(-9 + 1.5 * np.cos(4 * np.pi * ph), -6 * c, 0)
    p["grip"] = N["grip"] + V(-0.03, -0.14 - 0.20 * c, 0.13 + 0.05 * abs(c))
    p["bat"] = N["bat"] + V(-0.1, 0.25, 0.5 + 0.18 * c)
    p["handL"] = N["handL"] + V(0.03, -0.12 + 0.24 * c, 0.12 + 0.06 * max(0, c))
    p["fwdL"] = N["fwdL"] + V(0, -0.55 - 0.3 * c, 0.25)
    p["curlL"] = V(70)
    p["clavL"], p["clavR"] = V(0, 0, 4), V(0, 0, 4)
    p["ears"] = V(-9 - 4 * abs(s_), -9 - 4 * abs(s_))
    p["brow"] = V(0.55)
    p["jaw"] = V(4)
    return p


def taunt_fn():
    inhale = pose(
        hips_pos=(0, 0.03, -0.03), hips=(-3, 0, 0), spine=(-5, 0, 0), chest=(-8, 0, 0), neck=(0, 0, 0), head=(4, 0, 0),
        grip=(-0.40, 0.04, 0.93), bat=(-0.45, -0.55, -0.7), fwdR=(0.0, 0.3, -0.95), poleR=(-0.85, 0.6, 1.2),
        handL=(0.40, 0.06, 0.98), fwdL=(0.2, -0.1, -0.97), palmL=(-0.9, -0.4, 0.0), poleL=(0.85, 0.6, 1.3),
        curlL=78, jaw=3, brow=0.7, ears=(-12, -12), clavL=(0, 0, 10), clavR=(0, 0, 10), gaze=(0, 4))
    roar = pose(
        hips_pos=(0, -0.09, -0.15), hips=(16, 0, 0), spine=(10, 0, 0), chest=(6, 0, 0), neck=(-12, 0, 0), head=(-14, 0, 0),
        grip=(-0.56, 0.12, 1.02), bat=(-0.75, 0.2, -0.62), fwdR=(-0.35, -0.6, -0.7), poleR=(-0.9, 0.8, 1.4),
        handL=(0.55, 0.06, 1.0), fwdL=(0.62, -0.35, -0.7), palmL=(0.2, -0.9, -0.3), poleL=(0.9, 0.8, 1.4),
        curlL=6, jaw=44, snarl=1, brow=1, ears=(-32, -32), clavL=(0, 0, -6), clavR=(0, 0, -6), gaze=(0, 6))
    roar2 = blend(roar, pose(**{**{k: v for k, v in roar.items()}, "hips_pos": (0, -0.11, -0.17), "head": (-8, 0, 0), "jaw": 40}), 1.0)
    base = timeline([(0.0, N, "io"), (0.75, inhale, "io"), (0.95, inhale, "io"), (1.15, roar, "out"), (2.25, roar2, "io"),
                     (3.0, N, "io"), (3.4, N, "io")])
    feet = stepper({"R": [(0.12, 0.38, (-0.24, 0.09), -26, 0.07), (2.75, 3.05, (-0.13, 0.025), -12, 0.05)],
                    "L": [(0.36, 0.62, (0.24, -0.07), 22, 0.07), (2.45, 2.78, (0.13, 0.025), 12, 0.05)]})

    def fn(t):
        p = feet(dict(base(t)), t)
        shake = env(t, 1.15, 1.3, 2.1, 2.4)
        p["head"] = p["head"] + V(1.5 * np.sin(t * 47) * shake, 4.0 * np.sin(t * 31) * shake, 0)     # roar tremor
        p["jaw"] = p["jaw"] + 2.5 * np.sin(t * 39) * shake
        p["blink"] = V(max(0.5 * env(t, 1.0, 1.2, 2.2, 2.6), blinks(t, (0.35, 2.85))))
        return p
    return fn, 3.4


def gauntlet_fn():
    """Raises the gauntlet, studies it, works the fingers and makes a fist."""
    up = pose(
        hips_pos=(0.012, 0, -0.012), chest=(2, 5, 0), neck=(12, 5, 0), head=(20, 7, 4),
        handL=(0.17, -0.30, 1.30), fwdL=(-0.3, -0.05, 0.95), palmL=(0.0, 1.0, 0.1), poleL=(0.9, 0.3, 0.95),
        curlL=6, brow=0.35, gaze=(8, -14), clavL=(0, 0, 4), ears=(6, 0))
    fist = blend(up, pose(**{**up, "curlL": 88, "handL": (0.17, -0.32, 1.33), "brow": 0.6}), 1.0)
    turn = blend(up, pose(**{**up, "curlL": 88, "handL": (0.2, -0.33, 1.34), "fwdL": (-0.15, -0.25, 0.95), "palmL": (-1.0, 0.1, 0.0),
                             "head": (16, 9, 8), "brow": 0.75, "snarl": 0.45, "jaw": 5}), 1.0)
    base = timeline([(0.0, N, "io"), (0.8, up, "io"), (1.3, up, "io"), (1.65, fist, "in"), (2.0, up, "out"), (2.3, fist, "in"),
                     (2.55, fist, "io"), (2.95, turn, "io"), (3.5, turn, "io"), (4.3, N, "io"), (4.6, N, "io")])

    def fn(t):
        p = dict(base(t))
        p["blink"] = V(blinks(t, (0.75, 2.6)))
        return p
    return fn, 4.6


def blast_fn():
    """Game clip: pulls the gauntlet back to the hip, then drives an open palm forward."""
    load = pose(
        hips_pos=(0.02, 0.05, -0.07), hips=(0, 16, 0), spine=(0, 12, 0), chest=(-2, 22, 0), neck=(0, -20, 0), head=(2, -24, 0),
        handL=(0.36, 0.16, 1.08), fwdL=(0.1, -0.95, 0.1), palmL=(-0.9, 0.0, -0.3), poleL=(0.9, 0.8, 0.9),
        curlL=88, brow=0.8, snarl=0.5, jaw=6, ears=(-14, -14), clavL=(0, 0, 8))
    push = pose(
        hips_pos=(-0.02, -0.12, -0.10), hips=(6, -18, 0), spine=(4, -12, 0), chest=(4, -20, 0), neck=(0, 22, 0), head=(-4, 24, 0),
        handL=(0.10, -0.66, 1.30), fwdL=(0.0, -0.25, 0.97), palmL=(0.0, -1.0, 0.1), poleL=(0.9, 0.2, 1.0),
        curlL=2, brow=1, snarl=1, jaw=34, ears=(-30, -30), clavL=(0, 0, -6))
    hold = blend(push, pose(**{**{k: tuple(np.atleast_1d(v)) for k, v in push.items()}, "handL": (0.11, -0.60, 1.31), "jaw": 20}), 1.0)
    base = timeline([(0.0, N, "io"), (0.30, load, "io"), (0.44, load, "io"), (0.54, push, "in"), (0.70, hold, "back"), (1.0, hold, "io"), (1.5, N, "io")])
    feet = stepper({"L": [(0.38, 0.54, (0.16, -0.30), 6, 0.06), (1.05, 1.35, (0.13, 0.025), 12, 0.06)],
                    "R": [(0.1, 0.3, (-0.17, 0.14), -30, 0.04), (1.2, 1.45, (-0.13, 0.025), -12, 0.05)]})

    def fn(t):
        return feet(dict(base(t)), t)
    return fn, 1.5


def shoulder_fn():
    """Swings the bat up onto his right shoulder, cocky, left fist on the hip."""
    rest = pose(
        hips_pos=(0.03, 0, -0.016), hips=(0, 0, -3), spine=(-2, -4, 3), chest=(-4, -6, 0), neck=(0, 6, 0), head=(-6, 10, -7),
        grip=(-0.225, -0.19, 1.35), bat=(-0.3, 0.66, 0.69), fwdR=(0.75, 0.0, 0.65), poleR=(-0.75, -0.25, 0.85),
        handL=(0.255, 0.03, 1.05), fwdL=(-0.55, -0.45, -0.7), palmL=(-0.6, 0.4, -0.7), poleL=(0.95, 0.75, 1.15),
        curlL=70, brow=0.45, snarl=0.3, jaw=3, footL=(0.15, -0.02, 0.11), yawL=20, clavR=(0, 0, 8))
    lift = blend(N, pose(**{**rest, "grip": (-0.36, -0.22, 1.16), "bat": (-0.3, -0.3, 0.9), "fwdR": (0.5, -0.8, 0.0)}), 1.0)
    tap = blend(rest, pose(**{**rest, "bat": (-0.3, 0.56, 0.78), "head": (-9, 10, -7)}), 1.0)
    base = timeline([(0.0, N, "io"), (0.45, lift, "io"), (0.85, rest, "back"), (1.5, rest, "io"), (1.68, tap, "out"), (1.82, rest, "in"),
                     (2.0, tap, "out"), (2.14, rest, "in"), (3.0, rest, "io"), (3.4, lift, "io"), (3.9, N, "io"), (4.2, N, "io")])

    def fn(t):
        p = dict(base(t))
        p["blink"] = V(blinks(t, (0.5, 2.5)))
        p["gaze"] = V(-10 * env(t, 0.9, 1.1, 2.9, 3.2), 0)          # eyes stay on the viewer while the head tilts away
        return p
    return fn, 4.2


def swing_poses():
    load = pose(
        hips_pos=(-0.03, 0.05, -0.06), hips=(0, -14, 0), spine=(0, -14, 0), chest=(-2, -22, 0), neck=(0, 22, 0), head=(2, 26, 0),
        grip=(-0.30, 0.12, 1.40), bat=(-0.2, 0.45, 0.87), fwdR=(0.5, -0.85, 0.1), poleR=(-0.9, 0.5, 1.0),
        lgrip=1, fwdLg=(-0.3, -0.9, 0.2), poleL=(0.5, -0.6, 0.9), curlL=72, brow=0.8, snarl=0.4, jaw=6, ears=(-16, -16))
    contact = pose(
        hips_pos=(0.03, -0.10, -0.17), hips=(10, 16, 0), spine=(8, 12, 0), chest=(8, 14, 0), neck=(-6, -18, 0), head=(-8, -20, 0),
        grip=(0.02, -0.52, 0.86), bat=(0.22, -0.88, -0.42), fwdR=(0.8, 0.1, -0.6), poleR=(-0.8, 0.0, 0.7),
        lgrip=1, fwdLg=(0.8, 0.2, 0.5), poleL=(0.9, 0.0, 0.8), curlL=72, brow=1, snarl=1, jaw=30, ears=(-30, -30))
    follow = pose(
        hips_pos=(0.05, -0.04, -0.06), hips=(0, 30, 0), spine=(0, 20, 0), chest=(-4, 26, 0), neck=(0, -30, 0), head=(-2, -36, 0),
        grip=(0.34, -0.02, 1.46), bat=(0.35, 0.8, 0.5), fwdR=(-0.6, 0.5, -0.4), poleR=(-0.5, -0.7, 1.0),
        lgrip=1, fwdLg=(-0.6, 0.4, 0.5), poleL=(0.95, 0.5, 1.0), curlL=72, brow=0.9, snarl=0.6, jaw=16, ears=(-20, -20))
    return load, contact, follow


def swing_fn():
    """Two-handed side swing with follow-through."""
    load, contact, follow = swing_poses()
    base = timeline([(0.0, N, "io"), (0.55, load, "io"), (0.85, load, "io"), (0.97, contact, "in"), (1.12, follow, "out"),
                     (1.6, follow, "io"), (2.2, N, "io"), (2.5, N, "io")])
    feet = stepper({"L": [(0.2, 0.45, (0.17, -0.14), 30, 0.05), (0.82, 0.95, (0.18, -0.26), 40, 0.05), (1.75, 2.05, (0.13, 0.025), 12, 0.05)],
                    "R": [(0.3, 0.5, (-0.17, 0.12), -30, 0.04), (0.9, 1.05, (-0.15, 0.14), 30, 0.02), (2.0, 2.25, (-0.13, 0.025), -12, 0.05)]})

    def fn(t):
        p = feet(dict(base(t)), t)
        p["pitchR"] = V(34 * env(t, 0.9, 1.05, 1.7, 2.0))           # back heel comes up as the hips turn through
        p["blink"] = V(blinks(t, (0.3, 1.9)))
        return p
    return fn, 2.5


def poster_fn():
    """Turns his back on the viewer and settles into the stance from the picture, then turns back."""
    yaw = 150.0
    P = blend(POSTER, POSTER, 0)
    P["root_yaw"] = V(yaw)
    base = timeline([(0.0, N, "io"), (1.0, P, "io"), (3.2, P, "io"), (4.2, N, "io"), (4.5, N, "io")])
    tgt = {S: (rot_xy(POSTER["foot" + S][:2], yaw), float(POSTER["yaw" + S][0]) + yaw) for S in ("L", "R")}
    mid = {S: (rot_xy(START_FEET[S][0], yaw * 0.5), START_FEET[S][1] + yaw * 0.5) for S in ("L", "R")}
    feet = stepper({"L": [(0.08, 0.34, mid["L"][0], mid["L"][1], 0.06), (0.6, 0.88, tgt["L"][0], tgt["L"][1], 0.06),
                          (3.25, 3.5, mid["L"][0], mid["L"][1], 0.06), (3.75, 4.0, START_FEET["L"][0], START_FEET["L"][1], 0.05)],
                    "R": [(0.34, 0.6, mid["R"][0], mid["R"][1], 0.06), (0.86, 1.1, tgt["R"][0], tgt["R"][1], 0.06),
                          (3.5, 3.75, mid["R"][0], mid["R"][1], 0.06), (4.0, 4.22, START_FEET["R"][0], START_FEET["R"][1], 0.05)]})

    def fn(t):
        p = feet(dict(base(t)), t)
        hold = env(t, 1.0, 1.2, 3.0, 3.2)
        br = np.sin(2 * np.pi * t / 2.0) * hold
        p["chest"] = p["chest"] + V(-1.5 * br, 0, 0)
        p["blink"] = V(blinks(t, (0.5, 2.2, 3.6)))
        p["gaze"] = V(12 * hold, 0)
        return p
    return fn, 4.5


def smash_fn(slam=False):
    """Overhead smash. slam=True is the game version: quicker, and the bat comes down onto the floor."""
    ready = pose(
        hips_pos=(0.0, 0.03, -0.10), hips=(6, -18, 0), spine=(6, -6, 0), chest=(4, -8, 0), neck=(-4, 10, 0), head=(-2, 14, 0),
        grip=(-0.10, -0.33, 1.22), bat=(0.25, -0.2, 0.95), fwdR=(0.35, -0.9, -0.1), poleR=(-0.75, 0.2, 0.95),
        lgrip=1, fwdLg=(-0.5, -0.8, -0.1), poleL=(0.75, 0.25, 1.0),
        footL=(0.17, -0.2, 0.11), footR=(-0.2, 0.24, 0.11), yawL=8, yawR=-55, curlL=72, jaw=6, ears=(-10, -10),
    )
    wind = pose(
        root_pos=(0, 0.0, 0), hips_pos=(-0.02, 0.12, -0.07), hips=(-8, -22, 0), spine=(-10, -14, 0), chest=(-12, -20, 0), neck=(6, 12, 0), head=(10, 10, 0),
        grip=(-0.22, 0.24, 1.82), bat=(0.12, 0.8, -0.58), fwdR=(0.0, 0.45, 0.9), poleR=(-0.95, -0.25, 1.75),
        lgrip=1, fwdLg=(-0.25, 0.2, 0.95), poleL=(0.95, -0.3, 1.75),
        footL=(0.17, -0.24, 0.11), footR=(-0.2, 0.26, 0.11), yawL=8, yawR=-55, curlL=72, jaw=30, ears=(-28, -28),
        clavL=(0, 0, 14), clavR=(0, 0, 14),
    )
    wind2 = blend(wind, pose(
        hips_pos=(-0.02, 0.16, -0.09), hips=(-10, -24, 0), spine=(-12, -16, 0), chest=(-15, -24, 0), neck=(8, 12, 0), head=(12, 10, 0),
        grip=(-0.23, 0.29, 1.79), bat=(0.14, 0.7, -0.7), fwdR=(0.0, 0.5, 0.87), poleR=(-0.95, -0.25, 1.75),
        lgrip=1, fwdLg=(-0.25, 0.25, 0.94), poleL=(0.95, -0.3, 1.75),
        footL=(0.17, -0.24, 0.11), footR=(-0.2, 0.26, 0.11), yawL=8, yawR=-55, curlL=72, jaw=34, ears=(-30, -30),
        clavL=(0, 0, 16), clavR=(0, 0, 16)), 1.0)
    mid = pose(
        root_pos=(0, 0.0, 0), hips_pos=(0.0, -0.10, -0.08), hips=(8, -6, 0), spine=(8, -2, 0), chest=(8, -2, 0), neck=(-8, 4, 0), head=(-10, 2, 0),
        grip=(-0.2, -0.30, 1.86), bat=(0.05, -0.4, 0.92), fwdR=(0.0, -0.85, -0.5), poleR=(-0.9, 0.0, 1.5),
        lgrip=1, fwdLg=(-0.3, -0.8, -0.5), poleL=(0.9, 0.0, 1.5),
        footL=(0.17, -0.34, 0.11), footR=(-0.2, 0.26, 0.11), yawL=6, yawR=-50, pitchR=18, curlL=72, jaw=36, ears=(-30, -30),
    )
    hit = pose(
        hips_pos=(0.0, -0.22, -0.26), hips=(22, 4, 0), spine=(16, 2, 0), chest=(14, 2, 0), neck=(-22, 0, 0), head=(-22, 0, 0),
        grip=(-0.03, -0.74, 1.06), bat=(0.0, -0.97, -0.22), fwdR=(0.05, -0.55, -0.83), poleR=(-0.8, 0.1, 1.1),
        lgrip=1, fwdLg=(-0.3, -0.5, -0.8), poleL=(0.8, 0.1, 1.1),
        footL=(0.18, -0.40, 0.11), footR=(-0.2, 0.3, 0.13), yawL=4, yawR=-45, pitchR=32, curlL=72, jaw=38, ears=(-30, -30),
    )
    hit2 = blend(hit, pose(
        hips_pos=(0.0, -0.20, -0.24), hips=(20, 4, 0), spine=(15, 2, 0), chest=(13, 2, 0), neck=(-24, 0, 0), head=(-26, 0, 0),
        grip=(-0.03, -0.72, 1.08), bat=(0.0, -0.975, -0.2), fwdR=(0.05, -0.55, -0.83), poleR=(-0.8, 0.1, 1.1),
        lgrip=1, fwdLg=(-0.3, -0.5, -0.8), poleL=(0.8, 0.1, 1.1),
        footL=(0.18, -0.40, 0.11), footR=(-0.2, 0.3, 0.13), yawL=4, yawR=-45, pitchR=30, curlL=72, jaw=22, ears=(-14, -14)), 1.0)
    rise = pose(
        hips_pos=(0.0, -0.04, -0.05), hips=(4, -4, 0), spine=(2, 4, 0), chest=(0, 4, 0), neck=(-2, -10, 0), head=(-4, -20, 0),
        grip=(-0.34, -0.14, 1.12), bat=(-0.35, 0.25, 0.9), fwdR=(0.1, -0.95, 0.2), poleR=(-0.8, 0.6, 1.0),
        handL=(0.36, -0.04, 1.0), fwdL=(-0.1, -0.3, -0.95), palmL=(-0.9, -0.3, 0.0), poleL=(0.8, 0.6, 1.2),
        footL=(0.15, -0.06, 0.11), footR=(-0.14, 0.1, 0.11), yawL=14, yawR=-24, curlL=30, jaw=4,
    )
    if slam:
        down = dict(hips_pos=(0.0, -0.30, -0.40), hips=(34, 4, 0), spine=(20, 2, 0), chest=(16, 2, 0), grip=(-0.03, -0.66, 0.60), bat=(0.0, -0.80, -0.60),
                    fwdR=(0.05, -0.35, -0.94), fwdLg=(-0.3, -0.3, -0.9), poleR=(-0.8, 0.1, 0.9), poleL=(0.8, 0.1, 0.9), footL=(0.18, -0.46, 0.11))
        hit = blend(hit, pose(**{**{k: tuple(np.atleast_1d(v)) for k, v in hit.items()}, **down}), 1.0)
        hit2 = blend(hit, pose(**{**{k: tuple(np.atleast_1d(v)) for k, v in hit.items()}, "grip": (-0.03, -0.65, 0.62), "bat": (0.0, -0.81, -0.585), "jaw": 22, "ears": (-14, -14)}), 1.0)
        base = timeline([(0.00, N, "io"), (0.26, ready, "io"), (0.60, wind, "out"), (0.80, wind2, "lin"), (0.90, mid, "in"), (0.97, hit, "lin"),
                         (1.12, hit2, "back"), (1.45, hit2, "io"), (1.95, rise, "io"), (2.40, N, "io")])
        feet = stepper({
            "R": [(0.04, 0.24, (-0.20, 0.24), -55, 0.08), (1.9, 2.25, (-0.13, 0.025), -12, 0.06)],
            "L": [(0.14, 0.32, (0.17, -0.20), 8, 0.07), (0.80, 0.95, (0.18, -0.46), 4, 0.07), (1.5, 1.88, (0.13, 0.025), 12, 0.08)],
        })

        def fn(t):
            p = feet(dict(base(t)), t)
            p["blink"] = V(0.4 * env(t, 0.2, 0.4, 1.5, 1.8))
            p["brow"] = V(0.15 + 0.85 * env(t, 0.1, 0.3, 1.6, 2.1))
            p["snarl"] = V(env(t, 0.3, 0.6, 1.5, 2.0))
            return p
        return fn, 2.4
    base = timeline([
        (0.00, N, "io"), (0.5, blend(N, ready, 0.18), "io"), (0.95, blend(N, ready, 0.18), "io"),
        (1.45, ready, "io"), (1.70, ready, "io"),
        (2.20, wind, "out"), (2.85, wind2, "lin"),
        (2.96, mid, "in"), (3.03, hit, "lin"), (3.22, hit2, "back"), (3.75, hit2, "io"),
        (4.45, rise, "io"), (5.20, N, "io"), (5.50, N, "io"),
    ])
    feet = stepper({
        "R": [(0.98, 1.24, (-0.20, 0.24), -55, 0.10), (4.35, 4.8, (-0.13, 0.025), -12, 0.06)],
        "L": [(1.20, 1.46, (0.17, -0.20), 8, 0.09), (2.84, 3.01, (0.18, -0.42), 4, 0.07), (3.85, 4.30, (0.13, 0.025), 12, 0.08)],
    })

    def fn(t):
        p = feet(dict(base(t)), t)
        squint = np.clip((t - 1.5) / 0.5, 0, 1) * np.clip((4.0 - t) / 0.5, 0, 1)
        p["blink"] = V(max(0.42 * squint, blinks(t, (0.3, 4.7), 0.06)))
        p["gaze"] = V(0, -6 * env(t, 1.5, 1.8, 2.9, 3.0) + 8 * env(t, 2.96, 3.03, 3.7, 4.2))
        p["brow"] = V(0.15 + 0.85 * env(t, 0.35, 0.6, 3.9, 4.6))
        p["snarl"] = V(0.25 * env(t, 0.4, 0.7, 1.5, 1.9) + env(t, 1.9, 2.3, 3.7, 4.3))
        return p
    return fn, 5.5


# ------------------------------------------------------------------ game clips
def npose(**kw):
    """Neutral with a few channels replaced."""
    p = dict(N)
    for k, v in kw.items():
        assert k in p, k
        p[k] = np.atleast_1d(np.asarray(v, float))
    return p


def swing2_fn():
    """Backhand: starts in the follow-through of Swing and comes back across. Chains after the first swing."""
    load, contact, follow = swing_poses()
    back = blend(contact, pose(**{**{k: tuple(np.atleast_1d(v)) for k, v in contact.items()}, "hips": (4, -6, 0), "spine": (4, -6, 0), "chest": (4, -10, 0),
                                  "neck": (0, 8, 0), "head": (-2, 10, 0), "grip": (-0.06, -0.54, 0.84), "bat": (-0.2, -0.88, -0.42)}), 1.0)
    end = blend(load, pose(**{**{k: tuple(np.atleast_1d(v)) for k, v in load.items()}, "grip": (-0.36, 0.08, 1.30), "bat": (-0.45, 0.35, 0.82), "jaw": 14}), 1.0)
    base = timeline([(0.0, follow, "io"), (0.10, follow, "io"), (0.24, back, "in"), (0.40, end, "out"), (0.75, end, "io"), (1.25, N, "io"), (1.4, N, "io")])
    feet = stepper({"L": [(0.9, 1.15, (0.13, 0.025), 12, 0.05)], "R": [(0.14, 0.3, (-0.17, 0.10), -34, 0.03), (1.05, 1.3, (-0.13, 0.025), -12, 0.05)]},
                   start={"L": ((0.18, -0.26), 40.0), "R": ((-0.15, 0.14), 30.0)})

    def fn(t):
        p = feet(dict(base(t)), t)
        p["pitchL"] = V(26 * env(t, 0.16, 0.3, 0.7, 1.0))
        return p
    return fn, 1.4


AIR_UP = npose(
    hips_pos=(0, -0.02, 0.0), hips=(10, 0, 0), spine=(4, 0, 0), chest=(-6, 0, 0), neck=(-4, 0, 0), head=(-8, 0, 0),
    grip=(-0.40, -0.16, 1.22), bat=(-0.35, 0.1, 0.93), fwdR=(0.4, -0.85, 0.2), poleR=(-0.9, 0.5, 1.0),
    handL=(0.47, -0.14, 1.26), fwdL=(0.75, -0.45, 0.2), palmL=(0.1, -0.3, -0.95), poleL=(0.9, 0.7, 1.0),
    footL=(0.12, -0.14, 0.42), footR=(-0.13, 0.10, 0.27), pitchL=18, pitchR=48, yawL=6, yawR=-8,
    curlL=30, brow=0.6, jaw=8, ears=(-14, -14), clavL=(0, 0, 10), clavR=(0, 0, 8))
AIR_DOWN = npose(
    hips_pos=(0, 0.02, 0.0), hips=(-2, 0, 0), spine=(-2, 0, 0), chest=(-8, 0, 0), neck=(-6, 0, 0), head=(-14, 0, 0),
    grip=(-0.48, -0.04, 1.34), bat=(-0.5, 0.25, 0.83), fwdR=(0.3, -0.8, 0.5), poleR=(-0.95, 0.5, 1.0),
    handL=(0.56, -0.04, 1.38), fwdL=(0.8, -0.2, 0.55), palmL=(0.2, -0.5, -0.85), poleL=(0.95, 0.7, 1.0),
    footL=(0.15, -0.10, 0.19), footR=(-0.15, 0.08, 0.24), pitchL=30, pitchR=36, yawL=10, yawR=-12,
    curlL=10, brow=0.75, jaw=14, ears=(-26, -26), clavL=(0, 0, 14), clavR=(0, 0, 12))
CROUCH = npose(
    hips_pos=(0, -0.05, -0.27), hips=(24, 0, 0), spine=(10, 0, 0), chest=(8, 0, 0), neck=(-16, 0, 0), head=(-16, 0, 0),
    grip=(-0.36, -0.20, 0.62), bat=(-0.35, -0.75, -0.2), fwdR=(0.0, -0.3, -0.95), poleR=(-0.9, 0.5, 0.9),
    handL=(0.37, -0.24, 0.60), fwdL=(-0.1, -0.5, -0.86), palmL=(-0.5, 0.2, -0.85), poleL=(0.9, 0.5, 0.9),
    footL=(0.17, -0.03, 0.11), footR=(-0.17, 0.05, 0.11), yawL=16, yawR=-16, curlL=40, brow=0.7, jaw=10, ears=(-20, -20))


def jump_fn():
    """Leaves the ground: legs drive down, then tuck. Holds its last frame until the fall takes over."""
    push = blend(N, AIR_UP, 0.45)
    push["footL"], push["footR"], push["pitchL"], push["pitchR"] = V(0.13, 0.0, 0.14), V(-0.13, 0.03, 0.13), V(40), V(44)
    push["hips_pos"] = V(0, -0.02, 0.03)
    return timeline([(0.0, N, "io"), (0.07, push, "out"), (0.30, AIR_UP, "io"), (0.5, AIR_UP, "io")]), 0.5


def fall(t, period=0.8):
    """Looping descent: arms out for balance, legs reaching for the floor."""
    w = 2 * np.pi * t / period
    p = dict(AIR_DOWN)
    p["handL"] = AIR_DOWN["handL"] + V(0.01 * np.sin(w), 0, 0.03 * np.sin(w + 0.6))
    p["grip"] = AIR_DOWN["grip"] + V(-0.01 * np.sin(w), 0, 0.03 * np.sin(w + 2.0))
    p["footL"] = AIR_DOWN["footL"] + V(0, 0.02 * np.sin(w), 0.015 * np.cos(w))
    p["footR"] = AIR_DOWN["footR"] + V(0, -0.02 * np.sin(w), -0.015 * np.cos(w))
    p["chest"] = AIR_DOWN["chest"] + V(1.5 * np.sin(w), 0, 0)
    p["ears"] = V(-26 - 4 * np.sin(2 * w), -26 - 4 * np.sin(2 * w + 1))
    return p


def land_fn():
    """Absorbs the landing and stands back up."""
    return timeline([(0.0, blend(AIR_DOWN, CROUCH, 0.55), "io"), (0.09, CROUCH, "out"), (0.2, CROUCH, "io"), (0.55, N, "io"), (0.6, N, "io")]), 0.6


def carry(t, period=2.4):
    """Gauntlet arm held out, palm forward, holding something in its field. Only the left arm is used in game."""
    w = 2 * np.pi * t / period
    p = npose(chest=(-2, -8, 0), neck=(0, 6, 0),
              handL=(0.21 + 0.006 * np.sin(w), -0.50, 1.24 + 0.012 * np.sin(w + 1.0)), fwdL=(0.05, -0.30, 0.95), palmL=(-0.05, -1.0, 0.12), poleL=(0.9, 0.15, 0.95),
              curlL=6 + 5 * np.sin(2 * w), clavL=(0, 0, -4), brow=0.6, snarl=0.2)
    return p



# ------------------------------------------------------------------ baking
class Baker:
    def __init__(self, arm):
        self.arm = arm
        self.rest = {b.name: np.array(b.matrix_local.to_3x3()) for b in arm.data.bones}
        self.rest4 = {b.name: np.array(b.matrix_local) for b in arm.data.bones}
        self.restloc = {}
        for b in arm.data.bones:      # rest matrix relative to parent
            m = b.matrix_local if b.parent is None else b.parent.matrix_local.inverted() @ b.matrix_local
            self.restloc[b.name] = np.array(m)

    def fk(self, name, pyr, extra=None):
        """Rotation given as pitch(+fwd lean)/yaw(+left)/roll in character axes."""
        Q = rot_matrix(0, 0, pyr[1]) @ rot_matrix(pyr[0], 0, 0) @ rot_matrix(0, pyr[2], 0)
        R = self.rest[name]
        self._setrot(name, R.T @ Q @ R)

    def local_x(self, name, deg):
        self._setrot(name, rot_matrix(deg, 0, 0))

    def local_y(self, name, deg):
        self._setrot(name, rot_matrix(0, deg, 0))

    def _setrot(self, name, M3):
        pb = self.arm.pose.bones[name]
        pb.rotation_quaternion = Matrix(M3.tolist()).to_quaternion()
        self.touched.add((name, "rotation_quaternion"))

    def loc(self, name, delta):
        pb = self.arm.pose.bones[name]
        pb.location = Vector((self.rest[name].T @ np.asarray(delta, float)).tolist())
        self.touched.add((name, "location"))

    def world(self, name, R3, pos):
        """Parentless control bone -> world matrix."""
        D = np.eye(4)
        D[:3, :3], D[:3, 3] = R3, pos
        B = np.linalg.inv(self.rest4[name]) @ D
        pb = self.arm.pose.bones[name]
        m = Matrix(B.tolist())
        pb.location = m.to_translation()
        pb.rotation_quaternion = m.to_quaternion()
        self.touched.update({(name, "location"), (name, "rotation_quaternion")})

    def apply(self, p):
        self.touched = set()
        yaw = float(p["root_yaw"][0])
        Rr = rot_matrix(0, 0, yaw)
        rp = p["root_pos"]
        W = lambda v: Rr @ np.asarray(v, float) + rp          # character -> world point
        D = lambda v: Rr @ np.asarray(v, float)                # direction
        self.loc("root", rp)
        self.fk("root", (0, yaw, 0))
        self.loc("hips", p["hips_pos"])
        for b in ("hips", "spine", "chest", "neck", "head"):
            self.fk(b, p[b])
        self.fk("clav.L", p["clavL"] * V(1, 1, -1))     # +roll = shrug up on both sides
        self.fk("clav.R", p["clavR"] * V(1, -1, 1))
        self.local_x("jaw", -float(p["jaw"][0]))            # bone X points to the character's right: negative opens
        self.local_x("ear.L", float(p["ears"][0]))
        self.local_x("ear.R", float(p["ears"][1]))
        for S in ("L", "R"):
            self.local_y("lid." + S, -58.0 * float(np.clip(p["blink"][0], 0, 1)))
        bw, sn = float(np.clip(p["brow"][0], 0, 1)), float(np.clip(p["snarl"][0], 0, 1))
        for S, s in (("L", 1), ("R", -1)):
            self.fk("eye." + S, (-float(p["gaze"][1]), float(p["gaze"][0]), 0))
            self.loc("brow." + S, V(-0.005 * s, -0.003, -0.012) * bw)       # down and in
            self.fk("brow." + S, (6 * bw, 0, -16 * s * bw))                # inner end dips
            self.loc("snarl." + S, V(0.004 * s, 0.004, 0.016) * sn)         # upper lip lifts off the canines
            self.fk("snarl." + S, (-8 * sn, 0, 10 * s * sn))
        # right hand + bat
        bx, fy, nz = frame(p["bat"], p["fwdR"])
        wristR = p["grip"] - fy * PALM_F - nz * PALM_Z
        self.world("ik_hand.R", Rr @ np.stack([bx, fy, nz], 1), W(wristR))
        self.world("pole_elbow.R", np.eye(3), W(p["poleR"]))
        # left hand: free, or gripping the handle below the right hand
        y = unit(p["fwdL"])
        z = unit(p["palmL"] - y * (y @ p["palmL"]))
        free_R, free_p = np.stack([np.cross(y, z), y, z], 1), p["handL"]
        gx, gy, gz = frame(-unit(p["bat"]), p["fwdLg"])
        grip_p = (p["grip"] - unit(p["bat"]) * 0.095) - gy * PALM_F * GAUNT - gz * (PALM_Z * GAUNT + 0.006)
        g = float(np.clip(p["lgrip"][0], 0, 1))
        g = g * g * (3 - 2 * g)
        qa = Matrix(free_R.tolist()).to_quaternion()
        qb = Matrix(np.stack([gx, gy, gz], 1).tolist()).to_quaternion()
        Rl = np.array(qa.slerp(qb, g).to_matrix())
        self.world("ik_hand.L", Rr @ Rl, W(free_p * (1 - g) + grip_p * g))
        self.world("pole_elbow.L", np.eye(3), W(p["poleL"]))
        fw = float(p["fw"][0]) > 0.5                       # feet given in world space (planted steps)
        for S, s in (("L", 1), ("R", -1)):
            fy_ = float(p["yaw" + S][0]) + (0.0 if fw else yaw)
            pitch = float(p["pitch" + S][0])
            Rf = rot_matrix(0, 0, fy_) @ rot_matrix(pitch, 0, 0) @ self.rest["foot." + S]
            pos = (np.asarray(p["foot" + S], float) if fw else W(p["foot" + S])) + V(0, 0, 0.0007 * abs(pitch))
            self.world("ik_foot." + S, Rf, pos)
            kyaw = 0.5 * (fy_ + yaw) if fw else fy_
            knee = pos + rot_matrix(0, 0, kyaw) @ V(0.03 * s, -0.8, 0.45)
            self.world("pole_knee." + S, np.eye(3), knee)
            curl = float(p["curl" + S][0])
            for i, nm in enumerate(FINGERS):
                c = curl * (1.0 + 0.08 * i)
                self.local_x(f"{nm}1.{S}", c)
                self.local_x(f"{nm}2.{S}", c * 1.05)
            self.local_x(f"thumb1.{S}", curl * 0.45)
            self.local_x(f"thumb2.{S}", curl * 0.6)

    def to_rest(self):
        """Bind pose (the A-pose): every animated channel back to identity."""
        for name, path in self.touched:
            pb = self.arm.pose.bones[name]
            if path == "location":
                pb.location = (0, 0, 0)
            else:
                pb.rotation_quaternion = (1, 0, 0, 0)

    def key(self, f):
        for name, path in self.touched:
            self.arm.pose.bones[name].keyframe_insert(path, frame=f)


def author(arm):
    """Bake all clips onto one timeline. Returns {clip: [start_s, end_s]} (seconds in the exported animation)."""
    bk = Baker(arm)
    arm.animation_data_create()
    act = bpy.data.actions.new("TigerAll")
    arm.animation_data.action = act
    scene = bpy.context.scene
    scene.render.fps = FPS
    clips, f = {}, 0
    table = [("APose", None, 1.0), ("Idle", idle, 6.0), ("Walk", walk, 1.0), ("Run", run, 0.64), ("Fall", fall, 0.8), ("Carry", carry, 2.4)]
    for name, make in (("Taunt", taunt_fn), ("GauntletCheck", gauntlet_fn), ("ShoulderRest", shoulder_fn), ("Swing", swing_fn),
                       ("HeavySmash", smash_fn), ("SignaturePose", poster_fn), ("GroundSlam", lambda: smash_fn(True)), ("GauntletBlast", blast_fn),
                       ("Swing2", swing2_fn), ("Jump", jump_fn), ("Land", land_fn)):
        table.append((name,) + make())
    bk.apply(N)
    for name, func, d in table:
        n = int(round(d * FPS))
        start = f
        for i in range(n + 1):
            if func is None:
                bk.to_rest()
            else:
                bk.apply(func(i / FPS))
            bk.key(f)
            f += 1
        clips[name] = [start / FPS, (f - 1) / FPS]
        f += 10
    scene.frame_start, scene.frame_end = 0, f - 11
    for fc in _fcurves(act):
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
    scene.frame_set(0)
    return clips


def _fcurves(act):
    if hasattr(act, "fcurves") and len(getattr(act, "fcurves", [])):
        return list(act.fcurves)
    out = []
    for layer in getattr(act, "layers", []):
        for strip in layer.strips:
            for cb in strip.channelbags:
                out.extend(cb.fcurves)
    return out
