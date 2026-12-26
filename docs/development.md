# Development

## Setup

Use Node.js 24.21 or newer in the 24.x line, the pnpm version pinned in `package.json`, Git, Bash, Go, curl, zip and unzip. Run these commands at the repository root:

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm run setup:betterleaks
git config core.hooksPath .githooks
pnpm run build
```

Load `dist/` in Chrome. After rebuilding, reload the extension in `chrome://extensions` and reload the test pages. A Vite preview cannot supply Chrome APIs.

## Code layout

Leave one blank line between functions, test cases, and independent groups of declarations. Keep short, closely related constants together. Oxfmt preserves these breaks but does not insert them. Use 100 columns as a wrapping target, not a reason to split an indivisible value.

## Checks

`pnpm run check` applies formatting and lint fixes. `pnpm run ci` checks without changing files. The pre-commit hook scans staged secrets and runs checks and Vitest on an isolated copy of the index. Use a Conventional Commit subject and append a `Human-Contribution` trailer. For AI-assisted changes, add one `AI-Contribution` trailer per model using `provider=…; model=…; snapshot=…; reasoning=…; date=…; scope=…`. Use `unknown` for unavailable fields. Do not include prompts or chat history.

Run `pnpm run verify` before a release. Install actionlint, ghalint and zizmor at the versions in `.github/workflows/ci.yml`. Dependency audits and initial tool downloads need network access. The formal check downloads a checksum-pinned Quint executable on supported Linux and macOS hosts. `QUINT_SEED=42 pnpm run test:formal` replays one seed.

For browser changes, run `pnpm run test:e2e` to build and test the ZIP. `pnpm run test:stress` adds a 10,000-row update. All runs, including the pinned Chrome versions, are headless by default. For interactive debugging, run `HEADED=1 pnpm run test:e2e`. The injection fixture adds a required host grant only to its temporary extracted copy. It does not interact with Chrome's native permission dialog.

## Boundaries

`src/domain` contains pure color and activation rules. `src/application` orchestrates sessions through `src/ports`. `src/adapters` handles browser styles and preferences. `src/background.ts`, `src/content.ts` and `src/ui.tsx` connect the worker, isolated content script and Preact extension pages. Keep Chrome and DOM access outside the core.
