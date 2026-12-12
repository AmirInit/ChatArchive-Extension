# ChatGPT retrieval and Writing Block failures in 2.2.0

## What the archive can tell us

A final strategy of `chatgpt-turns` identifies the selected DOM reader. It cannot say whether the user selected a page-only capture, whether an authenticated request was available, whether the website changed its response format, or whether the extractor rejected a successful parse. A correct count and correct endpoints establish ordering for that sample only. The older archive does not record enough evidence to isolate a unique cause. The private page, credentials and account data were never inspected.

## Reproduction against the tagged build

The synthetic Project case in [the retrieval suite](../tests/retrieval.test.js) renders 34 alternating turns. Search markers encode singleton arrays, the final rendered text is abbreviated and eight editor surfaces each show the label `Writing`. The signed-in session and detail requests both return HTTP 200 in the mock. The structured response has a selected chain of 34 messages, all eight saved document bodies, message timestamps and assistant model evidence.

The same input and mock were run using the content scripts from [v2.2.0](https://github.com/AmirInit/ChatArchive-Extension/tree/v2.2.0) and from the revised reader in jsdom.

| Result | 2.2.0 | Revised reader |
| --- | ---: | ---: |
| Successful HTTP requests | 2 | 2 |
| Selected strategy | `chatgpt-turns` | `chatgpt-api` |
| Ordered turns | 34 | 34 |
| Writing Block bodies | 0 | 8 |
| Bare labels | 8 | 0 |
| Assistant model IDs recorded | 0 | 17 |
| Message timestamps recorded | 0 | 34 |

The previous validator only accepted a scalar message ID. A serialized ID list failed that test, so the reader compared the endpoint's displayed text to the provider text. The abbreviated endpoint failed that comparison. The candidate was discarded, including all its model and time evidence. The new reader validates the visible ID intersection in order and checks speaker agreement. Multiple IDs can validate a group but cannot identify which member owns an editor. The result above establishes a reproducible failure mechanism. Other live layouts or access failures remain possible.

## Request evidence

Review the sanitized trace in order. A successful session event means an in-memory authorization value was available. A detail status of 200 does not establish a successful parse. The parse record reports eligible rows and flags malformed ancestry, duplicate IDs, missing identity and budget failures. The selection record distinguishes a successful reader from the chosen transcript. Pagination reports the aggregate number of accepted pages, separate from the message count. A failed page can leave a partial result. HTTP status is absent when the browser provided none, for example on a blocked fetch. No response text, headers, stack, session field, cursor, URL, account or message ID belongs in the report.

The adapter accepts one scoped payload, either directly or in a single recognized JSON envelope. The enclosed ID must match the route and any conflicting outer ID stops extraction. The ordered alternate can run once when the detail endpoint returns 404, 405 or 410 or an ID-matched successful response has no usable graph. An empty graph or unreadable ancestry can also trigger it. A denied request, rate limit, network error, invalid JSON, identity mismatch or budget failure cannot trigger a retry. The alternate shares the same total byte budget. All provider access is same-origin in the selected tab. No service worker, general page bridge, synthetic device identifier, account enumeration or cookie inspection is involved.

## Source and implementation review

The four MIT-licensed public repositories below were checked against HEAD and their licenses were reviewed. No source was copied or bundled. These projects describe undocumented site behavior. There is no provider guarantee that a given account will receive any one representation.

| Evidence | Decision |
| --- | --- |
| [CodingCat site notes](https://github.com/nikolaylosev/ai-chat-exporter/blob/79c72b44e6b4a871e82ec19d659895867c70885e/docs/platforms-chatgpt.md) and [adapter](https://github.com/nikolaylosev/ai-chat-exporter/blob/79c72b44e6b4a871e82ec19d659895867c70885e/src/adapters/chatgpt/adapter.ts) | Project routes identify a conversation under a project slug. Resolve only the conversation. A saved revision can be in message metadata while the inline body is older. No project inventory request or guessed project name. |
| [Pinguarmy reader](https://github.com/pinguarmy/ai-chat-exporter/blob/154e5f91d308342a8bf7f7f1c13695f8863cdf4d/src/contents/chatgpt-parser.ts) | Verify the returned identity and explicit parent chain. Expose why branch evidence failed. No automatic credential refresh on denial. |
| [Kept ChatGPT reader](https://github.com/egroup-labs/kept/blob/c81d59f956fad8579f9b937ea01fb7cef2b2f2a1/extension/platforms/chatgpt.js) | The session and individual detail are separable. File metadata and original bytes require different handling. Signed downloads or generated-file lookups need additional authorization, destination policy and size controls. This release keeps references and omissions only. |
| [ThierryAbalea format notes](https://github.com/ThierryAbalea/chatgpt-conversation-export/blob/543a98a3f6cfb0f59ad23cd1c0b6d070f4e98324/docs/format.md) | An ordered response can expose older pages through an explicit start cursor. Walk backward with overlap checks and a page cap. Parent evidence and a matching selected leaf remain prerequisites for branch certification. |

## Document boundaries

A recovered editor can fill an unresolved structured placeholder only when the owner ID and speaker agree. Multiple placeholders require explicit block IDs. A single unresolved placeholder can use a single editor in that turn unless their IDs conflict. Apply replacements in source order and shift later UTF-16 ranges, preserving nested code and document boundaries. Visible citation links can supplement that same owner. No link is followed. Already saved revisions have priority over rendered drafts.

A recognized detached or ambiguous editor produces a capture-level omission when no independent saved block ID accounts for it. Never assign its content to a nearby answer. A pending surface can be sampled again during the bounded capture. Inaccessible editors and external document resources remain a live verification gap. Consult the [request budgets](structured-research.md) and [document reader](rich-recovery.md). Run `node --test tests/retrieval.test.js tests/chatgpt-history.test.js` before changing these checks.
