# Engine validation and implementation order

Compare these targets with the [implementation results](implementation-results.md). The [scope](0001-engine-scope.md) defines the outcomes. Pin the original build and fixtures before changing the adapter. Keep host permission fixtures separate from activation tests.

## Acceptance cases

| Risk                              | Independent check                                                                                                                                                                                                                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pattern blocks the page           | Use a generated two-tone tile, transparent wrappers, inherited and explicit text, an opaque card and a short body. Assert card conversion, readable text, preserved texture where eligible, [bounded requests](0006-image-access.md) and exact restoration. Record an unchanged bright pattern as unresolved. |
| A decorative rule damages content | Compare a repeating logo, photo, sprite, multiple backgrounds, gradients, transparent controls, masks and overlays. An indistinguishable case must follow the conservative fallback.                                                                                                                          |
| Wrong cascade winner              | Reverse equal-specificity order, swap layer order with important declarations, vary inline priority, nesting, `@scope`, media and container conditions. Equivalent resolved inputs in the same context must yield equivalent output.                                                                          |
| Dynamic result diverges           | Compare incremental conversion with a fresh conversion of the final author page after an in-place CSSOM edit, sheet replacement, reparenting, SPA navigation, shadow host removal and theme changes. Also compare against expected colors; two identical mistakes are not a pass.                             |
| Interaction and layout regress    | Exercise hover, keyboard focus, disabled controls, selection, pseudo-elements, transitions, print and forced colors. Compare bounds and state differences, not only a page screenshot.                                                                                                                        |
| State leaks or rollback fails     | Model grant, denial, mode, OS, native theme, pending update, removal and retry. Inject failed reads, stylesheet writes and out-of-order completions. Compare disabled output with an unconverted page containing the latest author edits.                                                                     |

For contrast, sample reference surfaces away from antialiased glyph edges and independently calculate composited text contrast. Use golden values around thresholds, not the production helper as its own oracle. Count uncertain regions separately. For property tests and fuzzing, vary alpha, gamut, invalid CSS, nesting and declaration order. Check finite channels, equivalent syntax, repeatable output and apply/restore cycles. Use pairwise combinations for the broad matrix and explicit multi-factor cases for inheritance over an image during a theme switch.

## Performance

These are initial engineering gates for evaluation, not measured guarantees. Use the [boundary fixtures](boundary-findings.md) on both pinned Chrome builds. Also compare inline rows, many unused rules, cold navigation, repeated updates and idle tabs. Alternate fresh baseline and candidate profiles, use the same viewport and hardware, record versions, and collect at least 30 paired samples per workload. Report median and p95 separately. Repeat a noisy run before attributing a regression.

- Reject a reproducible increase above 10% in median or p95 update time when it also exceeds 2 ms. For 10,000 shared rows, aim to improve the median by at least 20% without a tail regression. Check the last row **and** representative earlier rows.
- Compare navigation filmstrips and trace scripting, style recalculation, layout and paint. No extra light frame relative to baseline, hidden content or layout shift caused by conversion. Track long tasks separately from frame callback latency.
- For a visible 100-row fixture, target CSSOM-only convergence within one second and at most 5 ms of extension-attributable idle work per second over 30 seconds. No scheduled sweeps while hidden. Measure larger-page sweep duration separately.
- After 20 mount/remove cycles, check detached nodes, rule counts, subscriptions and retained heap after collection. Reject growth tied to removed scopes. Compare request logs with the extension disabled, including failed images and cache-disabled runs.

## Implementation order

1. **Reproduce first.** Add failing browser fixtures for the patterned body, stale CSSOM update and restoration after author edits. Establish a clean-package baseline. Keep the existing adapter available as a comparison, not a second shipping engine.
2. **Define pure decisions.** Test known, bounded and unknown backgrounds, foreground alpha, contrast thresholds and cache equivalence before changing the [palette](../../src/domain/palette.ts). Reuse the existing OKLab math unless tests demonstrate a gap.
3. **Connect the DOM adapter.** Separate traversal from eligibility, preserve inherited colors at unknown boundaries, batch original reads and share output. Verify partial failure rollback and document/shadow isolation. Test background-only blending separately from its eligibility policy.
4. **Connect lifecycle and updates.** Exercise [session transitions](0004-update-lifecycle.md), stale completions, dynamic styles, print and restoration. Profile idle checks and repeated rows before optimizing. Revisit [conversion ownership](0002-conversion-ownership.md) if the gates fail.
5. **Verify the packaged extension.** Follow [development checks](../development.md#checks), including stress and the pinned browser matrix. Run property, model, differential, metamorphic, fault, combinatorial, fuzz, performance and mutation checks. Maintain at least 90% code, transition and mutation coverage without weakening stricter existing gates. Keep deterministic high-value cases in fast checks and extended matrices in the existing extended workflow. Record remaining limitations before changing user-facing claims.

Use red–green–refactor within each step. These are verification checkpoints, not required intermediate releases.
