# DynamicPlants

Procedural plants for game worlds, in the browser (three.js r160, no build step): trees, bushes, flowers, grass and underwater plants. Every tab also has a 2D sprite mode.

- **Trees & Bushes:** space colonization, 3D L-systems and recursive (EZ-Tree-style) branching; palms and succulents. Pipe-model radii, leaf cards or a puffed canopy, seasons, and 14 bark styles with parallax relief.
- **Flowers, Grass, Underwater:** variant meshes scattered as instances. Grass has Bezier blades, Voronoi clumps and an optional textured ground plane with parallax.
- **Wind:** a shared Wind v2 shader with gusts, bend, flutter, cursor push and snow. Exported as `wind_vertex.glsl`.
- **LODs:** each level regenerates the plant at lower detail; the last level is an impostor or tuft cards.
- **Export:** a `.zip` with GLB (all LODs), optional per-LOD GLBs, `instances.json`, a merged patch, a sprite sheet, and parallax texture sets (albedo, OpenGL normal, 16-bit height, AO, roughness) plus the shader snippets and a `manifest.json`.

## Layout

- `js/core/` — pure-JS generators. No three.js, no DOM.
- `js/app/` — viewport, shading (wind + parallax), bakers, export and panels.
- `js/app/tabs/` — one file per tab. Each exports `{ panel, presets, build }`.

## Self-test

Open the page with `?selftest`, or run `await __foundry.selfTest()` in the console. It builds every preset and its LOD chain, then checks the data that engines rely on.

Bark and grass-ground textures use the per-texel method from [Parallax Texture Generator](../parallax-texture-generator/).
