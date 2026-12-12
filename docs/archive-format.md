# Archive v1

Keep the data in UTF-8 text files. GitHub writes `conversation.md`, `conversation.json` or both, and always `metadata.json`. A separate [index](github-integration.md#repeated-exports-and-the-index) preserves folder identity in the repository. Local downloads are individually named exports. Keep JSON alongside Markdown when structured recovery matters.

## Contract

Canonical JSON Schema 2020-12 files are [conversation](../schemas/conversation.v1.schema.json) and [metadata](../schemas/metadata.v1.schema.json). Check `schema == "chatarchive.archive/v1"` first. The earlier experimental `chatarchive.conversation/v1` has a different shape. It must not be interpreted as this archive.

| Field group | Meaning |
| --- | --- |
| `id`, `provider`, `accountScope`, `conversationId`, `identity` | Portable identity. A hashed optional account alias distinguishes accounts. An alias is a pseudonym, not encryption. |
| `originalTitle`, `title`, `sourceUrl` | Captured title, edited title and HTTPS URL without query or fragment. Sensitive links are cleaned. Redacted copies also transform metadata. |
| `messages` | Ordered selected turns with zero-based original index, optional nullable provider IDs, parent ID, role, author, timestamp, model and ordered blocks. Indices may have gaps. Missing parents can be outside a selection. |
| `blocks` | Current renderer produces Markdown text, including recognized code, references, math and file labels. Schema reserves optional attachment and link records. No binaries are fetched in this version. |
| `extraction` | Source, strategy, completeness, subset and redaction flags. See [status semantics](provider-support.md#what-the-status-means). A failed extraction has no archive. |
| `annotations` | User project, tags and notes. These are separate from source turns. Updates replace generated files including annotations. Keep durable hand edits in companion files. |
| `exportedAt`, `contentHash`, `messageCount` | RFC 3339 UTC export time, content digest and selected count. Optional creation and modification times are reserved for verifiable provider values. |

## Identity and integrity

Compute SHA-256 as lowercase hexadecimal over UTF-8 bytes. The account scope hashes `chatarchive-account-v1:` followed by the trimmed NFC alias or `default`. Use a random non-secret alias per provider account and keep it consistent across machines. The extension cannot infer account switches. Recognized paths yield a provider ID for ChatGPT, Claude, Gemini, Perplexity, Grok and DeepSeek. Others use a conservative snapshot key. URL slug changes can alter a provider ID.

The ID hashes the compact JSON array of provider, account scope hash and provider ID. When no ID exists, that last value is the pair of cleaned source URL and SHA-256 of compact ordered author/content pairs. In snapshot mode an edit to the source creates a new identity. Title edits alone keep the same ID.

The content hash covers the emitted conversation with `contentHash` and `exportedAt` omitted, in original field order, using compact JavaScript JSON serialization. This is deterministic for this writer. Reordering properties or changing escaping in another writer can change the digest. The package hash covers `package-v1:` plus the format selector (`md`, `json` or `both`), another colon and the content hash. Time alone cannot cause a new commit. Bump the package hash domain when changing output semantics.

The metadata file omits messages, adding `checksums` for each exact file including its final newline. Compare with `sha256sum conversation.*` in the archive directory. For generated GitHub archives, after installing project dev dependencies run `node scripts/verify.mjs /path/to/archive-folder` locally. It checks schemas, listed file bytes and JSON consistency if present. A Markdown-only archive cannot reconstruct the structured hash. Checksums do not authenticate the author or prevent replacement of both file and digest.

## Reading, handoff and migration

Read Markdown with external resources disabled, or parse messages in JSON order. The local Context Bundle format emits project, tags, handwritten notes and quoted selected messages with original turn numbers. Supply decisions, technical findings, open questions and next actions in the notes. It omits the dedicated source URL field. Links may still appear in excerpts. There is no summarizer, automated classification or model upload.

A consumer can vendor exact schema files from a pinned public revision and track their SHA-256 sums. Update explicitly and retain older versions. For breaking changes introduce a new schema identifier and a copy-based migration with original hashes, fixtures, integrity verification and rollback. Never silently reinterpret unknown versions or replace source records with generated summaries.
