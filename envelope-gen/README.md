# Envelope Gen

Building envelope and facade studio, ported from the single-file `Envelope G Alpha` HTML to React + TypeScript.
Everything runs in the browser: physics, classical ML, exports and storage. There is no backend.

Project docs live one level up: `../AGENTS.md` (rules for agents), `../docs/tech.md`, `../docs/flow.md`,
`../docs/design.md` and the change specs in `../docs/specs/`. The legacy HTML is in `../legacy/`.

## Run

```sh
npm install
npm run dev          # http://localhost:5173
npm run build        # static site in dist/ (deploy dist/ anywhere; vercel.json is included)
```

## Tests

| Command | What it checks |
| --- | --- |
| `npm test` | Vitest: golden physics (493 scenarios), golden ML/optimizers, unit and component tests |
| `npx playwright test --project=chrome` | Bit-exact golden run inside Chrome + end-to-end flows (worker progress/cancel, library, exports) |
| `npm run typecheck` / `npm run lint` | `tsc` strict, ESLint (no `any` in `src/core`) |
| `npm run golden:record` | Re-records the golden data from the legacy HTML (needs Google Chrome) |

Golden numbers are bit-identical to the legacy HTML in Chrome. In Node they agree to 1e-9: Node's V8 and Chrome's
V8 differ in the last bit of `Math.sin/cos/pow` for a few percent of inputs (see `BUGS.md`).

## Layout

```
src/core/      pure TypeScript (no React, no DOM): data, climate, geometry, physics, ml, image, export
src/workers/   engine worker (Comlink): hourly model, optimizers, DOE, NSGA-II, BO, surrogate, compare-all
src/state/     Zustand stores, engine (main-thread context), actions
src/render/    2D elevation, Three.js r128 model, section, sun path, colours
src/features/  one folder per section + onboarding
tests/golden/  recorder, fixtures and golden data (gzipped)
```

Legacy quirks kept for parity are listed in `BUGS.md`.
