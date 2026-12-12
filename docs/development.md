# Build and validation

Use Node 24, npm and Python 3 on Linux. Tests use Node's native TypeScript stripping. Local runs also used Node 26. The lockfile is authoritative. Inspect new dependencies and scripts before enabling anything. No runtime backend or global tooling is required.

```sh
npm ci --ignore-scripts
npm audit --audit-level=high
npm run check:secrets
npm run lint
npm run typecheck
npm test
npm run package:extension
PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" node_modules/.bin/playwright install --no-remove --no-shell chromium
PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" npm run test:e2e
(cd artifacts && sha256sum --check chatarchive-2.0.0.zip.sha256)
node scripts/compatibility-summary.js
node --expose-gc scripts/benchmark-extraction.cjs 3000
```

The Playwright browser download is optional if a compatible isolated Chromium executable is supplied via `CA_CHROMIUM`. Tests use temporary profiles, block non-fixture traffic and simulate GitHub. Never point them at an existing profile. Run Playwright after building. One test uses a temporary manifest copy to pregrant the API host only. Production source tab access uses an action gesture through CDP. Mocked publication checks the confirmation boundary, request sequence and immutable links. The restart test simulates a version change on the same path.

The old jsdom and smoke utility tests are kept. New suites cover the provider allowlist, state scoping, DOM fidelity and virtualization, transport interruptions, 3,000 simulated tabs, schema and checksum validation, credential handling, settings migration and a stateful GitHub mock. Use `node --experimental-strip-types --test tests/github.test.ts` for a targeted run. ESLint covers primary TypeScript, Playwright and shipping JavaScript adapters. Some legacy, script and fixture sources are outside lint scope. TypeScript checks the configured TS projects. The CommonJS legacy files coexist with TS ES modules. Node can warn about module detection.

## Manual GitHub release process

1. Sync the version in the manifest, npm metadata and lockfile using semantic versioning. Use a major bump for a breaking UI or archive contract and document compatibility. Review changes and residual risks in the changelog.
2. Build from a clean checkout and run all checks. Vite compiles into fresh staging. Build swaps a successful directory into `dist/` and moves the previous build under ignored `artifacts/`. Every generated folder contains build inputs or outputs only. Keep personal material elsewhere.
3. Inspect the ZIP with `unzip -Z1 artifacts/chatarchive-2.0.0.zip`. Review runtime origins, versions, notices and permissions. Repeat the build and compare hashes. Packaging uses a fixed order, timestamp and mode, storing exact bytes uncompressed. Cross-toolchain reproducibility needs independent confirmation.
4. The CI workflow calls the read-only candidate workflow on push or pull request. It checks dependency advisories, runs validation, builds twice, compares digests, exercises a temporary browser and uploads the ZIP and checksum only on success. A separate weekly workflow reports changes to pinned upstream revisions. It never imports changes or opens issues.
5. A maintainer should verify the [manual installation](installation.md), [GitHub flow](github-integration.md) and live provider acceptance before tagging or publishing. Require explicit human release review and include the reviewed ZIP, checksum, release notes, known gaps and rollback instructions. There is no release-writing workflow.

## Manual provider acceptance

Use synthetic content in authorized sessions. For each primary provider include a short reply, code indentation, a table, Persian text, a link and a repeated prompt. Compare the transcript with the intended branch. Repeat with a long thread, a stopped generation and a selection. Confirm the first and last turns, ordering, count, source URL, status and absence of unrelated account data. Check failure on navigation, cancellation, reload, offline retry and protected branches. Record browser and extension versions and outcome only. Never commit live artifacts.
