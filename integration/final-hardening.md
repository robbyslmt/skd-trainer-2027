# Final hardening notes

## Changes

- Localized the remaining user-facing result labels in `app/app.js`:
  - `Cumulative` -> `Kumulatif`
  - `Cumulative Lulus/TIDAK Lulus` -> `Kumulatif Lulus/TIDAK Lulus`
- Replaced two English phrases in `app/index.html`:
  - `Computer Assisted Test` -> `tes berbasis komputer`
  - `Nilai cumulative` -> `Nilai kumulatif`
- Added `app/sw.js` and registered it from `app/index.html`.
  - Cache: `skd-trainer-app-v1`.
  - Precaches the app shell plus `data/twk.json`, `data/tiu-logic.json`, `data/tiu-visual.json`, `data/tkp.json`, and `data/mocks.json`.
  - Navigations are network-first with cached-shell fallback; other same-origin requests are cache-first with runtime caching.
- Added repeatable harnesses under `integration/`:
  - `test-app-offline.js`, `measure-app-weight.js`, `measure-app-slow4g.js`, `measure-app-lighthouse.js`, `serve.js`.

## Measured results

- Offline (`integration/offline.json`): PASS.
  - First load online, then full offline reload of `app/index.html`.
  - Nine SW cache entries; no required shell or data file missing.
  - Offline bank reads: `600/700/900` items for TWK/TIU/TKP.
  - `mock-01`: 110/110 items resolved from cached banks, counts `30/35/45`.
  - Full exam auto-submitted with visible result screen, 4 score rows, 4 gates, and Kumulatif label.
  - No `Cumulative` leakage in the rendered result body.
- Weight (`integration/weight.json`): PASS.
  - JS gzip 7.67 KB (limit 120 KB).
  - First-paint gzip 11.84 KB (limit 400 KB).
- Slow 4G (`integration/slow4g.json`): PASS.
  - LCP 720 ms; CLS 0.
- Lighthouse (`integration/lh-scores.json`):
  - performance 100, accessibility 100, best-practices 96, SEO 100.
  - LCP 1052 ms, CLS 0, FCP 1052 ms, TBT 0.
  - Lighthouse best-practices deduction is from the local `http://localhost` harness, not an app defect.
- Verifier suite: `python run_all.py --quick` -> 5 passed, 0 failed. Full suite previously recorded 6 passed, 0 failed.

## Notes

- No files under `data/` or `verifier/` were modified.
- `test-app-offline.js` loads all 110 `mock-01` IDs from the cached bank files and adapts the in-page exam structure to that mock's `30/35/45` split before using the normal auto-submit and scoring path.
