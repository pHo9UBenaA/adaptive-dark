# 0011 · Choose rendering work from known dependencies

Status: Proposed. This record sets criteria for experiments, not a change to the shipped renderer.

## Decision

Reuse a plan for **which checks to run**, not a prediction of **which colors will win**. Build the plan from [stylesheet dependencies](0005-rule-dependencies.md) for each document or shadow root. Reconsider it when sheets change, including CSSOM edits that preserve the rule count. If the evidence is incomplete, keep the general path for the affected checks. Chrome still resolves the cascade.

The [adapter](../../src/adapters/dom/stylesheets.ts) already tracks mutation scope, generated content and priority checks. Start with those flags rather than adding another selector parser. For example, an opaque sheet requires broad invalidation and priority checks even when every readable rule is local and lacks `!important`.

## What transfers from HTTP frameworks?

- **Hono 5.0.6:** [SmartRouter](https://github.com/honojs/hono/blob/v5.0.6/src/router/smart-router/router.ts#L21-L49) tries routers in order, falls back on an unsupported path and retains the first compatible matcher. It does not time requests to pick a winner. [Dispatch](https://github.com/honojs/hono/blob/v5.0.6/src/hono-base.ts#L369-L391) skips middleware composition for a single handler. Likewise, select a simpler update path only when its preconditions hold. A single mutation is not such a condition: one class change can affect distant elements through `:has()`.
- **Elysia 1.4.34:** [Handler composition](https://github.com/elysiajs/elysia/blob/1.4.34/src/compose.ts#L578-L636) combines inferred usage with validators and hooks to decide whether to parse a query or body. [Sucrose](https://github.com/elysiajs/elysia/blob/1.4.34/src/sucrose.ts#L546-L605) broadens inference when a handler passes its context to another function. Similarly, account for all consumers before dropping a style read. A color unused by the element's own rule may still determine a descendant's contrast.

Do not translate Hono's [route compilation](https://github.com/honojs/hono/blob/v5.0.6/src/router/reg-exp-router/router.ts#L94-L148) into a regular expression over selectors. A fixed path table cannot model inheritance, changing interaction state or inaccessible rules. Do not copy Elysia's [runtime code generation](https://github.com/elysiajs/elysia/blob/1.4.34/src/compose.ts#L2172-L2177). Select among packaged functions without evaluating source strings. Neither framework's request throughput predicts browser input latency.

## Rejection test

In headless Chromium 161.0.8219.4, a synthetic list contained 49 rows between two hidden children. A click changed the parent's class, activating `main.transient1 .row:nth-child(24) { background: red }` without changing the parent's colors. A diagnostic build that ignored the hidden ends deferred all ten broad updates. At the second animation frame after the click, child 24 still showed `#1d1d1d` instead of `#6a0000`. The same failure occurred with visible, unchanged ends when the renderer sampled the parent and both ends. Expanding the branch produced the expected color in both cases. Reject endpoint sampling as a reason to skip descendant updates, even if a later scan repairs the result.

Compare startup separately from repeated interactions, as [Hono's router comparison](https://hono.dev/docs/concepts/routers#linearrouter) distinguishes registration from matching. Measure click-to-next-paint, frame gaps and conversion time with both successful and failed fast-path checks. Verify intermediate colors as well as the settled result against a fresh conversion. A synthetic win alone does not establish an improvement on a live site.
