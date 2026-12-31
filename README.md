# Adaptive Dark

Adaptive Dark is a Chrome extension that adapts light pages to a dark palette on your device. Choose shared colors or adapt the site's own palette. No account, remote service, analytics, or site-specific conversion rules.

## Try a local build

Use desktop Chrome 126 or later. [Build the extension](docs/development.md#setup), open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose `dist/`.

1. To allow all HTTP and HTTPS websites, select **Allow all websites** in the extension options. To allow one site instead, open it, click **Adaptive Dark** in the Extensions menu, and choose **Allow this site**.
2. Reload open pages after granting access. By default the extension follows your system appearance and skips pages it detects as dark.
3. Choose **On for light pages** to ignore your system appearance, or **Force on, even on dark pages** to override page detection. Select **Save**. Forced colors always take priority.

The popup saves settings for the current scheme and hostname, including all ports. **Use global settings** removes that override. **Off** disables conversion but does not revoke permission. Manage permissions in Chrome's extension details.

## Compare color strategies

Start with **A · Fixed colors** and **Additional color corrections** off. This is the default for new profiles. Saving changes updates already injected pages without reloading. Preferences saved before these controls were added retain C with corrections on.

- **A** uses HTML elements and ARIA roles to distinguish navigation, content, dialogs and controls. Generic wrappers stay transparent. A can miss selections expressed only through site-specific CSS or leave a light background on `::before` or `::after`.
- **B** applies shared colors through the site's readable CSS selectors. Try it if A loses contrast or state feedback.
- **C** transforms the site's original colors and samples recurring accents. Use it when the site's color distinctions matter.

Enable **Additional color corrections** to check individual elements for issues such as low contrast and bright inline backgrounds. This may slow down loading and interactions. The brightness, contrast, saturation, warmth and pure black controls apply in all three strategies.

## Limits

When a page is converted, its same-origin HTTP(S) iframes follow the same settings. Every intervening frame must match the page’s scheme, hostname and port. Sandboxed frames, `srcdoc` and `about:blank` are excluded.

Chrome restricts some pages, including the Chrome Web Store and `chrome://` pages. Adaptive Dark does not recolor images, video, canvas, SVG or closed shadow roots directly.

Strategy A blends background images on `html` and `body` with the dark page color, even with corrections off. This can make background photos very dark or hide them entirely in OLED mode. Strategies B and C can darken verified light repeating page textures when additional corrections are on. Corrections can also darken simple light gradients and the surface behind thin separators. Checking a CSS image may cause an [extra request to the current site](docs/privacy.md). **Force on** overrides theme detection, not these safeguards.

Complex overlays, transitions, CSS priorities and dynamic themes can affect the result. Contrast correction is best effort, not a guarantee of WCAG conformance. If a page becomes difficult to use, select **Off** for that site and save.

[Privacy](docs/privacy.md) · [Development](docs/development.md) · [Manual releases](docs/releases.md) · [MIT license](LICENSE)
