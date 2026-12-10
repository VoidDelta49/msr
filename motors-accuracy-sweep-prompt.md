# ISLA: Motors Accuracy Sweep (all 15 bikes), "modern N64" detail pass

You are working in the ISLA repo (`VoidDelta49/msr`). It's a Three.js web game (WebGPU, falls back to WebGL 2) with no build step, aimed at phones. Read `CLAUDE.md`, `README.md`, `LEGAL.md` and `tools/README.md` first. They are binding.

## Goal

Run an accuracy round on every motorcycle in `data/bikes/index.json`: raider150, click125, smash115, cbr650r, tmx155, aerox155, ns125, macho125, ninjah2, nmax155, xmax300, sniper155r, barako175, surf125, winnerx. Each model should read as the real Philippine-market bike at a glance, from any angle, and you should get as much detail out of each one as the art style allows. The style is **N64, the way modern N64 modellers do it** (the HackerSM64 / Fast64 / homebrew scene). Detail comes from smart silhouettes, texture-carried detail, cut-out cards and baked shading. It does not come from raising the poly count. The result should still look like a really good N64 game, not a PS3 game with a dither filter on top.

## How the bikes are built (learn this before touching anything)

- `js/model.js` has one procedural builder per bike: `sport()`, `sniper()`, `winner()`, `scooter()`, `supersport()`, `h2()`, `underbone()` (Smash, and Surf with `sf`), `tmx()` (TMX, and Macho / Barako with `m`), `aerox()`, `rouser()`, `nmax()`, `xmax()`. Front of the bike is -z, the side view is (z, y) in metres, and ct coordinates are ground-relative at static sag.
- The primitives are:
  - `prof(pts, width, bevel, seg)` in figure.js: an extruded side profile, where 4-number points are quadratic curves.
  - `taper(geo, zStops, yStops)`: narrows a panel toward the nose, tail or belly.
  - `tube`, `cone`, `arc`: tubes, cones and fender annuli.
  - `profSt` / `mkSt`: parts drawn in bike coordinates on the tilted steering frame.
  - `rod()`: a visible shock's moving damper rod.
- **One draw call per bike.** `batchBike()` merges every palette-able mesh into a single SkinnedMesh. The animated groups are its bones: steer, slider, wheels, rearH, swing, throttle, levers. `palMat()` is a TSL node material that reads a uniform palette of at most **PN = 48** entries (colour, roughness, metalness, emissive, texture mode, clearcoat) through a per-vertex `pal` attribute. `node tools/...` and `palUsed()` report how many entries are in use. Don't overflow the palette. Reuse the existing materials (MP, MK, MB, MR, MC, ME, MS, MG, MAlu, MGold, MCop, …) before you add new ones.
- **Livery:** painted panels (MP) get planar side UVs (u = z, v = y) from `setLiveryUV()` and sample a 224×128 canvas, `drawLivery(kind, paint, lv)`, that is drawn in side-view metres. Graphics are shapes, not lettering.
- **Flat wheel faces** are the existing N64 trick and the template for everything below. Spokes, rim lips, hubs, pinstripes and discs are cut-out planes on a shared atlas (WTX, 128 px tiles). The texture stores *channel masks* (R/G/B = palette entries 0/1/2, black = dark parts, alpha = silhouette), and the palette shader colours them and discards the cut-out pixels. That's the same idea as an N64 IA/I4 texture tinted by prim/env colour, and it costs no extra draws.
- The leftovers that keep their own textures (grille MGrl, plate MPl, decals MDec with alphaTest, the cluster on `cluTex`) are merged per material. `js/tex.js` holds the tiny dithered bilinear N64 textures. An N64 post filter (15-bit colour + 4×4 dither) runs on top.
- **Garage parts must stay visible and keep working:** `maker/parts-gen.mjs` writes tyres, rims, disc, caliper, mirrors, swarm, levers, grips, seat, box, hl, aux, glow and wled into every bike file. Never hand-edit those, and only ever append options at the end. Shape keys are in `shapeOf()`, colour keys in `applyLook()`, and drawing happens in `tyre()`, `wheelFaces()`, `controls()` and `fit()`. Carbon parts go through `carbon()`, and paint and wheel colour go through the palette. If your new geometry breaks any of these, it's wrong.

## Research and reference

- Start from `reports/Real bike visual appearance.md` and `research_notes/Real bike visual appearance/*.md`. They hold the generation picked for each bike, the dimensions, confidence levels and open photo checks. Winner X, Sniper 155R, Barako II 175 and Surf 125 came later, so research those the same way.
- Collect side, front, rear, top-down and three-quarter reference photos of the **Philippine-market** version of each bike (official PH sites, dealer and press shots). Measure against the spec-sheet L × W × H, wheelbase, seat height, ground clearance, wheel sizes and rake.
- **Never commit photos, scans or manual text** (LEGAL.md). Only describe them in commit messages and code comments.

## Workflow per bike

1. **Baseline.** Run `PW=/opt/node22/lib/node_modules/playwright PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node tools/bikeref.mjs --shot <dir> --bike <id> --views right,left,front,rear,top,q --grid`. This gives orthographic shots at one fixed scale (2.6 m across) and prints the model's L × W × H. Also record `node tools/smoke.mjs --perf` draw calls and triangles, and the palette entries used.
2. **Diff against the photos** and write a ranked error list: proportions and stance first (wheelbase, wheel size, seat and tank heights, rake, tail kick-up, overall length / height / width), then silhouette (fairing lines, tank and cowl shape, tail, exhaust routing, frame visibility), then the details listed below.
3. **Fix the big shapes first**, then add detail with the techniques below, then re-shoot and compare, as many times as it takes. The side view should overlay the real side photo within about 1–2 cm on the key points: axles, steering head, seat, tank top, tail tip, muffler.
4. **Check every variant, paint and garage extreme**: `--var n`, `--paint n`, `--parts tires=…,rims=…,box=1,mirrors=…,swarm=…,hl=…,aux=…`, carbon on and off, the sidecar on TMX / Macho / Barako / Surf, and `--rider`. `node tools/pillion.mjs --bike <id>` checks the rider and pillion. If the seat moved, update `chassis.pil`, and update the rider pose in the `rider(...)` call so hands still reach the grips and feet the pegs.

## Detail techniques to use (modern N64 practice, mapped to this engine)

- **Spend polygons on the silhouette only.** Edges you see against the sky or road get the vertices: fairing curves, tank top, tail cowl, mudguard, exhaust can, handlebar sweep. Inside a silhouette, detail goes into textures and cards.
- **Cut-out cards on the wheel-face atlas pattern.** Make new mask tiles (same channel scheme, alpha = shape, reuse WTX or a sibling atlas) for parts that are geometry-expensive but basically flat or see-through. Examples: radiator cores and their guards, fairing and side-panel vent meshes, the chain and sprocket teeth, disc drilling and wave rotors, the brake caliper face, cast swing-arm lightening holes, shock spring coils (a cylinder with a coil mask instead of a modelled helix), heat-shield perforations, footpeg serrations, the engine fin stack seen from the side, the grab-rail and luggage-rack lattice, the tail-light LED pattern, headlamp reflector facets and LED-strip DRL shapes, the license-plate holder, rear-set brackets. Mirror one card for both sides where you can.
- **Mask-textured panels, not more panels.** Panel shut-lines, two-tone splits, black trim, rubber seat grip patterns, knee recesses and bolt heads can all be drawn into the livery canvas or a channel mask. The livery is planar in (z, y), so it's free per bike. Keep it within LEGAL.md: shapes only, no real logos or lettering, no exact factory decal artwork, pseudo-letters at most.
- **Baked shading in vertex colour (Gouraud, N64-style).** If it helps, add one optional per-vertex shade/AO attribute to `palGeo()` / `palMat()` (default 1.0, multiplied into the colour, so untouched bikes stay byte-identical in look). Use it to bake contact darkening where panels meet the frame, under the tank and seat, inside the engine bay and fork crown, and to add hand-painted gradients on big panels. It costs one attribute and no draws. If you add it, document it in the model.js header comment.
- **Hard versus smooth normals on purpose.** Use flat normals on creased sportbike fairing edges and smooth normals on round scooter bodies, tanks and mufflers. Split vertices only where a real crease exists. Six- to eight-sided cylinders with smooth normals read as round; don't go to 16 or more segments.
- **Shared and mirrored geometry.** Build one side, mirror it with `s = ±1` (the code already does this) and share UV space on cards.
- **Decal layering.** Put small coplanar details (badges as pseudo-glyphs, reflectors, rivets) on the MDec/alpha-cut path with a small offset or `polygonOffset` so they don't z-fight. Remember these are separate merged draws, so keep them few and batched.
- **Emissive texture tricks for lamps.** Shape headlamp and tail-lamp signatures (twin eyes, X-shaped tails, LED bars) with masks on emissive palette entries instead of extra lenses. `lamps()` and `ledTick()` drive them, so stay on MHead / MTail / MAmb / MAux / MGlow / MWLed.
- **Chrome and alloy without new materials.** N64 chrome was a reflection map. Here MC / MAlu and the clearcoat path already do that job, so use them on chrome mufflers, fork tubes, mirrors and alloy pegs. Don't introduce env-map textures per part.
- **Budget awareness like TMEM.** Keep new textures tiny and power of two (32–128 px), dithered the way `tex.js` does it, and bilinear. Everything goes into existing atlases where possible.

## What to put detail into (all 15 bikes, as the real bike has it)

Frame visibility (trellis, twin-spar, underbone spine, cradle tubes), engine (fin stacks, covers, clutch / magneto bulges, oil-cooler or radiator, water hoses on liquid-cooled bikes, the CVT case on scooters), exhaust routing (header bends, heat shield, can shape and tip), the rear shock (twin / mono / link / unit per `chassis.susp`, visible spring and moving `rod()`), fork (tele vs USD, legs vs tubes, fork boots or gaiters on the TMX / Macho / Barako), brakes (calipers, discs or drums matching the variant), chain and guard vs the scooter's belt case, swing arm (box / tube / cast, stand brackets), footpegs and floorboards, side and centre stands, mudguards and hugger, the cockpit (bars vs handlebar cover, clamps, switchgear blocks, cables as thin tubes or cards, the existing cluster plane), mirrors (respect the garage `mirrors` option), seat shape and step, grab rail or rack, tail, plate hanger, reflectors, and turn-signal shape and placement. Scooters also get the floorboard mat pattern, under-seat storage seam, front glovebox seams and the realistic leg-shield shape. The H2 gets its trellis, supercharger intake and winglets. The sidecar bikes get correct strut attachment points: keep the `sidecar.struts` points touching the frame you redraw.

## Hard constraints (don't break these)

- **Still one bike draw** plus the existing few merged leftovers. Report draw calls and triangles before and after for every bike. Per-bike triangle growth should be clearly justified. Aim for at most roughly 1.5× today's count on any bike, and keep the busiest bike under what `smoke --perf` shows the scene can absorb on Low / phone presets. Anything that only renders in some state has to be warmed in `warm()` (renderer.js).
- Stay within the **PN = 48** palette entries, with no new shader permutations per bike, and the `Q.lite` (MeshStandard) path must still work.
- **The animation contract stays the same:** B.G numbers, `B.rearH / swing / steer / slider / frontW / rearW / thrG / brkL / cluL / cam / exh / buildExh`, wheel radii, pivot, rake and fork length. Don't move the physics geometry. If the real bike's wheelbase or rake is wrong *in the data*, fix `data/bikes/<id>.json` intentionally and run `node tools/test.mjs --update` with a note in the commit.
- Every garage option has to stay visible and correct on the new model: tyres, rims, disc, caliper colour, mirrors, swing-arm / ES, levers, grips, seat colour, top box, headlight colour, aux lamps, glow / LED, carbon, paint schemes, variants and the sidecar. Never edit parts-gen output by hand.
- Follow LEGAL.md: stylised, no logos or real lettering, no reference photos in the repo, no exact factory decal art.
- Keep all code in the house style: dense, comment the *why* and the real-bike reference on each builder, no new dependencies, no build step.

## Verification before every push

`node tools/test.mjs` (use `--full` at least once), `node tools/check.mjs`, `node tools/pillion.mjs`, `node tools/smoke.mjs --perf`, and a final `bikeref` sheet of all bikes. Bump `BUILD` in `js/config.js` and `?v=` in `index.html`, and add a `data/changelog.json` entry for each release. Commit one bike (or one shared builder family) per commit, with the message listing what changed against the reference.

## Deliverable

At the end, give a per-bike table with: the errors fixed (cm off before → after on key points), the techniques used, triangles and palette entries before → after, anything still unverified (low-confidence references from the research report), and before/after `bikeref` shot paths.
