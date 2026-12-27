# 0003 · Separate background confidence from traversal

Status: Accepted. See [pattern eligibility](implementation-results.md#pattern-eligibility-and-the-reported-site) for the implemented subset.

## Decision

Continue exploring descendants even when a backdrop cannot be determined. Neither skipping the subtree nor treating it as a dark surface protects both text over images and independent cards. [Browser probes](browser-findings.md#backgrounds) show that even DevTools cannot supply a final pixel color for every text run.

| Evidence at the text                                       | Action                                                                                                                                                                                                                    |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Known opaque surface                                       | Evaluate foreground and surface together. Restart here even inside an unknown region, unless an effect such as group opacity still mixes in the backdrop.                                                                 |
| Transparent or translucent background over a known surface | Carry the visible surface forward or composite the layers in order. Include foreground alpha in the contrast check.                                                                                                       |
| Gradient or repeated decoration                            | Change the background only if the result can be bounded across the text area. Test the least favorable contrast, not an average or a single stop.                                                                         |
| Unknown image, overlap, mask, blend or group effect        | Preserve the original foreground/background pair, including inherited color. If a parent change would break that pair, protect the affected region before changing the parent. Continue looking for independent surfaces. |

A DOM ancestor is not necessarily the painted backdrop. [Hit testing](https://www.w3.org/TR/cssom-view/#dom-document-elementsfrompoint) can flag possible overlap, not prove what was painted. Avoid geometry reads for every node.

## Color and image tradeoffs

Retain the [existing palette](../../src/domain/palette.ts) as a comparison point: it already uses OKLab axes for adjustment and linearized sRGB for relative luminance. [OKLCH](https://www.w3.org/TR/css-color-4/#ok-lab) lightness is not a contrast ratio. Compare browser relative colors with the existing transform after gamut mapping and compositing. For example, white at 25% alpha on black yields about `#404040` in an sRGB composite, roughly 2:1 rather than the opaque pair's 21:1.

For measurable fixtures, target [4.5:1 for normal text and 3:1 for large text](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), and [3:1 for essential control and state indicators](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html), not every decorative border. Report unknowns separately. These are evaluation targets, not a page-wide WCAG claim. Do not replace these checks with APCA without a separate comparison.

## Page patterns

Prefer a background-only [multiply blend](https://www.w3.org/TR/compositing-1/#blendingmultiply) with an opaque dark base for eligible page decorations. In the simple sRGB case, each output channel is at most the base channel: white yields the base, black stays black and transparency reveals the base. Check contrast against the whole range, including text alpha. The blend itself requires no URL rewrite or whole-element filter. Classification may require an image request. The [boundary probes](boundary-findings.md#background-only-blending) also show why painting `html` can change how a `body` pattern covers the viewport.

Restrict evaluation to the page canvas with one repeating URL layer, automatic size, normal blend, no mask, group effects or competing root background. Preserve propagation from `body` when it supplies the canvas. Exclude content images, buttons, sprites, fixed covers, multiple layers and ambiguous compositions. A light fallback color, repetition or a small image alone does not identify decoration. Test a repeating logo and photo with the same CSS as a texture. If the signals cannot distinguish them, keep the image unchanged and report the limitation rather than treating the pattern as solved.

The original no-request policy is superseded by [0006 · Image access](0006-image-access.md). A typed CSS image was drawable but pixel readback failed even for a same-origin tile in the [isolated-world probes](boundary-findings.md#extension-access). The revised design allows bounded same-origin image requests without production debugger or screen capture access.

Validate with synthetic patterns, photos, logos, transparent children, opaque cards, gradients, sibling overlays and focus rings. Compare inherited and explicit text colors before conversion, after conversion and after restoration. Repeat during a theme switch and failed image load. A dark card alone does not count as fixing a still-bright page pattern.
