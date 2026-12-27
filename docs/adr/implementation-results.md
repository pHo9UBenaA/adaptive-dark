# Rendering redesign: implementation results

The adapter now traverses uncertain backgrounds, resumes conversion on independent surfaces and reuses equivalent output. [Browser tests](../../test/browser/backdrop.test.ts) cover inherited text, opaque cards, opacity groups and page tiles. [Cascade tests](../../test/browser/paint.test.ts) cover loss of either side of a color pair. [Packaged tests](../../test/e2e/injection.spec.ts) cover a CSSOM edit with no mutation record, print, deactivation and image requests.

## Pattern eligibility and the reported site

At `ea31136`, only an existing matching DOM image could qualify. The public e-typing gutters stayed bright. The [revised policy](0006-image-access.md) allows the [tile reader](../../src/adapters/dom/pattern.ts) to inspect eligible CSS-only images. Simple light CSS gradients follow a [separate path](../../src/adapters/dom/gradient.ts) that preserves stop positions without a request.

At `7d19400`, signed-out `/member/` redirected to the public home page. With the packaged script in headless Chromium 161 and a temporary test grant, screenshot samples at x = 10 changed as follows:

| Area         | y        | Off       | On        | Off again |
| ------------ | -------- | --------- | --------- | --------- |
| Header       | 50       | `#ffffff` | `#1c2223` | `#ffffff` |
| Member bar   | 175      | `#d9f4fd` | `#122126` | `#d9f4fd` |
| Page gutters | 310, 500 | `#f8f8f8` | `#0f1315` | `#f8f8f8` |

The browser observed analysis requests for `bg.png` and `header_bg.gif`. Request events do not establish whether both responses required network transfers. The first heading retained its bounds. The signed-in page remains unverified.

## Repeated rows

Compared a clean rebuild of `b26ac5e` with `7d19400` on an Apple M1, macOS, new headless Chrome for Testing. Used the [boundary workload](boundary-findings.md#repeated-row-baseline), default Playwright viewport, a separate temporary profile per build and version, and 30 paired insertions per size. Alternated which profile ran first. Checked the first, middle and last row, then removed the section. Times are median / nearest-rank p95 in milliseconds, rounded to one decimal.

| Chrome         |   Rows |      Baseline |  Redesigned |
| -------------- | -----: | ------------: | ----------: |
| 126.0.6478.182 |    100 |   31.5 / 33.4 | 15.1 / 16.9 |
| 126.0.6478.182 |  5,000 |   52.8 / 64.4 | 38.1 / 40.3 |
| 126.0.6478.182 | 10,000 | 103.7 / 146.0 | 71.1 / 74.6 |
| 154.0.8037.92  |    100 |   33.7 / 35.0 | 14.0 / 17.6 |
| 154.0.8037.92  |  5,000 |   45.4 / 47.7 | 29.8 / 32.0 |
| 154.0.8037.92  | 10,000 |   78.5 / 92.0 | 55.4 / 59.4 |

The 10,000-row median improved by about 31% and 29%. Some improvement comes from observing additions before the next frame, not necessarily less CPU work. This fixture has no important declarations or inaccessible sheets requiring an extra cascade check. It does not measure full presentation time. The package at `7d19400` passed the separate 10,000-inline-row stress test on both builds.

## Idle and removal checks

On a visible static page with 100 rows and two CSS rules, CDP `Performance.getMetrics` measured about 0.46 and 0.44 ms/s total script time over 30 seconds, with no style recalculations during the idle window. These are page totals, not isolated attribution. Before and after 20 and 40 mount/remove cycles with forced collection, both runs reported 207 nodes, 26 listeners and three output rules. Heap usage grew by about 11 KB and 22 KB respectively between cycles 20 and 40. Stable counts on this fixture do not prove absence of leaks.

## Follow-up probes

- **Rule ownership:** the [prototype comparison](0005-rule-dependencies.md) measures the advantage of selector reuse and documents its counterexamples. [Dependency tests](../../test/browser/dependencies.test.ts) cover readable imports, `:has()`, sibling state, `::before` and `::after`, a flex-resized query container and color transitions.
- **CSSOM latency:** in Chrome 159, change the last rule's background to red immediately after applying the adapter and sample every 50 ms. After 10,000 unused rules, the first observation of `#6a0000` went from about 5.64 s to 0.58 s when unfinished slices resumed after 16 ms rather than 400 ms. This is one exploratory run each, not a timing guarantee.
- **Transitions:** a 120 ms transition from white to red produced `#373737` after an incremental update but `#6a0000` on a fresh pass. Reading the last transition keyframe produced `#6a0000` on both paths and restored red when disabled.
- **Startup:** capture a headless Chromium 161 screencast from navigation on a local fixture. The flat page showed a white sample followed by dark at about 17 ms on both builds. With an 80 ms delayed tile, the revised card was dark at about 17 ms, the gutter at about 83 ms. A light interval remains while the tile is unknown. These sampled frames cannot establish a flash-free first paint.
- **Other pages:** in an Off → On → Off run, the background at (10, 310) on `example.com` went from `#eeeeee` to `#111111` and back; on the IANA example-domains help page it went from white to `#0f0f0f` and back. Neither run showed an image analysis fetch. These are spot checks, not whole-page equivalence.

## Remaining limits

Unreadable stylesheets hide dependency information. Selector hints are not exhaustive, generated content support does not cover every pseudo-element, and transitions on generated boxes and arbitrary keyframe animations are not fully modeled. Complex overlaps, multiple backgrounds, partial gradients and uncertain images remain conservative. The [evaluation targets](validation-plan.md#performance) are not guarantees on arbitrary sites.
