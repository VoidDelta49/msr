# 2025 Ninja H2 ABS model review

[Six-view before and after comparison](comparison.jpg) · [Full-resolution before views](before) · [Full-resolution after views](after)

| Stock bike | Reference | Before | After |
|---|---:|---:|---:|
| Length, mm | 2085 | 2094 | 2093 |
| Width including mirrors, mm | 770 | 800 | 770 |
| Height, mm | 1125 | 1128 | 1122 |
| Wheelbase, mm | 1455 | 1455 | 1455 |
| Seat, mm | 826 | 865 | 826 |
| Ground clearance, mm | 130 | 93 | 130 |
| Rake, degrees | 24.5 | 24.50 | 24.50 |
| Front / rear rim, nominal inches | 17 / 17 | 17.01 / 17.01 | 17 / 17 |
| Front / rear tyre section, mm | 120 / 200 | 120 / 200 | 120 / 200 |
| Front / rear tyre outside diameter, mm | 599.8 / 651.8 | 600 / 652 | 599.8 / 651.8 |
| Stock bike and rider triangles | ≤ 8000 | 4624 | 7892 |
| Draw calls | ≤ 8 | 7 | 7 |
| Stock palette entries | < 48 | 23 | 23 |

Dimensions use Kawasaki's road H2 ABS. Tyre outside diameters are nominal values calculated from the tyre codes. Wheelbase and tyre dimensions use the bind-pose axle centres and rubber vertices. Rake and nominal rim diameters come from the builders. Seat height is the first surface beneath a vertical ray at the centreline, 310 mm aft of the body origin. Clearance is the lowest frame-mounted or exhaust vertex. Overall size comes from the game's orthographic measurement tool, which includes wheel-face atlas plane bounds. [Model-year specification and studio photograph](https://www.kawasaki.com/en-us/products/ProductSpecSheetPDF/2025-ninja-h2-abs)

The studio photograph guides the radiator blade, dark tank base, open trellis and upswept right silencer. It shows the bike at an angle. Fairing cross-sections, intake depth, cockpit control spacing and rear-facing surfaces are estimates. The reference photograph stays outside the repository.

The [Model Maker body](../../data/models/ninjah2.json) supplies the panels, saddle and engine cases. The game builder adds the animated running gear, rider and swappable equipment. The saddle pan sits below the upholstery. Sidecar struts attach at trellis nodes, and the stock bike has a solo seat. Stock and track builds exercised all three paint schemes with stock and combined aftermarket equipment, reaching 35 palette entries in twelve builds. The garage physics sweep covered 143 configurations.

## Fleet handoff · 3 December 2026

**Paused for H2 visual review, 1 of 15 rebuilt.** Commit `4b0e67c` contains the H2, shared parts library and captures. The H2 passed `check.mjs`, `test.mjs` (19 bikes × 14 scenarios against the existing physics baseline), `smoke.mjs` and the solo-seat and multiplayer checks in `pillion.mjs`. The multiplayer sequence needed an isolated rerun. The budget covers the complete stock bike with its rider.

| Class | Triangle ceiling | Draw-call ceiling |
|---|---:|---:|
| Scooter | 6000 | 10 |
| Underbone | 5500 | 8 |
| Street / utility | 6500 | 8 |
| Sport | 8000 | 8 |

**Suggested next bike after H2 review:** the 2025 XMAX 300 (`xmax300`). Its documented wheelbase, unequal front and rear rims, and adjustable screen provide clear measurement targets. Record the screen position used for the height comparison. The other thirteen pending IDs are `click125`, `aerox155`, `nmax155`, `cbr650r`, `raider150`, `tmx155`, `sniper155r`, `winnerx`, `barako175`, `surf125`, `ns125`, `macho125` and `smash115`. Scope follows the first fifteen entries in the index. Rouser, Macho and Smash have the weakest reference records. Surf also lacks verified 125-specific overall dimensions. [Generation and confidence report](../Real%20bike%20visual%20appearance.md) · [Four-bike research addendum](../../research_notes/Real%20bike%20visual%20appearance/philippine_model_addendum.md)

### Restart checklist

1. Review the six H2 comparisons above. For each subsequent bike, collect side, front, rear and three-quarter references for the target generation. Record which shapes rely on inference. Keep manufacturer photographs outside the repo and omit emblems from the mesh.
2. Before editing, capture the original through `node tools/bikeref.mjs --shot reports/<id>/before --bike <id> --views right,left,front,rear,top,q --grid` and `node tools/bikemesh.mjs --bike <id>`. Verify the browser actually wrote six images and printed mesh counts. Both tools can exit successfully after skipping a run if Chromium or Playwright is missing.
3. Build a fresh Model Maker body and dedicated builder per bike. Use the shared hardware in `js/bike-parts.js` and add the suspension and drivetrain arrangements the next bike needs. Give Macho, Barako and Surf independent builders. Check steering, both wheels, swingarm, moving shock rods, rider contact points, pillion, sidecar mounts and multiplayer handles. Exercise every paint, model variant, lamp and garage option while preserving option order.
4. Repeat the six views under `after`. Compare against the reference and record real, before and after measurements alongside triangles, draws and peak palette use. Check studio framing and shadows. Run `node tools/pillion.mjs --bike <id>`. Retire the old builder after validation and commit one bike at a time.
5. Run `node tools/check.mjs`, `node tools/test.mjs` and `node tools/smoke.mjs` before each push. Stop and investigate any physics baseline movement. Build 13.1 is the starting version for this handoff. Bump `BUILD` and the cache versions in `index.html` once all fifteen bikes are complete.
