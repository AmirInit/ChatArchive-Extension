import { readFile } from "node:fs/promises";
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
const { checksums, ...meta } = JSON.parse(await readFile(join(dir, "metadata.json")));
await validate("metadata", { ...meta, checksums });
for (const [name, sum] of Object.entries(checksums)) {
  const bytes = await readFile(join(dir, name));
  if (hash(bytes) !== sum) throw Error("Checksum mismatch.");
  if (name === "conversation.json") {
    const data = JSON.parse(bytes);
    await validate("conversation", data);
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
