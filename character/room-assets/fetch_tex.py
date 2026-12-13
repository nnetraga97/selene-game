"""Download Poly Haven (CC0) PBR texture sets (diff, nor_gl, arm[, disp]) as jpg into src_tex/<id>/.  usage: fetch_tex.py res id..."""
import json, os, sys, urllib.request, concurrent.futures as cf
HERE = os.path.dirname(os.path.abspath(__file__))
def get(url, path=None):
    req = urllib.request.Request(url, headers={"User-Agent": "asset-fetch"})
    with urllib.request.urlopen(req, timeout=180) as r: data = r.read()
    if path:
        os.makedirs(os.path.dirname(path), exist_ok=True); open(path, "wb").write(data)
    return data
def tex(aid, res):
    out = os.path.join(HERE, "src_tex", aid)
    if os.path.exists(os.path.join(out, "done")): return aid, "cached"
    files = json.loads(get(f"https://api.polyhaven.com/files/{aid}"))
    for key, name in (("Diffuse", "diff"), ("nor_gl", "nor"), ("arm", "arm"), ("Displacement", "disp")):
        if key not in files: continue
        f = files[key].get(res) or files[key]["1k"]
        f = f.get("jpg") or f.get("png")
        get(f["url"], os.path.join(out, name + os.path.splitext(f["url"])[1]))
    open(os.path.join(out, "done"), "w").write(res)
    return aid, "ok"
if __name__ == "__main__":
    res = sys.argv[1]
    with cf.ThreadPoolExecutor(8) as ex:
        for f in cf.as_completed([ex.submit(tex, a, res) for a in sys.argv[2:]]):
            try: print(*f.result())
            except Exception as e: print("FAIL", e)
