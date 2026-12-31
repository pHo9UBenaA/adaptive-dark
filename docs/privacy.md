# Privacy

On permitted sites, Adaptive Dark can read computed styles and observe changes to detect the page theme. Strategies B and C also read accessible stylesheet rules. Only **Additional color corrections** enables image analysis.

Chrome can start the isolated script in a frame whose URL matches a host grant, even inside an unrelated site. Only the top-level document requests access and loads settings. A frame renders only when its direct parent is converting and the whole chain consists of same-origin HTTP(S) documents without `sandbox` or `srcdoc` attributes. This includes same-origin forms and ads; the extension does not distinguish frames by purpose. It does not send settings through page messages or read typed values to decide frame eligibility.

To recognize a repeating page texture, Adaptive Dark first looks for a matching image already in the document. It can request same-origin PNG textures and check PNG or GIF dimensions for thin separators on headers, navigation and footers. It uses the browser cache; a cache miss may cause an extra request to the site. The extension does not follow redirects, request third-party images, store pixels or upload them. It limits analysis to eight pending or cached decisions per document, 256 KiB of input per image and 128 × 128 decoded pixels per texture. It uses the current URL to identify the site's scheme and hostname. It does not record a browsing history, page text, form values, or screenshots. There is no telemetry, advertising, or external processing.

Global preferences and explicit site overrides are stored in `chrome.storage.local` in your Chrome profile. A site override contains the scheme, hostname, and appearance settings, not the path or query. Chrome manages host grants and registered content scripts separately. Removing access does not delete saved preferences. Choose **Use global settings** in the site popup to remove a site override, or uninstall the extension to remove its local settings.

## Permissions

- `activeTab` identifies the current site when you open the popup.
- `scripting` registers the bundled conversion script for permitted hosts.
- `storage` saves settings and propagates changes to open pages.
- Optional HTTP and HTTPS host permissions let the script read and adjust page styles on the sites you choose.
