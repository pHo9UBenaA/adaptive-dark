# 0010 · Preserve the animation timeline when mapping colors

Status: Accepted. The [motion adapter](../../src/adapters/dom/motion.ts) handles a subset of CSS animations separately from [transitions](../../src/adapters/dom/transitions.ts).

## Decision

Do not freeze an animated property with a static important output declaration. Discover active effects using [getAnimations](https://www.w3.org/TR/web-animations-1/#dom-documentorshadowroot-getanimations), including generated targets. For a readable CSS animation with an unambiguous definition and a single safe mapping across its scope, emit a removable **same-name** `@keyframes` rule in that scope. Keep offsets, segment easing, composition and unrelated properties intact. Leave timing, direction, iteration count, play state and timeline to Chrome.

Restrict the first implementation to explicit opaque color stops with a demonstrated contrast bound throughout interpolation. Require equivalent mappings for all consumers, including future matches. If consumers can differ by backdrop, variable resolution or role, do not override that name. Reassess on definition and consumer changes. For ambiguous, additive, script-owned or partially specified effects, leave the animated pair under author control and reevaluate on finish or cancellation. Infinite effects cannot rely on a finish event. Do not poll or rewrite frames from JavaScript.

## Comparison

In headless Chrome 126.0.6478.182 and 154.0.8037.92, animate the background from white to red with a paused one-second linear infinite alternating CSS animation on an article and its `::before`. Seek to 0, 500, 1,000 and 1,500 ms. Compare resolved colors, `Animation` identity and `currentTime`.

- The original sequence was white, pink, red, pink. An important static background gave `#1d1d1d` at every sample.
- Switching to a new animation name at 1,500 ms restarted at zero. Overriding the original name in an adopted sheet kept the same object at 1,500 ms. Chrome interpolated `#1d1d1d` and `#6a0000` to `#440f0f` on both host and pseudo-element. Removing the override restored `#ff8080` at the same time.
- A second element sharing the name also changed. Editing the author's last stop to blue under the override and removing the override at 500 ms exposed `#8080ff` on both elements, with the original object and time intact. This is why a per-element decision cannot justify a scope-wide override.
- Direct `effect.setKeyframes()` changed the midpoint but also modified author-owned state. Passing `null` cleared the effect rather than restoring the CSS animation. Avoid relying on a saved snapshot after a concurrent author edit.

The [CSS animation matching rules](https://www.w3.org/TR/css-animations-1/#animations) explain the name dependency. Interpolating mapped endpoints is not necessarily equivalent to mapping the original intermediate color. The adapter maps only complete background-color-only definitions with explicit opaque stops in readable, unconditional document sheets. It uses channel maxima for the foreground correction. [Tests](../../test/browser/motion.test.ts) exercise delay, timing, duplicate definitions, generated boxes, new consumers, cancellation and author edits. Shadow-local definitions, mixed properties and script-owned effects are not rewritten. A script animation starting without a DOM or CSS animation event can go unnoticed until a later update. The channel bound does not prove contrast for arbitrary overshooting easing functions.
