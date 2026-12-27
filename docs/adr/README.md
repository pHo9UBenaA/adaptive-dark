# Rendering engine decisions

The design uses browser-resolved input and shared output rules. It separates background confidence from DOM traversal. See the [extension guide](../../README.md) for current behavior and the [implementation report](implementation-results.md) for measured results and remaining limits.

| Accepted design record                                              | Decision                                                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [0001 · Engine scope](0001-engine-scope.md)                         | Design the complete engine rather than patch a single site.                                 |
| [0002 · Conversion ownership](0002-conversion-ownership.md)         | Share output, not arbitrary copies of author selectors.                                     |
| [0003 · Backgrounds and contrast](0003-backgrounds-and-contrast.md) | Preserve uncertain pairs while evaluating independent descendants.                          |
| [0004 · Update lifecycle](0004-update-lifecycle.md)                 | Reconcile changes by scope and discard obsolete work.                                       |
| [0005 · Rule dependencies](0005-rule-dependencies.md)               | Use author rules for invalidation and generated content, not to replace cascade resolution. |
| [0006 · Image access](0006-image-access.md)                         | Allow bounded same-origin reads of eligible CSS-only decorations.                           |

[Browser findings](browser-findings.md) cover cascade, color expressions and DevTools. [Chrome boundary probes](boundary-findings.md) cover extension access, background blending and the packaged baseline. The [validation plan](validation-plan.md) defines performance budgets and conditions for revisiting decisions.
