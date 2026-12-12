# Structured history and document recovery

The 2.2 reader separates the selected message path, the completeness of each message and the availability of its files. The following evidence comes from public source review and synthetic regression tests. An authenticated ChatGPT Project has yet to confirm which payload and editor layout appear in a particular account.

## References reviewed

Each snapshot below includes an MIT license. The designs informed an independent implementation. No third-party reader code, data exports or credentials were incorporated.

| Snapshot | Files inspected | Decision |
| --- | --- | --- |
| [Weiykong/ChatArchive](https://github.com/Weiykong/ChatArchive/tree/078cd234e04767347c9c5984475b00d3d91d1d6c) | `src/content/platforms.js` | Keep per-site adapters and page fallbacks. An isolated script cannot assume access to the page's application globals, and rendered messages can be only the mounted tail. |
| [pinguarmy/ai-chat-exporter](https://github.com/pinguarmy/ai-chat-exporter/tree/154e5f91d308342a8bf7f7f1c13695f8863cdf4d) | `src/contents/chatgpt-parser.ts`, `tests/providers/chatgpt/chatgpt-api-detail.test.ts` | Read the exact current conversation using the signed-in site's own session. For a tree, walk back from `current_node` through parent links. Never sort nodes by timestamp. |
| [CodingCat AI Chat Exporter](https://github.com/nikolaylosev/ai-chat-exporter/tree/79c72b44e6b4a871e82ec19d659895867c70885e) | `src/adapters/chatgpt/{schema,adapter,text,normalize,canvas}.ts` | An answer can have an inline `<WritingBlock>` and a later saved revision in `metadata.writing_blocks[id].content`. Preserve whitespace in the saved text. Never replay arbitrary Canvas edit expressions. |
| [Kept](https://github.com/egroup-labs/kept/tree/c81d59f956fad8579f9b937ea01fb7cef2b2f2a1) | `extension/platforms/chatgpt.js` | Associate explicit model slugs with assistant turns. Image pointers, file names and generated download links are references only. |
| [ThierryAbalea/chatgpt-conversation-export](https://github.com/ThierryAbalea/chatgpt-conversation-export/tree/543a98a3f6cfb0f59ad23cd1c0b6d070f4e98324) | `docs/format.md`, `extension/popup.js` | Handle a second, paged ordered response. Walk backwards with `page_info.start_cursor` when the provider explicitly advertises an older page. Match citation markers to safe HTTP(S) references. |

## Request and trust boundaries

[OpenAI's data export](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) is the documented account-level option. It is asynchronous and can include unrelated conversations. Use the local JSON reader only with a file you select. It checks the current conversation ID and reuses the same pure parser. Do not send an account export in a bug report.

The on-demand path uses two **undocumented** website interfaces. Their layout, availability and authorization can change without notice. A request can legitimately fail even on a loaded page. The extension requires no additional host permission or main-world bridge. The [isolated content script](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#work_in_isolated_worlds) runs for the requested tab and shares its DOM.

1. For a normal or Project conversation on `https://chatgpt.com` only, validate the route and read the site's session at `/api/auth/session`. A shared link, landing page, visible-only capture or DOM retry does not initiate this request.
2. Use the short-lived authorization value only in memory for the same-origin, read-only `/backend-api/conversation/{id}` detail request. Prefer this representation for explicit branch ancestry. On HTTP 404, 405 or 410 or an ID-matched successful response without a usable graph, try the ordered `/backend-api/conversations/{id}?num_turns=100` representation. No account listing, cookie inspection, token persistence, privileged bridge, redirect following, session refresh or retry on denial or rate limiting.
3. Require the exact requested conversation identity on every page. Never accept a URL from a response. Stop on navigation, cancellation, invalid or repeated cursor, conflicting data or exhausted limits. Each request has a 12-second timeout. New requests stop after 60 seconds. The session budget is 256 KiB. All conversation pages share 64 MiB of decoded network data with at most 40 ordered pages and 100,000 nodes.
4. Only selected conversation fields and [sanitized decision codes](retrieval-research.md) leave the reader. A GitHub token is never available to it. Do not log request headers, session responses, document text, identifiers, private links or provider errors.

## Evidence and limits

- A scoped tree needs an acyclic chain to an explicit root and the selected leaf. Alternate leaf counts help explain regenerations. Sibling text, instructions, internal reasoning and hidden messages stay outside the transcript. A flat paged response needs both boundaries, an explicit null parent at the root, continuous parent links and a matching current message for branch verification. Message IDs handle ordered page overlap. Repeated text remains distinct.
- `expected` counts eligible transcript rows on a verified selected path. It does not estimate other branches, count hidden nodes, predict a DOM list size or assert that all rich resources were captured.
- Preserve inline document text, matching saved revisions, typed rich parts and exact code indentation. A mounted document can supplement its own message by stable ID. Legacy Canvas can include the initial document. Later patch commands remain omitted and flagged. A missing block, unresolved file, truncated response or unsupported part is an omission even when the branch is verified. Attachment contents, external resources and executable widgets are never requested.
- Time values come from the provider. The parser accepts epoch seconds, epoch milliseconds and timezone-qualified ISO timestamps, retaining available fractional digits. It ignores the UI's default model. Archive date inference has its own explicit provenance rules.
- `tests/chatgpt-history.test.js` exercises Project and ordinary routes, 4/6 mounted messages from a 30-message branch, 3,000 messages in scrambled node order, 3,000 lines of edited writing, repeated blocks, branch changes, pagination and authorization failures. Run `node --test tests/chatgpt-history.test.js`. A passing fixture is insufficient evidence of authenticated compatibility.
