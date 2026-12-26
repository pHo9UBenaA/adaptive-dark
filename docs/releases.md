# Manual release

No workflow creates a tag, GitHub Release, or Chrome Web Store publication. Only maintainers with release approval should perform these steps.

1. Follow [development setup](development.md#setup). Set `version` in `src/assets/manifest.json` to a new `X.Y.Z` higher than all prior releases. Commit the change and run `pnpm run verify`.
2. Run **Browser matrix** manually on the candidate commit with stress enabled. Verify the minimum and upper Chrome for Testing versions in `test/browser/chrome-checksums.json` and the Playwright browser on all three platforms. When moving a boundary, verify the official downloads for each platform before updating their SHA-256 pins.
3. In fresh Chrome profiles, test both languages, keyboard navigation, accepting and denying access, removing an individual grant, removing broad access, and switching between light and dark system settings. Verify existing dark pages, images, controls, navigation and restoration on representative sites. Check `docs/privacy.md` against current permissions and store disclosures.
4. Confirm the exact approved commit has passed CI and the working tree is clean. Create and push the annotated `vX.Y.Z` tag manually. The pre-push hook checks release refs against the manifest in the pushed object.
5. Check out the tag, install with `pnpm install --frozen-lockfile` and run `pnpm run test:e2e`. Inspect `dist.zip` with `unzip -l dist.zip`. Upload that tested ZIP manually to the Chrome Web Store. Create a GitHub Release manually if needed.

If the package or checks fail, do not submit. Fix the source and repeat verification with a new version rather than moving a published tag.
