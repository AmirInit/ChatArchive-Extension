# Rich content recovery

## Evidence

OpenAI [documents editable Writing Blocks and code blocks](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt). The [public DOM notes for chat-export-extension](https://github.com/stevemayne/chat-export-extension/blob/379ac1d9d0396b12fdf5a42f4dd1207e3c175f57/README.md#chatgpt-dom-assumptions) describe a `data-writing-block` surface with a header and a ProseMirror body, and a CodeMirror text surface inside code blocks. Only these public descriptions informed the synthetic cases. The project had no identified license at review. No code, assets or conversation samples were imported.

The 2.1.0 utility excluded every editable element and every textbox while walking the message. This prevented capture of unsent drafts, but also discarded an editor containing the entire reply. A separate failure occurred when the document was a sibling of the role node. The extractor used only the narrower role subtree. Either defect can leave an apparently normal message count.

On a synthetic ChatGPT Project page, `pickBestExtraction` read one assistant article containing Persian paragraphs and an English/Persian writing prompt in an editable ProseMirror element. The prompt was 154,891 UTF-8 bytes with 4,000 numbered lines, tabs, indentation, emoji and final newlines. The same jsdom input and selected route were used with each revision.

| Reader | Message count | Prompt lines present | Exact original prompt in message |
| --- | ---: | ---: | --- |
| [2.1.0](https://github.com/AmirInit/ChatArchive-Extension/tree/v2.1.0) | 1 | 0 | No |
| 2.2.0 candidate | 1 | 4,000 | Yes |

This demonstrates a failure in the old renderer and a recovery on the supported structure. No authenticated session or genuine user conversation was inspected. The structure of the original failing page is unknown.

## Reader contract

- The DOM reader prefers a visibly eligible editor inside a recognized document surface. Plain editable boxes, composers, navigation, hidden branches and controls remain excluded. A turn with one eligible role and a separate document can retain the outer turn. Open shadow trees and their assigned slots are traversed without cloning elements, dispatching events, reading the clipboard or initiating network requests.
- Each turn has one canonical Markdown string. Rich metadata records nonoverlapping ranges using JavaScript UTF-16 offsets. Nested formatting and code inside a writing prompt remain in the outer writing range. Two identical blocks can be distinct. The normalizer can preserve their kinds and reassemble the original text without extra separators. Redaction or URL cleaning can alter the saved text.
- Plain editor text retains indentation and line breaks. Paragraphs, lists, headings, links, TeX annotations and tables become Markdown. Rich text DOMs do not always expose the original Markdown characters or exact whitespace. Ordered list markers honor the starting number, explicit item values and reversed order. Code fences exceed the longest backtick run in the body. CodeMirror lines preserve empty rows and indentation. Known gaps trigger an omission warning.
- The reader records attachment names, MIME types and byte sizes when explicitly available. Image captions and file labels are references only. The reader does not access iframe contents, execute previews or fetch original files. Inaccessible body markers, truncated blocks, omitted images, unsupported collapsed details and embedded previews produce omission codes. An entirely absent surface cannot be detected from the DOM.
- Rendering stops descending into subtrees at depth 128. A turn records up to 4,096 rich ranges and 512 attachment references with names up to 1,024 UTF-16 units. Overflow receives a truncation flag. The overall transfer limits in [provider support](provider-support.md) still apply.

## Validation

Run `node --test tests/rich-recovery.test.js`. The suite checks exact prompt ranges, sibling documents, repeated blocks, hidden editors, shadow slots, nested code fences, lists, checklists, omitted resources and bounded metadata. The Canvas, document, artifact, visible summary and interactive marker cases are synthetic adapter contracts. They do not establish that a specific provider exposes those markers in every current layout. A detached project document, closed shadow tree or separate provider resource can remain unavailable.

For a signed-in manual check, create a synthetic writing draft between two short paragraphs. Include a numbered first and last line, a nested list and indented code. Wait for editing and saving to finish. Compare the visible body with the writing segment in downloaded JSON and with the corresponding Markdown. Repeat with a second identical block and a regenerated answer. If a body is missing, try the page-only reader and review omissions before publishing. Report only sanitized diagnostic fields and the expected and observed counts.
