# 0012 · Let Chrome update matching colors before resolving individual elements

Status: Implemented for a subset of document-wide dependencies. Revises [0005](0005-rule-dependencies.md) and [0011](0011-rendering-fast-paths.md). The existing element renderer remains the fallback.

## Decision

If the existing dependency scan would invalidate the document, try a removable screen stylesheet first. [Compile](../../src/adapters/dom/rule-palette.ts) foreground and background declarations independently, preserving selectors, order, priority, sheet media, `@media` and `@supports`. Let Chrome match new rows, `:has()`, hover and focus without replacing the sheet. Local and sibling updates keep the existing element renderer.

Map literal text against the brightest mapped literal surface. For variable colors, use relative OKLab expressions with the [same coefficients](../../src/domain/palette.ts) as the element renderer. Chrome resolves the input for each consumer. An expression cannot perform the palette's contrast search. When a rule needs verification, [inspect the result](../../src/adapters/dom/rule-coverage.ts) while the stylesheet is enabled. A readable foreground outside the palette need not force a retry. An uncovered surface, unreadable pair or active image can.

The first check is synchronous. Subsequent checks coalesce input and mutation signals and yield between groups of 128 candidates after a 2 ms budget. That is not a hard limit: collecting candidates and resolving styles can take longer. The existing visible-tab stylesheet poll also detects silent form selection changes. Title and script updates alone do not reset the theme.

## Limits

[Activation](../../src/adapters/dom/rule-rendering.ts) can decline a document before applying any rules, for example for cascade layers, imports, nested style rules, color keyframes, open shadow trees or inline paint. On failed verification, discard the selector output before resolving author values. This first version switches the **whole document**, not just the exceptional nodes. A stylesheet or theme refresh can reconsider the choice.

Palette membership is not a proof of cascade equivalence. An unreadable rule can be masked by a later override of equal specificity. The check does not verify every generated box, border, image pixel or animation frame. The selector path does not infer a page accent. Do not infer support for a particular application from its selector counts alone.

## Evidence and acceptance

[Browser tests](../../test/browser/rule-rendering.test.ts) check the selected row and a distant middle row synchronously, compare variable colors against the palette, and exercise fallback, cancellation and restoration. The [packaged test](../../test/e2e/injection.spec.ts) checks hover, selection and disable in an isolated browser.

In Chromium 161.0.8219.4, rotate a disabled extension, the previous package and the candidate over 30 clicks each. Toggle a selection and a distant row on a 49-row list with another hidden list, CSS variables, 430 readable `:has()` rules and one unreadable sheet. Most selectors were inert. Assert both row colors after each toggle. Median / nearest-rank p95 from click timestamp to the second animation frame callback: disabled 32.0 / 33.7 ms, previous package 76.6 / 84.0 ms and candidate 33.7 / 36.0 ms. This measures a synthetic frame checkpoint, not presentation, route completion or live application performance.

In a convenience survey of 25 public pages with page scripts disabled, 23 had comparable text samples. The initial conservative selector path ran on none. After supporting relative colors and conditional rules and checking actual results, one selected this path. The rest used or would require the element renderer. This measures eligibility on static inputs, not site prevalence or correctness. Further expansion needs evidence from documents that currently fall back, including a comparison of startup costs and [interaction latency](validation-plan.md#performance).
