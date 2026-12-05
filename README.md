# SKD Trainer 2027

Static, offline-first Indonesian SKD CAT trainer. No backend, no login, and no tracking.

## Live site

`https://robbyslmt.github.io/skd-trainer-2027/app/index.html`

The repository root redirects to `app/index.html`.

## Local run

Because the app uses `fetch` and a service worker, serve it over HTTP:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/app/index.html`.

## Verification

```bash
python verifier/run_all.py
```

Expected result: `6 passed, 0 failed, 0 skipped`.

## Contents

- `app/`: production static site
- `data/`: 2,200 item bank and 20 non-overlapping mocks
- `verifier/`: coverage linter, golden vectors, adversarial bots, audit, auto-submit tests
- `integration/`: offline, weight, speed, diagnostic, and Lighthouse harnesses and reports
- `baseline.md`: original competitor Slow 4G baseline
