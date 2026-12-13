# Tiger character

A rigged, animated, cel-shaded character built entirely from code with Blender's Python module, exported as one GLB.

- `out/tiger.glb` — the asset: 34 separate skinned meshes (head, jaw, ears, fur ruff, eyes, eyelids, teeth, tongue, mouth interior, whiskers, jacket, shirt, pants, belt, boots, gauntlet, gems, right arm, upper arms, wraps, bat, cable, head wire, canisters, bone charm, strap), a 98-bone skeleton, baked textures, and nine clips that all start and end in the same neutral stance, so any one can follow any other: `APose` (bind pose), `Idle` (6 s loop), `Walk` (1 s in-place cycle), `Taunt` (roar), `GauntletCheck`, `ShoulderRest`, `Swing` (two-handed side swing), `HeavySmash` (5.5 s overhead smash) and `SignaturePose` (turns into the stance from the reference picture and back).
- `out/tiger.web.glb` — the same character for the web: about two-thirds of the triangles, meshopt-compressed (3.2 MB against 12.8 MB). The viewer loads this one; add `?full` to load the master.
- `pipeline/` — the generator. Shapes are signed-distance fields meshed with marching cubes, textures are painted in object space and baked to UVs, skinning uses Blender's bone-heat weights, and animation is IK-driven poses baked at 30 fps.
- `viewer/` — a small three.js viewer: toon shading with ink outlines, orbit controls, clip playback, and the runtime secondary motion (`src/physics.js`: spring bones for ears, fur, jacket hem, collar and hanging props, plus two-ended verlet ropes for the cable and head wire).
- `preview/` — reference renders (`hero`, `turnaround`, `actions`, `heavy-smash`, `poster-pose`, `face`).

## Rebuild the asset

```
uv venv --python 3.13 .venv && uv pip install --python .venv/bin/python bpy numpy scipy scikit-image pillow
.venv/bin/python pipeline/build.py        # ~2 min, writes out/tiger.glb (add --anim-only to re-bake just the clips, ~15 s)
cd viewer && npm install && npm run optimize  # writes out/tiger.web.glb
```

## Run the viewer

```
cd viewer && npm install && npm run dev
```

Useful query parameters for checking work: `?view=hero|front|back|left|right|poster`, `?anim=HeavySmash&t=3.0` (freeze at a time, physics pre-rolled), `?sheet=front,left,back`, `?nophys`, `?raw` (no toon shading), `?follow=head&rel&size=0.3` (close-up that tracks and turns with a bone), `?hide=Head,FurRuff` (hide meshes by name prefix), `?full` (master instead of the web build).

## Jiggle bones

Bones driven at runtime rather than by keyframes: `ear.L/R`, `ruff.L/R`, `hemB.L/C/R`, `hemF.L/R`, `collar.L/R`, `canisters`, `charm`, `strap`, the `cable00`–`cable13` chain (pinned to `cable_anchor` on the gauntlet) and the `wire00`–`wire05` chain (pinned to `wire_anchor` on the head). `armfix.L/R` are helper bones that follow each upper arm at half rotation so the jacket shoulders keep their volume; they are baked into the clips. Keyframed face bones: `jaw`, `lid.L/R` (blink, squint), `eye.L/R` (gaze), `brow.L/R` (glare) and `snarl.L/R` (upper lip). Any engine's spring-bone system can take these over.

## Destruction test room (playable)

`viewer/room.html` is a third-person sandbox built around the same GLB: an industrial bay full of props that break apart physically.

```
cd viewer && npm install && npm run dev     # http://127.0.0.1:5173/room.html
```

- **Physics**: Rapier (WASM) at a fixed 60 Hz with render interpolation; a kinematic capsule controller for the character.
- **Destruction** (`src/room/fracture.js`, `world.js`): every prop is an assembly of convex parts (planks, staves, hoops, panes). A hit frees the parts near the impact, shatters the ones that took the brunt by cutting their convex hulls with planes (grain-aware for wood, radial for glass), and leaves the rest standing as smaller rigid assemblies. Collisions do damage too, so thrown and falling objects break.
- **Combat** (`src/room/player.js`): hits are traced from the animated bat bone, so things break where the bat actually passes. Ground slam, gauntlet blast, and grab/throw. Red drums explode and chain.
- **Clips added for the game**: `Run`, `GroundSlam`, `GauntletBlast` (authored in `pipeline/anim.py`).
- **Look**: procedural PBR textures, sun through real window openings with shadows, swinging pendant lamps on ball joints, room-captured reflections, ambient occlusion, bloom. The character keeps its cel shading.
- **Controls**: WASD move, Shift sprint, Space jump, mouse look, LMB/J swing, RMB/K slam, Q blast, E grab/throw, R reset, M mute. Touch: left stick, right drag, on-screen buttons.
- `?q=low|high` forces a quality tier; otherwise it is chosen by device and steps down if frames run long.
- `node stage-room.mjs <quantised.glb>` after `npx vite build` writes a self-contained `dist-room/` for hosts that only serve html/js/json.
