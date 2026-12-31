# 0001 · Design for the complete engine, not a single site

Status: Accepted. See [implementation results](implementation-results.md) for validation and limitations.

## Context and decision

The original DOM adapter skipped a node with a background image and any node whose parent was not painted. A single pattern on `body` can therefore exclude an entire document. Removing both checks would expose another failure: lightened text over an unchanged white image.

Reconsider the conversion unit and the evidence needed to change a color together. Compare a rule-first design with an improved element-based design. Do not require intermediate releases or compatibility with the current traversal. Keep the engine independent of site-specific rules and third-party conversion engines.

## Requirements for comparing designs

| Situation                                                   | Required outcome                                                                                                                                                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permission denied or revoked, Off, or forced colors         | Discard pending results and remove extension effects. Force cannot override access or forced colors.                                                                                                  |
| Permitted site                                              | Preserve [activation rules](../../src/domain/access.ts), site overrides, tuning and native dark detection. Evaluate the page without extension colors.                                                |
| Normal reading and interaction                              | Keep text, links, focus, selection and control states distinguishable. Preserve accent relationships and layout. Check hover, keyboard focus and disabled states separately.                          |
| Patterned page with transparent wrappers and an opaque card | Evaluate the card independently. Do not assume the pattern is dark or lighten inherited text against an unknown backdrop.                                                                             |
| Dynamic content                                             | Compare late insertion, theme switches, route changes and open shadow roots with a fresh conversion of the same final page. Record unsupported update paths.                                          |
| Disable, error or retry                                     | Remove only extension effects. Preserve intervening site edits. Reapplying identical inputs must not progressively transform colors.                                                                  |
| Privacy and compatibility                                   | Keep [the permission and data boundaries](../privacy.md), Chrome 126 minimum and [same-origin frame boundaries](0015-frame-activation.md). No production debugger, screen capture or remote analysis. |

## Consequences

The current adapter is a baseline, not the specification. Keep palette decisions pure and browser access in adapters as described in [Development](../development.md#boundaries). Do not require a new module for every concern. Closed shadow internals, frame injection and rewriting media pixels are outside this comparison.

Use controlled fixtures for acceptance and live sites for exploratory checks. Record the [rendering conditions](browser-findings.md#backgrounds) rather than the identities of sites used for exploration.
