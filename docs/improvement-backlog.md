# Improvement backlog and decisions

Review quarterly or when fixture failures change priorities. Costs are relative engineering estimates. Small means one focused change. Medium spans several contracts and tests. Large requires a dedicated design and validation effort.

## Delivered and differentiated

- Reproduced an unchanged last node and a delayed six-message tail. Prefer a scoped read, validate the ancestry and recover overlapping DOM windows. Direct DOM-only mode lets users skip session requests. A permanent page bridge would increase credential exposure.
- Added user-initiated offline JSON recovery. A one-shot worker scopes a large export to one exact conversation ID. A whole-account in-memory index would retain unrelated data.
- Preserve supported editable documents and saved revisions. Record explicit omissions, source dates, model evidence, file references and YAML. Reject reduced coverage on indexed updates. Avoid inferring model history from a picker or conversation dates from download time.


- Reproduced the 2.0.0 empty result across four synthetic layout families. Added nested role checks, mixed layouts, scoped Claude state, ChatGPT Project turn markers, stale branch protection and short answer recovery. See [findings](extraction-research.md).
- Preserve foreground rendering during capture startup. Offer bounded hydration retry, explicit page-only and mounted modes, categorized failures and allowlisted diagnostics. Detect same-document navigation and stop previous captures.
- Protect incomplete long transcripts from repeated full-window merges. Group selectors and share visibility checks within synchronous batches. Measure time and heap separately.
- Exercise the actual Chromium Reload control in a disposable profile. Verify GitHub confirmation and diagnostics use distinct elements. Add tag validation and a separate prerelease publisher with artifact and remote digest comparisons.

- Replaced source-only injection paths with a verified distribution inventory, deterministic checksums and a clean-room browser smoke test. Both local and CI hashes matched.
- Preserved repeated turns, one-character replies and code indentation. Added ancestor checks, overlapping scroll windows, cancellation, bounded ports and 30-row preview pages. Captures state their evidence and limitations.
- Added private-only access, identity and visibility rechecks, a tracked per-identity index, manual edit checks, unchanged suppression and isolated partial snapshots. Reinstall recovery needs no central service.
- Added a pre-serialization scan, redaction preview and local archive verifier. Scanning serialized JSON alone hid token boundaries. Tests cover this and encoded URL parameters.
- Implemented a deterministic local Context Bundle containing quoted source turns and independent human notes. Added Unicode names, account aliases, experimental Qwen and Kimi adapters, favorites, recent folders and commit links.
- Tested concurrent preference protection. Compare stored objects independent of key order after browser tests exposed a false conflict.

- Separate [retrieval outcomes](retrieval-research.md), history and missing documents. Include provider metadata sources, closed diagnostic codes and affected-turn links. Prefer exact ownership over proximity. Do not fetch arbitrary document URLs, replay private sessions, or silently accept label-only output.

- Added [ZIP with on-device verification](zip-format.md), separate local and remote choices and storage-neutral identity. Kept native DEFLATE over a dependency for ZIP64 or untrusted import. Tool output and interactive presentation now have independent scope and safety checks. File originals require a local selection.

## Proposed work

| Priority and cost | Improvement and benefit | Risk and trade-off | Alternative or acceptance gate |
| --- | --- | --- | --- |
| P0 Small | Signed-in provider and private GitHub acceptance, validate real selectors, PAT scope and permission UX | Real credentials must never enter fixtures, diagnostics or CI | Synthetic content in dedicated authorized sessions and manual observation only |
| P0 Medium | Explicit gaps, per-provider pagination and provenance evidence, improve long-thread trust | Provider APIs drift, rate limits and virtualized order are difficult | Keep conservative partial/unverified status, require gap and cancellation fixtures |
| P1 Small | Offer a second extraction method on a successful but suspect preview | Replacing a review can lose local annotations or selection | Open a second review only on request, test interruption and competing captures |
| P1 Medium | Import user-selected official provider exports offline | Formats change and archives can include many unrelated conversations | Start with one selected chat, bounded parsers and hostile ZIP fixtures. Keep capture independent |
| P1 Medium | Preview changed messages and annotations and compare selected branch endpoints | Reading prior metadata adds latency and requires version handling | Retain the aggregate degradation guard and companion notes |
| P1 Medium | Key each verified branch by provider lineage and support explicit moves | Branch rebases, stale paths and collisions could orphan files | Separate snapshots and dry-run plans with manual confirmation, never delete an untracked file |
| P1 Large | Provider-verified file identity and authorized direct retrieval for originals and revisions | Expiring URLs, redirects, credential isolation and memory caps | Keep exact local pairing. Require independently scoped downloads, explicit byte limits and a private destination review |
| P1 Medium | Compare eligible changes across archive writer versions before saving | Avoid redundant partial snapshots without accidentally treating distinct sources as identical | Keep v1 keys stable until a dual-reader migration and downgrade tests exist |
| P1 Medium | Stream final ZIP output for large local exports | Lower peak memory versus new file permissions and interrupted saves | First measure peak heap with incompressible files and compare with current verified bytes |
| P1 Medium | Streaming local JSONL and resumable chunks, reduce peak heap and stalls | Native streaming sinks vary by browser, resumable state may retain secrets | Benchmark workers and explicit temporary storage separately, keep existing caps |
| P2 Large | Multi-chat selection with per-item retries and optional scoped incremental backups | Enumeration, consent, rate limiting, worker interruption and token lifetime | Start with explicit foreground selection, concurrency one, cancellation and synthetic recovery tests. No schedule by default |
| P2 Medium | Search across exported files and duplicate recovery after a damaged index | Stale caches and private local copies | Disposable user-selected folder index, prefer ordinary Git search first |
| P2 Large | Encrypted token persistence or OS keyring reduces reconnect friction | Passphrase loss, encryption migration and native host distribution | Session-only until independent threat review, never colocate key and ciphertext |
| P3 Medium | Optional Notion projection of provider, project, date, decisions, next actions, tags, status and archive link | Schema drift and unintended disclosure to a second processor | Mock a reviewed field allowlist, no workspace connection by default |
| P3 Large | Read-only MCP, local summaries, importers, additional Git remotes or WebDAV | Prompt injection, new permissions, misleading derived text and destination conflicts | Independent adapters with explicit roots and isolated generated summaries. Start from files and Context Bundle |

## Rejected or deferred

No all-site palette, always-on scripts, global tab enumeration, hidden retry queue, classic broad token scope, public publishing, forced ref updates or automatic code merges. Convenience would cost privacy and predictable resource use. A persistent local backend or desktop database would simplify search but introduce a mandatory installation. UI frameworks, browser-store deployment, automatic update checking and a new signing identity do not improve the current manual workflow. Firefox-specific work waits for Vivaldi stability. See [architecture](architecture.md) and [reference audit](reference-audit.md).
