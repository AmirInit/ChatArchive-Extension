import type { Conversation } from "./model.ts";
import { filename, scan } from "./safety.ts";

export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

const MiB = 1024 * 1024;
const types = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
  ["pdf", "application/pdf"],
  ["txt", "text/plain"],
  ["md", "text/markdown"],
  ["csv", "text/csv"],
  ["json", "application/json"]
]);

function validate(bytes: Uint8Array, mime: string) {
  const starts = (s: string, start = 0) =>
    Array.from(s).every((c, i) => bytes[start + i] === c.charCodeAt(0));
  const end = (s: string) => starts(s, bytes.length - s.length);
  switch (mime) {
    case "image/png":
      return starts("\x89PNG\r\n\x1a\n") && starts("IHDR", 12) && end("IEND\xaeB\x60\x82");
    case "image/jpeg":
      return starts("\xff\xd8\xff") && end("\xff\xd9");
    case "image/webp":
      return (
        bytes.length >= 20 &&
        starts("RIFF") &&
        starts("WEBPVP8", 8) &&
        new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true) === bytes.length - 8
      );
    case "application/pdf":
      return (
        starts("%PDF-") &&
        new TextDecoder().decode(bytes.subarray(-1024)).trimEnd().endsWith("%%EOF")
      );
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (mime === "application/json") JSON.parse(text);
  } catch {
    return false;
  }
  if (scan(text).length)
    throw Error("A selected text file may contain credentials. Remove it from the ZIP.");
  return !/[^\P{Cc}\r\n\t]/u.test(text);
}

// File names are evidence only with an explicit user selection and one matching
// reference. Never resolve a URL, load a document or guess from a nearby turn.
export async function collectFiles(
  c: Conversation,
  selected: readonly File[],
  signal?: AbortSignal
) {
  const files: Record<string, Uint8Array<ArrayBuffer>> = {};
  const originals: {
    messageIndex: number;
    attachmentIndex: number;
    path: string;
    mimeType: string;
    size: number;
    sha256: string;
    source: string;
  }[] = [];
  if (!selected.length) return { files, originals };
  if (c.extraction.redacted)
    throw Error("Original files cannot be redacted. Clear them to continue.");
  if (selected.length > 32 || selected.reduce((n, f) => n + f.size, 0) > 24 * MiB)
    throw Error("Choose up to 32 files totaling at most 24 MiB.");
  const names = new Set<string>();
  const refs = c.messages.flatMap((m) =>
    (m.attachments ?? []).map((ref, i) => ({ ref, index: m.index, position: i }))
  );
  for (const file of selected) {
    signal?.throwIfAborted();
    if (file.size < 1 || file.size > 8 * MiB)
      throw Error("Each original must be nonempty and at most 8 MiB.");
    const name = file.name.normalize("NFC");
    if (names.has(name) || scan(name).length)
      throw Error("Choose distinct filenames without credentials.");
    names.add(name);
    const matches = refs.filter((r) => r.ref.name.normalize("NFC") === name);
    if (matches.length !== 1)
      throw Error(
        "Each filename must uniquely match a reference in the selected messages. Clear unmatched or ambiguous files."
      );
    const { ref, index, position } = matches[0]!;
    if (ref.size !== null && ref.size !== file.size)
      throw Error("A selected file differs from its referenced size.");
    const ext = name.split(".").at(-1)!.toLowerCase();
    const mimeType = types.get(ext);
    if (
      !name.includes(".") ||
      !mimeType ||
      [ref.mimeType, file.type].some(
        (t) =>
          t &&
          t !== "application/octet-stream" &&
          t.toLowerCase() !== mimeType &&
          !(t === "text/plain" && ["md", "csv", "json"].includes(ext))
      )
    )
      throw Error(
        "Unsupported or mismatched file type. Use PNG, JPEG, WebP, PDF, TXT, MD, CSV or JSON."
      );
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal?.throwIfAborted();
    if (bytes.length !== file.size || !validate(bytes, mimeType))
      throw Error("A selected file failed its content type check.");
    const path =
      "attachments/" +
      (index + 1) +
      "-" +
      (position + 1) +
      "-" +
      filename(name.slice(0, name.lastIndexOf("."))) +
      "." +
      ext;
    files[path] = bytes;
    originals.push({
      messageIndex: index,
      attachmentIndex: position,
      path,
      mimeType,
      size: file.size,
      sha256: await digest(bytes),
      source: "local-selection"
    });
  }
  return { files, originals };
}
