# Legacy behaviour kept for parity

The port reproduces `Envelope G Alpha – Building Envelope & Facade Studio.html` exactly (golden tests: bit-identical in
Chrome). Per the porting decision, odd or buggy behaviour found in the HTML was **copied as-is** and logged here. Each
item says what a fix would change, so it can be scheduled after parity sign-off.

| # | Where | Legacy behaviour | Effect | Suggested fix (changes numbers) |
| --- | --- | --- | --- | --- |
| 1 | `ml/bo.ts` `lhs` | Shuffles with `.sort(() => rng() - 0.5)`. | The permutation depends on the JS engine's sort algorithm. Same seed gives different samples in Node, Firefox and Safari than in Chrome. Affects BO, DOE, NSGA-II and the surrogate. | Fisher–Yates shuffle. Reproducible in every engine. |
| 2 | `physics/wind.ts` `windField` | Single-entry cache keyed on `Cp.toFixed(2)` and `oavg.toFixed(2)`, but computed from the unrounded values. | A cache hit returns a field computed for slightly different inputs, so `wpk`, `wkpa`, the wind map and wind-driven runoff can depend on the previous call. The golden recorder reloads the page per ML capture for this reason. | Key on the exact values, or drop the cache (the solve is fast). |
| 3 | `climate/sun.ts` `synthS` | Cache key `lat.toFixed(2)`, computed with the exact latitude. | Two latitudes that round the same share a result (only for manually typed latitudes with >2 decimals). | Key on the exact latitude. |
| 4 | `climate/irradiance.ts` `hvOf` | Cache key uses `la.toFixed(1)`. | Harmless today (`la` is always a city latitude), fragile if that changes. | Key on the exact latitude. |
| 5 | `evaluate.ts` `scoreParams` | Runoff risk of the *candidate* is computed after `S` is restored, with the *current* design's `M` (wind) and `S` (overhang, height, typology). | Optimizer scores mix candidate geometry with current-design wind and add-ons. `evalFull` does it the other way (candidate `S`). | Compute runoff while the candidate params are applied, with the candidate's metrics. |
| 6 | `optimize.ts` `shuffleMassing` | Scores each massing trial with `calc` on the current build and the current `M` for runoff. | Fine for massing (it doesn't change the build) but uses stale wind for runoff, as in #5. | As #5. |
| 7 | `optimize.ts` `randCand` | Builds the parameter patch for all six typologies (17 random draws) and keeps one. | Wasted random draws. Changing this changes every seeded Pareto/compare-all result. | Draw only the active typology's parameters. |
| 8 | `physics/hourly.ts` | Unused variables (`isOcc`, `hourOcc`, `lux`, `yrs`). `Lc` contains a `… * 0` term. | No numeric effect. | Clean up. |
| 9 | `physics/building.ts` `dgpOf` | v3 computes a DGP proxy that v4 always overwrites with `dgp2`. | Dead computation. | Remove `dgpOf`. |
| 10 | `physics/ottv.ts` `matShare` | Reads the global current build instead of the build passed to `calc`. | Identical in every legacy call path (callers always set the global first). The port keeps reading `ctx.B`. | Use the `calc` argument. |
| 11 | `export/tables.ts` `perfRows` | "Annual cooling cost" and "Net energy cost" use a fixed US$0.12/kWh, while payback/NPV use the tariff slider. | The table and the KPI disagree when the tariff changes. | Use the tariff (and the IDR option) consistently. |
| 12 | `export/formats.ts` | Exports write `generator: 'Envelope G'` and `# Envelope G …` headers. | Kept for byte parity although the product is now "Envelope Gen". | Rename after parity sign-off. |
| 13 | Landing | "Precedent input" is labelled "soon", but the HTML wires it to a lightweight photo sampler. | Fixed: the card is enabled and runs the ported image match (`matchImage`) on the chosen photo, then opens the studio. | Done. |
| 14 | Compare matrix | The spec lists the aesthetic score in the A/B matrix; the HTML matrix has no such row. | Added the row in React (display only; CSV comparison gains one line when variants are ticked). | — |
| 16 | 3D ETFE frit texture | Drew frit dots with `Math.random()` on every 3D rebuild (display only, but it consumed the global random stream). | The React port uses the seeded `hash()` so the texture is stable and does not affect optimizer seeds. | — |
| 17 | 2D typology overlay (`FX2DK`) | For the seven analysis layers (Daylight … Carbon) the typology elements are coloured with the runoff branch of `FV` in the heat palette. | Overlay colours on DSF/BIPV/… for those layers are not the layer's values. Copied as-is. | Colour typology elements with the selected layer, or hide them. |
| 15 | `image/match.ts` copy | Several result messages contained em dashes. | Rewritten per the design spec's copy rules. Numbers unchanged. | — |

## Engine notes found while porting

- Node's V8 and Chrome's V8 return different last bits for `Math.sin/cos/pow/exp/atan` on roughly 3–10 % of
  inputs. `hash()` multiplies `sin(x)` by 43,758.5, so a 1-ulp difference becomes ~1e-12 in panel coordinates.
  The Node golden tests use the spec tolerance (1e-9); the bit-exact gate runs the TS core in Chrome.
- Three.js r128 triangulation (Earcut) can choose a different, equally valid triangulation when coordinates differ
  by one ulp. In Chrome the OBJ export is byte-identical to the HTML.
