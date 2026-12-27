# Chrome boundary probes

Apple M1, macOS, new headless Chrome for Testing 126.0.6478.182 and 154.0.8037.92. Both archives matched the [repository checksums](../../test/browser/chrome-checksums.json). The extension probes used a temporary extraction of the existing `dist.zip` with the [test-only host grant](../../test/e2e/injection.spec.ts) for `https://granted.test/*`. Archive SHA-256: `d48f5ec8aa6ce3e0e308ef92c6f71e22a17b24a9ae5ecfb69b7360a171302e6f`. This measures the available package, not a fresh build or the proposed design.

## Extension access

Serve a routed fixture with a same-origin `body` tile, a second origin's background and stylesheet, and an article using `--token: black`. Bring the page to the front and confirm both PNG requests before reading styles. Run `chrome.scripting.executeScript` in the isolated world with conversion inactive.

- Both versions blocked foreign `cssRules` with `SecurityError` but resolved article text to teal. A temporary relative OKLCH lightness inversion resolved the black token to white.
- `computedStyleMap().get('background-image')` returned `CSSImageValue`. Drawing each loaded value into a separate `OffscreenCanvas` triggered no extra image request, but `getImageData` reported a tainted canvas for both origins. A transparent result before the image loads is not evidence of a transparent image.
- Decoding a separate `Image` for the same URL produced a second tile request on 126, but not on 154 in this run. Playwright routing disables normal HTTP caching; the fixture also used `no-store`. This establishes a possible extra request, not a general cache policy.
- Switching to dark changed `html` to `#0f0f0f` but left the opaque article white on both versions. This reproduces the subtree failure with the packaged extension.

## Background-only blending

With the extension absent, render a 204 × 204 viewport, transparent root, marginless body with the public 102 × 102 pattern, and a 10 × 10 white child. Add only `background-color: #202020` and `background-blend-mode: multiply` to `body`. Inspect screenshots, then also give `html` a `#111` background. Remove the temporary sheet.

| Sample                  | Original | Body blend | Also paint root | Restored |
| ----------------------- | -------- | ---------- | --------------- | -------- |
| White child             | 255      | 255        | 255             | 255      |
| Tile within body height | 248, 255 | 31, 32     | 31, 32          | 248, 255 |
| Tile below short body   | 248, 255 | 31, 32     | 17              | 248, 255 |

Values are distinct red-channel bytes per sampled region. Both versions made one image request in total. Painting the root stopped [body background propagation](https://www.w3.org/TR/css-backgrounds-3/#body-background). Testing only the element box would have missed this.

On the signed-out public home page in Chrome 159.0.8154.113, the same body-only change took both sampled gutter pixels from `#f8f8f8` to `#1f1f1f` and back. The navigation sample stayed `#d9f4fd`. One tile request was observed. This tests the treatment, not automatic eligibility, full-page legibility or authenticated content.

## Stale author changes

In a separate white document with conversion active, change the article rule's `style.backgroundColor` to red via CSSOM. Both packaged runs still showed `#1d1d1d` after 500 ms. Switching the OS preference to light exposed red; switching back yielded `#6a0000`. The difference between incremental and fresh results is a regression fixture for [update handling](0004-update-lifecycle.md).

## Repeated-row baseline

With the package active, build a detached section of identical text rows sharing a white background rule. Append inside an animation frame, then check the last row once per frame until its resolved background is no longer white. Remove the section and wait two frames. Ten repetitions per size, including the first, produced these approximate medians:

|   Rows | Chrome 126 | Chrome 154 |
| -----: | ---------: | ---------: |
|    100 |    33.4 ms |    33.4 ms |
|  5,000 |    55.4 ms |    45.7 ms |
| 10,000 |   104.1 ms |    80.5 ms |

Every result took two frame callbacks. Times include frame scheduling and style queries, not detached construction or confirmed presentation. The 10,000-row maxima were 133.3 and 88.6 ms. Do not compare these numbers directly with [read-only microbenchmarks](browser-findings.md#cost-of-reading-styles) or the inline-style stress case. Rebuild and rerun paired baselines before enforcing regressions.
