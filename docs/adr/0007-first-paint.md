# 0007 · Start permission checks before the body is ready

Status: Accepted. [Content startup](../../src/content.ts) now waits for the body, access and settings together.

## Decision

Keep [`document_start`](../../src/background.ts). Start the access check and settings read concurrently at entry, but apply nothing until both succeed and the current document has a body. Check immediately, then use a short-lived child-list observer if necessary. Disconnect it as soon as the body appears. Keep the [session generation](../../src/application/session.ts) authoritative from the start of the request, not from body discovery. A late initial snapshot must never supersede a newer settings change, revocation or restored navigation.

Read the current forced-colors and system preferences at the decision point. Detect native dark styling without extension output. Recheck when late styles arrive. Do not hide the page, paint an unconditional fallback or multiply an unverified image. This reduces waiting for unrelated scripts, not the time required to classify an unknown texture.

## Evidence

The original entry waited for `DOMContentLoaded` when no body existed, then read access and settings serially. A [deferred script delays that event](https://developer.mozilla.org/en-US/docs/Web/API/Document/DOMContentLoaded). Compare the ZIP at `7d19400` with an unpacked copy using parallel reads and a body observer. Grant one synthetic HTTPS origin in the test manifest. In a warm headless Chrome profile on an Apple M1, navigate 30 times per variant to a white body under a dark OS preference, with or without a deferred empty script delayed by 120 ms. Sample resolved body color on each animation frame from an inline body script. Report median / nearest-rank p95 milliseconds from first sample to `#0f0f0f`.

| Chrome         | ZIP, plain | Early, plain | ZIP, deferred | Early, deferred |
| -------------- | ---------: | -----------: | ------------: | --------------: |
| 126.0.6478.182 |     6 / 17 |       5 / 17 |     133 / 147 |        5.5 / 17 |
| 154.0.8037.92  |  10.5 / 17 |      11 / 17 |     139 / 146 |       10.5 / 18 |

Runs were grouped by build. This is a scheduling probe, not a paired speed benchmark or a record of presented pixels. The plain case showed no consistent improvement. In three navigations per browser per control, neither variant adopted output for Off, a black native body or forced colors.

A competing [registered CSS](https://developer.chrome.com/docs/extensions/reference/api/scripting#type-RegisteredContentScript) rule set important `html,body` colors under dark preference and inactive forced colors. It reached the first sample but also changed Off and native-black cases to `#0f0f0f` in all three runs on both browsers. Media queries cannot express the extension's actual activation decision.

## Release checks

The [content test](../../test/browser/content.test.ts) delays the first access reply until after a newer request and body insertion. The [ZIP test](../../test/e2e/injection.spec.ts) holds a deferred script until converted output is observable, then verifies that `DOMContentLoaded` has not started. Neither check measures cold-start presentation or eliminates the [wait for tile analysis](implementation-results.md#follow-up-probes). A zero-flash guarantee would exceed the evidence.
