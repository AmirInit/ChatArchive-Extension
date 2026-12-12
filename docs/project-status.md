# Handoff · 2.0.0 candidate · 2026-12-12

Independent MIT project based on `078cd23`. Work is on `feature/portable-archive`. No automatic release. Read [AGENTS.md](../AGENTS.md), the [reference audit](reference-audit.md), [architecture](architecture.md) and [backlog](improvement-backlog.md).

## Available

The unpacked MV3 build uses a dedicated review workspace and an on-demand document port. It supports selection, scanning, local exports including a deterministic Context Bundle, and private GitHub profiles, directory browsing, index recovery, non-force atomic publication and unchanged suppression. See [format](archive-format.md), [provider matrix](provider-support.md), [security](security.md) and [installation](installation.md). No known personal data is required to build or test.

## Verification

- Original baseline 38 tests passed. The original package lacked a manifest, icons and other mandatory files. The replacement verifies its inventory.
- Candidate clean source export, lockfile install with scripts disabled, lint, typecheck, 82 Node tests and five Playwright cases passed. Tests include 3,000 simulated tabs, 5,000 synthetic messages, virtual rows, integrity failures, concurrent writers, token expiry, interruption and malicious inputs. See [performance](performance.md).
- Isolated Chromium exercised forced worker termination during a mocked provider request, real action access with synthetic origins, message selection, multi-provider isolation, redaction, local JSON, mocked GitHub publication and simulated same-path version update. The API origin was pregranted only in a test copy. Connection permission UX still needs manual verification.
- Vivaldi 8.3.4191.57 on Linux loaded the same unpacked build in temporary, network-isolated profiles. Toolbar, popup, edited Unicode title, preview and downloaded JSON passed with synthetic DOMs for ChatGPT (3 messages), Claude (4), Gemini (4) and Perplexity (4). All reported unverified history. This was an ad hoc CDP smoke test, outside CI. Standard Playwright startup timed out against Vivaldi. A direct toolbar click in the isolated Vivaldi UI worked. Suggested Quick Archive and Copy shortcuts were unassigned on that fresh profile.
- SHA-256 for `chatarchive-2.0.0.zip` in [CI](https://github.com/AmirInit/ChatArchive-Extension/actions/runs/49004246192) and separate local builds was `76b214052bc5d4b9cc6b40fcbc1add2e456b4a12da82f511d1dfd9f72e095bd0`. Regenerate and compare if any runtime input changes.

## Remaining release gates

1. Use [manual acceptance](development.md#manual-provider-acceptance) on authorized synthetic chats in real sessions. Verify live lazy loading, titles, branch evidence, diagrams, citations, files and interrupted captures. Do not claim live support yet.
2. Run the [GitHub checklist](github-integration.md#recovery-and-manual-acceptance) with explicit authorization for a scoped test token and private test branch. Verify the native permission prompt and ref update, no-op, re-export, private visibility and recovery. No live archive commit was attempted by the extension.
3. Test the GUI Load unpacked flow, Vivaldi restart, same-directory manual update and rollback. Validate print and multi-download prompts. Measure memory and responsiveness at scale. No active user profile has been touched.
4. Review the [backlog](improvement-backlog.md). Highest priority is evidence of missing turns and explicit pagination. Branch slots currently track the latest selected branch. Binary attachments, resumable jobs, archive moves, bulk and scheduling remain open. No Notion workspace, model service, native host or marketplace integration.

Use [development instructions](development.md) to reproduce. Never pass real accounts or cookies to automation. Preserve the upstream remote for read-only comparisons. Recheck schema pins and generate a new version on a breaking change.
