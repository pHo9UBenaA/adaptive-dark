# Adaptive Dark

Adaptive Dark is a Chrome extension that adapts light pages to a dark palette on your device. It samples page colors, preserves recurring accents, and adjusts text and borders against their new backgrounds. No account, remote service, analytics, or site-specific conversion rules.

## Try a local build

Use desktop Chrome 126 or later. [Build the extension](docs/development.md#setup), open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose `dist/`.

1. To allow all HTTP and HTTPS websites, select **Allow all websites** in the extension options. To allow one site instead, open it, click **Adaptive Dark** in the Extensions menu, and choose **Allow this site**.
2. Reload open pages after granting access. By default the extension follows your system appearance and skips pages it detects as dark.
3. Choose **On for light pages** to ignore your system appearance, or **Force on, even on dark pages** to override page detection. Select **Save**. Forced colors always take priority.

The popup saves settings for the current scheme and hostname, including all ports. **Use global settings** removes that override. **Off** disables conversion but does not revoke permission. Manage permissions in Chrome's extension details.

## Limits

Conversion runs in top-level documents. Chrome restricts some pages, including the Chrome Web Store and `chrome://` pages. Images, video, canvas, SVG, background images and closed shadow roots are not recolored directly. Complex overlays, transitions, CSS priorities and dynamically loaded themes can affect the result. Detection and contrast correction are best effort, not a guarantee of WCAG conformance. If a page becomes difficult to use, select **Off** for that site and save.

[Privacy](docs/privacy.md) · [Development](docs/development.md) · [Manual releases](docs/releases.md) · [MIT license](LICENSE)
