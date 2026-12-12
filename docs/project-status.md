# Handoff · 2.1.0 prerelease · 2026-12-12

This is an independently maintained MIT project. Develop directly on `main`. Check [AGENTS.md](../AGENTS.md), [architecture](architecture.md), [backlog](improvement-backlog.md) and [release instructions](development.md#direct-main-and-github-prereleases) first. Preserve upstream as a read-only reference. Only a new annotated version tag on reviewed main can trigger a GitHub prerelease. Verify [release state and assets](https://github.com/AmirInit/ChatArchive-Extension/releases/tag/v2.1.0) independently. Manual browser installation only.

## Current behavior

- Quick Archive starts in the source tab and hands off to a dedicated review workspace. A single main-frame port carries bounded batches. An empty capture triggers one bounded readiness check and another read without another provider request. Same-document navigation stops the capture.
- [Investigation](extraction-research.md) reproduced zero turns on four synthetic layouts in 2.0.0. All four recover in 2.1.0. Also fixed missing mixed-layout replies, hidden regenerated variants, short answers and duplicated partial windows. The precise failing private page remains unobserved.
- Recovery offers a return to the source, explicit retry, DOM-only capture, mounted partial snapshot and [sanitized diagnostics](privacy.md). Verify the first and last message and never assume a DOM capture contains full history.
- Local selection, search, redaction, Markdown, JSON, Context Bundle and print remain available. Private GitHub profiles, folder browsing and new paths, index recovery, unchanged suppression and confirmed non-force commits use the existing archive v1 contract and settings v2.
- [Release notes](releases/2.1.0.md), [provider matrix](provider-support.md), [installation](installation.md), [archive verification](archive-format.md) and [GitHub configuration](github-integration.md) describe scope.

## Local validation

- Fresh source export and script-disabled install, npm audit with zero reported vulnerabilities, lint, type checking, source credential-pattern scan, version checks, 108 Node tests and 11 isolated Chromium tests. Tests cover 3,000 simulated tabs, 5,000 synthetic messages, virtual rows, integrity failures, concurrent writers, expired credentials and navigation.
- Chromium exercised toolbar access, delayed DOM hydration with a placeholder, recovery, cancellation, same-document navigation, forced MV3 worker termination during a mocked request, actual Developer Mode Reload with session reset, capture from the already open tab, local JSON and a mocked GitHub commit. Only the mocked GitHub test copy pregrants the API origin.
- Eight ad hoc Vivaldi 8.3.4191.57 Linux checks reached preview with temporary, network-isolated profiles and the actual toolbar popup. ChatGPT Project, Claude, Gemini and Perplexity synthetic layouts each showed four messages as unverified. A foreground-only 2.5-second delay passed. Three empty-placeholder cases recovered via retry, direct page and visible mode. Only visible mode reported partial. These checks are outside CI.
- The 16-file local package `chatarchive-2.1.0.zip` is 128,900 bytes. A separate clean build matched SHA-256 `61142cea4a1f2ffd20105dae09d240c91c2e1aa51f6ba0a141fc60cf16c228b4`. See [measurements](performance.md). Recompute on any runtime change.

## Before stable promotion

1. Follow [manual provider acceptance](development.md#manual-provider-acceptance) with synthetic chats in authorized sessions. Record only sanitized evidence. Prioritize the original failing provider, ChatGPT Projects, large lazy histories and changed branches. No authenticated provider has been verified.
2. Follow the [private test checklist](github-integration.md#recovery-and-manual-acceptance) in a separately authorized destination. Check the native permission prompt and one real confirmed write, no-op, re-export, cancellation, branch change and recovery. No real archive write was attempted.
3. Verify Vivaldi GUI install, restart, same-directory update, rollback, shortcuts, multi-download and PDF prompts. Measure peak heap and responsiveness with real tab loads. Do not automate a user's browser profile.
4. Prioritize gap reporting, pagination and lower transient heap use. Branch slots track the latest selected branch. Binary attachments, resumable jobs, archive moves, bulk and scheduling remain open. No Notion workspace, model service, native host or marketplace integration is required.
