# Changelog

## 2.4.0 · Prerelease · 2026-12-12

- Add optional local DEFLATE ZIP with Unicode filenames, progress, cancellation and verification against original bytes. Include matching files from disk with SHA-256 and provenance.
- Add a separate GitHub ZIP option with readable metadata and index, preflight checks, verified binary blobs, cross-mode duplicate suppression and no automatic migrations.
- Exclude tool outputs on request, keep original turn positions and mark subsets. Protect sensitive tool text and check projected Markdown before publication.
- Convert supported interactive replies into static Markdown, retain supported model source in JSON and improve grouped citations and current document revision handling.
- Record aggregate 2.3 acceptance evidence. The 2.4 feature set needs signed-in verification. See [release notes](docs/releases/2.4.0.md).

## 2.3.0 · Prerelease · 2026-12-12

- Diagnose signed-in retrieval, parsing, validation and fallback in a bounded sanitized report.
- Validate Project message markers and recover supported Writing Blocks, saved revisions, citations and multiline code.
- Record unresolved document turns independently of history coverage. Jump directly to affected turns before saving.
- Add optional provider project information and metadata provenance to v1 archives. Exclude unrelated account data and keep the original identity.
- Authenticated fidelity remains unverified. See [release notes](docs/releases/2.3.0.md).

## 2.2.0 · Prerelease · 2026-12-12

- Request the selected ChatGPT thread, reconcile its branch with mounted turns, revisit overlapping page windows and support an offline JSON export as a recovery path.
- Recover supported Writing Blocks and embedded documents. Report unsupported content and file references separately from history coverage.
- Add source dates, model observations, YAML, coverage metadata, on-page progress and a capture report with first and last turn navigation.
- Check existing metadata before GitHub updates. Retain v1 identities and validation for older archives.
- Authenticated provider verification remains open. See [release notes](docs/releases/2.2.0.md).

## 2.1.0 · Prerelease · 2026-12-12

- Recover turns on newer ChatGPT Project, Claude, Gemini and Perplexity layouts. Check for hidden branches, stale state, repeated windows with gaps and short answers.
- Start capture with the source in front. Retry once after a bounded content wait without repeating a provider request. Stop on same-document conversation changes.
- Add a recovery panel with automatic retry, a DOM-only reader, partial mounted snapshots, source navigation and allowlisted diagnostics.
- Validate a real extension reload and reacquisition of an open synthetic conversation in an isolated Chromium profile. Add regression cases for delayed hydration, cancellation and private GitHub confirmation.
- Publish annotated tags through validated prereleases with a deterministic ZIP and SHA-256 checksum. Installation remains manual.

The recovery options and diagnostics are backward-compatible additions, hence a minor version. Settings v2 and archive v1 remain compatible. Live provider and destination acceptance is outstanding. See the [release notes](docs/releases/2.1.0.md).

## 2.0.0 · Manual installation candidate

- Replace the popup-bound flow with on-demand capture, title and selection review, themes, Unicode filenames, search and status-specific exports.
- Add a portable archive schema, deterministic context handoffs, sensitive-pattern review and local verification.
- Add an optional private GitHub destination with session tokens, folders, multiple profiles, a tracked identity index and confirmed non-force commits.
- Keep 13 upstream provider adapters, add experimental Qwen and Kimi, preserve rich visible text and report capture limitations.
- Replace legacy print staging and unused runtime permissions. Retain the local formats with safer renderers. JSON now uses the archive v1 contract.
- Verify standalone unpacked builds and versioned ZIPs. GitHub Actions produces candidates only.

Known limitations and upgrade notes are in [project status](docs/project-status.md) and [installation](docs/installation.md). Signed-in providers and actual GitHub archive publication require manual acceptance.

## Upstream history

## 1.0.0

Initial Chrome Web Store release.

### Export Formats
- Markdown, Obsidian Markdown, HTML, PDF, Plain Text, JSON, CSV

### Supported Platforms
- ChatGPT, Gemini, DeepSeek, Grok, Perplexity, Claude, Mistral, HuggingChat, Meta AI, Poe, Copilot, Phind, You.com

### Extraction
- Layered extraction: API, state, page, and DOM scroll strategies with automatic fallback
- Optimized auto-scroll with direct jump-to-top, viewport-based scroll steps, and batched DOM collection
- Configurable scroll delay (default 200ms) for balancing speed and reliability
- Stop & Save for long-running exports (`Ctrl/Command+Shift+S`)
- Conversation title extraction from platform headers and state metadata

### Settings Panel
- Collapsible settings panel with export format, filename template, max messages, scroll delay, and metadata toggle
- Filename template with token checkboxes (`{platform}`, `{title}`, `{date}`, `{time}`, `{source}`, `{strategy}`, `{count}`) and live preview
- Persistent settings via `chrome.storage`

### Actions
- Export Chat (file download)
- Copy to Clipboard (`Ctrl/Command+Shift+C`)
- Save as PDF (print-ready view)
- Debug report and issue reporting
