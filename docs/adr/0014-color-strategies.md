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

### Fixed roles

A uses [HTML and ARIA roles](../../src/adapters/dom/styles/fixed-styles.ts), not class names or nesting depth. Articles, site navigation, overlays and controls have separate surfaces. Generic wrappers and table cells stay transparent so that images and selected rows remain visible. Selection takes precedence over hover and active backgrounds; a keyboard focus ring moves outside the selected control. Native pickers keep their browser appearance. The [palette](../../src/domain/rendering.ts) tunes text and borders against the brighter of the active and selected surfaces.

Style placeholders, selection, list markers and modal backdrops. Leave arbitrary `::before` and `::after` fills alone. CSS selectors cannot reliably distinguish a white panel from an icon, a mask or an intentional overlay. A light generated panel can therefore remain light.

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

## Page background images

A applies `background-blend-mode: multiply` to `html` and `body` in its base sheet. The correction pass must not restore a transparent fill underneath those images. This avoids image analysis for page backgrounds but also darkens photos and flattens them to black on a black OLED canvas. Descendant images keep their existing safeguards.

With corrections on, B and C omit the fallback fill on `html` when the body has a background image. Otherwise the opaque root prevents the body background from covering the canvas and disqualifies it from the [texture check](../../src/adapters/dom/pattern.ts). Only a verified light tile gets the multiply treatment. Neither strategy analyzes images with corrections off.

## Fixed role evaluation at b237e44

Compared with e6ece02, the fixed stylesheet now recognizes explicit selection and other control states. A class change with no semantic state can still be invisible. The same HTML/CSS survey produced comparable samples on 22 of 25 pages. With corrections off, severe contrast losses fell from 99/577 to 57/578 initially readable samples; light backgrounds fell from 38/628 to 16/670. With corrections on, losses were 2/565 and 2/566 respectively. These are aggregate counts, not judgments about every element or the same text in every run.

On static Bulma, Wikipedia, GitHub and MUI pages, both opaque and translucent overrides for broad non-control `::before` and `::after` selectors added fills to 199 previously transparent boxes and changed six masked boxes. Restricting the override to `html`, `body` and `main` changed none of the sampled boxes on those pages, but recolored a masked icon in a synthetic `main::after` case. Neither approach reliably isolated light panels. The [browser tests](../../test/browser/fixed-styles.test.ts) protect generated decorations and exercise keyboard, pointer and table states.

Wrapping every role list in `:where()` raised median Chrome style recalculation time from 8.0 to 14.1 ms when inserting and removing 10,000 elements. Exposing tag and attribute selectors directly reduced the final paired comparison to 8.1 versus 7.5 ms, with one recalculation each. Layout median/p95 was 7.1/9.0 versus 7.3/11.1 ms. In 30 rotated rounds of the synthetic list workload with `aria-selected` on the new row, startup medians were 27.0 versus 25.2 ms with corrections off and 59.8 versus 57.5 ms with corrections on. Paired median changes across open, return and pagination ranged from −0.6 to +0.7 ms. These are not measurements of signed-in Gmail.
