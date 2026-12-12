# Capture coverage and limitations

The toolbar recognizes an HTTPS origin and, on shared domains, a path prefix. Detection means an adapter exists. A page may still lack an accessible transcript. **No signed-in provider was verified live for this build.** Automated checks use synthetic data. Field reports are labeled by version. The registry in `src/core/platforms.ts` controls injection. The content adapters in `src/content/platforms.js` recheck the location. Tests check their agreement.

| Provider | Preferred capture and fallback | Evidence | Important limitation |
| --- | --- | --- | --- |
| ChatGPT | Same-origin detail or ordered pages, scoped mapping, DOM history, optional local account export | Mocked API and local JSON, linked branch, stale state, delayed and virtual history, edited documents | Branch verification needs the matching conversation ID, current node and resolvable parent chain |
| Claude | Same-origin conversation request, ID-matched embedded JSON, test IDs, role and response classes | Mocked API, selected ancestry, ordinary and mixed DOM | Requires current organization and chat identifiers for the session request. Ambiguous sibling branches fall back to DOM |
| Gemini | Scoped conversation turns when available, then user-query, model-response, history content and model roles | State, unrelated ID, DOM | Server state may be absent, stale or incomplete. Multiple drafts are not enumerated |
| Perplexity | Thread, query heading and prose selectors, or one search-result answer when no thread is found | Thread and search page | A single-answer fallback is partial. Page titles are not exported as prompts |
| DeepSeek | Same-origin history request with existing site session, then generic DOM | Mocked API | No pagination contract. The adapter only uses the provider token on the provider origin |
| Copilot | Shadow DOM and main articles | Synthetic navigation, article fallback and mirrored content | Shadow selectors and mirror suppression are heuristic. Adjacent identical messages with opposite authors can be ambiguous |
| Grok | Bubble and role selectors | DOM | Layout-dependent |
| Qwen, Kimi | Experimental role and class selectors | Minimal synthetic pairs | New heuristic adapters, live layout unknown |
| Mistral, HuggingChat, Meta AI, Poe, Phind, You.com | Experimental DOM selectors | Minimal synthetic pairs | No current authenticated layouts verified |

Chrome's isolated world generally cannot access a site's JavaScript globals. Embedded JSON scripts and DOM nodes are available where the page exposes them. Tests also simulate globals for compatible state shapes. No code runs in the main world. Provider requests are triggered only for the selected tab, reject redirects and time out after 12 seconds. Failed provider requests can fall back to DOM. The extension never sends its GitHub credential to a provider.

## Field acceptance and 2.4 regression

One user-reported authenticated ChatGPT Project capture on 2.3.0 recovered 56 of 56 expected turns (20 user, 20 assistant and 16 tool outputs), eight Writing Blocks and no reported unresolved Writing Blocks. The selected branch and start were verified. `chatgpt-api` supplied provider dates, per-message timestamps and model evidence. Ten turns had missing citations. The provider did not expose a project name or language in that capture. Attachment bytes were absent and some presentation markup remained in Markdown. These are aggregate observations only. No account data, transcript, provider ID, browser state or downloaded archive was collected.

The 2.4 browser suite models this distribution with independent synthetic content. It checks full order, eight exact bodies, dates, model counts, separate citation gaps, tool filtering to 40 turns, ZIP integrity and local file inclusion. The request strategy and selected branch traversal are unchanged. [Static projections](interactive.md) also recognize supported nested sources. A current Canvas, document or Artifact revision must be explicit, visible and unambiguous. Missing or conflicting versions produce omissions. No replay of hidden operations or automatic file downloads. Signed-in 2.4 verification remains open.

## ChatGPT Project evidence for 2.3

A signed-in field report on 2.2.0 confirmed 34 ordered messages, both endpoints and zero of eight expected document bodies. The old archive only identified the final reader. [Request experiments](retrieval-research.md) reproduce one way that even a successful response could be rejected. Separately, [editor experiments](writing-dom.md) reproduce the label-only failure after an authorization error. Both use synthetic conversations. No one can infer the original HTTP status from the old archive.

The 2.3 candidate preserves 34 turns and eight exact document texts in both isolated browser cases. A third Chromium case verifies that unavailable editors leave warnings. Compare the selected reader with the separate history, content and metadata evidence. A mounted page can contain every message but no recoverable dates. Check [supported structured documents](document-research.md) and saved edits. The provider project display name is optional. We do not derive it from route tokens.

## Dates, models and rich content

| Provider | Structured evidence when present | Rich content and limits |
| --- | --- | --- |
| ChatGPT | Conversation dates, per-turn dates and assistant model slugs, provider labels and language | Tested with synthetic Project and ordinary threads, Writing Blocks and saved edits, explicit documents, file labels, visible summaries, citations and legacy Canvas creation. Later Canvas patches and hidden variants are excluded. |
| Claude | Creation and update dates, individual timestamps and assistant model fields where supplied | Selected API ancestry and visible DOM text. Exposed document and artifact bodies can be read. Detached originals require separate checks. |
| Gemini | Matching state dates, turn timestamps and response model if exposed | Structured text or DOM fallback. No guarantee for separate Canvas resources. |
| Perplexity | Explicit DOM time or assistant model evidence only | Thread text, visible links and rendered citations. Search fallback remains partial. |

Other sites use the common renderer where compatible. A missing value stays unknown. DOM code, writing surfaces and open shadow roots have synthetic tests. Closed roots, cross-origin frames, images and file bytes may be inaccessible. See [history evidence](history-recovery.md), [structured requests and licenses](structured-research.md) and [rich reader behavior](rich-recovery.md).

## Recovering a short or empty capture

- **Full conversation** tries only the selected provider's supported strategies. If no turns are found, a short bounded wait can retry without a second provider request. A retry never grants new site access. Refreshing or navigating to another conversation may require using the toolbar again.
- **Read page** bypasses the provider API, embedded state and special page reader. It checks DOM turns and can scroll to trigger lazy loading. Use it when automatic capture misses visible edits or picks a stale branch.
- **Visible messages** reads currently mounted, eligible DOM turns once without moving the scroll position. This can include off-screen mounted rows. It is always partial. Unmounted older turns and collapsed variants may be absent.
- **Open ChatGPT export** reads the currently open thread from a user-selected conversations JSON file. Only use an extracted file or part, up to 512 MiB and 32 Mi UTF-16 code units per record. The selected path may differ from the current page if the file is older. No ZIP unpacking, external attachment lookup or network access occurs during import.
- If no strategy works, expand the conversation, finish generation and retry from the source tab. Share only the sanitized diagnostic report after reviewing it. Do not send an actual transcript or browser profile.

The [empty-capture investigation](extraction-research.md) records synthetic reproductions against 2.0.0 and public layout reports. Project conversations are addressed by their thread ID, not the surrounding project. A project overview is not an exportable conversation.

## What the status means

- **Branch** means a selected parent chain was traversed in matching ChatGPT or Claude structured data. It does not cover alternate branches, binary files or inaccessible content. The provider may return stale data.
- **Unverified** means a readable transcript was found with no affirmative proof of full history. DOM scrolling alone never upgrades this status.
- **Partial** indicates a detected gap, message cap, pending generation, truncation, incomplete page fallback, unavailable structured content or interrupted scan. Selecting a subset in the workspace also produces a partial archive.
- Empty, oversize, navigation, cancellation and transport failures stop review of that capture. No current adapter reports an entire conversation tree as complete.

Rendered code blocks, language hints, links, lists, tables and exposed TeX are converted to Markdown where recognizable. Images and named files may appear as labels. No binary attachment is downloaded. DOM link targets omit credentials, queries and fragments. A provider may hide tool output or collapse edited messages. Some author labels rely on order or layout when role markers are missing. Review the first and last captured turns, order, count and citations before saving.

## Large threads and regression checks

The scanner checks the ancestors of message nodes for a scroll container, samples the top for older history, and scans overlapping windows when needed. A retained last turn cannot certify static history. Only a large, stable list can probe the end after overlapping intermediate positions. The scanner attempts to restore the initial scroll offset. Stable IDs and ordinals help join virtualized windows. Without anchors repeated identical windows can be ambiguous. A late server response, an unrecognized loading indicator, or a stale visible tab can leave a capture incomplete. Open and expand missing history manually and retry. There is no background polling, persistent capture queue or resume across page navigation.

DOM traversal has a 120-second and 1,200-step budget. The main-frame port has a 180-second timeout. It sends at most 256 turns per acknowledged batch, targeting 256 KiB of text without splitting individual messages. A single message is limited to 8 MiB of UTF-8 content and the transfer to 64 MiB total text across up to 100,000 turns. The source and workspace tabs must remain open. The browser may throttle timers in hidden tabs. Cancel discards the stream. Stop and save from the source tab requests a partial result where available.

Run `node --experimental-strip-types --test tests/extractor.test.js tests/provider-integrity.test.js tests/provider-recovery.test.js tests/capture-transport.test.js tests/history-recovery.test.js tests/chatgpt-history.test.js tests/rich-recovery.test.js`. For a mounted-DOM benchmark run `node --expose-gc scripts/benchmark-extraction.cjs 3000`. These checks do not represent network latency or full browser memory. To repair an adapter, add a minimal synthetic fixture and a regression assertion, check the deployed browser bundle in an isolated profile, and record any live checks separately. Never submit cookies, exported conversations, account IDs, full source URLs or unsanitized page dumps in a report.
