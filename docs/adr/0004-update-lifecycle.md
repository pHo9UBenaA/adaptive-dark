# 0004 · Reconcile author changes without taking ownership of the page

Status: Accepted. See [idle and removal checks](implementation-results.md#idle-and-removal-checks) for measured costs.

## Decision

Keep [activation](../../src/domain/access.ts) separate from style discovery. The session owns the active generation. Each document or open shadow root owns its removable output, pending work and subscriptions. Keep the domain independent of DOM objects, CSSOM and clocks. Use the existing browser APIs before adding a CSS parser, image library or page-world hooks.

| Event                                                                        | Required transition                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access, settings, appearance or restored navigation changes                  | Advance the generation. Withdraw stale effects before native detection. Check permission, forced colors and mode before any expensive reads. A skipped native-dark page still needs theme signals.                                                  |
| Active and dirty                                                             | Coalesce work by scope and drop redundant descendants. Read original values in a batch, compute a plan, then write. Never yield with output suspended. If work spans frames, commit complete foreground/background groups, not one color at a time. |
| Container, inherited variable, theme, stylesheet or layout condition changes | Recheck the affected dependency region. A sibling selector or `:has()` can affect nodes outside the mutation subtree. Escalate to the scope when dependencies are unknown.                                                                          |
| Detachment, disable, permission loss or failure                              | Cancel scheduled work, detach observers and listeners, release node references and remove only owned output. Do not restore old copies of site rules. A stale completion cannot reactivate a scope.                                                 |

When suspending output, exclude extension attributes from observation. Restore or withdraw the sheet on every exit, including exceptions. Keep settings-dependent memoization generation-local and bound retained entries. Remove retired rules or compact them without changing live bindings. Repeated route changes must not retain past documents.

## CSSOM-only updates

DOM notifications alone missed a [real package update](boundary-findings.md#stale-author-changes). A sheet count also misses in-place edits. Use load, media, visibility, resize, interaction and mutation signals first. For visible documents, evaluate a budgeted rotating check of readable author rules and adopted sheet identities. Include declaration content, grouping conditions and order; exclude extension output. A changed fingerprint invalidates the dependent scope. Pause in hidden documents and reconcile on return.

For opaque sheets or conditions that cannot be fingerprinted, sample original resolved values at relevant events and on a bounded visible sweep. Do not promise synchronous handling of arbitrary script edits. Recheck after transition or animation completion rather than freezing an intermediate color. Avoid permanent full-document scans per frame and prototype patching in the page's execution environment.

## Tradeoff

Periodic reads cost idle time and can force style work. Start with the [idle and freshness limits](validation-plan.md#performance) and measure both together. If a sweep cannot satisfy both, revisit its scope or the conversion strategy. Do not silently disable detection, remove focus states or hide the page while waiting for a first pass.
