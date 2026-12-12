# Writing Block DOM recovery after 2.2.0

## Evidence and scope

A field test recovered all 34 ChatGPT Project turns, in order, using `chatgpt-turns`. Eight document bodies were missing. The final strategy identifies the DOM path only. The archive could not distinguish a skipped provider request, an unavailable session, a parser error, rejection of a candidate or a later fallback to a longer DOM transcript. The original page and provider traffic were never inspected.

[OpenAI's Writing Block guide](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt) describes editing and copying a document separately from the surrounding reply. [Public reports of disappearing blocks](https://community.openai.com/t/writing-blocks-disappear-from-assistant-messages-copy-response-fails/1399215) also describe documents that were temporarily absent from the rendered page. These reports establish a possible rendering failure, without identifying the cause in a particular conversation.

Public DOM observations informed the synthetic cases. No source code, fixtures, user messages or assets were imported.

| Reference | Observation |
| --- | --- |
| [LaneZero/Deepseek-RTL-Text-Alignment, MIT](https://github.com/LaneZero/Deepseek-RTL-Text-Alignment/blob/913ef820b5b2498ad2289d3eeaf621ef0561e3bd/src/content/content.js) and [its runtime checks](https://github.com/LaneZero/Deepseek-RTL-Text-Alignment/blob/913ef820b5b2498ad2289d3eeaf621ef0561e3bd/tests/fixtures/runtime-chatgpt.html) | A single assistant reply can contain multiple editor surfaces. The outer surface, header, inline fallback target, editor wrapper and active ProseMirror region have separate roles. |
| [stevemayne/chat-export-extension, README](https://github.com/stevemayne/chat-export-extension/blob/379ac1d9d0396b12fdf5a42f4dd1207e3c175f57/README.md#chatgpt-dom-assumptions) | Editor bodies can share Markdown classes with ordinary replies. No license identified, documentation review only. |
| [GPTskins DOM notes](https://github.com/dboyza/GPTskins/blob/master/AGENTS.md) | Indexed public notes mention a `writing-block-container` test ID. A direct repository check was unavailable, so the selector is treated as a heuristic. No code reused. |
| [shlokkhemani/gpt2pdf, Unlicense](https://github.com/shlokkhemani/gpt2pdf/blob/b83a0da70fab876d20847dd5a4de6270c529ae29/repomix-output.txt) | Citation buttons and their nested targets can have separate labels. Use only passive, safe link evidence. |

## What failed in the previous reader

A synthetic Project includes 17 pairs of independently identified turns using content search unit keys. Eight assistant turns contain a `writing-block-container`, a generic Writing header, a `.writing-block-editor` wrapper and a ProseMirror editor with the inline fullscreen region marker. The narrow `data-writing-block` attribute is absent.

The 2.2.0 renderer traversed the header as text and excluded the unrecognized editable subtree as a possible composer. It exported the literal label `Writing`. The result did not flag a writing omission. The new test compares each source ID, author, complete body, individual rich span and both ends of the transcript. Its eight synthetic prompts contain Persian and English, tab indentation, Markdown headings, nested fences and final line breaks. A second variant leaves all eight shells empty. Both have the same message count.

| Fixture | Recovered turns | Exact document bodies | Explicit writing omissions |
| --- | ---: | ---: | ---: |
| 2.2.0, alternate wrapper | 34 | 0 of 8 | 0 |
| Updated reader, alternate wrapper | 34 | 8 of 8 | 0 |
| Updated reader, empty editors | 34 | 0 of 8 | 8 affected turns |

## Reader boundaries

The reader looks for recognized writing surfaces, editor regions and labeled bodies inside an eligible message. It can traverse accessible open shadow roots and assigned slots. Explicitly conflicting message IDs, indistinguishable revisions, hidden bodies, busy placeholders and inaccessible frames do not supply confirmed text. A document identifier can resolve a matching structured slot within the same verified turn. The transient DOM identifier and citation list are non-enumerable. A document label by itself provides no body evidence.

DOM links lose query parameters, credentials and fragments. Missing citation targets produce an omission. Multiline code uses a fence longer than any enclosed backtick run. Generated file links and named attachments are references only. The reader never requests a download, clicks Edit or Copy, opens a provider dialog, reads the clipboard, executes document code or requests a frame. The document may exist only in an inaccessible editor, a separate resource or a provider revision. Compare important text against the open document or a user-selected official export before relying on the archive.

Run `node --test tests/writing-dom.test.js tests/rich-recovery.test.js`. All cases are synthetic. Authenticated provider and layout verification still require a manual check.
