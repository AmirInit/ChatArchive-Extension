# ChatGPT document and citation recovery

## Evidence

A field report for 2.2.0 confirmed the correct first and last messages, order and all 34 turns. All eight expected document bodies were missing. The final strategy was `chatgpt-turns`. That names the page reader. It cannot tell us whether a structured request failed, a parser rejected a response, or a later comparison chose the page. We have no authenticated payload or private page snapshot. The examples below are synthetic.

[OpenAI describes Writing Block editing](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt) and a delay before supported edits are saved. Finish editing, wait for the save, and compare the last edited line before relying on an archive. An [independent user report](https://greasyfork.org/it/scripts/456055-chatgpt-exporter/discussions/344252) describes a different exporter missing multiple Writing Blocks that remained in the official account JSON. This makes local JSON worth checking when the page contains only a label. An account export can itself be stale or incomplete.

Public sources reviewed for this reader follow. The repositories were MIT-licensed at the pinned revisions. No reference code, chat records or account exports were imported.

| Source | Finding and decision |
| --- | --- |
| [CodingCat site notes](https://github.com/nikolaylosev/ai-chat-exporter/blob/79c72b44e6b4a871e82ec19d659895867c70885e/docs/platforms-chatgpt.md), `src/adapters/chatgpt/{schema,canvas,text}.ts` | An inline `<WritingBlock>` can still hold the original text after a saved edit changes `message.metadata.writing_blocks[id].content`. Prefer an explicit matching edit. Code-generated file links are references. A project ID by itself gives no project name. |
| [Pinguarmy reference normalizer](https://github.com/pinguarmy/ai-chat-exporter/blob/154e5f91d308342a8bf7f7f1c13695f8863cdf4d/src/providers/chatgpt-references.ts) | ChatGPT citation markers may have nested sources. Preserve code examples. Exclude memory, hidden and connector metadata. |
| [Kept ChatGPT adapter](https://github.com/egroup-labs/kept/blob/c81d59f956fad8579f9b937ea01fb7cef2b2f2a1/extension/platforms/chatgpt.js) | Distinguish the selected ancestry and per-message model fields from current defaults. An image pointer alone cannot supply original bytes. |
| [ThierryAbalea format notes](https://github.com/ThierryAbalea/chatgpt-conversation-export/blob/543a98a3f6cfb0f59ad23cd1c0b6d070f4e98324/docs/format.md) | Match complete private-use citation glyphs. Offsets and ordinary-space markers are unreliable. An alternate Markdown label sometimes contains the only link. |

An [Open WebUI issue](https://github.com/open-webui/open-webui/issues/28198) describes the `:::writing` directive in model output. That report alone does not establish its availability in any particular ChatGPT response.

## Reader contract

- Parse the selected message only. An explicit current revision can supply text. Never replay patches, assume array order is revision order or combine different assistant messages. Older and hidden revisions are excluded. When no current text is available, mark the omission.
- Preserve the exact supported body, including tabs, newlines, nested code fences and headings. For typed code choose a fence wider than every run of backticks inside it. Provider markers inside fenced code remain examples.
- A lone assistant label `Writing` may be a genuine short answer. Keep it and report a possible omission unless an unambiguous document body can replace it. A user message containing that word stays unchanged. A missing body contributes no successful Writing Block. The document locator and character ranges used for local reconciliation never enter diagnostics. Only normalized rich spans travel to review.
- Tagged citations resolve only against the same answer's search metadata. Prefer the exact reference. A provider turn prefix can differ, so a unique type and index within that answer can resolve an alias. Conflicting candidates stay unresolved. Keep safe HTTP(S) paths and labels, remove credentials and query parameters, and never fetch the linked resource. An unreadable citation is an omission.
- A project display name can come from the conversation record or an embedded project with an exact matching ID. Never derive it from a route slug, a custom GPT or a model selector. Unavailable timestamps and models remain unknown.

## Reproduction and limits

Run `node --test tests/documents.test.js tests/chatgpt-history.test.js tests/retrieval.test.js`. The first parser-only test spans 17 user and 17 assistant messages. It covers saved XML edits, directives, named references, explicit revision pointers, typed parts, a private-use marker, an editor label with metadata, and literal closing examples in code. The more defensive nested and reference forms are synthetic compatibility cases. They require live confirmation.

| Same synthetic input | Turns in order | Exact rich document spans | Exact complete message bodies |
| --- | ---: | ---: | ---: |
| 2.2.0 parser | 34 | 3 of 8 | 27 of 34 |
| Updated parser | 34 | 8 of 8 | 34 of 34 |

The comparison used the parser and timestamp helper from the 2.2.0 tag in an isolated Node context and the same generated input as the new reader. This compares two structured readers. The field report used the page reader. A second fixture deliberately omits all eight bodies and still has 34 messages. The archive is partial, all eight missing turns flag `writing`, and zero complete documents are asserted.

No separately hosted document, attachment, or image is downloaded. A hidden editor, a body requiring an additional authorized service, an unresolved reference, or a newer revision still being saved can leave an incomplete result. Review each original document before publishing. Report only sanitized technical diagnostics and counts.
