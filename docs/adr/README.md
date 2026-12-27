# Rendering engine decisions

The design uses browser-resolved input and shared output rules. It separates background confidence from DOM traversal. These decisions guide future work; they do not describe a shipped redesign. See the [extension guide](../../README.md) for current behavior.

| Accepted design record                                              | Decision                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [0001 · Engine scope](0001-engine-scope.md)                         | Design the complete engine rather than patch a single site.        |
| [0002 · Conversion ownership](0002-conversion-ownership.md)         | Share output, not arbitrary copies of author selectors.            |
| [0003 · Backgrounds and contrast](0003-backgrounds-and-contrast.md) | Preserve uncertain pairs while evaluating independent descendants. |
| [0004 · Update lifecycle](0004-update-lifecycle.md)                 | Reconcile changes by scope and discard obsolete work.              |

[Browser findings](browser-findings.md) cover cascade, color expressions and DevTools. [Chrome boundary probes](boundary-findings.md) cover extension access, background blending and the packaged baseline. The [validation plan](validation-plan.md) defines implementation order, performance budgets and conditions for revisiting decisions. Automatic pattern eligibility and update costs are not yet validated.
