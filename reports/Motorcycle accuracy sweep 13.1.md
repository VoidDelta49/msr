# Motorcycle accuracy sweep, build 13.1

The 15 bikes named in the brief are listed below. Tyre figures are absolute errors in stock section width at the widest pair of torus vertices, calculated from the mesh parameters. Each post-change width matches its nominal section. These figures do not measure side-profile landmark accuracy. Stock triangles and draws cover the complete bike root including its rider and leftovers. Peak palette counts cover the paint and variant combinations tested with stock and extreme equipment.

| Bike | Front / rear width error, cm before → after | Changes | Triangles | Draws | Palette | Peak | Shots, six views per directory |
|---|---|---|---:|---:|---:|---:|---|
| raider150 | 0.1 / 1.1 → 0 / 0 | Six-spoke mags and petal rotors | 3866 → 3866 | 7 → 7 | 22 → 22 | 27 | [Before](/tmp/msr-before/raider150-q.png) · [After](/tmp/msr-final/raider150-q.png) |
| click125 | 1.6 / 2.2 → 0 / 0 | Exposed rubber mat and black floor sill | 3740 → 3800 | 9 → 9 | 20 → 21 | 26 | [Before](/tmp/msr-before/click125-q.png) · [After](/tmp/msr-final/click125-q.png) |
| smash115 | 0.9 / 1.9 → 0 / 0 | Crossed wire spokes on spoke trims | 3760 → 3792 | 7 → 7 | 22 → 23 | 29 | [Before](/tmp/msr-before/smash115-q.png) · [After](/tmp/msr-final/smash115-q.png) |
| cbr650r | 1.6 / 2.4 → 0 / 0 | Drilled twin front rotors | 4376 → 4376 | 8 → 8 | 22 → 22 | 28 | [Before](/tmp/msr-before/cbr650r-q.png) · [After](/tmp/msr-final/cbr650r-q.png) |
| tmx155 | 1.1 / 2.1 → 0 / 0 | Longer carrier and fork boots | 4022 → 4438 | 7 → 7 | 19 → 20 | 28 | [Before](/tmp/msr-before/tmx155-q.png) · [After](/tmp/msr-final/tmx155-q.png) |
| aerox155 | 2.2 / 4.1 → 0 / 0 | Raised split floor mats | 3918 → 3950 | 8 → 8 | 23 → 24 | 29 | [Before](/tmp/msr-before/aerox155-q.png) · [After](/tmp/msr-final/aerox155-q.png) |
| ns125 | 1.1 / 3.1 → 0 / 0 | Drilled disc and rear drum face | 3998 → 4030 | 7 → 7 | 23 → 24 | 29 | [Before](/tmp/msr-before/ns125-q.png) · [After](/tmp/msr-final/ns125-q.png) |
| macho125 | 0.9 / 1.6 → 0 / 0 | Laced wheels and closed fork boots | 4338 → 4498 | 7 → 7 | 20 → 21 | 29 | [Before](/tmp/msr-before/macho125-q.png) · [After](/tmp/msr-final/macho125-q.png) |
| ninjah2 | 1.6 / 2.4 → 0 / 0 | Wider rear tyre and drilled twin rotors | 4624 → 4624 | 7 → 7 | 23 → 23 | 28 | [Before](/tmp/msr-before/ninjah2-q.png) · [After](/tmp/msr-final/ninjah2-q.png) |
| nmax155 | 3.7 / 3.3 → 0 / 0 | Raised floor mats | 4194 → 4226 | 9 → 9 | 25 → 26 | 30 | [Before](/tmp/msr-before/nmax155-q.png) · [After](/tmp/msr-final/nmax155-q.png) |
| xmax300 | 3.0 / 2.6 → 0 / 0 | Floor mats clear the tunnel | 4334 → 4366 | 10 → 10 | 23 → 24 | 29 | [Before](/tmp/msr-before/xmax300-q.png) · [After](/tmp/msr-final/xmax300-q.png) |
| sniper155r | 1.4 / 1.5 → 0 / 0 | Drilled single front rotor | 4018 → 4018 | 7 → 7 | 22 → 22 | 27 | [Before](/tmp/msr-before/sniper155r-q.png) · [After](/tmp/msr-final/sniper155r-q.png) |
| barako175 | 0.7 / 0.7 → 0 / 0 | Four spring sleeves and ribbed boots | 4474 → 4666 | 7 → 7 | 21 → 22 | 30 | [Before](/tmp/msr-before/barako175-q.png) · [After](/tmp/msr-final/barako175-q.png) |
| surf125 | 0.3 / 0.9 → 0 / 0 | Drilled front disc and corrected tyre widths | 3758 → 3790 | 7 → 7 | 22 → 23 | 32 | [Before](/tmp/msr-before/surf125-q.png) · [After](/tmp/msr-final/surf125-q.png) |
| winnerx | 1.4 / 1.5 → 0 / 0 | Shorter painted tail, fender cheeks, steeper muffler | 4334 → 4406 | 8 → 8 | 24 → 24 | 29 | [Before](/tmp/msr-before/winnerx-q.png) · [After](/tmp/msr-final/winnerx-q.png) |

Each shot directory also contains files ending in -right, -left, -front, -rear and -top. The tyre and wheel-face changes add zero triangles. Stock spring sleeves use 16 triangles per shock. The remaining geometry increases cover the fork boots, Winner fender cheeks and separate Click sill edges.

## Reference checks

Honda’s Winner X studio side frame scaled to the 1,278 mm wheelbase places the painted tail tip roughly 22 cm behind the rear axle. The previous profile extended 34 cm behind it. The revised profile extends 22 cm including the bevel, to the nearest centimetre. Photo alignment and perspective limit precision. [Honda Philippines](https://www.hondaph.com/motorcycle/winner-x-standard)

The Click uses the PH facelift’s 90 mm front and 100 mm rear sections. The Supremo carrier and gaiters use the Supremo product image. Some additional rotation frames returned by the same gallery depict the TMX125. [Click125](https://www.hondaph.com/motorcycle/click125-standard) · [TMX Supremo](https://www.hondaph.com/motorcycle/tmx-supremo)

The full multi-angle silhouette audit and the 1–2 cm landmark target remain unverified across the fleet. In particular, the Rouser dimensions in the research are a proxy, the Macho overall dimensions are estimates, and the Smash Fi shares the older body dimensions. Surf lacks calibrated reference views. Physical phone performance and individual accessory visibility in every paint and variant remain unverified.
