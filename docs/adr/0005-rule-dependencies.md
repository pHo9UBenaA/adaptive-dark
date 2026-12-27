# 0005 · Use author rules for dependencies, not as the sole source of colors

Status: Accepted. Refines [0002](0002-conversion-ownership.md).

## Why reopen the choice?

The first comparison measured two element-based implementations. Showing that copying a losing declaration can change the winner was not a comparison with a rule-first converter. Both approaches can share output rules; the question is whether a selector can supply the conversion inputs as well.

## Prototype comparison

In headless Chrome 159.0.8154.113 on an Apple M1, compare the adapter at `0843062` with a temporary rule-first prototype. Both used the same color reader and palette. The prototype walked readable rules and grouping conditions, retained selectors, and emitted a constructed sheet for rules declaring both an opaque background and text color. It did not implement live sheet invalidation, inaccessible sheets or per-element corrections. This measures the advantage available on a favorable input, not a production-ready replacement.

Use `N` pre-existing rows with class `row(i mod K)`, `K` class rules declaring black text on white, and append another `N` rows in a detached section. Alternate order for 30 pairs. Measure setup through the last row's resolved dark surface, then insertion through a microtask checkpoint and the new last row's resolved surface. Remove output between runs. Median / nearest-rank p95 in milliseconds:

| Rows / rules | Adapter setup | Rule setup | Adapter append | Rule append |
| ------------ | ------------: | ---------: | -------------: | ----------: |
| 5,000 / 10   |   14.7 / 15.8 |  6.8 / 7.7 |    24.9 / 27.7 |   3.1 / 3.3 |
| 100 / 1,000  |     5.5 / 6.1 |  8.0 / 9.0 |     1.75 / 2.0 |   0.2 / 0.3 |

The rule path was much faster on repeated rows. With many unused rules it cost more at setup. These are not frame or presentation times and are not comparable to the [packaged measurements](implementation-results.md#repeated-rows).

Then vary the declarations while keeping the intended surface constant:

- `.base` supplies a white background and black text. A later `.same` supplies red and navy together. Both paths mapped the latter background to `#6a0000`.
- Split red and navy across two `.base:is(.competing)` rules. The prototype used the earlier white pair (`#1d1d1d`); the adapter retained `#6a0000`.
- Move both values behind variables supplied on the element. The prototype left the surface white. The adapter produced `#1d1d1d`.
- Place the white pair on `.base::before`. Only the prototype converted it before this revision. Both paths produced `#1d1d1d` after the adapter gained generated-content discovery.

This disproves equivalence for the particular fast path, not for every rule-first design. A broader compiler would have to cover split declarations, variable roles, precedence, future matches and backdrop changes. No measured total-cost result for such a compiler is available.

## Decision and consequences

Use readable CSSOM rules to discover dependencies and let Chrome resolve their values. Follow imports and nested rules. Collect attribute names, relational selectors, container conditions, generated boxes and possible priority conflicts. Use those hints to choose observation and readback work, never to decide the cascade winner. Bind `::before` and `::after` output to the same removable host token; do not alter author selectors. Observe query container sizes rather than relying on viewport resize alone.

This costs more than a bare rule mirror on homogeneous lists. Relational selectors can invalidate a whole document. Opaque sheets still provide resolved colors but not reliable dependency hints. The hints are conservative, not a CSS parser. [Browser regressions](../../test/browser/dependencies.test.ts) cover the demonstrated cases. Reopen selector-level output if a candidate maintains the same outcomes without checking each future match.
