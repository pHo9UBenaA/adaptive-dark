# 0015 · Frame activation

Status: Accepted. Supersedes the top-level-only scope of [0001](0001-engine-scope.md).

A modal can embed its content in a separate document. Parent CSS cannot reach that document. Register the existing isolated script with `allFrames` on already granted hosts, without origin fallback or extra permissions. Matching a grant permits startup, not conversion. An independently activated child would also run when embedded by an unrelated site.

Only the top-level session loads settings and decides whether to convert. Each [frame](../../src/adapters/dom/frames.ts) requires an accessible iframe element, matching origin including port, and a participating parent in the extension’s isolated world. No frame relays active settings until its own renderer succeeds. This excludes chains through foreign, opaque, sandboxed or inline documents. A frame rejected at startup needs a new eligible navigation. Adding `sandbox` or `srcdoc` to a participating iframe stops conversion down that branch. Parent restoration or rollback does the same.

Each document owns its stylesheets and runs the selected strategy in its own realm. A new frame reads current parent state after its body appears. State changes visit native child windows, not every DOM node. The parent retains no list of child documents. Unlike a parent-side DOM scan, this also covers late frame navigation without observing unrelated insertions.

In a Chromium microbenchmark with 10,000 elements, fixed CSS and corrections off, median JavaScript time per apply/restore pair was 0.042 ms without discovery, 0.043 ms with native child windows and 0.111 ms with an iframe selector scan. With eight child windows, four foreign, the respective medians were 0.040, 0.072 and 0.109 ms. These are 30 rotated batches of 100 pairs, excluding child script startup, child rendering and paint. Corrections and selector compilation still cost work per active document.

The [packaged test](../../test/e2e/injection.spec.ts) checks navigation, nested exclusions, page-world isolation, theme changes and all six combinations. [Lifecycle tests](../../test/browser/frames.test.ts) cover late activation, detachment and observer cleanup.
