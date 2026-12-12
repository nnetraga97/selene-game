"""Blender exports one long sampled animation; split it into named glTF clips in place."""
import json, struct
import numpy as np


def _prune_accessors(gltf):
    """Drop accessors nothing references (the original full-timeline animation accessors)."""
    used = set()
    for m in gltf.get("meshes", []):
        for pr in m["primitives"]:
            used.update(pr["attributes"].values())
            if "indices" in pr:
                used.add(pr["indices"])
            for tgt in pr.get("targets", []):
                used.update(tgt.values())
    for sk in gltf.get("skins", []):
        if "inverseBindMatrices" in sk:
            used.add(sk["inverseBindMatrices"])
    for an in gltf.get("animations", []):
        for sm in an["samplers"]:
            used.update((sm["input"], sm["output"]))
    order = sorted(used)
    remap = {old: new for new, old in enumerate(order)}
    gltf["accessors"] = [gltf["accessors"][i] for i in order]
    for m in gltf.get("meshes", []):
        for pr in m["primitives"]:
            pr["attributes"] = {k: remap[v] for k, v in pr["attributes"].items()}
            if "indices" in pr:
                pr["indices"] = remap[pr["indices"]]
    for sk in gltf.get("skins", []):
        if "inverseBindMatrices" in sk:
            sk["inverseBindMatrices"] = remap[sk["inverseBindMatrices"]]
    for an in gltf.get("animations", []):
        for sm in an["samplers"]:
            sm["input"], sm["output"] = remap[sm["input"]], remap[sm["output"]]


def split(path, clips):
    data = open(path, "rb").read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + jlen])
    boff = 20 + jlen
    blen = struct.unpack_from("<I", data, boff)[0]
    bin_ = bytearray(data[boff + 8:boff + 8 + blen])
    src = gltf["animations"][0]
    acc, bvs = gltf["accessors"], gltf["bufferViews"]
    ncomp = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}

    def read_times(i):
        a = acc[i]
        bv = bvs[a["bufferView"]]
        o = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(bytes(bin_[o:o + a["count"] * 4]), dtype="<f4")

    out = []
    for name, (t0, t1) in clips.items():
        new_in, samplers = {}, []
        for s in src["samplers"]:
            assert s.get("interpolation", "LINEAR") == "LINEAR"
            times = read_times(s["input"])
            idx = np.nonzero((times >= t0 - 1e-4) & (times <= t1 + 1e-4))[0]
            i0, n = int(idx[0]), len(idx)
            key = (s["input"], i0, n)
            if key not in new_in:
                t = (times[i0:i0 + n] - times[i0]).astype("<f4")
                while len(bin_) % 4:
                    bin_.append(0)
                bvs.append({"buffer": 0, "byteOffset": len(bin_), "byteLength": n * 4})
                bin_.extend(t.tobytes())
                acc.append({"bufferView": len(bvs) - 1, "componentType": 5126, "count": n, "type": "SCALAR", "min": [0.0], "max": [float(t[-1])]})
                new_in[key] = len(acc) - 1
            o = dict(acc[s["output"]])
            assert o["componentType"] == 5126
            o["byteOffset"] = o.get("byteOffset", 0) + i0 * ncomp[o["type"]] * 4
            o["count"] = n
            o.pop("min", None), o.pop("max", None)
            acc.append(o)
            samplers.append({"input": new_in[key], "output": len(acc) - 1, "interpolation": "LINEAR"})
        out.append({"name": name, "samplers": samplers, "channels": src["channels"]})
    gltf["animations"] = out
    _prune_accessors(gltf)
    gltf["buffers"][0]["byteLength"] = len(bin_)
    while len(bin_) % 4:
        bin_.append(0)
    gltf["buffers"][0]["byteLength"] = len(bin_)
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(bin_)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(bin_), 0x004E4942) + bytes(bin_))
    print("clips:", {c["name"]: len(c["channels"]) for c in out})
