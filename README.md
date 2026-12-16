# DynamicPlants

Procedural plants for game worlds, in the browser (three.js r160, no build step): trees, bushes, flowers, grass and underwater plants. Every tab also has a 2D sprite mode.

- **Trees & Bushes:** space colonization, 3D L-systems, recursive (EZ-Tree-style) and whorled branching; palms, succulents and ivy walls. Thick trunks (ancient, baobab, buttress, gnarled), limb collars, dead branches, surface roots, hollows and climbing ivy. Canopies as leaf cards, leafy branch cards, clumped shells, anime-painted clumps or a puffed canopy; seasons; 14 bark styles with parallax relief (full-resolution bark baked in a Web Worker). Grove preview of many trees of one preset.
- **Flowers, Grass, Underwater:** variant meshes scattered as instances, with an optional anime colour look. Grass has Bezier blades, Voronoi clumps, tussocks and an optional textured ground plane with ground-cover layers. The Underwater tab previews plants in FFT ocean water from [sea-state-ocean](https://github.com/dstewart3919/sea-state-ocean): caustics, absorption, haze, Snell's window, sand and marine snow (preview only).
- **Wind:** a shared Wind v2 shader with gusts, bend, flutter, cursor push and snow. Exported as `wind_vertex.glsl`.
- **LODs:** each level regenerates the plant at lower detail; the last level is a 4-card or octahedral impostor, or tuft cards. Auto LOD previews distance switching with a dithered cross-fade.
- **Export:** a `.zip` with GLB (all LODs), optional per-LOD GLBs, `instances.json`, a merged patch, a sprite sheet, and parallax texture sets (albedo, OpenGL normal, 16-bit height, AO, roughness) plus leaf normal/translucency maps, shader snippets and a `manifest.json`. Materials are shared across LODs.

## Layout

- `js/core/` — pure-JS generators. No three.js, no DOM.
- `js/app/` — viewport, shading (wind + parallax), bakers, export and panels.
- `js/app/tabs/` — one file per tab. Each exports `{ panel, presets, build }`.

A ▦ Presets browser shows every preset of a tab as thumbnails.

## Self-test

Open the page with `?selftest`, or run `await __foundry.selfTest()` in the console. It builds every preset and its LOD chain, then checks the data that engines rely on.

Bark and grass-ground textures use the per-texel method from [Parallax Texture Generator](https://github.com/dstewart3919/dstewart3919.github.io); several techniques are re-implemented from [SmartCoreScene1](https://github.com/SamG-Coder/SmartCoreScene1) (MIT).
