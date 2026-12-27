# Rendering redesign: implementation results

The adapter now traverses uncertain backgrounds, resumes conversion on independent surfaces and reuses equivalent output. [Browser tests](../../test/browser/backdrop.test.ts) cover inherited text, opaque cards, opacity groups and page tiles. [Cascade tests](../../test/browser/paint.test.ts) cover loss of either side of a color pair. [Packaged tests](../../test/e2e/injection.spec.ts) cover a CSSOM edit with no mutation record, print, deactivation and image requests.

## Pattern eligibility

At `ea31136`, only an existing matching DOM image could qualify. Page gutters with a CSS-only texture stayed bright. The [revised policy](0006-image-access.md) allows the [tile reader](../../src/adapters/dom/pattern.ts) to inspect eligible CSS-only images. Simple light CSS gradients follow a [separate path](../../src/adapters/dom/gradient.ts) that preserves stop positions without a request.

At `7d19400`, an exploratory check combined a repeating body texture with a thin header separator. With the packaged script in headless Chromium 161 and a temporary test grant, screenshot samples at x = 10 changed as follows:

| Area         | y        | Off       | On        | Off again |
| ------------ | -------- | --------- | --------- | --------- |
| Header       | 50       | `#ffffff` | `#1c2223` | `#ffffff` |
| Toolbar      | 175      | `#d9f4fd` | `#122126` | `#d9f4fd` |
| Page gutters | 310, 500 | `#f8f8f8` | `#0f1315` | `#f8f8f8` |

The browser observed analysis requests for the PNG texture and GIF separator. Request events do not establish whether both responses required network transfers. The first heading retained its bounds.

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
- **Other pages:** in an Off → On → Off run, the background at (10, 310) on a page with a transparent body went from `#eeeeee` to `#111111` and back; on a page with an opaque body it went from white to `#0f0f0f` and back. Neither run showed an image analysis fetch. These are spot checks, not whole-page equivalence.

## Integrated rendering decisions

At `6b70cd4`, the [packaged fixture](../../test/e2e/injection.spec.ts) held a deferred script while checking the mapped midpoint of a paused CSS animation. It also narrowed a pointer-transparent backing, switched the system preference, confirmed `SecurityError` on a cross-origin sheet and changed a checkbox without dispatching an event. All five ZIP cases passed with the 10,000-row stress option on both pinned Chrome builds.

Repeating the 30-pair insertion workload against the same original baseline gave these 10,000-row median / p95 times in milliseconds:

| Chrome |      Baseline |   Integrated |
| ------ | ------------: | -----------: |
| 126    | 102.9 / 146.9 |  72.0 / 74.4 |
| 154    |  78.65 / 89.4 | 55.05 / 60.2 |

With 100 static rows and readable sheets, total script time was 0.44 and 0.42 ms/s with no style recalculations during the 30-second observation. The three animation event listeners brought the count to 29. Both runs retained 207 nodes, 29 listeners and three output rules after 20 and 40 removal cycles.

## Opaque sheet sampling

Counting offscreen entries at 12 per 400 ms would take about 167 seconds to rotate over 5,000 rows. [Visible-only rotation](0009-opaque-sheets.md) avoided that delay but repeatedly suspending inherited styles on wide branches raised idle style recalculation time to 55.1 and 46.2 ms/s. The adaptive delay at `5ed2b45` reduced that cost. Add an unreadable cross-origin focus rule and measure the same 30-second idle window. Values are page-wide script / style recalculation times in ms/s, not isolated extension costs.

| Chrome |    100 rows |  5,000 rows |
| ------ | ----------: | ----------: |
| 126    | 1.05 / 1.35 | 0.79 / 2.49 |
| 154    | 1.06 / 1.25 | 0.71 / 2.37 |

For a separate response check, position 5,000 rows below the viewport before a visible article in DOM order. Toggle its checkbox property six times without events. An unreadable `article:has(:checked)` rule switched the surface between white and red. The converted colors alternated correctly within 259–492 ms on Chrome 126 and 252–485 ms on Chrome 154. Checked state is tested independently of the style delay. These results do not bound latency for arbitrary silent CSS changes.

## Remaining limits

Unreadable stylesheets hide dependency information. Selector hints are not exhaustive, generated content support does not cover every pseudo-element, and transitions on generated boxes and arbitrary keyframe animations are not fully modeled. Complex overlaps, multiple backgrounds, partial gradients and uncertain images remain conservative. The [evaluation targets](validation-plan.md#performance) are not guarantees on arbitrary sites.
