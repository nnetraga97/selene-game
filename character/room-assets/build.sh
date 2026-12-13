#!/bin/sh
# Rebuild the room's web assets into ../out/room:  ./build.sh [props|room|all] [extra room.py args]
# Needs Blender's Python module (bpy) and the Poly Haven sources fetched by fetch.py / fetch_tex.py.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); PY=${BLENDER_PYTHON:-/opt/bl/.venv/bin/python}
WORK=${WORK:-$HERE/build}; OUT=$HERE/../out/room; what=${1:-all}; [ $# -gt 0 ] && shift
mkdir -p "$WORK" "$OUT/tex"
if [ "$what" = props ] || [ "$what" = all ]; then
  "$PY" "$HERE/build_props.py" -- "$WORK" | grep -E "^(OK|FAIL)" || true
  (cd "$HERE/../viewer" && node pack.mjs "$WORK/props.raw.json" "$OUT/props.json")
fi
if [ "$what" = room ] || [ "$what" = all ]; then
  "$PY" "$HERE/room.py" -- "$WORK" "$@" | grep -E "^(lightmap|room ok)" || true
  (cd "$HERE/../viewer" && node pack.mjs "$WORK/room.raw.json" "$OUT/room.json")
fi
cp "$WORK"/tex/*.webp "$OUT/tex/"
du -sh "$OUT"
