# 0008 · Use overlap evidence to reject unsafe color changes

Status: Accepted. The [layer guard](../../src/adapters/dom/overlap.ts) handles a restricted two-child layout, not a general compositor.

## Decision

Keep the ancestor path for ordinary flow. For a transparent text region with evidence of overlapping siblings, treat bounds as a way to find possible conflicts, not as proof of coverage. Limit checks to visible candidates and batch geometry reads before writes. Include known positioned surfaces even if they ignore pointer input. A hit-test result can add a conflict, never clear one by itself.

Accept a sibling as a backdrop only if ordering and full coverage can be established in a simple shared stacking context: one opaque solid rectangle behind the text, no intervening paint, clipping, rounded edges, transforms, group opacity, masks or blending. Otherwise preserve the affected foreground and backing together, including inherited ink. Continue at independently opaque descendants as in [0003](0003-backgrounds-and-contrast.md). On budget exhaustion preserve the uncertain pair. Reevaluate affected regions on movement, scroll and resize; do not query every text node every frame.

## Why not reconstruct the paint stack?

In headless Chrome 126.0.6478.182 and 154.0.8037.92, place four adjacent 100 × 100 positioned siblings over black and cover them with a transparent span. Compare `elementsFromPoint` at each center with screenshot pixels at device scale 1. Both builds agreed:

| Sibling                        | Hit behind span | Pixel     |
| ------------------------------ | --------------- | --------- |
| White                          | Sibling         | `#ffffff` |
| White, `pointer-events:none`   | Root            | `#ffffff` |
| White, opacity 0.5             | Sibling         | `#808080` |
| Vertical white-to-red gradient | Sibling         | `#ff7e7e` |

The ancestor supplied black in all four cases. [Hit testing](https://www.w3.org/TR/cssom-view/#dom-document-elementsfrompoint) missed a completely opaque backing. A background-color read missed the gradient and did not include group compositing. [Paint order](https://www.w3.org/TR/CSS22/zindex.html) is not DOM order. Screenshots were test oracles only; neither production capture nor debugger access is required.

## Narrow prototype

Give each isolated section exactly two absolutely positioned children: a white backing followed by a transparent label. Check full rectangle containment, auto stacking level, solid fill, unit opacity and absence of clipping, transforms and rounding. Emit removable `#1d1d1d` backing and `#e8e8e8` ink only on acceptance. On both builds the plain and pointer-transparent backings qualified. Screenshot samples beside the label went from white to `#1d1d1d` and back. The other seven cases (half opacity, 40% width, rounded corners, translation, circular clip, gradient and negative stacking level) kept their original sampled pixels. The fixture fixes sibling order and isolation by construction; it does not discover them on arbitrary pages.

## Cost and limits

On an Apple M1 with a 1280 × 720 viewport and 5,000 ten-pixel rows, read all bounding rectangles after layout, or also hit-test once per visible row at x = 10. Alternate operation order over 30 frames per variant. Median / nearest-rank p95 milliseconds:

| Chrome |    Bounds | Bounds plus visible hit tests |
| ------ | --------: | ----------------------------: |
| 126    | 1.6 / 1.9 |                  35.65 / 36.8 |
| 154    | 1.7 / 2.0 |                  26.65 / 27.9 |

Even the visible subset exceeded a 60 Hz frame. Reject exhaustive hit testing. The adapter checks at most 32 candidate pairs per update and observes the sizes of the two layers. [Eligibility tests](../../test/browser/layers.test.ts) cover each edge and zero-sized labels. [Rendering tests](../../test/browser/overlap.test.ts) cover restoration, changes to coverage and sibling removal. Sticky movement, arbitrary stacking contexts and more than two layers are outside this guard.
