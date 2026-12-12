import { readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ajv = new Ajv();
addFormats(ajv);
const dir = process.argv[2];
if (!dir) throw Error("Pass an archive directory.");
const hash = (b) => createHash("sha256").update(b).digest("hex");
async function validate(kind, data) {
  const schema = JSON.parse(
    await readFile(new URL("../schemas/" + kind + ".v1.schema.json", import.meta.url))
  );
  if (!ajv.validate(schema, data)) throw Error("Invalid " + kind + " schema.");
}
async function regular(name, max) {
  const path = join(dir, name);
  const info = await lstat(path);
  if (!info.isFile() || info.size > max) throw Error("Expected a bounded regular archive file.");
  return readFile(path);
}
const metadata = JSON.parse(await regular("metadata.json", 4 * 1024 * 1024));
await validate("metadata", metadata);
const { checksums, storage, localAttachments, ...meta } = metadata;
if (storage) {
  if (localAttachments) throw Error("Unexpected attachment manifest.");
  const bytes = await regular("conversation.zip", storage.size);
  if (bytes.length !== storage.size || hash(bytes) !== storage.sha256)
    throw Error("ZIP checksum mismatch.");
  console.log(
    "Verified outer ZIP digest. Extract a trusted ZIP separately to check its inner files."
  );
  process.exit(0);
}
if (localAttachments) {
  const seen = new Set();
  if (!(await lstat(join(dir, "attachments"))).isDirectory())
    throw Error("Invalid attachments directory.");
  for (const item of localAttachments) {
    if (
      seen.has(item.path) ||
      !item.path.startsWith(
        "attachments/" + (item.messageIndex + 1) + "-" + (item.attachmentIndex + 1) + "-"
      )
    )
      throw Error("Invalid original file reference.");
    seen.add(item.path);
    const bytes = await regular(item.path, item.size);
    if (bytes.length !== item.size || hash(bytes) !== item.sha256)
      throw Error("Attachment checksum mismatch.");
  }
}
for (const [name, sum] of Object.entries(checksums)) {
  const bytes = await regular(name, 512 * 1024 * 1024);
  if (hash(bytes) !== sum) throw Error("Checksum mismatch.");
  if (name === "conversation.json") {
    const data = JSON.parse(bytes);
    await validate("conversation", data);
    for (const item of localAttachments ?? []) {
      const match = data.messages.find((row) => row.index === item.messageIndex)?.attachments?.[
        item.attachmentIndex
      ];
      if (!match || (match.size != null && item.size !== match.size))
        throw Error("Unmatched original.");
    }
    const { contentHash, exportedAt, ...body } = data;
    const { messages, ...fields } = body;
    if (
      hash(JSON.stringify(body)) !== contentHash ||
      messages.length !== fields.messageCount ||
      JSON.stringify({ ...fields, contentHash, exportedAt }) !== JSON.stringify(meta)
    )
      throw Error("Inconsistent metadata or content.");
  }
}
console.log("Verified listed file checksums and available JSON.");
