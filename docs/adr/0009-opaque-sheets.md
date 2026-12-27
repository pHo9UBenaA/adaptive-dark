# 0009 · Recheck rendered effects of unreadable stylesheets

Status: Accepted. The [sampler](../../src/adapters/dom/sampling.ts) shares the [0004](0004-update-lifecycle.md) visible-tab stylesheet sweep.

## Evidence

Serve an article with a checkbox and a stylesheet from different loopback hostnames without CORS. Set blue on the article, red on hover and green on `article:has(input:checked)`. In headless Chrome 126.0.6478.182 and 154.0.8037.92, the sheet applied, `cssRules` threw `SecurityError`, a page fetch failed with `TypeError` and `no-cors` returned an opaque response with no readable bytes. See [CSSOM](https://www.w3.org/TR/cssom/#dom-cssstylesheet-cssrules) and [content-script request restrictions](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests#cross-origin-network-requests).

Moving the pointer and setting `input.checked = true` changed resolved ink from blue to red to green with zero observed attribute, child or text mutations. An important output rule masked green with white. Disabling output exposed green; enabling it restored white. A second probe used inherited blue: excluding just the span from white output still returned white. Excluding its parent as well returned blue.

## Decision

Flag opaque scopes separately from priority conflicts. Keep using browser-resolved values; do not request unrelated host permissions, refetch author sheets or assume that unreadable rules have no dependencies. Coalesce interaction, form, attribute, viewport and stylesheet-load signals. Include non-control hover targets and affected ancestors. Treat selector hints from readable sheets as incomplete in a mixed scope.

Prefer checks during existing author-style reads. For silent changes, rotate visible candidates only while active and visible. A local sample must exclude extension output on the relevant inheritance chain, not just the leaf, and restore it synchronously even on failure. Compare against the previous **author** values. Invalidate the wider scope on a difference. If isolating the chain is unsafe or expensive, defer to a batched refresh. Do not poll by toggling the whole output sheet for each candidate.

## Cost of reading the source

On an Apple M1, use 5,000 sibling rows with explicit black ink and an adopted `div:not([data-source])` white override. Measure disabling and reenabling the sheet around one or all source reads versus setting and removing the exclusion on one leaf. Force output readback after each operation. Alternate order for 30 samples per operation. Median / nearest-rank p95 milliseconds:

| Chrome | Global, one read | Global, all reads | Exclude one leaf |
| ------ | ---------------: | ----------------: | ---------------: |
| 126    |        9.7 / 9.9 |       12.1 / 12.7 |       <0.1 / 0.1 |
| 154    |     10.15 / 10.8 |       12.3 / 12.5 |       <0.1 / 0.1 |

A second fixture put a blue parent and 1, 10 or 100 nested inline descendants beside 5,000 unrelated rows. Exclude the parent and every descendant on the path, read blue, remove the exclusions and verify white. All 30 iterations per depth passed on both builds. At depth 100 the median / p95 was 0.6 / 0.9 ms on both. These were narrow branches; excluding a common ancestor with many descendants may invalidate much more of the tree.

An `IntersectionObserver` keeps offscreen rows out of the rotation. Each completed sweep can sample up to 12 candidates. The sampler compares ink, background color, image and border colors and restores suspended markers in `finally`. After an expensive batch, it budgets roughly 3 ms/s for source and restoration recalculations based on the last measured read. This estimate is not a hard CPU cap. Checked-state changes on inputs and options bypass the style cooldown. See [idle and response measurements](implementation-results.md#opaque-sheet-sampling). [Browser tests](../../test/browser/stylesheets.test.ts) exercise silent form changes, hidden rows, rotation, removal and read failures. Changing a marker can itself notify page observers or trigger transitions. Bound the work by the [idle budget](validation-plan.md#performance), not a promised refresh interval for every element. Silent offscreen changes and arbitrary unknown selector relationships cannot be detected synchronously by this design.
