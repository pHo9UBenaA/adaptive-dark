# 0013 · Publish selector colors once and batch exceptions separately

Status: Accepted target, partially implemented. Revises [0012](0012-selector-rendering.md).

## Publication budget

Use one renderer per scope. Publish the base colors once at activation or after a batch of stylesheet edits. Read any uncertain results with that sheet active, then publish at most one correction sheet. Covered insertions, hover, focus, class changes and relational matches should require no stylesheet writes. If new exceptions appear, publish only the changed correction batch.

Count writes to extension stylesheets, not Chrome's internal style recalculations. Adding or removing a marker attribute can still invalidate styles. Removing an empty correction sheet also changes the cascade. A low write count alone does not demonstrate low latency.

## Implemented path

[Activation](../../src/adapters/dom/rule-rendering.ts) now tries selector rendering regardless of mutation scope. The [compiler](../../src/adapters/dom/rule-palette.ts) preserves container conditions, reopens supported named layers in the author's order and leaves font, counter and property registrations alone. Dormant color keyframes do not disqualify a page. Starting a matching animation triggers reconsideration.

[Corrections](../../src/adapters/dom/corrections.ts) share one removable screen stylesheet. The input for each exception determines how it can be updated without reading back the extension's own colors:

- Read literal inline colors and borders from the author's declaration, not the computed output.
- Keep the original foreground and a non-inheriting background in separate custom properties for isolated image labels and compositing effects.
- Raise the opacity of dim variable text against its backing. Use the mapped ink as a live input so changing the variable to transparent still hides the text.
- For residual colors obscured by a previous correction, temporarily remove only the corresponding markers. Restore them before yielding. Use the parent's planned surface when calculating child contrast before publication.

An unreadable stylesheet is not a prerequisite for local readback. A translucent literal, for example, can pass through the compiler unchanged and still need a correction after the browser resolves its backing.

The initial [coverage check](../../src/adapters/dom/rule-coverage.ts) runs synchronously. Later checks compare elapsed time with a 2 ms budget every 128 candidates and publish a dirty batch before yielding. A scan can span multiple frames. The budget does not bound the cost of a style flush or guarantee a single publication for the entire scan.

## Migration limits

[Page rendering](../../src/adapters/dom/page.ts) still switches the whole document to resolved conversion for unsupported inputs. Examples include some imports, anonymous layers, layered priority conflicts, open shadow roots, active color animations and complex backing groups. A failed verification can therefore cost more than two writes. The resolved renderer batches rule text but still suspends its output and may retry conflicting pairs. Removing that renderer requires preserving actual behavior, including gradients, image decorations and uncertain overlapping labels.

## Evidence

[Browser tests](../../test/browser/rule-rendering.test.ts) check publication counts, live relational and container changes, protection of hidden text, failure cleanup and restoration. A 160-row opaque-sheet case checks that the first slice restores all temporarily removed markers before it yields.

A synthetic Chromium run at `c2074e9` used 49 visible rows, another hidden list, 33 container queries, 13 inactive color animations, 13 property registrations, one inline background and two inline effects. The feature counts informed the fixture; the definitions and states were invented. Across 30 clicks per variant, median / nearest-rank p95 from click timestamp to the second animation frame callback was 32.4 / 32.7 ms disabled, 67.8 / 80.1 ms with the earlier package and 34.4 / 35.0 ms with the candidate. Both toggled rows were checked every time. This is not a measurement of presentation, startup or live mailbox navigation.

A second run at `8053929` used the same synthetic feature counts, two inline effects (opacity and a gradient) and no unreadable sheet. Each action ran 30 times per variant, rotating the variant order each round. Values are median / nearest-rank p95 in milliseconds. The last column summarizes the paired differences, not differences between percentiles.

| Checkpoint     |    Disabled | Earlier package |   Candidate | Candidate minus disabled |
| -------------- | ----------: | --------------: | ----------: | -----------------------: |
| Initial list   | 21.6 / 31.8 |     69.3 / 78.4 | 54.1 / 65.3 |              32.7 / 44.1 |
| Open detail    | 32.4 / 33.6 |     64.4 / 68.8 | 34.4 / 35.4 |                2.1 / 3.1 |
| Return to list | 32.0 / 32.5 |     60.8 / 64.4 | 32.1 / 32.8 |                0.0 / 1.2 |
| Replace page   | 32.0 / 32.3 |     63.3 / 65.2 | 32.3 / 34.2 |                0.4 / 2.3 |

The initial checkpoint starts at navigation and ends at the first post-DOMContentLoaded frame callback with 49 rows, a visible list and the expected list, row and inline colors. The other checkpoints start at the click timestamp and end at the second frame callback. Each checks view visibility, expected colors, page index and either 110 detail sections or 49 rows. The fixture changes views synchronously, with no server latency. These checks do not measure pixels presented to the user.

In a follow-up to the [static survey](0012-selector-rendering.md#evidence-and-acceptance), the selector path stayed active on 4 of 23 comparable pages, up from 2 before checking residual colors on readable sheets. The 108 comparable samples on those four pages had no observed drop from at least 4.5:1 to below 3:1 and no remaining surface above 0.5 relative luminance. The samples excluded complex backdrops. These results do not establish visual parity or eligibility on a signed-in application.
