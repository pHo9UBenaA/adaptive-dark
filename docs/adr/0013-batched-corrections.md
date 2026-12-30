# 0013 · Publish selector colors once and batch exceptions separately

Status: Implemented. Replaces the renderer selection in [0012](0012-selector-rendering.md) and the rotating sampler in [0009](0009-opaque-sheets.md).

## Publication budget

Use one renderer per scope. Publish the base colors once at activation or after a batch of stylesheet edits. Read any uncertain results with that sheet active, then publish at most one correction sheet. Covered insertions, hover, focus, class changes and relational matches should require no stylesheet writes. If new exceptions appear, publish only the changed correction batch.

Count writes to extension stylesheets, not Chrome's internal style recalculations. Adding or removing a marker attribute can still invalidate styles. Removing an empty correction sheet also changes the cascade. A low write count alone does not demonstrate low latency.

## Implemented path

[Page rendering](../../src/adapters/dom/page.ts) uses one [selector pipeline](../../src/adapters/dom/rule-rendering.ts) for the document and each discovered open shadow root. The [compiler](../../src/adapters/dom/styles/compiler.ts) expands readable imports in place, preserves conditions and nested selectors, reopens supported named layers in author order and leaves font, counter and property registrations alone. Starting a known paint animation triggers a check of its consumers. Dormant definitions alone require no timeline scans on insertion.

The [rendering policy](../../src/domain/rendering.ts) selects the base operations and whether to run corrections. Capture the document palette before publishing the first sheet: reading controls again for a new shadow root would sample our own colors. Each root owns its markers, animation targets and subscriptions. Moving an element between roots must not let its old observer remove its new marker.

[Corrections](../../src/adapters/dom/corrections/inspect.ts) share one removable screen stylesheet per root. The input for each exception determines how it can be updated without reading back the extension's own colors:

- Read literal inline colors and borders from the author's declaration, not the computed output.
- Keep the original foreground and a non-inheriting background in separate custom properties for isolated image labels and compositing effects.
- Raise the opacity of dim variable text against its backing. Use the mapped ink as a live input so changing the variable to transparent still hides the text.
- For residual colors obscured by a previous correction, temporarily remove only the corresponding markers. Restore them before yielding. Use the parent's planned surface when calculating child contrast before publication.

An unreadable stylesheet is not a prerequisite for local readback. A translucent literal, for example, can pass through the compiler unchanged and still need a correction after the browser resolves its backing.

When a plan needs verification, the initial [coverage check](../../src/adapters/dom/observation/coverage.ts) runs synchronously. Later checks compare elapsed time with a 2 ms budget every 128 candidates. A scan can span multiple frames. Inline changes, motion rules and residual corrections from the mutation batch share a [publication](../../src/adapters/dom/corrections/sheet.ts) at the end of the scan. The time budget does not bound a single style flush. A new input, such as a decoded image or a resize, can require another correction batch.

## Limits

There is no document-wide conversion fallback or whole-sheet suspension. Unknown images, layered priority conflicts and ambiguous animations can retain author colors. Solid cards inside an image can start their own mapped foreground. An opaque sheet can affect distant nodes, so verification may still read an entire scope. Late corrections can lag a state change, and the base sheet can mask a competing declaration. CSSOM edits rely on a visible-tab sweep in selector modes. Verified roots share a separate [form state check](../../src/adapters/dom/observation/form-state.ts) every 400 ms while visible. This lets fixed colors with corrections follow scripted changes to `:checked` without reading stylesheets. The write budget is per scope and input batch, not per navigation.

## Evidence

[Browser tests](../../test/browser/rule-rendering.test.ts) check publication counts, live relational and container changes, protection of hidden text, failure cleanup and restoration. A 160-row opaque-sheet case checks that the first slice restores all temporarily removed markers before it yields. A mixed inline and opaque update previously wrote CSS three times across two slices; it now writes once. [Integration cases](../../test/browser/unified-rendering.test.ts) check that a local exception does not suspend the base sheet or delay unrelated relational updates.

A synthetic Chromium run at `c2074e9` used 49 visible rows, another hidden list, 33 container queries, 13 inactive color animations, 13 property registrations, one inline background and two inline effects. The feature counts informed the fixture; the definitions and states were invented. Across 30 clicks per variant, median / nearest-rank p95 from click timestamp to the second animation frame callback was 32.4 / 32.7 ms disabled, 67.8 / 80.1 ms with the earlier package and 34.4 / 35.0 ms with the candidate. Both toggled rows were checked every time. This is not a measurement of presentation, startup or live mailbox navigation.

After retiring the document renderer, a run at `d176cef` used the same synthetic feature counts, two inline effects (opacity and a gradient) and no unreadable sheet. Each action ran 30 times per variant, rotating the variant order each round. Values are median / nearest-rank p95 in milliseconds. The last column summarizes the paired differences, not differences between percentiles.

| Checkpoint     |    Disabled | Earlier package |   Candidate | Candidate minus disabled |
| -------------- | ----------: | --------------: | ----------: | -----------------------: |
| Initial list   | 21.4 / 34.0 |     73.4 / 88.5 | 66.6 / 80.7 |              44.4 / 59.3 |
| Open detail    | 32.5 / 34.5 |     68.9 / 76.2 | 34.6 / 36.9 |                1.8 / 4.4 |
| Return to list | 32.2 / 33.6 |     62.1 / 67.2 | 32.5 / 33.8 |                0.2 / 2.0 |
| Replace page   | 32.0 / 33.1 |     65.3 / 69.9 | 32.5 / 34.1 |                0.7 / 1.8 |

The initial checkpoint starts at navigation and ends at the first post-DOMContentLoaded frame callback with 49 rows, a visible list and the expected list, row and inline colors. The other checkpoints start at the click timestamp and end at the second frame callback. Each checks view visibility, expected colors, page index and either 110 detail sections or 49 rows. The fixture changes views synchronously, with no server latency. These checks do not measure pixels presented to the user. Startup remains the largest cost. In an earlier run at `8053929`, before the migration was complete, paired startup overhead was 32.7 / 44.1 ms. The two runs were not interleaved, so they do not isolate the cost of the migration.

The hybrid implementation selected this path on 4 of 23 comparable pages in the [static survey](0012-selector-rendering.md#evidence-and-acceptance). After removing the fallback, the first survey found six cases of dark inherited text on dark cards inside an image-backed page. [Restoring mapped ink on independent cards](../../test/browser/backdrop.test.ts) fixed those cases.

At `d176cef`, 23 of 25 public HTML/CSS pages had comparable text samples. Of 692 comparable samples, 599 initially met 4.5:1. None of those dropped below 3:1, and none of the 692 had a remaining surface above 0.5 relative luminance. This excludes complex backdrops and 21 samples with a transparent background chain ending at a dark browser canvas. The earlier survey incorrectly assumed a white canvas for those samples. These thresholds do not establish full contrast compliance or visual parity on a signed-in application.
