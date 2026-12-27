# Browser evidence for the conversion redesign

These are exploratory observations from headless desktop Chrome 159.0.8154.113 via Playwright, not extension end-to-end results. The probes ran in the page, not an isolated extension world. Repeat on Chrome 126 and current stable before relying on a capability.

## Cascade and updates

On a synthetic page, compare `getComputedStyle(element).color` before and after adopting a constructed sheet:

- A node matched `.probe { color: red }` followed by `.alt { color: blue }`. Appending only `.probe { color: green }` turned the **blue** node green. Transforming a losing declaration changed the winner.
- With `@layer base, app`, important red in `base` beat important blue in `app` and unlayered important lime in the adopted sheet. Later placement did not guarantee an override. See [cascade order](https://www.w3.org/TR/css-cascade-5/#cascade-sort).
- A route-served `a.test` document loaded a `b.test` sheet without CORS. Reading `cssRules` threw `SecurityError`; the remote rule still resolved to teal. This matches the [CSSOM origin-clean check](https://www.w3.org/TR/cssom/#dom-cssstylesheet-cssrules).
- Observe the document subtree for attributes, child lists and character data. Adopt a sheet, call `insertRule`, edit a rule's `style.color`, call `replaceSync`, then insert a rule into an author sheet. Colors changed at each step, but the observer delivered zero records after 30 ms. Removing the adopted sheet restored blue and retained the author's new navy color. A live rule list is not a change notification.

## Browser-side color expressions

Two `.label` nodes using `color: var(--ink)` resolved to different colors for white and black tokens. With `oklch(from var(--ink) calc(1 - l) c h / alpha)`, Chrome produced near-black and white respectively. A third input, black at 25% alpha, retained 25% alpha. This tests [relative syntax](https://www.w3.org/TR/css-color-5/#relative-colors) and [variable substitution](https://www.w3.org/TR/css-variables-1/#substitute-a-var), not a proposed inversion formula.

[MDN compatibility data](https://github.com/mdn/browser-compat-data/blob/main/css/types/color.json) lists relative OKLCH from Chrome 122 without the earlier lightness scaling limitation, but `contrast-color()` only from 147. The latter parsed in this run; it cannot be a Chrome 126 requirement.

## Backgrounds

Signed out, `https://www.e-typing.ne.jp/member/` redirected to the public home page. All six sheets were readable (284 top-level rules). `body` used `/images/common/bg.png`. Loading that URL into an image and reading a same-origin canvas yielded 7,514 opaque white pixels and 2,890 opaque `#f8f8f8` pixels in a 102 × 102 tile.

With CDP `Emulation.setAutoDarkModeOverride`, screenshot pixels at (10, 175) changed from `#d9f4fd` to `#132a31`; the body at (10, 310) and (10, 500) stayed `#f8f8f8`. These coordinates describe one run, not stable assertions. Chromium [classifies images by geometry](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/paint/paint_auto_dark_mode.cc) and can apply [paint or raster filters](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/graphics/dark_mode_filter.cc). This does not identify which branch ran on that page.

On a separate fixture, compare `CSS.getBackgroundColors` with `DOMSnapshot.captureSnapshot` using `includeBlendedBackgroundColors: true` on the element containing text:

| Background or content              | CSS result | Snapshot result |
| ---------------------------------- | ---------- | --------------- |
| White                              | White      | White           |
| 50% white on `#224466`             | `#91a2b3`  | `#91a2b3`       |
| White-to-red gradient              | Both stops | White           |
| Transparent over the pattern       | None       | None            |
| Opaque white card over the pattern | White      | White           |
| Text plus a bold child on white    | None       | None            |

Chromium's [contrast inspector](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/inspector/inspector_contrast.cc) checks intersecting elements and restricts text structure. The [snapshot source](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/inspector/inspector_dom_snapshot_agent.cc) inspected on `main` omits multi-color results, unlike the gradient observation. Neither API is a pixel oracle. [Extension debugger access](https://developer.chrome.com/docs/extensions/reference/api/debugger) also requires a separate permission.

## Cost of reading styles

After layout, read `color` and `backgroundColor` from each rule's declaration or each element's resolved style. Alternate order over 17 iterations. Median milliseconds on synthetic class selectors:

| Elements | Rules | CSSOM | Resolved styles |
| -------: | ----: | ----: | --------------: |
|    5,000 |    10 |  <0.1 |             3.7 |
|    5,000 | 1,000 |   0.4 |             3.7 |
|      100 | 1,000 |   0.4 |             0.1 |

The paths return different information. This excludes conversion, invalidation, writes and rendering. Hardware was not recorded; do not use these figures as budgets. Dark Reader's [rule modifier](https://github.com/darkreader/darkreader/blob/main/src/inject/dynamic-theme/stylesheet-modifier.ts) and [background handling](https://github.com/darkreader/darkreader/blob/main/src/inject/dynamic-theme/modify-css.ts) illustrate separate responsibilities, not performance evidence.
