# Architecture and decisions

## Runtime boundaries

1. `manifest.json` grants activeTab, scripting, storage and clipboardWrite, with optional GitHub API access. `src/ui/popup.ts` queries only the active tab of the current window. `src/background/service-worker.ts` handles command events. No worker holds the authoritative job state.
2. `src/ui/launch.ts` opens a background review page with a numeric source tab ID. `src/ui/recovery.ts` activates review after capture, provided the source is still active in the same window. `src/content/capture.ts` rechecks the approved HTTPS origin, performs one isolated main-frame injection and pins the port to the resulting document ID. `src/content/runner.js` rejects foreign senders, enforces one capture and waits for acknowledgements between batches. Navigation, interruption or invalid messages fail closed.
3. `src/core/platforms.ts` is the recognition registry. `src/content/platforms.js` owns provider methods and DOM strategies. `src/content/extractor.js` coordinates API, structured state, page-specific and DOM readers. `src/content/utils.js` renders text without mounting untrusted HTML. Add a registry entry and adapter with tests for both allowlists. The registry agreement test prevents silent expansion of origin access.
4. The typed `Capture` transports whitelisted values only. `src/archive/model.ts` converts selected rows to a portable snapshot. `src/archive/safety.ts` scans string values before JSON escaping and supports redaction on a copy. Markdown and local formats share ordered blocks. `src/archive/context.ts` emits quoted handoff material without an external model.
5. `src/ui/workspace.ts` owns in-memory selection, pages of 30, search, preview, printing and cancellation. `src/ui/repository.ts` manages explicit GitHub interaction. A profile stores an approved root. Tokens have a separate session lifetime. A Web Lock protects preference updates, merging independent keys and detecting competing edits of the same key.
6. Local downloads consume a normalized conversation. Remote adapters consume an `ArchivePackage` and provide read-only planning followed by an explicit publication function. GitHub keeps transport, path rules, tree reads and transaction logic separate in `src/github/`. Another remote can implement its own review and confirmation flow without accessing a tab, provider credentials or the extraction engine. Avoid sharing Git-specific options with other destinations.

## Recovery lifecycle

Before injection, `classify` rejects known unsupported routes. Unknown layouts on allowlisted origins can still use the adapter. During the job, the source watches same-document history changes, checks the initial URL between stages and before every batch, and removes listeners on completion. The port scopes a capture to one document. An interrupted transfer discards incomplete batches.

After zero matches in automatic or page mode, `src/content/readiness.ts` watches the document for up to three seconds, sampling mutations at most once per 150 ms. One additional read skips provider requests. Visible mode performs one mounted DOM pass and is forced partial at both ends of the port. Further attempts require a user gesture in the workspace. Each attempt has its own controller, timer and sanitized report. The observer stops on cancellation. See the [investigation](extraction-research.md) for reproduction and trade-offs.

## Decisions

- Keep Vite and strict TypeScript for new contracts, storage, UI, jobs and destinations. Retain the proven JavaScript adapter fixtures. A simultaneous framework and extractor rewrite would make provider regressions hard to localize. No UI runtime library is shipped.
- A dedicated extension page survives popup closure and service worker suspension. Closing the workspace discards its job. A durable retry queue would require new consent, retention limits, encryption and recovery tests. Retry by reviewing again.
- Prefer activeTab and shortcuts over injected buttons, a global tab listener or always-running content code. Clipboard shortcuts are local-only. There is no background polling.
- Bound transport and page rendering. Serialization still materializes strings. See [performance](performance.md). Avoid a database until cross-archive search can justify a separate disposable index.
- Store one index file per identity and status, avoiding a shared mutable catalog. Git commits are atomic at ref update. A private-only adapter avoids surprise public disclosure. GitHub API checks and the ref update cannot be made one atomic operation. See [GitHub](github-integration.md).
- Follow the [reference audit](reference-audit.md) for attribution and trade-offs. Advanced work has explicit entry criteria in the [backlog](improvement-backlog.md).

## Recovery and evidence

`src/content/chatgpt.js` is a pure selected-path parser. The provider adapter alone owns session-bound requests. The same parser handles local export files via a dedicated module worker. `src/archive/import.ts` streams UTF-8 records and rejects malformed, ambiguous or mismatched identities. A worker can be terminated on cancellation or timeout. File import has no network path. It reads a user-selected record set and returns only the target conversation. The worker is temporary.

The source tab remains active through capture with a temporary progress and cancel control. A DOM-only command skips all provider readers. The [history scanner](history-recovery.md) and [document reader](rich-recovery.md) have separate contracts. `src/content/fields.ts` bounds rows, spans, omissions and references at the transport boundary. `src/archive/coverage.ts` separates branch evidence, known omissions and provenance. Never infer lossless content from a branch count. Recheck the source when retrying after review.

### Capture decisions and enrichment

The [retrieval adapter](retrieval-research.md) reports bounded events through the capture port. The shared validator in `src/content/trace.ts` projects a closed vocabulary of steps, outcomes and reasons, HTTP status only for request steps, and capped counts. Validate at both ends. Keep the report separate from the archive and content digest. An available session does not guarantee access to a conversation.

The history reader checks ordered visible message IDs, including groups. Group membership alone cannot attach text to a message. The DOM reader can wait once for a pending document in each of at most three windows (600 ms per window), then recheck the route and IDs. A longer page can win while a shorter provider candidate supplies metadata or supported document text on exact unique ID and speaker matches. Retain ambiguity warnings and never join by position, label or text similarity. See [saved revisions](document-research.md) and [rendered editors](writing-dom.md).

## Optional packaging

Capture remains independent of storage. The selected row set drives normalization, scope and coverage. Tool selections use original indices. Markdown projects visible interactive text without loading HTML or code. The trust boundary includes the rendered copy since joining text across tags can expose a credential. Scan the normalized conversation and rendered output before GitHub packaging.

`src/archive/compress.ts` wraps the existing package without changing its logical hash. `src/archive/zip.ts` implements bounded streaming ZIP32 with native compression and independent byte comparison of each local payload. Native streams, chunking and yields avoid transferring the transcript to another extension context. The workspace owns cancellation. Local disk selections never reach GitHub. [ZIP rationale](zip-format.md) · [Storage contract](github-integration.md#optional-compressed-storage).

## Build boundary

The shipped entry points are the two HTML files in the Vite config, the TypeScript service worker, the local JSON reader worker and the content bundle. Upstream popup JS, side panel, print and offscreen prototypes, older worker JS, original exporter helpers and experimental core formatters are outside these entries. The old formatters remain accessible to regression tests. Never load the repository root or include these files by globbing. Use the package allowlist. Retire old prototypes after manual parity checks.
