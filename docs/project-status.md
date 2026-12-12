# Handoff · 2.4.0 prerelease · 2026-12-12 UTC

Read [AGENTS.md](../AGENTS.md), [architecture](architecture.md), [backlog](improvement-backlog.md) and [release instructions](development.md). Work directly on verified main. The public schemas are canonical. Update independent consumers by pinning a reviewed public commit. Keep installation manual and validate the CI assets against the exact release commit.

## Preserve this behavior

A user reported signed-in **2.3.0** ChatGPT Project acceptance with all 56 expected turns, including 16 tool outputs, eight Writing Blocks, start and branch evidence, original dates, message timestamps and model information. Ten turns had citation gaps. Project and language were unavailable. See [field evidence](provider-support.md#field-acceptance-and-24-regression). This report is the only live evidence for that case. No private transcript, exported data or browser state was used. Keep the 2.3 branch traversal and [fallback diagnostics](retrieval-research.md).

## Current changes

- [Lossless ZIP](zip-format.md) uses native streaming DEFLATE, verified against original bytes. Local input selection is separate from the [GitHub ZIP path](github-integration.md#optional-compressed-storage). Storage mode is an explicit choice on each destination. It leaves content identity intact. No migrations or duplicate plaintext transcripts.
- [Archive v1](archive-format.md) adds optional display text, omitted tool counts, a GitHub storage descriptor and local attachment records. Tool filtering is partial. Binary originals come only from the user's local selection. Missing references, ambiguous files and unsupported document revisions cannot be assumed recovered.
- [Static presentation](interactive.md) handles supported model UI text, labels, tables, values, controls and grouped citations. Never evaluate model programs. Protect code and Writing Blocks. Check rendered text for sensitive patterns too.
- [Release notes](releases/2.4.0.md), [manual install and rollback](installation.md), [performance](performance.md).

## Validation and next work

232 Node tests and 19 Chromium scenarios passed, including a 56-turn synthetic Project, eight exact documents, ten simulated citation gaps, tool filtering to 40 turns, Unicode files, cancellation, private GitHub ZIP confirmation, both storage formats, conflicts and archive integrity. Separate offline Vivaldi testing used a temporary isolated profile. No new dependencies or permissions. Automated tests use mocked destinations only.

1. Complete [signed-in acceptance](development.md#compression-acceptance), compare citation and interactive data with visible sources, and reproduce missing cases synthetically. Validate a separately authorized private test commit and no-op before promotion.
2. Keep direct provider download URLs out of archives. Investigate verified ownership and scoped retrieval separately from the local picker. Avoid transmitting original files without dedicated review.
3. Measure peak usage on incompressible inputs, consider streaming storage and address cross-version snapshot comparisons. Keep the v1 integrity and downgrade protections.
