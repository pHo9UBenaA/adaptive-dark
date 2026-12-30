# 0014 · Evaluate the base palette separately from additional corrections

Status: Accepted for evaluation. The release defaults and retained strategies are undecided.

## Decision

Prioritize legibility, recognizable control states and responsiveness over preserving each site's colors. Compare three base plans within the [same renderer](0013-batched-corrections.md), starting with A and corrections off:

| Plan         | Input                                                                              | Question                                                     |
| ------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| A · Fixed    | Shared colors for the canvas, text, links and controls, without compiling site CSS | How far can one stylesheet go?                               |
| B · Palette  | Shared colors applied through readable site selectors                              | Does following site rules justify parsing and tracking them? |
| C · Adaptive | Transform the site's colors and sample its accents                                 | What does preserving the original palette add?               |

Adjust brightness, contrast, saturation, warmth and OLED in all plans. Do not infer depth from DOM nesting or give every container an opaque background. B and C share selector traversal and preserve cascade order and conditions. Do not silently switch base plans to handle exceptions.

Additional corrections are independent of the base. Off means skipping correction discovery, style checks, image analysis, motion processing and their subscriptions, not merely hiding the resulting sheet. On can add latency, so show the tradeoff beside the control. Retain the per-scope publication budget: one base and at most one aggregated correction sheet per activation. Access, forced colors and native theme detection remain independent of palette selection.

Use the existing global and site settings, not another inheritance layer. Save applies without reloading an already injected page. Resetting a site removes its entire override. Start fresh profiles at A with corrections off. Read saved preferences predating both fields as C with corrections on so an upgrade does not silently change the user's current appearance.

## Rendering boundaries

A without corrections publishes only document CSS. It does not walk the DOM for open shadow roots, infer accents, compile rules or poll CSSOM. Common layout boxes inherit text color and use a transparent background even when they have inline styles. Inline `!important` declarations still take precedence. This can erase a background-only state. Theme and access checks still run. With corrections enabled, A can inspect displayed styles but does not compile author keyframes. It cannot recover a state already hidden by its base CSS.

B uses the shared palette rather than transforming the original hue. It preserves alpha and gives selected interaction and relational selectors a distinct surface. This is a heuristic: `:has()` does not necessarily imply selection, and ordinary class changes can still map to the same color. Both B and C follow readable stylesheet edits and discover open shadow roots even with corrections off.

## Exit criteria

Compare all six combinations against disabled rendering on identical startup, open, return and pagination workloads. Check contrast, controls, selected states, transparent content and cleanup separately from timing. Do not count an unreadable or missing state as a performance win. Synthetic timings do not establish live application performance. Remove strategies that offer no useful tradeoff after evaluation rather than committing to permanent support for six configurations.

## Evaluation at 7f1870d

The [synthetic list workload](0013-batched-corrections.md#evidence) ran 30 rounds per action with all six configurations and a disabled baseline, rotating their order. Startup waited for the visible list, row count and main surface, recording row and inline colors separately because those vary by plan. Navigation checked visibility, item counts, page index and main surface at the second frame callback. Values are median / nearest-rank p95 of paired additional milliseconds. A negative difference near zero is timing noise.

| Base | Corrections |     Startup |      Open |     Return | Next page |
| ---- | ----------- | ----------: | --------: | ---------: | --------: |
| A    | Off         |   5.4 / 9.7 | 0.1 / 1.2 | −0.1 / 1.6 | 0.0 / 1.0 |
| A    | On          | 37.6 / 47.7 | 2.7 / 4.0 |  0.0 / 1.1 | 0.2 / 1.7 |
| B    | Off         | 13.0 / 16.1 | 0.0 / 2.0 | −0.2 / 1.8 | 0.1 / 0.8 |
| B    | On          | 46.8 / 54.5 | 2.5 / 4.3 | −0.2 / 0.9 | 0.4 / 1.7 |
| C    | Off         | 13.3 / 17.1 | 0.2 / 1.1 | −0.1 / 0.7 | 0.0 / 1.3 |
| C    | On          | 45.4 / 56.5 | 2.5 / 4.1 |  0.0 / 1.1 | 0.5 / 1.6 |

A lost both the relational footer signal and the selected row highlight in every round, even with corrections on. B and C retained both in every round. Inline paint stayed unchanged with corrections off and was converted with corrections on. These timings measure callbacks, not presentation or signed-in Gmail.

The public HTML/CSS survey attempted 25 pages. Two failed to load. Each configuration ran on the same loaded pages with extension output removed between runs. The sample excludes complex backgrounds, unknown canvases and text no longer visible at the same checkpoint. Counts vary by plan and do not represent paired measurements of identical text. Loss means a drop from at least 4.5:1 to below 3:1. Light means a background above 0.5 relative luminance.

| Base | Corrections | Comparable pages | Loss / initially readable | Light / comparable |
| ---- | ----------- | ---------------: | ------------------------: | -----------------: |
| A    | Off         |               21 |                 106 / 564 |           41 / 615 |
| A    | On          |               21 |                   2 / 564 |            2 / 615 |
| B    | Off         |               22 |                   1 / 577 |          132 / 670 |
| B    | On          |               22 |                   0 / 580 |            3 / 670 |
| C    | Off         |               22 |                   2 / 580 |          132 / 670 |
| C    | On          |               22 |                   0 / 580 |            3 / 670 |

Keep A as the low-work baseline, not a release recommendation. The larger startup difference came from enabling corrections, not choosing between B and C. The measurements do not establish a speed advantage for B over C. Reconsider retaining both after comparing which site-specific colors and controls remain usable in everyday use.
