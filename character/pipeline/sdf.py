"""Signed-distance modelling toolkit. All functions take p as (N,3) float arrays
and return (N,) distances. Blender axes: Z up, character faces -Y, left side is +X."""
import numpy as np


def V(*a):
    return np.array(a, dtype=np.float64)


def length(v):
    return np.sqrt((v * v).sum(-1))


def rot_matrix(rx=0.0, ry=0.0, rz=0.0):
    """Euler XYZ in degrees -> 3x3 (local -> world)."""
    rx, ry, rz = np.radians([rx, ry, rz])
    cx, sx, cy, sy, cz, sz = np.cos(rx), np.sin(rx), np.cos(ry), np.sin(ry), np.cos(rz), np.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Rz @ Ry @ Rx


def to_local(p, c, R=None):
    q = p - np.asarray(c, dtype=np.float64)
    return q if R is None else q @ R  # q @ R == R^T q per row


def sphere(p, c, r):
    return length(p - c) - r


def ellipsoid(p, c, r, R=None):
    q = to_local(p, c, R)
    r = np.asarray(r, dtype=np.float64)
    k0 = length(q / r)
    k1 = length(q / (r * r))
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)


def capsule(p, a, b, r):
    return round_cone(p, a, b, r, r)


def round_cone(p, a, b, r1, r2):
    a = np.asarray(a, dtype=np.float64)
    b = np.asarray(b, dtype=np.float64)
    pa = p - a
    ba = b - a
    h = np.clip((pa @ ba) / (ba @ ba), 0.0, 1.0)
    return length(pa - h[:, None] * ba) - (r1 + (r2 - r1) * h)


def box(p, c, half, rnd=0.0, R=None):
    q = np.abs(to_local(p, c, R)) - (np.asarray(half, dtype=np.float64) - rnd)
    return length(np.maximum(q, 0.0)) + np.minimum(q.max(-1), 0.0) - rnd


def cylinder(p, a, b, r, rnd=0.0):
    a = np.asarray(a, dtype=np.float64)
    b = np.asarray(b, dtype=np.float64)
    ba = b - a
    L = np.sqrt(ba @ ba)
    ax = ba / L
    pa = p - a
    t = pa @ ax
    rad = length(pa - t[:, None] * ax)
    d = np.stack([rad - (r - rnd), np.abs(t - L / 2) - (L / 2 - rnd)], -1)
    return length(np.maximum(d, 0.0)) + np.minimum(d.max(-1), 0.0) - rnd


def torus(p, c, R_major, r_minor, R=None):
    q = to_local(p, c, R)
    k = np.sqrt(q[:, 0] ** 2 + q[:, 1] ** 2) - R_major
    return np.sqrt(k * k + q[:, 2] ** 2) - r_minor


def plane(p, c, n):
    n = np.asarray(n, dtype=np.float64)
    n = n / np.sqrt(n @ n)
    return (p - c) @ n


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b + (a - b) * h - k * h * (1.0 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def union(k, *ds):
    out = ds[0]
    for d in ds[1:]:
        out = smin(out, d, k)
    return out


def subtract(a, b, k=0.0):
    return smax(a, -b, k)


def shell(d, t):
    return np.abs(d) - t


def mirror_x(p):
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    return q


def noise3(p, freq=1.0, seed=0):
    """Cheap smooth pseudo-noise in [-1,1] from summed sines."""
    rng = np.random.RandomState(seed)
    out = np.zeros(len(p))
    amp, tot = 1.0, 0.0
    for o in range(4):
        d = rng.normal(size=(3, 3))
        ph = rng.uniform(0, 6.28, 3)
        q = (p * freq * (1.9 ** o)) @ d.T + ph
        out += amp * np.sin(q[:, 0]) * np.sin(q[:, 1] + 1.3 * np.sin(q[:, 2]))
        tot += amp
        amp *= 0.5
    return out / tot
