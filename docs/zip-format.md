# Conversation ZIP exports

## Contract

The [writer](../src/archive/zip.ts) accepts 1–128 named text or byte entries with a combined input limit of 96 MiB. Destinations can impose lower limits. It writes one standard single-disk ZIP32 archive, DEFLATE method 8, UTF-8 filenames (flag bit 11), CRC-32 per entry, regular files only and no extra fields. Filenames are sorted independently of locale. The headers use 1980-01-01 at midnight for reproducibility. Use the conversation metadata for actual dates. See [PKWARE APPNOTE](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT), sections 4.3, 4.4 and appendix D.

ZIP compression preserves the selected export bytes, including whitespace, CRLF and non-Latin text. The user can intentionally exclude messages or redact text before packaging. The archive cannot restore omitted data. ZIP files are **unencrypted**. Their filenames and contents can be read by anyone with file access. Check the [archive contract](archive-format.md) and review sensitive data before publishing. Retain the logical archive identity regardless of compression. Different browser DEFLATE implementations may produce different compressed bytes for identical inputs.

## Resource and integrity boundaries

- Accept root filenames or one file component under `attachments/`. Reject absolute paths, traversal, backslashes, invisible control and direction overrides, trailing periods, reserved device names, names above 255 UTF-8 bytes per component and collisions after NFKC and uppercasing. The ZIP preserves the actual accepted name.
- Process one file at a time. Text is encoded in at most 16,384 UTF-16 code units per slice without splitting surrogate pairs. Binary slices contain up to 64 KiB. Track exact UTF-8 byte lengths and CRC-32 for the local headers and central directory.
- Use native stream backpressure, periodic event-loop yields and an abort signal. Progress uses original input bytes with half the work assigned to compression and half to verification. A cancellation or failed verification returns no archive.
- Verify each payload in the assembled ZIP using the writer's own offsets. Feed 4 KiB compressed slices into the native decompressor, bound output by the exact original length and compare every byte with the source. Never expand an externally supplied ZIP. The [tests](../tests/zip.test.ts) independently verify directory structure, method, CRC and SHA-256 using Python's standard `zipfile` reader.
- Memory includes the input data, compressed chunks and a final contiguous ZIP. Release compressed chunks as their entries are assembled. High-entropy inputs may grow slightly. The writer does not allocate a full second copy of the decompressed archive.
- This module has no network access, persistent storage, import path or archive-controlled filesystem operation. External ZIP import would need separate limits on expanded size, nesting, names and entries before any file extraction.

## Compression choice

Use the browser's [Compression Streams](https://compression.spec.whatwg.org/) with `deflate-raw`. ZIP supplies its own container and checksum. [MDN compatibility data](https://github.com/mdn/browser-compat-data/blob/main/api/CompressionStream.json) lists Chrome 103 for this method, within the project's Chromium 116 floor. [Node's Web Streams](https://nodejs.org/api/webstreams.html#class-compressionstream) support the same method for the test runtime.

[fflate](https://github.com/101arrowz/fflate) (MIT) offers incremental ZIP and DEFLATE in JavaScript. [zip.js](https://github.com/gildas-lormeau/zip.js) (BSD-3-Clause) supports larger workloads including ZIP64 and split archives. Neither is bundled. Native compression plus a narrow ZIP32 writer keeps this export-only feature dependency-free. Reevaluate a maintained library if archive import or ZIP64 becomes necessary. No third-party implementation code was reused.

The extension installation ZIP follows a separate [reproducible packaging process](../scripts/package-extension.js). Changing a conversation storage preference has no effect on the extension package.

## Including local originals

For local ZIPs choose **Include local originals** and select individual files. Download an authorized copy separately if needed, for example from [ChatGPT Library](https://help.openai.com/en/articles/20001052-using-library-to-manage-files-in-chatgpt) where available or from an [official account export](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data). Never select the entire account export. Provider downloads can expire or require account-specific permissions. The extension does not request signed links, third-party URLs or additional permissions. A file with an absent or ambiguous reference stays outside the package.

Match each NFC filename exactly once in the selected messages and compare declared size and MIME type when available. Choose at most 32 non-empty files of up to 8 MiB each, totaling at most 24 MiB. PNG, JPEG, WebP and PDF have signature checks. TXT, MD, JSON and CSV require UTF-8 without binary controls. JSON must parse. Reject mismatches and detected credential patterns in text files. Original binary bytes cannot be scanned reliably, sanitized or redacted. Inspect files separately. Do not select sensitive files. Redaction and local file inclusion cannot be combined. If validation fails, clear the files or select a smaller matching set. No partial ZIP is offered.

Names are sanitized and prefixed by one-based turn and reference positions. The [manifest](archive-format.md#optional-additions-in-24) records exact byte hashes and local provenance separately from the provider's source evidence. Run the standalone verifier on the extracted directory. The destination adapter never receives local originals.
