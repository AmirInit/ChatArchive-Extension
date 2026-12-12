# Handoff · 2.3.0 prerelease · 2026-12-12

Read [AGENTS.md](../AGENTS.md), [architecture](architecture.md), [backlog](improvement-backlog.md) and [release instructions](development.md). Work directly on verified main. Distribution stays manual. The public v1 schemas are canonical. Keep independent consumers compatible via pinned copies.

## Field evidence and diagnosis

A signed-in 2.2.0 Project export recovered all 34 messages in order, 17 per role, with the correct endpoints. Its DOM result lacked eight Writing Block bodies and provider dates and model evidence. The old archive cannot identify the original HTTP outcome. No private page or account data was inspected.

- [Retrieval](retrieval-research.md) reproduces a rejected successful detail response with array-valued IDs and an abbreviated endpoint. Recognize grouped IDs for validation. Require unambiguous single owner IDs and speakers for enrichment. Do not retry denied reads.
- [Rendered editors](writing-dom.md) reproduces a separate header-only failure after a denied request. [Structured documents](document-research.md) records supported wrappers, revisions, citations and inaccessible resources. Document warnings are separate from history coverage.
- Review the bounded decision trail and metadata sources. Do not put traces in published archives. A successful session probe cannot establish detail access. Keep the optional local file reader offline.
- [2.2 history work](history-recovery.md), [earlier empty captures](extraction-research.md), [release notes](releases/2.3.0.md), [installation](installation.md).

## Local validation

- 204 Node tests and 17 isolated Chromium scenarios passed. The 34-turn cases cover exact structured and rendered document bodies and explicit warnings for missing editors. Other tests exercise settings, Reload, cancellations, rate limits, private repository safeguards, mocked GitHub commits and old archives. Audit, secret pattern scan, version, type and lint checks passed.
- A separate isolated Vivaldi 8.3.4191.57 check used the toolbar offline with synthetic Project pages. Structured retrieval and a mocked 401 followed by the DOM reader each preserved all 34 turns and eight 4,000-line prompts. Only the structured fixture supplied original dates and models. This ad hoc test is outside CI.
- [Measurements](performance.md) show higher jsdom processing time and a smaller sampled heap delta. No new runtime dependency, permission or background activity. The 18-file ZIP is 230,867 bytes with SHA-256 `94118a92e5da73d02e1b77e22979889cc9944550ae903f8de1f0334ecf117ccb`. Rebuild and compare with the release assets.

## Before stable promotion

1. Run the [34-turn acceptance](development.md#manual-provider-acceptance) in an authorized account. Review each edited document and compare with page-only and local file output. Check other primary providers separately. Request only sanitized diagnostics and counts on failure.
2. Repeat [private destination checks](github-integration.md#recovery-and-manual-acceptance) on a separately authorized test branch. Verify in-place Vivaldi update and rollback, shortcuts and multi-download prompts.
3. Prioritize unrecognized editor shapes and citations, ambiguous branch evidence, peak memory and slow historical windows. Image and attachment originals, external document fetches, bulk jobs and scheduling remain outside this release.
