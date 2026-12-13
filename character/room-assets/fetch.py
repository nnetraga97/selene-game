"""Download Poly Haven (CC0) models as glTF with 1k or 2k textures into src/<id>/.  usage: fetch.py [res] id..."""
import json, os, sys, urllib.request, concurrent.futures as cf
HERE = os.path.dirname(os.path.abspath(__file__))
def get(url, path=None):
    req = urllib.request.Request(url, headers={"User-Agent": "asset-fetch"})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
    if path:
        os.makedirs(os.path.dirname(path), exist_ok=True); open(path, "wb").write(data)
    return data
def model(aid, res):
    out = os.path.join(HERE, "src", aid)
    if os.path.exists(os.path.join(out, "done")): return aid, "cached"
    files = json.loads(get(f"https://api.polyhaven.com/files/{aid}"))
    g = files["gltf"].get(res) or files["gltf"][sorted(files["gltf"])[0]]
    g = g["gltf"]
    get(g["url"], os.path.join(out, aid + ".gltf"))
    for rel, inc in g.get("include", {}).items(): get(inc["url"], os.path.join(out, rel))
    open(os.path.join(out, "done"), "w").write(res)
    return aid, "ok"
if __name__ == "__main__":
    res = sys.argv[1]; ids = sys.argv[2:]
    with cf.ThreadPoolExecutor(8) as ex:
        for f in cf.as_completed([ex.submit(model, a, res) for a in ids]):
            try: print(*f.result())
            except Exception as e: print("FAIL", e)
