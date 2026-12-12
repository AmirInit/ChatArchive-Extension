# Build and validation

Use Node 24, npm and Python 3 on Linux. Tests use Node's native TypeScript stripping. Local runs also used Node 26. The lockfile is authoritative. Inspect new dependencies and scripts before enabling anything. No runtime backend or global tooling is required.

```sh
npm ci --ignore-scripts
npm audit --audit-level=high
npm run check:version -- v2.4.0
npm run check:secrets
npm run lint
npm run typecheck
npm test
npm run package:extension
PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" node_modules/.bin/playwright install --no-remove --no-shell chromium
PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" npm run test:e2e
(cd artifacts && sha256sum --check chatarchive-2.4.0.zip.sha256)
node scripts/compatibility-summary.js
node --expose-gc scripts/benchmark-extraction.cjs 3000
```

The Playwright browser download is optional if a compatible isolated Chromium executable is supplied via `CA_CHROMIUM`. Tests use temporary profiles, block non-fixture traffic and simulate GitHub. Never point them at an existing profile. Run Playwright after building. One test uses a temporary manifest copy to pregrant the API host only. Production source tab access uses an action gesture through CDP. Mocked publication checks the confirmation boundary, request sequence and immutable links. The restart test simulates a version change on the same path.

The old jsdom and smoke utility tests are kept. New suites cover the provider allowlist, state scoping, DOM fidelity and virtualization, transport interruptions, 3,000 simulated tabs, schema and checksum validation, credential handling, settings migration and a stateful GitHub mock. Use `node --experimental-strip-types --test tests/github.test.ts` for a targeted run. ESLint covers primary TypeScript, Playwright and shipping JavaScript adapters. Some legacy, script and fixture sources are outside lint scope. TypeScript checks the configured TS projects. The CommonJS legacy files coexist with TS ES modules. Node can warn about module detection.

## Direct main and GitHub prereleases

1. Read [AGENTS.md](../AGENTS.md). Work directly on `main`. Check the owner, public visibility, origin fetch and push URLs, branch status and clean tree. Fetch origin and fast-forward only. Preserve commits and investigate divergence. Do not force-push, push upstream, or open routine pull requests.
2. Keep the manifest, npm package, both lockfile locations, namespace fallback, README, changelog and `docs/releases/X.Y.Z.md` synchronized. Use semantic versions and describe compatibility. The runtime reads the manifest. Check the tag argument with `npm run check:version -- vX.Y.Z`.
3. Validate the exact source to publish using the commands above. Vite stages outputs before moving the successful build into `dist/`. The previous directory is preserved under ignored `artifacts/`. Inspect the ZIP inventory, permissions, notices, size and digest. Repeat the build and compare bytes. Archive order, timestamps and file modes are fixed. Keep private data outside the checkout.
4. Commit focused changes. Recheck ownership, visibility, origin, working tree and remote head. Push `git push origin HEAD:refs/heads/main` only after validation. Confirm the remote SHA is the local tested SHA and wait for CI. A weekly read-only upstream report imports no code.
5. For an authorized release only, confirm the new tag and release are unused. Create a fresh annotated tag at the tested commit with `git tag -a vX.Y.Z -m "ChatArchive X.Y.Z prerelease" HEAD`. Push that exact tag with `git push origin refs/tags/vX.Y.Z:refs/tags/vX.Y.Z`. Avoid concurrent pushes until publication completes.
6. The [tag workflow](../.github/workflows/prerelease.yml) checks the canonical repository ID and annotated tag object against main. Read-only validation checks versions, dependency advisories, common credentials, lint, types, unit and browser tests and two deterministic builds. Only the separate publisher gets contents write access. It checks the immutable artifact ID, digest, exact inventory, duplicate releases, tag and main again before publishing a GitHub **prerelease**. Verify the public release, uploaded asset digests and downloaded bytes against the local build.
7. GitHub cannot atomically lock the tag and create a release. Inspect any race, failure or incomplete upload manually. Never move a tag, overwrite assets or bypass a failed validation. Correct the cause and use a new version for a new build. Stable promotion requires explicit review and signed-in [provider](#manual-provider-acceptance), [GitHub](github-integration.md) and [installation](installation.md) acceptance. Browser installation stays manual.

## Manual provider acceptance

Start with a Project with 17 user and 17 assistant messages. Give each of eight Writing Blocks unique first and last lines, indentation and an internal code fence. Edit and save one. Run **Full conversation**. Check exact order, exact document bodies, links, each assistant model ID and timestamps against available evidence. Inspect session, detail, parsing, validation and final selection in **Capture report & recovery**. Repeat with **Read page**, then with the corresponding local JSON if available. Compare the saved revision. Missing documents must produce an explicit warning. Missing dates and models must remain unknown unless supported by evidence. Share only reviewed **Copy diagnostics**, version and aggregate outcomes.

Use synthetic content in authorized sessions. For each primary provider include a short reply, code indentation, a table, Persian text, a link and a repeated prompt. Compare the transcript with the intended branch. Repeat with a long thread, a stopped generation and a selection. Confirm the first and last turns, ordering, count, source URL, status and absence of unrelated account data. Check failure on navigation, cancellation, reload, offline retry and protected branches. Record browser and extension versions and outcome only. Never commit live artifacts.

Follow the [30-turn Project procedure](history-recovery.md#regression-checks). Compare the saved Writing Block against the exact source, including internal code fences, the final line, changed edits and repeated prompts. Compare creation dates, model fields and omission warnings in Markdown and JSON. Repeat from a selected local JSON export. Never upload an account export.

Start with a short synthetic conversation. Test a ChatGPT Project separately. Choose Quick Archive from the toolbar, check both roles and edit the title. Compare downloaded Markdown and JSON. Repeat after switching chats in the same tab, after returning from a background tab and after Reload. Try one long thread with a regenerated reply. If capture is empty, check **Back to source**, then **Read page**, then **Visible messages** if needed. Verify the last option says partial. Review the allowlisted diagnostic report before sharing. Never include a screenshot of a real conversation, a URL, page HTML or developer console logs.

## Compression acceptance

1. Use a synthetic Project with 20 user turns, 20 assistant turns, 16 visible tool results, eight saved Writing Blocks, known dates, a table, chart, code and a file reference. Confirm 56 selected, order, branch evidence, model information, all eight exact documents and independent missing-source counts. Inspect every interactive value against the page.
2. Clear **Include tool outputs**. Confirm 40 selected, 16 intentionally omitted, original IDs, a partial status and no tool content. Restore **Full archive**. Test individual selections. Inspect sensitive-pattern warnings and redaction.
3. Choose local **Markdown + JSON** and enable **Compress archive (ZIP)**. Provide a uniquely named matching copy from disk. Cancel one run and check for no download. Repeat, compare sizes, verify SHA-256 and inspect a trusted unpacked archive with the [standalone verifier](archive-format.md#identity-and-integrity). Repeat with each individual format. Confirm an ambiguous, oversized or wrong-type file stops export. Local originals must never appear in a GitHub plan.
4. Only with a disposable authorized private destination, select GitHub ZIP. Confirm the paths and readable metadata. Check that opening and cancelling review creates no branch update. Confirm one publication, verify the outer digest and the separate extracted files, then repeat without changes. Switching the storage checkbox alone must produce a no-op. A changed existing archive must use its previous storage mode. Repeat the [conflict and visibility checks](github-integration.md#recovery-and-manual-acceptance).
5. Reproduce size measurements with `node --experimental-strip-types --expose-gc scripts/benchmark-compression.mjs`. Report synthetic inputs and observations only. Do not commit any private transcript, filenames, tokens or local test profiles.
