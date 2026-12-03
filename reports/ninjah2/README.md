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
