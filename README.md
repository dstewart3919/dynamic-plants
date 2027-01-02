# DynamicPlants

Procedural plants for game worlds, in the browser (three.js r160, no build step): trees, bushes, flowers, grass, underwater and alien plants, ferns, mushrooms, moss, crops, tropical plants, climbers and single leaves. Every tab also has a 2D sprite mode.

- **Trees & Bushes:** space colonization, 3D L-systems, recursive (EZ-Tree-style), whorled and Weber & Penn (1995) branching with 20 species; palms, succulents and ivy walls. A random tree genome, age and a season slider; stumps and fallen logs as props. Thick trunks (ancient, baobab, buttress, gnarled), limbs joined into their parent as one surface, dead branches, branching surface roots, hollows and climbing ivy. Canopies as leaf cards (painted or procedural leaves with grown veins), leafy branch cards, clumped shells, anime-painted clumps or a puffed canopy; 16 bark styles with parallax relief (full-resolution bark baked in a Web Worker). Grove preview of many trees of one preset.
- **Flowers, Grass, Underwater:** variant meshes scattered as instances, with an optional anime colour look. Grass has Bezier blades, Voronoi clumps, tussocks and an optional textured ground plane with ground-cover layers. The Underwater tab previews plants in FFT ocean water from [sea-state-ocean](https://github.com/dstewart3919/sea-state-ocean): caustics, absorption, haze, Snell's window, sand and marine snow (preview only). Underwater plants and flowers can glow (bioluminescence, exported as `_GLOW`).
- **Alien:** 473 families of alien plants (trees, corals, blooms, fungi, floaters and stranger things) from [AstrobotanyJS](https://github.com/AdamJSturrock/AstrobotanyJS) by Adam Sturrock (MIT), bundled unmodified in `js/vendor/` and loaded when the tab opens. Pick a family and seed, or a planet that chooses the species and colours it for its star; life stage from sprout to mossy relic; glow; its own living motion (breathing, beating, waves) or our wind. Export adds `<name>_alive.glb`, that motion baked into a looping animation.
- **Mushrooms:** 48 species on the ground, a log, a stump or a trunk. Real gills, teeth and ridges up close and painted ones further away, pores, rings, sacks, net skirts, pitted morels, shelves, cups, corals and lion's mane. Painted skins with relief and a wet shine, light through thin caps, and an age slider from closed button to old, split cap; each one in a group has its own age.
- **Ferns, Moss, Crops, Tropical, Climbers, Leaves:** 111 species with leaves as real geometry. Design a leaf once on the Leaves tab and use it on trees, bushes and the other plants.
- **Close up:** sharper leaves, parallax between them, veins, twigs and fine bark fade in as you zoom, painted in the background so the zoom stays smooth. Double-tap to fly to a point.
- **Performance:** a triangle budget, leaf cards trimmed to the leaf, light shadows, simpler shading for far trees, and forests of up to 500 trees that pick their own detail. The Speed button measures a frame.
- **Produce:** 62 single fruits, vegetables, nuts and cones plus bunches, close up: painted skins with parallax, hairs and fibres when you zoom right in, and an inside that shows when cut. Chop into halves, slices, wedges, sticks or dice, or draw your own cuts. Crops, trees, palms and vines carry the same fruit; a detailed one takes over as you come near, and it can be knocked loose. Export adds ready-cut pieces and pictures of the inside.
- **Engine tree (export):** a skeleton (trunk, limbs, branches as bones, with a looping Sway clip) for Unity, Godot, Blender and Unreal, plus `dynamic_wind.json` for Unreal's Dynamic Wind; and real cut-out leaves instead of cards for Nanite. Both are off by default; `UNREAL.txt` in the zip has the steps. Not yet tried in the Unreal editor.
- **Growth:** 🌱 Grow plays any plant from sprout to full size as one smooth film (leaves, then flowers, then fruit that ripens), with a bar to pause, scrub or keep an age. The Growth slider at the top of every panel sets an age for good, and that is what gets exported.
- **Destruction:** slice a tree with a drawn line, tap to set off a small or large blast, or fell it from pre-cut pieces. The tree keeps swaying while you aim. Real cuts with rings and grain inside, torn breaks, crowns that crush when they land.
- **Season and weather:** fruit, nuts and cones in season, rain-wet bark with drips, falling leaves, limbs that sag under their weight and snow. Strong wind snaps limbs and strips leaves.
- **Trunk age:** one slider from a smooth sapling to a ribbed, burled veteran.
- **Save and share:** keep a plant in the browser, or copy a link that opens the same plant.
- **Wind:** a shared Wind v2 shader with gusts, bend, flutter, cursor push and snow. Exported as `wind_vertex.glsl`.
- **LODs:** each level regenerates the plant at lower detail; the last level is a 4-card or octahedral impostor, or tuft cards. Auto LOD previews distance switching with a dithered cross-fade.
- **Export:** a `.zip` with GLB (all LODs, optionally with our wind baked into a seamless blend-shape loop that any engine plays), optional per-LOD GLBs, collision capsules and hull, a shadow proxy, Pivot Painter-style wind data, `instances.json`, a merged patch, a sprite sheet, and parallax texture sets (albedo, OpenGL normal, 16-bit height, AO, roughness) plus leaf normal/translucency maps, shader snippets and a `manifest.json`. Materials are shared across LODs.
- **More exports:** chop sets (pre-cut pieces with collision, mass and break points in `chop.json`) and a species pack (several species sharing one leaf sheet and bark set).

## Flowers: smooth shading and textures

![Twelve of the thirty flowers](docs/flowers/textured-flowers.png)

- All 30 flowers are lit with true smooth normals, worked out from each petal's curve, and big petals have round edges.
- Each flower has one painted texture sheet: colour, normal, height, shade (AO), roughness and light-through. It covers petals, leaves, stem, centre and pollen, with its own markings (poppy blotch, pansy whiskers, lily spots, iris veins, crocus stripes).
- The sheet is made on the phone or computer, not downloaded: a small one at once, the full 1024 px one a moment later from a background worker. The panel section "Petal and leaf textures" has sliders for veins, creases, roughness, spots, stripes and the rest.
- One material and one draw call per variant, as before. Flowers far away use fewer triangles and no relief.
- Export: the GLB holds colour, normal and packed (shade, roughness) maps; each map is also a PNG in `textures/`, listed in `manifest.json`.

## Leaves: smooth shading and textures

![Monstera, banana, fern, corn, caladium, strawberry, calathea and ivy close up](docs/leaves/textured-leaves.png)

- Leaves built as real geometry (Ferns, Moss, Crops, Tropical, Climbers, Leaves) have smooth normals worked out from each leaf's curve, and a painted sheet per kind of leaf: colour, normal, height, shade, roughness and light-through, with true veins for that leaf shape.
- Wavy leaves have more rows near the camera, so their edges are no longer jagged. Far versions are as light as before.
- The maps are in the GLB and as PNGs in `textures/`.
- The live view keeps plant shapes in 8- and 16-bit numbers where that is enough (36 bytes a corner instead of 60; positions stay 32-bit). Exports are unchanged.
- Parallax (as on bark) was tried on leaves and petals and left out: 2.5 to 3 times the drawing time for almost the same picture.

## Close-up level
Come within about 30 cm of a flower, fern, crop or grass and the plants beside the camera are rebuilt: smooth petals and leaves, veins, folds, cells and pores, real hairs and pollen. Leaves and petals on tree and bush cards get the same skin. Keep zooming past the closest and super zoom takes over, down to atoms; zoom out and it all comes back the same way.

![A poppy, a lily and a strawberry leaf from 30 cm to 1 mm](docs/close-up/petals-and-leaves.png)

- It is loaded when you get there and dropped when you leave. From further away the picture, draw calls, shaders and textures are exactly those of a build without it, and its code is not even fetched.
- Only the one to three plants beside the camera are ever rebuilt (up to 70,000 triangles each), in the worker, and they grow out of the plain ones, so nothing jumps.
- The air stills as you come close, so what you look at holds still. A scale bar shows how close you are.
- Off switch: Trees → "Close-up detail". It is for viewing; exports are unchanged.
- Files: `js/core/fine.js` (smooth geometry, hairs; no three.js), `js/app/microglsl.js` (the surface), `js/app/macro.js` (what is near, swapping in and out).

## Super zoom
Press **🔬 Super zoom** and tap a leaf, the bark, a petal, a fruit, a stem, a cut or a mushroom. The camera flies up to that spot and keeps going: veins, skin cells, chloroplasts, proteins, chlorophyll, single atoms, the space inside an atom, and out into your plant again. Pinch, scroll, drag, double-tap or use the slider; **Back** or Esc returns to the plant.

![From an oak leaf to the inside of an atom](docs/super-zoom/leaf-to-atom.png)

- The dive starts from a photo of the spot you tapped, so the plant's own colours and veins are what you go into.
- Nothing below that is a picture. Each level is worked out per pixel when it comes into view, so it stays sharp at any depth.
- Worlds: leaf, grass blade or needle, stem, turning leaf, petal, fruit skin, bark, cut wood (slice the tree first), seaweed, mushroom, lichen. Corals are not in it yet.
- It is fetched only when the button is pressed, and the 3D view is not drawn while it is open. It is a viewer: nothing of it goes into an export.
- The method comes from the team's Infinite Zoom System. Files: `js/app/superzoom.js`, `js/app/superzoomworlds.js`.

## Layout

- `js/core/` — pure-JS generators. No three.js, no DOM.
- `js/app/` — viewport, shading (wind + parallax), bakers, export and panels.
- `js/app/tabs/` — one file per tab. Each exports `{ panel, presets, build }` (plus `ready` for a tab that loads a library first).

A ▦ Presets browser shows every preset of a tab as thumbnails.

## Self-test

Open the page with `?selftest`, or run `await __foundry.selfTest()` in the console. It builds every preset and its LOD chain, then checks the data that engines rely on.

## Cheaper leaves: options for game engines

On a phone a tree costs pixels, not triangles: leaf cards overlap, and every layer is shaded before the card knows which one is in front. The options below are for an engine that builds trees with `js/core` (no three.js, no DOM, so a worker can run it). All are off by default, and the same seed still gives the same tree.

**Overdraw test.** In the console, `await __foundry.overdraw()` builds eight plants, draws each from eight sides in software and reports how many leaf fragments are shaded per crown pixel. Give it settings to compare:

```js
await __foundry.overdraw({ b: { cullInner: 1 } });                          // before and after one option
await __foundry.overdraw({ presets: [['bushes', 'Hazel']], size: 1100 });   // other plants, closer
```

It counts fragments. It cannot tell you milliseconds on a real phone.

**`cullInner` (0–1): drop buried leaves.** Removes cards that sit deep in a dense crown, are hardly ever in front, and whose pixels other leaves cover. Thin crowns and hanging strands are left alone: of the eight test plants only the whorled spruce changes (26% fewer fragments, outline 0.4%, wood laid bare 0.9%). It needs `leafMask`, a small picture of what is painted in the leaf atlas.

```js
import { leafMask } from './js/core/crown.js';
const mask = leafMask(alpha, W);          // alpha: one byte per texel of the W × W leaf atlas, top row first
const tree = generateTree({ ...preset, cullInner: 1, leafMask: mask });   // tree.stats.buriedCards: how many went
```

![cullInner](docs/cheaper-leaves/cull.png)

**`leafOrder: true`: near leaves first.** Adds `leaves.leafOrder`, six index lists with the same triangles in a different order: nearest first for a camera on the +x, −x, +y, −y, +z, −z side of the tree. Depth testing then rejects much of what lies behind: 16–53% fewer fragments, 33% on average, same picture. `trimCards` sorts the lists again for the trimmed cards.

```js
const tree = generateTree({ ...preset, leafOrder: true });
// v: from the tree to the camera, in the tree's own space
const a = v.map(Math.abs), k = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2;
drawLeaves(tree.leaves.leafOrder[k * 2 + (v[k] < 0 ? 1 : 0)]);   // one index buffer per list
```

![layers shaded](docs/cheaper-leaves/layers.png)

**`shadowMesh: true`: a mesh for the sun's shadow pass.** Adds `shadow: { leaves, bark, area }`: solid leaf shapes instead of cards, so the pass needs no texture, no alpha test and shades no empty corners, plus simpler wood. Wind weights and pivots are included, so it sways with the tree. Needs `leafMask`. Fruit, ivy and roots are not in it.

```js
const tree = generateTree({ ...preset, shadowMesh: true, leafMask: mask });
if (tree.shadow) { drawDepth(tree.shadow.bark); if (tree.shadow.leaves) drawDepth(tree.shadow.leaves); }   // in place of bark and leaves, two-sided
await __foundry.overdraw({ shadow: true });     // measures it
```

It shades 50–68% fewer shadow fragments (palm: 20%) with 32–51% of the area of the trimmed cards (palm: 72%). The shadow's outline, with gaps under 30 cm filled, moves 1.1–3.5% in a map of 3 cm texels; moving the same cards by 1 cm changes it 0.9–3.7%. Inside the crown the specks of light fall in other places.

![shadow](docs/cheaper-leaves/shadow.png)

**`solidLeaves`: broad leaves as real geometry at LOD0.** The painted leaves of each card, cut out and lying exactly where the card does. Nothing is see-through, so draw them without alpha test or `discard`. Returns `null` for needles, small leaves and palm leaflets, where it would cost more than it saves.

```js
import { cellReport, solidLeaves } from './js/core/solidleaf.js';
const leaves = solidLeaves(tree.leaves, alpha, W) || trimmedCards;   // from the untrimmed cards; leaves.solid is true
cellReport(alpha, W);      // [{ painted: 0.17, cut: 0.39 }, …] per atlas cell: what is leaf, and what the trimmed card covers
```

Hazel, salal, azalea, holly and the rounded shrub shade 43–59% fewer fragments. They take 25–50 times the triangles (37,000–123,000 a plant), so it is for plants that fill the screen. Close up the outline differs by 0.8–2%, mostly because a card loses thin leaf edges to its smaller mip levels. In the tool: `solidLeaves: true`.

![solid leaves](docs/cheaper-leaves/solid.png)

**`packed: true`: smaller vertices.** Adds `packed: { bark, leaves }` beside the normal output: 16-bit positions and UVs with a scale and an offset, 8-bit normals, colours and wind, and 16-bit indices under 65,536 vertices. 56–59% less memory; positions stay within 0.1 mm. It saves memory and bandwidth, not fragments.

```js
import { packMesh } from './js/core/packverts.js';
const { bark, leaves } = generateTree({ ...preset, packed: true }).packed;
const { array, size, normalized, scale, offset } = leaves.attributes.position;   // value = normalised value × scale + offset
const trimmed = packMesh(trimmedCards);          // the same for trimmed cards or for `shadow.leaves`
```

`position` has a fourth channel, the branch number (× 65535).

**`coverageMips`: leaves that hold up far away.** Averaged mip levels make alpha fade, so crowns grow thin with distance. These levels are corrected, cell by cell, until as much of each cell passes the alpha test as in the full picture.

```js
import { coverageMips } from './js/core/alphamips.js';
coverageMips(rgba, W, { test: 0.45 }).forEach((m, level) => gl.texImage2D(gl.TEXTURE_2D, level, gl.RGBA8, m.width, m.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, m.data));
await __foundry.overdraw({ distance: true, b: { alphaMips: true } });     // measures it
```

About 95 pixels tall, the conifer keeps 86% of its crown instead of 5%, the willow 90% instead of none, the oak 94% instead of 80%. Near trees look the same, apart from needles and willow leaves, which were already thinning. In the tool: `alphaMips: true`.

![coverage mips](docs/cheaper-leaves/mips.png)

**Tried and not kept**

- *Inner occluder* (a closed mesh in the heart of the crown, drawn to depth first): most crowns are only about two leaves deep, and 14–60% of the mesh showed through the gaps. On the one crown that hid it, the whorled spruce, it saved 2–7%.
- *Tighter cards*: eight corners, pointing inwards where that helps, save only 6% of the fragments. About 40 corners save 23%, but graphics cards shade in blocks of 2 × 2 pixels per triangle, and counted that way the small triangles make the tree 11–35% dearer at forest distance.
- *Grouping leaves into bigger cards* (3, 6 or 12 cards baked into one): between 21% fewer and 38% more fragments, and the outline changes by 15–63%, because a big card has more empty space than the small ones it replaces. Two crossed cards per group keep the crown full but shade up to 96% more. What works is drawing near leaves first, which the tool now does itself, for single trees and in forests.

Bark and grass-ground textures use the per-texel method from [Parallax Texture Generator](https://github.com/dstewart3919/dstewart3919.github.io); several techniques are re-implemented from [SmartCoreScene1](https://github.com/SamG-Coder/SmartCoreScene1) (MIT). Weber & Penn branching is written from the 1995 paper; joined limbs follow the method of Modular Tree's manifold mesher; density AO and branching roots follow MTree. These are re-implementations: no GPL code is included. The Alien tab runs AstrobotanyJS itself (MIT), bundled unmodified from one commit with its licence notices in `js/vendor/astrobotany.min.js`.
