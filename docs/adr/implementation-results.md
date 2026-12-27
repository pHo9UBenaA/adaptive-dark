# Rendering redesign: implementation results

The adapter now traverses uncertain backgrounds, resumes conversion on independent surfaces and reuses equivalent output. [Browser tests](../../test/browser/backdrop.test.ts) cover inherited text, opaque cards, opacity groups and page tiles. [Cascade tests](../../test/browser/paint.test.ts) cover loss of either side of a color pair. [Packaged tests](../../test/e2e/injection.spec.ts) cover a CSSOM edit with no mutation record, print, deactivation and image requests.

## Pattern eligibility and the reported site

The [tile check](../../src/adapters/dom/pattern.ts) requires a matching, complete image already in the document. It reads at most 128 × 128 pixels and accepts only varied, opaque grays with channels from 240 to 255, subject to the page background checks. This is a narrow heuristic, not semantic recognition. An identical low-contrast logo could qualify; ordinary photographs, transparent images, unverified CSS-only patterns and gradients do not receive this treatment.

With the packaged script in headless Chromium 161, signed-out `/member/` redirected to the public e-typing home page. Switching Off → On → Off changed the navigation background from `#fff2d8` to `#241d0f` and back, the member bar from `#d9f4fd` to `#122126` and back, and the footer from `#f3f3f3` to `#1d2324` and back. There was one tile request in total. The CSS-only page texture had no matching DOM image. **The page gutters remained light.** The earlier [manual blend](boundary-findings.md#background-only-blending) was not evidence of automatic eligibility. The signed-in view remains unverified.

## Repeated rows

Compared a clean rebuild of `b26ac5e` with `759c5ee` on an Apple M1, macOS, new headless Chrome for Testing. Used the [boundary workload](boundary-findings.md#repeated-row-baseline), default Playwright viewport, a separate temporary profile per build and version, and 30 paired insertions per size. Alternated which profile ran first. Checked the first, middle and last row, then removed the section. Times are median / nearest-rank p95 in milliseconds, rounded to one decimal.

| Chrome         |   Rows |      Baseline |  Redesigned |
| -------------- | -----: | ------------: | ----------: |
| 126.0.6478.182 |    100 |   31.3 / 33.5 | 15.3 / 16.7 |
| 126.0.6478.182 |  5,000 |   52.8 / 66.2 | 38.6 / 40.8 |
| 126.0.6478.182 | 10,000 | 102.6 / 147.6 | 70.8 / 75.3 |
| 154.0.8037.92  |    100 |   29.9 / 33.9 | 16.6 / 19.2 |
| 154.0.8037.92  |  5,000 |   44.0 / 50.5 | 30.1 / 31.2 |
| 154.0.8037.92  | 10,000 |   78.7 / 85.8 | 55.6 / 61.2 |

The 10,000-row median improved by about 31% and 29%. Some improvement comes from observing additions before the next frame, not necessarily less CPU work. This fixture has no important declarations or inaccessible sheets requiring an extra cascade check. It does not measure full presentation time. The final package at `ea31136` passed the separate 10,000-inline-row stress test on both builds.

## Idle and removal checks

On a visible static page with 100 rows and two CSS rules, CDP `Performance.getMetrics` measured about 0.24 and 0.26 ms/s total script time over 30 seconds, with no style recalculations during the idle window. These are page totals, not isolated attribution. Before and after 20 and 40 mount/remove cycles with forced collection, both runs reported 207 nodes, 26 listeners and three output rules. Heap usage grew by about 11 KB and 8 KB respectively between cycles 20 and 40. Stable counts on this fixture do not prove absence of leaks.

## Remaining validation

The visible-tab stylesheet scan compares readable top-level rules in slices. It does not observe every change in imported or opaque sheets, relational selectors, pseudo-elements or container conditions. Large-sheet scan latency, animated transitions, startup filmstrips and cross-site visual regressions have not been characterized. Keep these limits separate from the passing synthetic cases and the [evaluation targets](validation-plan.md#performance).
