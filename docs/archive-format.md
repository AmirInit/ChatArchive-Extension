# Archive v1

Keep the data in UTF-8 text files. GitHub writes `conversation.md`, `conversation.json` or both, and always `metadata.json`. A separate [index](github-integration.md#repeated-exports-and-the-index) preserves folder identity in the repository. Local downloads are individually named exports. Keep JSON alongside Markdown when structured recovery matters.

## Contract

Canonical JSON Schema 2020-12 files are [conversation](../schemas/conversation.v1.schema.json) and [metadata](../schemas/metadata.v1.schema.json). Check `schema == "chatarchive.archive/v1"` first. The earlier experimental `chatarchive.conversation/v1` has a different shape. It must not be interpreted as this archive.

| Field group | Meaning |
| --- | --- |
| `id`, `provider`, `accountScope`, `conversationId`, `identity` | Portable identity. A hashed optional account alias distinguishes accounts. An alias is a pseudonym, not encryption. |
| `originalTitle`, `title`, `sourceUrl` | Captured title, edited title and HTTPS URL without query or fragment. Sensitive links are cleaned. Redacted copies also transform metadata. |
| `messages` | Ordered selected turns with zero-based original index, optional nullable provider IDs, parent ID, role, author, timestamp, model and ordered blocks. Indices may have gaps. Missing parents can be outside a selection. |
| `blocks` | Current renderer produces Markdown text, including recognized code, references, math and file labels. A message can also carry omission categories and reference-only attachments. No binaries are fetched in this version. |
| `extraction` | Source, strategy, completeness, subset and redaction flags. See [status semantics](provider-support.md#what-the-status-means). A failed extraction has no archive. |
| `annotations` | User project, tags and notes. These are separate from source turns. Updates replace generated files including annotations. Keep durable hand edits in companion files. |
| `exportedAt`, `contentHash`, `messageCount` | RFC 3339 UTC export time, content digest and selected count. The export clock is independent of all provider dates. |

## Additions in 2.2

The v1 schema accepts older documents without these fields. Update vendored schemas before validating a newer document. A validator pinned to the earlier closed schema can reject additional properties. No existing files need rewriting.

- `providerName` identifies the service. `model` and `modelName` on the conversation are nullable provider observations. `models` lists distinct IDs on the selected assistant turns in order of appearance. Each assistant message may also carry a model display name. The current model picker supplies no historical evidence. `language` is a provider language tag or null. `extensionVersion` records the manifest version.
- `createdAt` and `modifiedAt` use UTC RFC 3339. Their `createdAtSource` and `modifiedAtSource` values are `provider`, `inferred-first-message`, `inferred-last-message` or null as appropriate. The first message must have start evidence. Inference for modification requires branch evidence. A selected subset retains the source conversation dates. Epoch seconds, modern 13-digit milliseconds and zoned ISO inputs preserve available fractional digits. Numeric inputs have JavaScript number precision. No export-time substitution.
- `coverage` distinguishes history, start, branch, possible tail, known omissions, rich blocks, reference count, timestamp availability and modeled turns. `capturedCount` is pre-selection and `messageCount` is the exported count. `expectedCount` can come from the selected eligible provider path or consistent DOM list evidence. `missingCount` compares that expectation with the exported count. Unknown counts are null. `characters` measures source UTF-16 code units before link cleaning and redaction. A branch can be verified while known omissions make the archive partial.
- Read `messages[].blocks` in order. With any `kind` present, concatenate the text with no separator. Whitespace belongs to the blocks. Writing Blocks use `kind: "writing"`. If a sensitive string spans boundaries, whole-message cleaning wins and the message can become one plain block. Legacy plain Markdown blocks use blank lines between them. Message attachment `status` is `reference` with null path and digest. A name, media type or size is never a downloaded file.
- Markdown starts with YAML 1.2 frontmatter using JSON-encoded values. `created_at` and `updated_at` have matching provenance fields. `exported_at` and the older `exported` key denote the export clock. Disabling the readable information section keeps the header. JSON retains structured information. Metadata carries the same fields except message bodies, plus file hashes.

## Optional additions in 2.3

`providerProject` records an explicit provider project name separately from the user's project annotation. Conversation and message `metadataSource` describe the reader supplying metadata when known. Date provenance remains separate. A DOM history can have API-supplied timestamp and model fields on a subset of its turns. An absent field in an earlier archive is unknown. A null value cannot establish a model or original date. See [document evidence](document-research.md).

Coverage adds `missingWritingTurns` and `missingCitationTurns` for affected messages, and `unassignedWriting` for unresolved ownership. These are independent of history gaps. Two missing documents on the same turn count as one affected turn. Zero means no detected omissions in that category. It cannot certify invisible documents. Markdown uses snake_case equivalents. The copyable attempt trace is excluded from archive files. The v1 identity inputs are unchanged. Existing files need no rewrite.

## Optional additions in 2.4

- `extraction.omittedToolOutputs` counts intentionally excluded available tool turns. Preserve original zero-based indices, identity and the distinction between an intentional subset and a missing provider source. A subset has partial history even when the captured source branch was verified.
- `messages[].interactiveMarkdown` can store a public static companion to the model's original UI text. Markdown projects supported display content without execution. JSON retains the normalized source, except where explicit redaction requires substituting a safe static view. See [projection rules](interactive.md).
- A local ZIP contains `conversation.md`, `conversation.json` or both plus `metadata.json`. Optional `metadata.localAttachments` entries map a supplied file to the source message index and zero-based reference position. They include path, SHA-256, byte size, MIME type and `local-selection` provenance. Files use `attachments/<one-based turn>-<one-based position>-<safe name>`. The transcript describes what was available at capture. This separate manifest describes what the user added afterwards. Matching name, size and type cannot prove provider provenance.
- For compressed GitHub storage the outer `metadata.json` adds `storage` with `format`, `file`, `size` and `sha256` for the ZIP. The inside copy omits this field to avoid a circular checksum. The uncompressed metadata and conversation remain independently readable after extraction. No provider, storage or account identifier is needed to decompress the files.

## Identity and integrity

Compute SHA-256 as lowercase hexadecimal over UTF-8 bytes. The account scope hashes `chatarchive-account-v1:` followed by the trimmed NFC alias or `default`. Use a random non-secret alias per provider account and keep it consistent across machines. The extension cannot infer account switches. Recognized paths yield a provider ID for ChatGPT, Claude, Gemini, Perplexity, Grok and DeepSeek. Others use a conservative snapshot key. URL slug changes can alter a provider ID.

The ID hashes the compact JSON array of provider, account scope hash and provider ID. When no ID exists, that last value is the pair of cleaned source URL and SHA-256 of compact ordered author/content pairs. In snapshot mode an edit to the source creates a new identity. Title edits alone keep the same ID.

The content hash covers the emitted conversation with `contentHash` and `exportedAt` omitted, in original field order, using compact JavaScript JSON serialization. This is deterministic for this writer. Reordering properties or changing escaping in another writer can change the digest. The package hash covers `package-v1:` plus the format selector (`md`, `json` or `both`), another colon and the content hash. Time alone cannot cause a new commit. Bump the package hash domain when changing output semantics.

The metadata file omits messages, adding `checksums` for each exact transcript file. Local JSON follows the ordinary local download with no added newline. GitHub JSON ends with a newline. Run the verifier on a GitHub ZIP directory to check the outer digest, then separately on the extracted directory to check the contents. The verifier never inflates an external ZIP. Compare with `sha256sum conversation.*` in the archive directory. For generated GitHub archives, after installing project dev dependencies run `node scripts/verify.mjs /path/to/archive-folder` locally. It checks schemas, listed file bytes and JSON consistency if present. A Markdown-only archive cannot reconstruct the structured hash. Checksums do not authenticate the author or prevent replacement of both file and digest.

## Reading, handoff and migration

Read Markdown with external resources disabled, or parse messages in JSON order. The local Context Bundle format emits project, tags, handwritten notes and quoted selected messages with original turn numbers. Supply decisions, technical findings, open questions and next actions in the notes. It omits the dedicated source URL field. Links may still appear in excerpts. There is no summarizer, automated classification or model upload.

A consumer can vendor exact schema files from a pinned public revision and track their SHA-256 sums. Update explicitly and retain older versions. For breaking changes introduce a new schema identifier and a copy-based migration with original hashes, fixtures, integrity verification and rollback. Never silently reinterpret unknown versions or replace source records with generated summaries.
