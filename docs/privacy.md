# Privacy

On permitted sites, Adaptive Dark can read computed styles and observe changes to detect the page theme. Strategies B and C also read accessible stylesheet rules. Only **Additional color corrections** enables image analysis.

To recognize a repeating page texture, Adaptive Dark first looks for a matching image already in the document. It can request same-origin PNG textures and check PNG or GIF dimensions for thin separators on headers, navigation and footers. It uses the browser cache; a cache miss may cause an extra request to the site. The extension does not follow redirects, request third-party images, store pixels or upload them. It limits analysis to eight pending or cached decisions per document, 256 KiB of input per image and 128 × 128 decoded pixels per texture. It uses the current URL to identify the site's scheme and hostname. It does not record a browsing history, page text, form values, or screenshots. There is no telemetry, advertising, or external processing.

Global preferences and explicit site overrides are stored in `chrome.storage.local` in your Chrome profile. A site override contains the scheme, hostname, and appearance settings, not the path or query. Chrome manages host grants and registered content scripts separately. Removing access does not delete saved preferences. Choose **Use global settings** in the site popup to remove a site override, or uninstall the extension to remove its local settings.

## Permissions

- `activeTab` identifies the current site when you open the popup.
- `scripting` registers the bundled conversion script for permitted hosts.
- `storage` saves settings and propagates changes to open pages.
- Optional HTTP and HTTPS host permissions let the script read and adjust page styles on the sites you choose.
