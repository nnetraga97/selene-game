# Tiger character

A rigged, animated, cel-shaded character built entirely from code with Blender's Python module, exported as one GLB.

- `out/tiger.glb` — the asset: 32 separate skinned meshes (head, jaw, ears, fur ruff, eyes, eyelids, teeth, tongue, mouth interior, whiskers, jacket, shirt, pants, belt, boots, gauntlet, gems, right arm, wraps, bat, cable, canisters, bone charm, strap), a 79-bone skeleton, baked textures, and two clips: `Idle` (4 s loop, poster pose) and `HeavySmash` (5.5 s).
- `pipeline/` — the generator. Shapes are signed-distance fields meshed with marching cubes, textures are painted in object space and baked to UVs, skinning uses Blender's bone-heat weights, and animation is IK-driven poses baked at 30 fps.
- `viewer/` — a small three.js viewer: toon shading with ink outlines, orbit controls, clip playback, and the runtime secondary motion (`src/physics.js`: spring bones for ears, fur, jacket hem, collar and hanging props, plus a two-ended verlet rope for the cable).
- `preview/` — reference renders.

## Rebuild the asset

```
uv venv --python 3.13 .venv && uv pip install --python .venv/bin/python bpy numpy scipy scikit-image pillow
.venv/bin/python pipeline/build.py        # ~80 s, writes out/tiger.glb
```

## Run the viewer

```
cd viewer && npm install && npm run dev
```

Useful query parameters for checking work: `?view=poster|front|back|left|right`, `?anim=HeavySmash&t=3.0` (freeze at a time, physics pre-rolled), `?sheet=front,left,back`, `?nophys`, `?raw` (no toon shading).

## Jiggle bones

Bones driven at runtime rather than by keyframes: `ear.L/R`, `ruff.L/R`, `hemB.L/C/R`, `hemF.L/R`, `collar.L/R`, `canisters`, `charm`, `strap`, and the `cable00`–`cable09` chain (pinned to `cable_anchor` on the gauntlet). Any engine's spring-bone system can take these over.
