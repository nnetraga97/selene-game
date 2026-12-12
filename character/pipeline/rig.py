"""Armature, skin binding and IK controls."""
import bpy
import numpy as np
from mathutils import Matrix, Vector
from skeleton import bones, jp, J, mx, ARM_F, PALM_N, FACE_RADIUS
from meshing import activate


def build_armature():
    arm_data = bpy.data.armatures.new("TigerRig")
    arm = bpy.data.objects.new("Tiger", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    activate(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    table = bones()
    for name, head, tail, parent, deform, roll in table:
        b = eb.new(name)
        b.head, b.tail = Vector(head), Vector(tail)
        b.use_deform = deform
        if parent:
            b.parent = eb[parent]
        b.align_roll(Vector(roll))
    # IK controls (parentless copies so pose matrices are trivially rest^-1 * world)
    for S, s in (("L", 1), ("R", -1)):
        for src, ctl in (("hand." + S, "ik_hand." + S), ("foot." + S, "ik_foot." + S)):
            b = eb.new(ctl)
            b.head, b.tail, b.roll = eb[src].head.copy(), eb[src].tail.copy(), eb[src].roll
            b.use_deform = False
        for nm, pos in (("pole_elbow." + S, jp("elbow", s) + np.array([0, 0.4, 0])), ("pole_knee." + S, jp("knee", s) + np.array([0, -0.5, 0]))):
            b = eb.new(nm)
            b.head, b.tail = Vector(pos), Vector(pos + np.array([0, 0, 0.08]))
            b.use_deform = False
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    return arm


def add_ik(arm):
    def best_pole(pb, ctl, pole, tip_name):
        c = pb.constraints.new("IK")
        c.target, c.subtarget, c.chain_count = arm, ctl, 2
        c.pole_target, c.pole_subtarget = arm, pole
        rest_mid = np.array(arm.data.bones[pb.name].head_local)
        best = (1e9, 0)
        for ang in (-180, -90, 0, 90):
            c.pole_angle = np.radians(ang)
            bpy.context.view_layer.update()
            err = np.linalg.norm(np.array(pb.head) - rest_mid)
            if err < best[0]:
                best = (err, ang)
        c.pole_angle = np.radians(best[1])
        return best

    for S in ("L", "R"):
        r1 = best_pole(arm.pose.bones["forearm." + S], "ik_hand." + S, "pole_elbow." + S, "hand." + S)
        r2 = best_pole(arm.pose.bones["shin." + S], "ik_foot." + S, "pole_knee." + S, "foot." + S)
        print("pole", S, r1, r2)
        c = arm.pose.bones["armfix." + S].constraints.new("COPY_ROTATION")
        c.target, c.subtarget = arm, "upperarm." + S
        c.target_space = c.owner_space = "LOCAL"
        c.influence = 0.5
        for bone, ctl in (("hand." + S, "ik_hand." + S), ("foot." + S, "ik_foot." + S)):
            c = arm.pose.bones[bone].constraints.new("COPY_ROTATION")
            c.target, c.subtarget = arm, ctl
            c.target_space = c.owner_space = "WORLD"
    bpy.context.view_layer.update()


def _coords(ob):
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def _set_weights(ob, W):
    """W: {bone: (N,) array}"""
    ob.vertex_groups.clear()
    tot = sum(W.values())
    for bone, w in W.items():
        vg = ob.vertex_groups.new(name=bone)
        w = w / np.maximum(tot, 1e-9)
        for i in np.nonzero(w > 1e-4)[0]:
            vg.add([int(i)], float(w[i]), "REPLACE")


def _attach(ob, arm):
    ob.parent = arm
    m = ob.modifiers.new("Armature", "ARMATURE")
    m.object = arm


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bind_rigid(ob, arm, bone):
    _set_weights(ob, {bone: np.ones(len(ob.data.vertices))})
    _attach(ob, arm)


def bind_distance(ob, arm, names, power=4.0, smooth=8):
    co = _coords(ob)
    W = {}
    for nm in names:
        b = arm.data.bones[nm]
        a, c = np.array(b.head_local), np.array(b.tail_local)
        ba = c - a
        h = np.clip(((co - a) @ ba) / (ba @ ba), 0, 1)
        d = np.linalg.norm(co - a - h[:, None] * ba, axis=1)
        w = 1.0 / (d + 0.004) ** power
        if nm.endswith(".L"):
            w *= sstep(-0.03, 0.01, co[:, 0])
        elif nm.endswith(".R"):
            w *= sstep(0.03, -0.01, co[:, 0])
        W[nm] = w
    M = np.stack([W[n] for n in names], 1)
    M /= M.sum(1, keepdims=True)
    # laplacian smoothing over mesh edges
    ne = len(ob.data.edges)
    ed = np.empty(ne * 2, dtype=np.int64)
    ob.data.edges.foreach_get("vertices", ed)
    ed = ed.reshape(-1, 2)
    deg = np.bincount(ed.ravel(), minlength=len(co)).astype(float)[:, None]
    for _ in range(smooth):
        acc = np.zeros_like(M)
        np.add.at(acc, ed[:, 0], M[ed[:, 1]])
        np.add.at(acc, ed[:, 1], M[ed[:, 0]])
        M = 0.5 * M + 0.5 * acc / np.maximum(deg, 1)
    # keep 4 strongest
    idx = np.argsort(-M, 1)[:, 4:]
    np.put_along_axis(M, idx, 0.0, 1)
    _set_weights(ob, {n: M[:, i] for i, n in enumerate(names)})
    _attach(ob, arm)


def bind_auto(ob, arm, names):
    saved = {b.name: b.use_deform for b in arm.data.bones}
    for b in arm.data.bones:
        b.use_deform = b.name in names
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    ok = True
    try:
        bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    except Exception as e:
        print("auto weights exception", ob.name, e)
        ok = False
    for b in arm.data.bones:
        b.use_deform = saved[b.name]
    n_un = sum(1 for v in ob.data.vertices if not v.groups)
    if not ok or n_un > 0 or not ob.vertex_groups:
        print(f"  {ob.name}: bone-heat failed ({n_un} unweighted) -> distance weights")
        for m in list(ob.modifiers):
            ob.modifiers.remove(m)
        bind_distance(ob, arm, names)
    else:
        print(f"  {ob.name}: bone-heat ok")


def bind_custom(ob, arm, kind):
    co = _coords(ob)
    x, z = co[:, 0], co[:, 2]
    if kind == "head_neck":
        wh = sstep(1.56, 1.66, z)
        wc = 1 - sstep(1.49, 1.56, z)
        W = {"head": wh, "chest": wc, "neck": np.clip(1 - wh - wc, 0, 1)}
        for nm, rad in FACE_RADIUS.items():               # soft blobs of skin that follow the face controls
            for S, s in (("L", 1), ("R", -1)):
                c = np.array(arm.data.bones[f"{nm}.{S}"].head_local)
                w = np.exp(-(np.linalg.norm(co - c, axis=1) / rad) ** 2 * 2.2) * 0.95 * sstep(-0.012, 0.02, s * x)
                W[f"{nm}.{S}"] = W["head"] * w
                W["head"] = W["head"] * (1 - w)
    elif kind in ("ears", "ruff"):
        pre, lo, hi = ("ear", 0.0, 0.04) if kind == "ears" else ("ruff", 0.005, 0.075)
        W = {"head": np.zeros(len(co))}
        for S, m in (("L", x >= 0), ("R", x < 0)):
            b = arm.data.bones[f"{pre}.{S}"]
            a = np.array(b.head_local)
            d = np.array(b.tail_local) - a
            d /= np.linalg.norm(d)
            w = sstep(lo, hi, (co - a) @ d) * m
            W[b.name] = w
            W["head"] = W["head"] + (1 - w) * m
    else:
        raise ValueError(kind)
    _set_weights(ob, W)
    _attach(ob, arm)


def _edges(ob):
    ed = np.empty(len(ob.data.edges) * 2, dtype=np.int64)
    ob.data.edges.foreach_get("vertices", ed)
    return ed.reshape(-1, 2)


def shoulder_fix(ob, arm, smooth=6):
    """Hand part of the shoulder weights to the half-rotation helper bones and relax the result."""
    co = _coords(ob)
    names = [g.name for g in ob.vertex_groups] + ["armfix.L", "armfix.R"]
    col = {n: i for i, n in enumerate(names)}
    M = np.zeros((len(co), len(names)))
    for v in ob.data.vertices:
        for g in v.groups:
            M[v.index, g.group] = g.weight
    M /= np.maximum(M.sum(1, keepdims=True), 1e-9)
    near = np.zeros(len(co))
    for S, s in (("L", 1), ("R", -1)):
        sh = np.array(arm.data.bones["upperarm." + S].head_local)
        g = (1 - sstep(0.07, 0.24, np.linalg.norm(co - sh, axis=1))) * sstep(-0.02, 0.04, s * co[:, 0])
        near = np.maximum(near, 1 - sstep(0.2, 0.34, np.linalg.norm(co - sh, axis=1)))
        for src, k in (("upperarm." + S, 0.9), ("clav." + S, 0.55), ("chest", 0.3)):
            if src in col:
                t = k * g * M[:, col[src]]
                M[:, col[src]] -= t
                M[:, col["armfix." + S]] += t
    ed = _edges(ob)
    deg = np.bincount(ed.ravel(), minlength=len(co)).astype(float)[:, None]
    for _ in range(smooth):
        acc = np.zeros_like(M)
        np.add.at(acc, ed[:, 0], M[ed[:, 1]])
        np.add.at(acc, ed[:, 1], M[ed[:, 0]])
        S_ = 0.5 * M + 0.5 * acc / np.maximum(deg, 1)
        M = M + near[:, None] * (S_ - M)
    idx = np.argsort(-M, 1)[:, 4:]
    np.put_along_axis(M, idx, 0.0, 1)
    _set_weights(ob, {n: M[:, i] for i, n in enumerate(names)})


CUSTOM = {"head_neck", "ears", "ruff"}


def bind_all(parts, arm):
    for name, (ob, binding) in parts.items():
        if binding is None:
            _attach(ob, arm)          # weights assigned at build time
        elif isinstance(binding, list):
            bind_auto(ob, arm, binding)
            if "upperarm.L" in binding:
                shoulder_fix(ob, arm)
        elif binding in CUSTOM:
            bind_custom(ob, arm, binding)
        else:
            bind_rigid(ob, arm, binding)
