# 0002 · Resolve inputs per element and share output rules

Status: Accepted. [0005](0005-rule-dependencies.md) records the subsequent rule-first prototype comparison and CSSOM responsibilities.

## Decision

Use the browser's resolved values as the authority for the initial conversion. Share equivalent **output** declarations in removable stylesheets. Do not copy **input** selectors into a second stylesheet by default. These are different optimizations: the [current adapter](../../src/adapters/dom/page.ts) already shares output strings, but still computes each result and visits each node.

The [cascade probes](browser-findings.md#cascade-and-updates) changed a blue element to green by transforming a losing red rule. An unreadable stylesheet can still win. Even a single readable `color: var(--ink)` can resolve differently per node and require different corrections against different backgrounds. Faster declaration reads cannot compensate for changing the winner.

## Alternatives and consequences

- **Rewrite author sheets in place:** preserves more ordering, but risks overwriting concurrent site edits on restoration and cannot cover inaccessible sheets. Reject.
- **Rule-first with per-element exceptions:** attractive for repeated rows, pseudo-classes and conditional rules. Defer until a bounded class of declarations can be identified without reconstructing the cascade or checking every match on every update. A later `!important` rule is not proof of equivalence.
- **Resolved input with shared output:** handles cross-origin styles and variable substitution without fetching CSS. It costs at least one discovery pass and requires explicit invalidation. The [packaged-extension measurements](boundary-findings.md) show why the update path matters.

## Ownership rules

1. Read author values with extension effects suspended. Treat declarations, roles and visible backgrounds as distinct inputs. Never globally remap a token: it might supply both a foreground and a surface.
2. Derive each property once per element or pseudo-element and state. Share a pure calculation only for equivalent source, role, background evidence, accent and tuning. Share identical final declarations within a style scope independently of the calculation cache.
3. Let Chrome handle variable substitution, conditions and layout. Relative OKLCH expressions are available on both tested boundaries, but do not solve selector priority or contrast. Do not apply a second transform to inherited output or `currentColor`.
4. Verify critical foreground/background pairs together. If one write loses to inline priority or an active transition, withdraw the incompatible correction rather than escalating global priority. Preserve the [unknown-background boundary](0003-backgrounds-and-contrast.md).

Reopen rule-first conversion if a candidate passes the [comparison suite](validation-plan.md) including future matches, restoration, layers, dynamic updates and total cost. A performance failure of this design also triggers review; it does not justify dropping visual checks.
