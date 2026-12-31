# Rendering engine decisions

The renderer publishes selector rules and batches local corrections. Chrome handles ordinary selector changes. Earlier records describe the alternatives that led to this design. See the [extension guide](../../README.md) for current behavior and the [implementation report](implementation-results.md) for measured results and remaining limits.

| Accepted design record                                              | Decision                                                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [0001 · Engine scope](0001-engine-scope.md)                         | Design the complete engine rather than patch a single site.                                 |
| [0002 · Conversion ownership](0002-conversion-ownership.md)         | Share output, not arbitrary copies of author selectors.                                     |
| [0003 · Backgrounds and contrast](0003-backgrounds-and-contrast.md) | Preserve uncertain pairs while evaluating independent descendants.                          |
| [0004 · Update lifecycle](0004-update-lifecycle.md)                 | Reconcile changes by scope and discard obsolete work.                                       |
| [0005 · Rule dependencies](0005-rule-dependencies.md)               | Use author rules for invalidation and generated content, not to replace cascade resolution. |
| [0006 · Image access](0006-image-access.md)                         | Allow bounded same-origin reads of eligible CSS-only decorations.                           |

The following decisions document the browser probes and the subset implemented in the adapter. The [packaged regression](../../test/e2e/injection.spec.ts) exercises all four together.

| Design record                                             | Decision                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [0007 · First paint](0007-first-paint.md)                 | Overlap activation checks with parsing rather than paint before authorization. |
| [0008 · Overlap](0008-overlap.md)                         | Use geometry to flag uncertain pairs, not to reconstruct every painted pixel.  |
| [0009 · Opaque sheets](0009-opaque-sheets.md)             | Check resolved effects without polling the entire document for each sample.    |
| [0010 · Animation ownership](0010-animation-ownership.md) | Preserve the timeline and avoid remapping a shared animation for one consumer. |

[0011 · Rendering fast paths](0011-rendering-fast-paths.md) proposes criteria for skipping work, with examples from Hono and Elysia. [0012 · Selector rendering](0012-selector-rendering.md) records the first trial. [0013 · Batched corrections](0013-batched-corrections.md) describes the current renderer, its publication budget and remaining limits.

[0014 · Color strategies](0014-color-strategies.md) separates the choice of base palette from optional corrections during evaluation.

[0015 · Frame activation](0015-frame-activation.md) limits embedded conversion to an active chain of same-origin documents.

[Browser findings](browser-findings.md) cover cascade, color expressions and DevTools. [Chrome boundary probes](boundary-findings.md) cover extension access, background blending and the packaged baseline. The [validation plan](validation-plan.md) defines performance budgets and conditions for revisiting decisions.
