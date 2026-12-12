"""SDF -> Blender mesh, UV unwrap, and position-space texture baking."""
import bpy
import bmesh
import numpy as np
from skimage import measure
from scipy import ndimage


def sdf_to_mesh(fn, bounds, voxel):
    lo, hi = np.asarray(bounds[0], float), np.asarray(bounds[1], float)
    n = np.maximum(((hi - lo) / voxel).astype(int) + 1, 4)
    xs = [lo[i] + voxel * np.arange(n[i]) for i in range(3)]
    vol = np.empty(n, dtype=np.float32)
    Y, Z = np.meshgrid(xs[1], xs[2], indexing="ij")
    yz = np.stack([Y.ravel(), Z.ravel()], -1)
    step = max(1, int(2_000_000 // len(yz)))
    for i0 in range(0, n[0], step):
        xi = xs[0][i0:i0 + step]
        p = np.empty((len(xi), len(yz), 3))
        p[:, :, 0] = xi[:, None]
        p[:, :, 1:] = yz[None]
        vol[i0:i0 + step] = fn(p.reshape(-1, 3)).reshape(len(xi), n[1], n[2])
    # pad so surfaces touching the bounds still close
    vol = np.pad(vol, 1, constant_values=1.0)
    verts, faces, _, _ = measure.marching_cubes(vol, 0.0, spacing=(voxel,) * 3)
    verts = verts + lo - voxel
    return verts, faces


def make_object(name, verts, faces, tris=None, smooth_iters=2, collection=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], faces.tolist())
    me.update()
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    for _ in range(smooth_iters):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(me)
    bm.free()
    if tris and len(me.polygons) > tris:
        m = ob.modifiers.new("dec", "DECIMATE")
        m.ratio = tris / len(me.polygons)
        apply_modifiers(ob)
    ob.data.validate()
    for poly in ob.data.polygons:
        poly.use_smooth = True
    return ob


def sdf_object(name, fn, bounds, voxel, tris=None, smooth_iters=2):
    v, f = sdf_to_mesh(fn, bounds, voxel)
    return make_object(name, v, f, tris, smooth_iters)


def activate(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def apply_modifiers(ob):
    activate(ob)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def unwrap(ob, angle=66.0, margin=0.004):
    activate(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=np.radians(angle), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_position_texture(ob, color_fn, size=1024, name=None):
    """Rasterise the UV layout, evaluate color_fn(pos, normal)->(N,3 or 4) sRGB 0..1 per texel."""
    me = ob.data
    me.calc_loop_triangles()
    nl = len(me.loops)
    uv = np.empty(nl * 2)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    nv = len(me.vertices)
    co = np.empty(nv * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    no = np.empty(nv * 3)
    me.vertices.foreach_get("normal", no)
    no = no.reshape(-1, 3)
    nt = len(me.loop_triangles)
    tl = np.empty(nt * 3, dtype=np.int32)
    me.loop_triangles.foreach_get("loops", tl)
    tl = tl.reshape(-1, 3)
    tv = np.empty(nt * 3, dtype=np.int32)
    me.loop_triangles.foreach_get("vertices", tv)
    tv = tv.reshape(-1, 3)

    pos = np.zeros((size, size, 3))
    nor = np.zeros((size, size, 3))
    mask = np.zeros((size, size), dtype=bool)
    U = uv[tl] * size  # (nt,3,2)
    for t in range(nt):
        a, b, c = U[t]
        x0 = max(int(np.floor(min(a[0], b[0], c[0]))), 0)
        x1 = min(int(np.ceil(max(a[0], b[0], c[0]))), size - 1)
        y0 = max(int(np.floor(min(a[1], b[1], c[1]))), 0)
        y1 = min(int(np.ceil(max(a[1], b[1], c[1]))), size - 1)
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-12:
            continue
        w0 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / den
        w1 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / den
        w2 = 1 - w0 - w1
        e = -0.02
        inside = (w0 >= e) & (w1 >= e) & (w2 >= e)
        if not inside.any():
            continue
        iy, ix = np.nonzero(inside)
        W = np.stack([w0[iy, ix], w1[iy, ix], w2[iy, ix]], -1)
        pos[iy + y0, ix + x0] = W @ co[tv[t]]
        nor[iy + y0, ix + x0] = W @ no[tv[t]]
        mask[iy + y0, ix + x0] = True

    iy, ix = np.nonzero(mask)
    n = nor[iy, ix]
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    col = np.asarray(color_fn(pos[iy, ix], n))
    img = np.zeros((size, size, 4), dtype=np.float32)
    img[..., 3] = 1.0
    img[iy, ix, :col.shape[1]] = col
    # dilate into empty texels so seams don't bleed black
    idx = ndimage.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    img = img[idx[0], idx[1]]
    image = bpy.data.images.new(name or ob.name + "_tex", size, size, alpha=False)
    image.pixels.foreach_set(img.ravel())
    image.pack()
    return image


def image_material(name, image=None, color=(0.8, 0.8, 0.8), rough=0.8, emission=None, double=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    if image is not None:
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    mat.use_backface_culling = not double
    return mat


def srgb(hexstr):
    h = hexstr.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)])


def lin(hexstr):
    c = srgb(hexstr)
    return tuple(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4))
