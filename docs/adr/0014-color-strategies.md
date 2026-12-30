# 0014 · Evaluate the base palette separately from additional corrections

Status: Accepted for evaluation. The release defaults and retained strategies are undecided.

## Decision

Prioritize legibility, recognizable control states and responsiveness over preserving each site's colors. Compare three base plans within the [same renderer](0013-batched-corrections.md), starting with A and corrections off:

| Plan         | Input                                                                              | Question                                                     |
| ------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| A · Fixed    | Shared colors for the canvas, text, links and controls, without compiling site CSS | How far can one stylesheet go?                               |
| B · Palette  | Shared colors applied through readable site selectors                              | Does following site rules justify parsing and tracking them? |
| C · Adaptive | Transform the site's colors and sample its accents                                 | What does preserving the original palette add?               |

Adjust brightness, contrast, saturation, warmth and OLED in all plans. Do not infer depth from DOM nesting or give every container an opaque background. B and C share selector traversal and preserve cascade order and conditions. Do not silently switch base plans to handle exceptions.

Additional corrections are independent of the base. Off means skipping correction discovery, style checks, image analysis, motion processing and their subscriptions, not merely hiding the resulting sheet. On can add latency, so show the tradeoff beside the control. Retain the per-scope publication budget: one base and at most one aggregated correction sheet per activation. Access, forced colors and native theme detection remain independent of palette selection.

Use the existing global and site settings, not another inheritance layer. Save applies without reloading an already injected page. Resetting a site removes its entire override. Start fresh profiles at A with corrections off. Read saved preferences predating both fields as C with corrections on so an upgrade does not silently change the user's current appearance.

## Exit criteria

Compare all six combinations against disabled rendering on identical startup, open, return and pagination workloads. Check contrast, controls, selected states, transparent content and cleanup separately from timing. Do not count an unreadable or missing state as a performance win. Synthetic timings do not establish live application performance. Remove strategies that offer no useful tradeoff after evaluation rather than committing to permanent support for six configurations.
