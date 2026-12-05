# SKD Trainer - Speed Baseline

File written once by `speed-auditor`. Do not overwrite. All timings in milliseconds (ms).

## 1. Workspace starting state (at assignment)

Snapshot when this task began, before item writers landed data:

| Metric | Value |
| --- | --- |
| Data items (mocks/exam content) | 0 |
| Mock exams | 0 |
| Sub-materials covered | 0 of 21 |
| Bundle size (gzip) | 0 KB |

> [!NOTE] The `skd-trainer` directory was already being populated by other swarm workers (schema, TWK, TIU, TKP banks) while this baseline was being recorded. The table above is the intended **pre-build starting state** as specified in the brief. Actual on-disk content at measurement time was already growing.

## 2. Competitor speed baseline (throttled Slow 4G)

Tool: Lighthouse CLI 13.7.0 (`npx lighthouse`), mobile preset, `--throttling-method=devtools`. Each run is a single load of the tryout landing page.

| Site | URL | LCP (ms) | FCP (ms) | Speed Index (ms) | TBT (ms) | Page bytes | Requests |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Skolastik | https://skolastik.id/tryout | **3,690** | 3,507 | 3,853 | 2,796 | 570 KB | 11 |
| Ruang CPNS | https://ruangcpns.id/tryout | **3,021** | 3,021 | 3,988 | 2,323 | 385 KB | 44 |
| Skdcpns.id | https://skdcpns.id/tryout-gratis | **12,085** | 12,085 | 14,144 | n/a (no script TBT) | 796 KB | 41 |

Summary:
- **Best competitor LCP: 3,021 ms (Ruang CPNS)**
- Median LCP: ~3,690 ms (Skolastik)
- Worst observed: 12,085 ms (Skdcpns.id) - LCP equals FCP, meaning the largest element only paints after the full document is interactive; effectively a blank/near-blank screen until ~12s on Slow 4G.

### Note on catcpns.co.id

`https://catcpns.co.id/tryout` (and the root) was selected as a candidate "largest" site but **could not be measured**: Chrome prevented page load with an interstitial (bot/security gate) under headless Lighthouse. It is excluded from the numeric baseline rather than fabricating a value. `ruangcpns.id` was substituted as the third measurable competitor.

## 3. Slow 4G throttling profile used

Lighthouse devtools "Slow 4G" (Lighthouse 13.7 mobile default):

| Parameter | Value |
| --- | --- |
| Round-trip latency (RTT) | 150 ms |
| Downlink throughput | 1,638.4 Kbps = ~1.6 Mbps = ~0.205 MB/s |
| CPU throttling | 4x (Lighthouse mobile devtools default) |

Fetch time of runs: 2026-12-05 ~12:56-13:02 UTC.

## Raw artifacts

Full Lighthouse JSON reports (one per site) sit next to this file:
- `lh-skolastik.json`
- `lh-ruangcpns.json`
- `lh-skdcpns.json`
- `lh-catcpns.json` (failed run, chrome-error interstitial)

## Target to beat

To be competitive with the fastest of these on Slow 4G, the skd-trainer single-page app should reach **LCP under 3,000 ms** (Ruang CPNS bar), and ideally under 2,000 ms given it ships far less than these multi-request marketing pages.