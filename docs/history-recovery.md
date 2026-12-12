# History recovery

## Reproduced failures

The [2.1.0 extractor](https://github.com/AmirInit/ChatArchive-Extension/blob/v2.1.0/src/content/extractor.js) sampled the top twice. The default total wait was about 300 ms. A page opened at the bottom could then be treated as static if its final node, text and ID survived the jump. This skipped intermediate windows even when the middle of the conversation had unmounted. A second failure involved selecting an inner scroller containing only the first matching turn. The earlier overlap check could also merge distinct, repeated turns by text alone.

The following results come from synthetic Project routes using jsdom. The default timing case used the original content scripts from the 2.1.0 tag, a 400 px viewport, six mounted messages and a single unannounced prepend 450 ms after scrolling to the top. The other cases use the shorter test scroll interval.

| Synthetic history, 30 ordered turns | 2.1.0 | 2.2.0 candidate |
| --- | ---: | ---: |
| Default waits, delayed page | 6, IDs m25 to m30 | 30, IDs m1 to m30 |
| Four mounted turns, delayed prepends with scroll anchoring | 4 | 30 |
| Six mounted turns, delayed prepends with scroll anchoring | 6 | 30 |
| Five recycled rows with a permanently mounted final answer | 6 | 30 |

The production-delay case reported **unverified** in both versions. Compare IDs, exact per-turn text, speakers and order. The label alone cannot establish recovery. No authenticated account, user page, private transcript or browser profile was inspected. These are demonstrated causes in the prior code. The loader and layout on any particular signed-in page remain unknown.

## Selection and evidence

- Automatic capture prefers [structured data](structured-research.md). A known ID can match an abridged rendering of a Writing Block. A missing ID, conflicting ID order or mismatched unanchored endpoint can invalidate a stale candidate. Explicit contradictory counts or ordinals prevent branch certification.
- A local ChatGPT dictionary covering only mounted turns gets a history pass even when its first parent is null. A matching mounted window alone leaves the embedded slice unverified and supplies no independent expected count. A longer DOM recovery can retain per-message metadata from an exact structured ID and speaker match. A shorter fallback cannot silently replace a longer compatible candidate.
- The DOM pass uses a scrolling ancestor shared by both ends of the mounted transcript. It ignores inner code panes and navigation, waits for pending prepends, follows scroll re-anchoring and walks downward in overlapping steps of three quarters of a viewport. A capture-scoped observer tracks changes. A delayed, missing endpoint receives one final bounded wait.
- A large unchanged list can take a shortcut after two quiet intermediate windows and at least 100 captured messages. Any observed change during downward traversal disables that shortcut. A changed bottom probe resumes at the last overlap. A retained end node by itself never enables a shortcut.
- Message IDs, provider unit keys, positions and finally ephemeral DOM identity connect windows. New turns are inserted before the next known anchor, including a pinned last reply. Unanchored, disconnected windows can contain duplicates. They are retained with a partial warning. Text equality alone is insufficient to identify a turn.
- The page reader reports an expected count only with consistent set sizes and explicit positions. It checks for gaps, lost endpoints, unresolved pagination, interrupted reads, streaming and capture limits. Reaching scroll position zero cannot certify history or branch coverage. Even a coherent first position and set size do not prove that the provider exposed all branches or documents. [Rich content](rich-recovery.md) and file availability need separate checks.

## Operational limits

The DOM pass stops at 120 seconds, 1,200 movements, the requested message limit or cancellation. It yields between batches of 128 candidate nodes. The observer, abort handler and timers are scoped to active capture. On the same page the extractor attempts to restore the previous offset or bottom alignment. Visible mode only reads mounted rows. The DOM path issues no network requests and never clicks provider controls. Text size is checked before retaining oversized windows, with final UTF-8 limits enforced by the transport.

A slow loader with no signal can still outlast the wait. Some virtualizers reuse unlabelled rows or change content without an observable mutation. A transcript can also omit a document that never appeared in the DOM. Keep the source tab available until capture finishes. Check the original first and last turns, the expected count when independently known, and every important document. If in doubt, keep the result as a separate incomplete snapshot and compare it with a provider export or another capture strategy.

## Regression checks

Run `node --test tests/history-recovery.test.js`. The suite covers the cases above, conflicting and absent counts, stale embedded history, nested scrollers and virtual shells, repeated text, missing endpoints, delayed final rendering, metadata, cancellation and size limits. Use `node --test tests/chatgpt-history.test.js tests/rich-recovery.test.js` for the complementary structured and document checks.

For a signed-in manual check, create a synthetic Project conversation with 30 distinguishable user and assistant messages. Keep repeated short messages in the middle and a long Writing Block with numbered boundary lines. Reopen at the end and run automatic capture, followed by page-only capture. Compare all 30 roles, contents, document boundaries and order with the conversation. Repeat on the selected regenerated branch. Test visible mode separately. Return only sanitized diagnostics, expected and actual counts, and whether both endpoints and the document matched. Omit IDs, URLs, timestamps, account information and conversation text.
