# SKD Trainer Verification Suite

One command runs everything:

```
python C:\Users\robby\.gemini\antigravity\scratch\skd-trainer\verifier\run_all.py
```

Flags: `--quick` skips the headless browser auto-submit test. An optional
first argument overrides the data directory (defaults to `../data`).

## Components

| File | What it checks |
|---|---|
| `run_all.py` | Runner. Exit 0 when nothing fails (skips reported, not passed). |
| `selftest_fixtures.py` | Builds a synthetic schema-conformant bank and proves the linter, bot tests, and vectors pass on a clean bank. Always runs. |
| `banklib.py` | Bank/mock loading + per-item structural validation against `data/schema.json` conventions. |
| `test_coverage.py` | 21/21 sub-materials; >= 120 TWK/aspect, >= 70 TIU/sub-material, >= 150 TKP/aspect; total >= 2,200; unique ids; 20 non-overlapping mocks with resolving references and time limits; complete metadata on every item. |
| `gvector.py` | Canonical reference scoring/gates/timers (TWK >= 65, TIU >= 80, TKP >= 166, cumulative >= 311; blanks = 0; reguler 20/25/55, adaptasi 26/32.5/71.5). |
| `test_gvector.py` | 40 golden vectors: 13 TWK correct = 65 pass, 12 = 60 fail; 16 TIU = 80 pass, 15 = 75 fail; TKP 166 pass, 165 fail; total 340 with TIU below gate fails naming TIU; 311/310 cumulative boundary; 110 blanks = 0; 24 mixed scoring patterns; timer budget and auto-fire vectors. |
| `test_adversarial.py` | bot-c (always option C) and bot-longest (always longest option) across all 20 mocks: accuracy must not beat chance by more than 10 pp on TWK/TIU. Key-position uniformity: within 3 pp per position, chi-square at alpha 0.01, tested per option-count group. |
| `test_item_audit.py` | Writes a blind 200-item sample (seed 20261205, keys separated) to `../data/audit/`, then scores auditor answers against hidden keys: agreement >= 98%, 0 factual errors on TWK legal/historical items. |
| `audit_solve.py` | Independent blind solver reading only the key-stripped sample; asserts explanation/citation are not leaked into the sample. |
| `test_autosubmit.py` | Headless chromium test: auto-submit within 1 s of 100:00 (reguler) and 130:00 (adaptasi). Requires the app to expose a `window.__skd` clock hook; without it, or without bank data, reports SKIP (never a silent pass). |

## Known dependencies on other workers

- Bank files `data/twk.json`, `tiu-logic.json`, `tiu-visual.json`,
  `tkp.json`, and `data/mocks.json` must exist for the bank-level tests
  to run; until then they FAIL with "writer has not finished".
- `test_autosubmit.py` needs `window.__skd` (clock fast-forward hook) in
  `app/app.js`. @app-builder: expose `window.__skd = { advance(seconds) }`
  to make the 1-second auto-submit bound testable in the DOM.