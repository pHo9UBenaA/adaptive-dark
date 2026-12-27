# Privacy

Adaptive Dark reads computed styles and accessible stylesheet rules and observes changes in the active document on permitted sites. To recognize a repeating page texture, it first looks for a matching image already in the document. For a CSS-only PNG on the same origin, it can request the image using the browser cache. A cache miss may cause an extra request to the site. It does not follow redirects, request third-party images, store pixels or upload them. Analysis is limited to 128 × 128 pixels. It uses the current URL to identify the site's scheme and hostname. It does not record a browsing history, page text, form values, or screenshots. There is no telemetry, advertising, or external processing.

Global preferences and explicit site overrides are stored in `chrome.storage.local` in your Chrome profile. A site override contains the scheme, hostname, and appearance settings, not the path or query. Chrome manages host grants and registered content scripts separately. Removing access does not delete saved preferences. Choose **Use global settings** in the site popup to remove a site override, or uninstall the extension to remove its local settings.

## Permissions

- `activeTab` identifies the current site when you open the popup.
- `scripting` registers the bundled conversion script for permitted hosts.
- `storage` saves settings and propagates changes to open pages.
- Optional HTTP and HTTPS host permissions let the script read and adjust page styles on the sites you choose.
