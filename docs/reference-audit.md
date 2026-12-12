# Reference audit and baseline

Reviewed before development on 2026-12-12. Baseline on Linux, Node 26.15.0, lockfile install with scripts disabled. All 38 node:test cases passed (4,377 ms reported), typecheck and lint passed within limited scopes. Build exited 0 in 0.79 s, delivering 105,643 bytes across eight files. The 36,470-byte ZIP contained no manifest, icons, print assets or license. In addition the popup and worker requested source scripts missing from dist. The generated ZIP was unusable as a standalone extension. No authenticated tests. npm audit initially reported 15 advisories including one critical. Update the lockfile without enabling lifecycle scripts.

See the [2.1 empty-capture investigation](extraction-research.md) for the repeated source review, updated layout evidence and new regression tests.

## Foundation and regression baseline

[Weiykong/ChatArchive at 078cd234e04767347c9c5984475b00d3d91d1d6c](https://github.com/Weiykong/ChatArchive/tree/078cd234e04767347c9c5984475b00d3d91d1d6c) was both the starting commit and upstream HEAD during inspection. MIT, copyright 2026 Weiyuan Kong. Retain the license, history, fixture coverage and useful adapter code. No upstream writes.

- `manifest.json`, `popup.html`, `src/popup/popup.js`, `src/sidepanel/sidepanel.ts`, `src/background/service-worker.ts`: MV3 on-demand script injection and active-tab shortcuts are worth keeping. Broad tabs permission, duplicated UI logic, unused offscreen plumbing, a nonstandard offscreen manifest field and divergent source vs bundled script paths increase risk. `vite.config.ts`, `scripts/build.mjs`, and `scripts/package-extension.js` do not reliably stage the manifest, static assets or print page. Manifest 1.13.0 and npm 1.0.0 disagree. Validate the installed bundle independently of the source tree.
- `src/content/platforms.js` registers 13 adapters. Only ChatGPT, Gemini, Claude, Perplexity, Copilot, Grok and DeepSeek have upstream fixtures. The longer list in `src/core/platforms.ts` does not provide additional extractors. The legacy hostname substring check accepts lookalikes and misses host/path patterns. ChatGPT and Gemini inspect loosely scoped page state, Claude and DeepSeek try provider-session API requests, Copilot reads shadow DOM or articles and Perplexity's page heuristic can reduce a thread to a title and one answer. Keep these capabilities behind provider-specific origin, identity and completeness checks.
- `src/content/extractor.js`, `utils.js`, `runner.js`: the heuristic score does not verify history. Deduplication by author plus 160 characters loses repeated turns, short replies are dropped, combining selectors can reorder turns, global computed-style scans and repeated deep cloning are expensive. Collecting every third scroll with at least 2,000 pixels per step skips virtual rows. No hard end bound if height keeps changing. Use bounded, cancellable scanning with overlapping windows and explicit uncertainty. Do not copy Copilot sample texts, title candidates or raw errors into diagnostics.
- `src/content/exporters.js` implements Markdown, Obsidian, JSON, CSV, text, HTML and print-to-PDF. Browser source URLs include query strings. The legacy print path stores a whole conversation in local storage and `src/print/print.js` writes raw HTML into an extension document. Prefer text rendering and ephemeral print data. The separate `src/core/conversation.ts` model has only a URL-derived 32-bit identity and a Boolean partial flag.
- `tests/extractor.test.js`, `tests/live-smoke-utils.test.js` use synthetic DOM, mocked APIs and smoke assessment utilities. This does not verify real provider sessions. `scripts/live-smoke.js` writes page artifacts and transcript content, unsuitable for private accounts. [Upstream issue 37](https://github.com/Weiykong/ChatArchive/issues/37) reports a scheduled live-smoke failure, with no established provider root cause. [Pending upstream PR 38](https://github.com/Weiykong/ChatArchive/pull/38) at `e11d71ed5feea7af922dc6076e45261cea2605d4` also flags permission, packaging, version and host-matching defects. Track the report and test independently.

## External reference review

Review scope is static inspection of the pinned repositories and their respective `LICENSE` files. No third-party builds, provider logins, behavioral tests or code imports were performed in this review. A feature observed here is evidence for a design decision, not a ChatArchive compatibility claim.

### [Pinguarmy AI Chat Exporter](https://github.com/pinguarmy/ai-chat-exporter/tree/154e5f91d308342a8bf7f7f1c13695f8863cdf4d)

MIT, AI Chat Exporter Contributors. Revision `154e5f91d308342a8bf7f7f1c13695f8863cdf4d`.

* `src/core/types.ts`, `src/core/conversation-integrity.ts`, `src/providers/parser-fallback.ts` and `src/contents/chatgpt-parser.ts` distinguish the shape of the message list from evidence of full history. A balanced DOM can be the tail of a virtualized thread. An authoritative transcript can legitimately contain a single prompt. ChatGPT's selected path requires a known leaf, a parent chain reaching a root, and no missing links or cycles. Matching API and rendered media by array position alone risks attaching an image to a different turn.
* `src/core/message-selection.ts`, `src/tabs/preview.tsx` and `src/core/export-archive.ts` distinguish selections and snapshots from complete packages. The ZIP manifest records per-file SHA-256, structural evidence, missing assets and diagnostics. Tool traces have a separate inclusion choice. `src/core/share-redaction.ts` and the archive writer distinguish a share copy from the original, dropping raw provider payloads from shared exports. `src/core/filename.ts` uses grapheme-aware UTF-8 limits and handles reserved basenames.
* `src/core/bulk-retry.ts` filters retries by failed ID. `src/providers/throttle-retry.ts` bounds pagination retries and observes server delays. Useful test patterns include `tests/core/export/partial-export-contract.test.ts`, `tests/providers/parser-fallback-virtualized-media.test.ts` and `tests/tooling/provider-canary.test.ts`. Synthetic fixtures, fixture replay and live canaries answer different questions.

**Decision.** Make uncertainty visible in preview and portable data. Keep selection scope distinct from extraction evidence and content hashes distinct from proof of authenticity. Avoid storing raw session responses or sharing diagnostic samples. Prioritize a verified active path over a longer merged list.

### [CodingCat AI Chat Exporter](https://github.com/nikolaylosev/ai-chat-exporter/tree/79c72b44e6b4a871e82ec19d659895867c70885e)

MIT, Nikolay Losev. Revision `79c72b44e6b4a871e82ec19d659895867c70885e`.

* `src/adapters/chatgpt/normalize.ts` records uploads, generated media and alternate leaves with fork points. `src/adapters/chatgpt/canvas.ts` reconstructs document versions from edits. `src/adapters/claude/artifacts.ts` tracks publications and versions. `src/adapters/gemini/normalize.ts` limits the transcript to the available branch. An extracted text fallback, reconstructed document or recompressed image has different provenance from an original file.
* `src/background/conversation-export.ts` and `src/background/project-export.ts` separate file planning from rendering so references can reflect download outcomes and project membership. `src/background/export-conversation.ts` separates destination writers, reuses recorded paths despite title changes and excludes selected copies from ordinary update tracking.
* `src/background/queue.ts` and `src/shared/job.ts` store per-item progress in session storage, distinguish missing files from success, skip unchanged records using listing timestamps and support cancellation and recovery of lost archive parts. `src/search/archive.ts` caches a local folder scan in IndexedDB and updates changed files.

**Decision.** Preserve source IDs independently of editable titles, keep incomplete copies isolated, and prefer destination-recoverable identity and content digests over browser-only timestamps. Report attachment omissions. Defer authenticated binary downloads, edit replay and indexing until provenance, size budgets and recovery can be tested independently. Avoid executing provider-supplied editing expressions.

### [Kept](https://github.com/egroup-labs/kept/tree/c81d59f956fad8579f9b937ea01fb7cef2b2f2a1)

MIT, E-Group Labs. Revision `c81d59f956fad8579f9b937ea01fb7cef2b2f2a1`.

* `extension/platforms/chatgpt.js`, sibling adapters and `extension/utils.js` separate pagination, parsing, rate limits and cancellation. The extension sends normalized data to a desktop app. `extension/manifest.json` includes provider hosts and an all-URL command palette, a poor fit for thousands of open tabs.
* `app/src-tauri/src/vault.rs` writes Markdown with identifiers, dates, model and tags in frontmatter and checks existing IDs for filename collisions. `app/src-tauri/src/db.rs` maintains SQLite FTS5 search. The separate MCP package exposes read, search, write and management operations under `mcp/src/tools/` with vault-relative paths in `mcp/src/vault.ts`.

**Decision.** Make files authoritative and any future search index disposable. Keep a local server, graph database and all-site controls out of the installation. A future MCP reader should default to read-only access to explicit roots and treat archived instructions as data.

### [GrantTotinov AIExporter](https://github.com/GrantTotinov/AIExporter/blob/ed4c309c8ec5087fabfacf8869776613717fef3b/Readme.md)

[PolyForm Noncommercial 1.0.0](https://github.com/GrantTotinov/AIExporter/blob/ed4c309c8ec5087fabfacf8869776613717fef3b/LICENSE). Revision `ed4c309c8ec5087fabfacf8869776613717fef3b`. Only the public `Readme.md` and license were reviewed. No implementation was inspected, copied or adapted.

* The documented flow separates content selection, format and destination, remembers preferences, shows repository visibility and asks again for public writes. GitHub uses OAuth device flow with broad repository access. The Notion flow selects a shared page and creates editable content. Multiple providers share the same workflow. Incremental backup tracks changed chats, reports failures and limits GitHub backups to private repositories.

**Decision.** Make selection and final destination explicit. Use a fine-grained repository token, short-lived storage and private-only writes. Avoid automatic discovery and background uploads. A future Notion destination should accept reviewed knowledge fields and archive links independently of source capture.

### Additional reference — [Simon Willison's LLM](https://github.com/simonw/llm/tree/40248e1580da7f273ccc1b0bcf16b7802bdc29fb)

Apache-2.0. Revision `40248e1580da7f273ccc1b0bcf16b7802bdc29fb`. `llm/logs.py` hashes canonical message content with the parent hash, allowing shared prefixes while distinguishing identical text at different points. `llm/migrations.py` separates ordered parts, fragments, provenance, turns, search and schema evolution. `tests/test_logs_store.py` and `tests/test_incremental_logging.py` are relevant to future branch and incremental tests.

**Decision.** Keep ordered blocks and parent references where available. Exclude volatile export times from change detection. Avoid deduplicating repeated text alone. A content-addressed message graph could reduce storage for large forks but would complicate file recovery and migration. Prefer readable standalone snapshots until benchmark data justifies it.
