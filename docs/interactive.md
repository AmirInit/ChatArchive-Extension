# Interactive replies and source links

A model can return presentation markup in an ordinary assistant turn. The archive keeps the original supported source as text in JSON, subject to normal link cleaning and any requested redaction. A companion field, `interactiveMarkdown`, can hold a provider-supplied static answer. The extension never mounts or executes the presentation. Use **Markdown + JSON** for the most information.

## Sources reviewed

- [OpenAI's data analysis guide](https://help.openai.com/en/articles/8437071-data-analysis-with-chatgpt) describes interactive tables and charts. Some values may only appear on interaction.
- [OpenUI's investigation](https://www.openui.com/blog/how-chatgpt-intelligent-ui-works) documents DIL, provider-side compilation and a separate Markdown representation that can omit computed values. A [public rendering report](https://github.com/openai/codex/issues/57369) describes nested layout and text tags. Neither supplies a stable public schema.
- [pionxzh/chatgpt-exporter, MIT, `src/api.ts`](https://github.com/pionxzh/chatgpt-exporter/blob/019f455a01de0a99642e89963a6452c7d6091be1/src/api.ts#L1391) corroborates the message field `metadata.model_dil_v2.fallbackMarkdown`.
- [Pinguarmy, MIT, `src/providers/chatgpt-references.ts`](https://github.com/pinguarmy/ai-chat-exporter/blob/154e5f91d308342a8bf7f7f1c13695f8863cdf4d/src/providers/chatgpt-references.ts) describes nested references and source identifiers. See also the [2.3 review](document-research.md).

No external implementation, real conversation, model program, private account export or UI snapshot was copied.

## Boundaries

1. Only a visible, single-part ChatGPT assistant text turn with markup and its own eligible display metadata may supply the static companion. Writing Blocks, typed code, attached content, conflicting revisions and mixed parts keep their existing treatment. The parser ignores compiled programs, component results and state metadata. The companion is capped at 524,288 UTF-16 code units and charged against the same aggregate transport budget. An interactive omission warns that control behavior cannot be preserved.
2. The Markdown formatter recognizes a limited set of layout, title, checklist, text, inline link and table tags. Literal JSON chart data can become a table, including arrays of points, labels with aligned values, and parallel series. The code only interprets supported fields. It has no JSX runtime, DOM parser or network calls. Unsupported components and unavailable calculations are marked. In addition to the static companion, the formatter can show recovered source text that the companion left out. This can repeat wording. Fenced examples and Writing Blocks keep their source text.
3. Conversion limits are 2,097,152 UTF-16 code units per segment, 50,000 scanner tokens and 65,536 code units per tag or expression. A chart projects up to 512 rows and 32 series. Malformed or oversized markup can remain as escaped text with a warning. A Markdown reader must still treat all archived prose, code and URLs as untrusted input.
4. Public citations are resolved within a single message from direct source IDs and bounded nested items, references, refs or sources. A reference walk has a 4,096-item budget, a depth limit of five and a 16-link group limit. A complete private-use marker can supply an explicitly public webpage title when the URL is missing. Ambiguous IDs, inaccessible groups and absent URLs remain flagged. No private connector, memory reference or file citation is opened. Query strings and fragments are removed from recovered citation URLs.

Run `node --experimental-strip-types --test tests/interactive*.test.* tests/documents.test.js tests/retrieval.test.js tests/chatgpt-history.test.js`. Synthetic tests cover nested references, ambiguous owners, missing links, scripts, handler attributes, calculated values, chart rows, model-provided text, redaction, and protected code and document bodies. Verify exported display text against the original manually. Correct history coverage alone cannot establish chart or citation fidelity.
