import {
  markdownBody,
  pack,
  type ArchivePackage,
  type Conversation,
  type Format
} from "./model.ts";
import { hasSensitive } from "./safety.ts";
import { zipFiles } from "./zip.ts";
import { collectFiles, digest } from "./originals.ts";

type Options = { signal?: AbortSignal; progress?: (done: number, total: number) => void };

export function savings(original: number, compressed: number) {
  const size = (n: number) => n.toLocaleString("en-US") + " bytes";
  const delta = original ? ((original - compressed) * 100) / original : 0;
  return (
    size(original) +
    " → " +
    size(compressed) +
    " · " +
    Math.abs(delta).toFixed(1) +
    (delta >= 0 ? "% saved" : "% larger")
  );
}

// The Git index uses pack's stable, uncompressed content key. Only the reviewed
// commit stores a ZIP digest, which includes this export's timestamp.
export async function githubFiles(c: Conversation, format: Format) {
  if (hasSensitive(c))
    throw Error(
      "Sensitive patterns remain. Enable redaction, narrow the selection or save locally."
    );
  const archive = await pack(c, format);
  if (
    hasSensitive(archive.files["conversation.md"]) ||
    (format === "json" &&
      c.messages.some(
        (m) => m.role === "assistant" && hasSensitive(markdownBody(m, c.extraction.redacted))
      ))
  )
    throw Error(
      "Sensitive patterns remain in rendered Markdown. Enable redaction or review your selection."
    );
  return archive;
}

export async function compressedGitHub(
  c: Conversation,
  format: Format,
  options: Options = {}
): Promise<ArchivePackage> {
  options.signal?.throwIfAborted();
  const archive = await githubFiles(c, format);
  const metadata = JSON.parse(archive.files["metadata.json"]!);
  const zipBytes = await zipFiles(archive.files, options);
  const storage = {
    format: "zip",
    file: "conversation.zip",
    sha256: await digest(zipBytes),
    size: zipBytes.length
  };
  options.signal?.throwIfAborted();
  return {
    ...archive,
    files: { "metadata.json": JSON.stringify({ ...metadata, storage }, null, 2) + "\n" },
    zipBytes
  };
}

export async function compressedLocal(
  c: Conversation,
  format: Format,
  info: boolean,
  selected: readonly File[],
  options: Options = {}
) {
  options.signal?.throwIfAborted();
  const archive = await pack(c, format, info);
  const { files, originals } = await collectFiles(c, selected, options.signal);
  if (originals.length) {
    const metadata = JSON.parse(archive.files["metadata.json"]!);
    archive.files["metadata.json"] =
      JSON.stringify({ ...metadata, localAttachments: originals }, null, 2) + "\n";
  }
  return zipFiles({ ...archive.files, ...files }, options);
}
