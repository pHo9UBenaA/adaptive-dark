# 0006 · Inspect eligible same-origin CSS backgrounds

Status: Accepted. Supersedes the no-request restriction in [0003](0003-backgrounds-and-contrast.md#page-patterns).

## Context

The original requirement was a readable dark page, including the page texture. The first implementation imposed a stricter requirement of zero additional image requests. A matching `<img>` is uncommon for a CSS-only decoration. In [Chrome boundary tests](boundary-findings.md#extension-access), CSS Typed OM could expose an image but could not provide readable canvas pixels. Preserving the entire texture in this case left the original failure visible.

## Decision

Use the existing cache before doing more work. For a single repeating page tile, try an already decoded matching DOM image first. Otherwise a same-origin PNG may be read with `fetch` using `force-cache`, `same-origin` mode and redirect rejection. This can send a request including normal same-origin credentials. It is not a guarantee of zero network traffic. Do not proxy requests through the extension worker, broaden site grants or send pixels to an analysis service.

Keep at most eight outstanding or completed classifications per document, keyed by treatment and URL. Stop at 256 KiB of response data and reject oversized PNG dimensions before pixel decoding. Close bitmaps, retain the decision rather than the pixels, and abort active work on teardown. Completion asks the adapter to read the **current** styles; it does not commit an old paint plan. An unreadable or ineligible decoration still permits conversion of independent surfaces.

Distinguish two treatments:

- **Covering pattern:** only multiply the page background after checking a varied opaque near-white grayscale tile. Preserve the transparent root so that `body` continues to cover the viewport.
- **Edge decoration:** for top- or bottom-aligned horizontal repeats on an opaque header, navigation or footer surface, check PNG or GIF height. If the image is at most four pixels tall, change the backing color without filtering the strip. Do not apply this rule to controls, centered imagery or full banners.

## Tradeoffs

A blanket blend can damage photographs. Restricting analysis to already-present image elements misses CSS-only textures. A cache-only fetch would leave cold loads unresolved. Bounded same-origin access recovers the [reference case](implementation-results.md#pattern-eligibility-and-the-reported-site) at the cost of possible extra requests and a light interval while analysis is pending. See [Privacy](../privacy.md) and the [browser](../../test/browser/texture.test.ts) and [ZIP](../../test/e2e/injection.spec.ts) tests.

This is not semantic image recognition. An opaque low-contrast grayscale logo can resemble a texture. The limits also exclude some real decorations. Same-URL content changes can outlive an in-memory decision; reload to start a new document.
