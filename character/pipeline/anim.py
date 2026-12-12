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


# ------------------------------------------------------------------ poses
POSTER = pose(
    hips_pos=(-0.025, 0.0, -0.012), hips=(0, -6, 0), spine=(2, 8, 0), chest=(-3, 10, 0), neck=(4, 30, 0), head=(6, 42, 0),
    grip=(-0.375, 0.085, 0.90), bat=(-0.62, 0.42, -0.66), fwdR=(0.42, -0.1, -0.9), poleR=(-0.8, 0.7, 1.15),
    handL=(0.335, 0.07, 1.035), fwdL=(-0.32, -0.12, -0.94), palmL=(-0.35, -0.93, 0.0), poleL=(0.75, 0.75, 1.25),
    footL=(0.15, 0.02, 0.11), footR=(-0.12, 0.05, 0.11), yawL=22, yawR=-14, curlL=22, clavL=(0, 0, 6),
)


def idle(t, dur):
    w = 2 * np.pi * t / dur
    br = np.sin(w)
    p = blend(POSTER, POSTER, 0)
    p["chest"] = POSTER["chest"] + V(-1.6 * br, 1.0 * np.sin(w + 1.0), 0)
    p["spine"] = POSTER["spine"] + V(-0.8 * br, 0, 0)
    p["hips_pos"] = POSTER["hips_pos"] + V(0.004 * np.sin(w + 0.6), 0, -0.004 * (0.5 + 0.5 * br))
    p["head"] = POSTER["head"] + V(1.5 * np.sin(w + 2.0), 3.0 * np.sin(w * 1 + 0.4), 1.2 * np.sin(w))
    p["neck"] = POSTER["neck"] + V(0.8 * br, 1.0 * np.sin(w + 0.4), 0)
    p["clavL"] = POSTER["clavL"] + V(0, 0, 1.5 * br)
    p["clavR"] = V(0, 0, 1.5 * br)
    p["grip"] = POSTER["grip"] + V(0.004 * np.sin(w + 1), 0.006 * np.sin(w), 0.006 * br)
    p["bat"] = POSTER["bat"] + V(0, 0.05 * np.sin(w + 0.8), 0.04 * np.sin(w))
    p["handL"] = POSTER["handL"] + V(0.003 * br, 0, 0.005 * br)
    p["curlL"] = POSTER["curlL"] + 6 * np.sin(w * 2)
    tw = max(0.0, np.sin(w * 1 - 1.2)) ** 24                      # ear flick once per loop
    p["ears"] = V(-22 * tw, -8 * tw)
    p["jaw"] = V(1.5 + 1.5 * br)
    p["blink"] = V(max(np.exp(-((t - 1.1) / 0.055) ** 2), np.exp(-((t - 3.0) / 0.055) ** 2), np.exp(-((t - 3.22) / 0.05) ** 2)))
    dart = 1 / (1 + np.exp(-(t - 1.15) / 0.03)) - 1 / (1 + np.exp(-(t - 3.05) / 0.03))   # eyes flick back toward the viewer between blinks
    p["gaze"] = V(4 + 14 * dart, 2 * np.sin(w + 0.5))
    p["brow"] = V(0.25 + 0.12 * dart)
    return p


def smash_fn():
    P = POSTER
    look = blend(P, pose(**{k: v for k, v in dict(
        hips_pos=(-0.02, 0.0, -0.06), hips=(4, -4, 0), spine=(6, 14, 0), chest=(2, 20, 0), neck=(2, 40, 0), head=(10, 52, 0),
        grip=(-0.40, 0.12, 0.93), bat=(-0.5, 0.55, -0.62), fwdR=(0.42, -0.1, -0.9), poleR=(-0.8, 0.7, 1.15),
        handL=(0.36, 0.1, 1.08), fwdL=(-0.3, -0.2, -0.9), palmL=(-0.35, -0.93, 0.0), poleL=(0.75, 0.75, 1.25),
        footL=(0.15, 0.02, 0.11), footR=(-0.12, 0.05, 0.11), yawL=22, yawR=-14, curlL=75, jaw=10, clavL=(0, 0, 10)).items()}), 1.0)
    ready = pose(
        root_yaw=180, hips_pos=(0.0, 0.03, -0.10), hips=(6, -18, 0), spine=(6, -6, 0), chest=(4, -8, 0), neck=(-4, 10, 0), head=(-2, 14, 0),
        grip=(-0.10, -0.33, 1.22), bat=(0.25, -0.2, 0.95), fwdR=(0.35, -0.9, -0.1), poleR=(-0.75, 0.2, 0.95),
        lgrip=1, fwdLg=(-0.5, -0.8, -0.1), poleL=(0.75, 0.25, 1.0),
        footL=(0.17, -0.2, 0.11), footR=(-0.2, 0.24, 0.11), yawL=8, yawR=-55, curlL=72, jaw=6, ears=(-10, -10),
    )
    wind = pose(
        root_yaw=180, root_pos=(0, 0.0, 0), hips_pos=(-0.02, 0.12, -0.07), hips=(-8, -22, 0), spine=(-10, -14, 0), chest=(-12, -20, 0), neck=(6, 12, 0), head=(10, 10, 0),
        grip=(-0.22, 0.24, 1.82), bat=(0.12, 0.8, -0.58), fwdR=(0.0, 0.45, 0.9), poleR=(-0.95, -0.25, 1.75),
        lgrip=1, fwdLg=(-0.25, 0.2, 0.95), poleL=(0.95, -0.3, 1.75),
        footL=(0.17, -0.24, 0.11), footR=(-0.2, 0.26, 0.11), yawL=8, yawR=-55, curlL=72, jaw=30, ears=(-28, -28),
        clavL=(0, 0, 14), clavR=(0, 0, 14),
    )
    wind2 = blend(wind, pose(
        root_yaw=180, hips_pos=(-0.02, 0.16, -0.09), hips=(-10, -24, 0), spine=(-12, -16, 0), chest=(-15, -24, 0), neck=(8, 12, 0), head=(12, 10, 0),
        grip=(-0.23, 0.29, 1.79), bat=(0.14, 0.7, -0.7), fwdR=(0.0, 0.5, 0.87), poleR=(-0.95, -0.25, 1.75),
        lgrip=1, fwdLg=(-0.25, 0.25, 0.94), poleL=(0.95, -0.3, 1.75),
        footL=(0.17, -0.24, 0.11), footR=(-0.2, 0.26, 0.11), yawL=8, yawR=-55, curlL=72, jaw=34, ears=(-30, -30),
        clavL=(0, 0, 16), clavR=(0, 0, 16)), 1.0)
    mid = pose(
        root_yaw=180, root_pos=(0, 0.0, 0), hips_pos=(0.0, -0.10, -0.08), hips=(8, -6, 0), spine=(8, -2, 0), chest=(8, -2, 0), neck=(-8, 4, 0), head=(-10, 2, 0),
        grip=(-0.2, -0.30, 1.86), bat=(0.05, -0.4, 0.92), fwdR=(0.0, -0.85, -0.5), poleR=(-0.9, 0.0, 1.5),
        lgrip=1, fwdLg=(-0.3, -0.8, -0.5), poleL=(0.9, 0.0, 1.5),
        footL=(0.17, -0.34, 0.11), footR=(-0.2, 0.26, 0.11), yawL=6, yawR=-50, pitchR=18, curlL=72, jaw=36, ears=(-30, -30),
    )
    hit = pose(
        root_yaw=180, hips_pos=(0.0, -0.22, -0.26), hips=(22, 4, 0), spine=(16, 2, 0), chest=(14, 2, 0), neck=(-22, 0, 0), head=(-22, 0, 0),
        grip=(-0.03, -0.74, 1.06), bat=(0.0, -0.97, -0.22), fwdR=(0.05, -0.55, -0.83), poleR=(-0.8, 0.1, 1.1),
        lgrip=1, fwdLg=(-0.3, -0.5, -0.8), poleL=(0.8, 0.1, 1.1),
        footL=(0.18, -0.40, 0.11), footR=(-0.2, 0.3, 0.13), yawL=4, yawR=-45, pitchR=32, curlL=72, jaw=38, ears=(-30, -30),
    )
    hit2 = blend(hit, pose(
        root_yaw=180, hips_pos=(0.0, -0.20, -0.24), hips=(20, 4, 0), spine=(15, 2, 0), chest=(13, 2, 0), neck=(-24, 0, 0), head=(-26, 0, 0),
        grip=(-0.03, -0.72, 1.08), bat=(0.0, -0.975, -0.2), fwdR=(0.05, -0.55, -0.83), poleR=(-0.8, 0.1, 1.1),
        lgrip=1, fwdLg=(-0.3, -0.5, -0.8), poleL=(0.8, 0.1, 1.1),
        footL=(0.18, -0.40, 0.11), footR=(-0.2, 0.3, 0.13), yawL=4, yawR=-45, pitchR=30, curlL=72, jaw=22, ears=(-14, -14)), 1.0)
    rise = pose(
        root_yaw=250, hips_pos=(0.0, -0.04, -0.05), hips=(4, -4, 0), spine=(2, 4, 0), chest=(0, 4, 0), neck=(-2, -10, 0), head=(-4, -20, 0),
        grip=(-0.34, -0.14, 1.12), bat=(-0.35, 0.25, 0.9), fwdR=(0.1, -0.95, 0.2), poleR=(-0.8, 0.6, 1.0),
        handL=(0.36, -0.04, 1.0), fwdL=(-0.1, -0.3, -0.95), palmL=(-0.9, -0.3, 0.0), poleL=(0.8, 0.6, 1.2),
        footL=(0.15, -0.06, 0.11), footR=(-0.14, 0.1, 0.11), yawL=14, yawR=-24, curlL=30, jaw=4,
    )
    end = blend(P, P, 0)
    end["root_yaw"] = V(360)
    base = timeline([
        (0.00, P, "io"), (0.55, look, "io"), (0.95, look, "io"),
        (1.45, ready, "io"), (1.70, ready, "io"),
        (2.20, wind, "out"), (2.85, wind2, "lin"),
        (2.96, mid, "in"), (3.03, hit, "lin"), (3.22, hit2, "back"), (3.75, hit2, "io"),
        (4.45, rise, "io"), (5.30, end, "io"), (5.50, end, "io"),
    ])
    # Feet are planted in world space and only move during explicit steps: (t0, t1, xy, yaw, lift)
    A = 0.11
    steps = {
        "R": [(0.98, 1.24, (0.20, -0.24), 125, 0.10), (3.85, 4.30, (0.10, -0.02), 300, 0.07), (4.85, 5.2, (-0.12, 0.05), 346, 0.05)],
        "L": [(1.20, 1.46, (-0.17, 0.20), 188, 0.09), (2.84, 3.01, (-0.18, 0.42), 184, 0.07), (4.32, 4.80, (0.15, 0.02), 382, 0.08)],
    }
    start = {"L": ((0.15, 0.02), 22.0), "R": ((-0.12, 0.05), -14.0)}

    def foot(S, t):
        xy, yw, z = np.array(start[S][0], float), float(start[S][1]), A
        for t0, t1, txy, tyaw, lift in steps[S]:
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

    def fn(t):
        p = dict(base(t))
        for S in ("L", "R"):
            pos, yw = foot(S, t)
            p["foot" + S], p["yaw" + S] = pos, V(yw)
        p["fw"] = V(1)
        squint = np.clip((t - 1.5) / 0.5, 0, 1) * np.clip((4.0 - t) / 0.5, 0, 1)
        p["blink"] = V(max(0.42 * squint, np.exp(-((t - 0.3) / 0.06) ** 2), np.exp(-((t - 4.7) / 0.06) ** 2)))
        env = lambda a, b, c, d: float(np.clip((t - a) / (b - a), 0, 1) * np.clip((d - t) / (d - c), 0, 1))
        p["gaze"] = V(4 + 18 * env(0.3, 0.42, 0.95, 1.2), -6 * env(1.5, 1.8, 2.9, 3.0) + 8 * env(2.96, 3.03, 3.7, 4.2))  # eyes lead the head turn, then stay on the target
        p["brow"] = V(0.25 + 0.75 * env(0.35, 0.6, 3.9, 4.6))
        p["snarl"] = V(0.25 * env(0.4, 0.7, 1.5, 1.9) + env(1.9, 2.3, 3.7, 4.3))
        return p
    return fn, 5.5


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
    fn, dur = smash_fn()
    for name, func, d in (("Idle", lambda t: idle(t, 4.0), 4.0), ("HeavySmash", fn, dur)):
        n = int(round(d * FPS))
        start = f
        for i in range(n + 1):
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
