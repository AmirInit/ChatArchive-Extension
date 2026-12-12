# Handoff · 2.2.0 prerelease · 2026-12-12

Read [AGENTS.md](../AGENTS.md), [architecture](architecture.md), [backlog](improvement-backlog.md) and [release instructions](development.md#direct-main-and-github-prereleases). Keep upstream read-only. Work directly on main. Verify the [tag, prerelease and assets](https://github.com/AmirInit/ChatArchive-Extension/releases/tag/v2.2.0) independently. Only the public extension has a release workflow. Distribution and installation are manual.

## Main issue

The field report described roughly thirty turns with only four, then six, captured and missing editable document text. Nobody on the development side inspected the original conversation, profile, cookies, account export or network traffic. The exact live cause remains open. Work from synthetic cases and sanitized reports.

- [History recovery](history-recovery.md) reproduced the six-turn tail with a 450 ms delayed prepend, a pinned endpoint and an incorrect nested scroller. The new reader recovers all thirty in those fixtures. Short local state mirroring the mounted slice cannot certify the start by itself. A DOM-only result can still be partial or unverified.
- [Rich recovery](rich-recovery.md) reproduced a missing 4,000-line editable document. The common reader preserves tested Writing Blocks, sibling documents, code whitespace, nested lists, accessible rich surfaces and references. Unsupported kinds produce explicit omissions when detected. No attachment bytes are downloaded.
- [Structured recovery](structured-research.md) uses narrowly scoped session reads and a selected-path parser. A temporary worker can also read one matching conversation from a selected local JSON export. Page-only mode is available in the popup before any provider request. There is no general page bridge.
- [Archive v1](archive-format.md) adds date provenance, per-assistant model evidence, file references and separate coverage dimensions. Existing archives remain readable against the updated schemas. Keep pinned snapshots byte-identical. GitHub updates [check for degradation](github-integration.md#repeated-exports-and-the-index). Do not use any private data in development.
- [2.1 background](extraction-research.md) covers the earlier empty-extraction defect. [Release notes](releases/2.2.0.md), [installation](installation.md) and [provider matrix](provider-support.md) describe scope.

## Local validation

- 165 Node tests and 14 isolated Chromium scenarios passed. They cover the provider adapters, synthetic history and rich documents, cancellation, navigation, reload, delayed rendering, settings, API denial, file import, saved edits and a confirmed mocked GitHub commit. Source scan, npm audit, lint, type and version checks passed. No runtime dependency or new permission.
- Isolated Linux Vivaldi 8.3.4191.57 with no network used the actual toolbar, a synthetic Project, six mounted messages and mocked provider responses. The exported JSON matched all thirty turns, both endpoints, a revised 4,000-line Writing Block (82,919 UTF-8 bytes), two model IDs and the supplied dates. Ad hoc verification outside CI.
- [Performance](performance.md) includes both the lower transient heap delta and higher DOM fallback latency. The 18-file ZIP is 195,542 bytes with SHA-256 `d8f310dc40abbce9ced38408d7cbf39cadda99e4d003080f95d44aa050930671`. Rebuild and compare before publishing.

## Before stable promotion

1. Run the [30-turn Project acceptance](history-recovery.md#regression-checks) with an authorized synthetic thread, including a regenerated response and a long saved edit. Repeat on the other [primary providers](development.md#manual-provider-acceptance). No authenticated compatibility claim. Request only sanitized diagnostics and counts on failure.
2. Run the [private test checklist](github-integration.md#recovery-and-manual-acceptance) only in a separately authorized test destination. Confirm the permission prompt, write, no-op, blocked shorter update and competing branch change. No personal archive was created in testing.
3. Verify in-place Vivaldi GUI update, rollback, shortcuts, multi-download and PDF prompts. Profile peak heap, main-thread stalls and lazy history latency before raising limits.
4. Prioritize branch-aware comparison and optional file verification. Other branch text, separate file originals, inaccessible document edits, bulk, scheduling, resumable jobs and hosted integrations remain outside this release.
