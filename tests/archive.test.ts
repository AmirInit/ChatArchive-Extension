import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { Capture } from "../src/content/capture.ts";
import { normalize, markdown, pack, sha256 } from "../src/archive/model.ts";
import { html, csv } from "../src/archive/local.ts";
import { filename, scan, cleanLinks, redact } from "../src/archive/safety.ts";
const capture: Capture = {
  provider: "chatgpt",
  url: "https://chatgpt.com/c/abc?secret=hidden#discard",
  title: "عنوان",
  source: "state",
  strategy: "state-tree",
  completeness: "branch",
  messages: [
    { author: "You", content: "=test" },
    { author: "ChatGPT", content: "<img src=x onerror=alert()> کد\n```js\nx\n```" }
  ]
};
const options = { title: "سلام world", selected: new Set([0, 1]) };
test("portable v1 output passes schemas and standalone integrity check", async () => {
  const data = await normalize(capture, options);
  const { files } = await pack(data, "both");
  const dir = mkdtempSync(join(tmpdir(), "archive-test-"));
  const ajv = new Ajv();
  addFormats(ajv);
  for (const [name, text] of Object.entries(files)) {
    assert.doesNotMatch(text, /hidden|discard/);
    writeFileSync(join(dir, name), text);
    if (name.endsWith(".json")) {
      const schema = JSON.parse(
        readFileSync("schemas/" + name.split(".")[0] + ".v1.schema.json", "utf8")
      );
      const validate = ajv.compile(schema);
      assert.ok(validate(JSON.parse(text)), ajv.errorsText(validate.errors));
      assert.equal(validate({ ...JSON.parse(text), schema: "future/v9" }), false);
    }
  }
  const verify = () => spawnSync(process.execPath, ["scripts/verify.mjs", dir]);
  assert.equal(verify().status, 0);
  writeFileSync(join(dir, "conversation.md"), "edited");
  assert.notEqual(verify().status, 0);
  assert.equal(
    JSON.parse(files["metadata.json"]!).checksums["conversation.md"],
    await sha256(files["conversation.md"]!)
  );
  assert.match(markdown(data), /سلام world/);
  assert.match(markdown(data), /```js/);
  assert.doesNotMatch(html(data), /<img/);
  assert.match(csv(data), /'=test/);
});
test("rename, scope, snapshot identity, selections and volatile export clock", async () => {
  const a = await normalize(capture, options, new Date(0));
  const b = await normalize(capture, options);
  assert.equal(a.contentHash, b.contentHash);
  assert.equal((await pack(a, "both")).hash, (await pack(b, "both")).hash);
  assert.notEqual((await pack(a, "both")).hash, (await pack(b, "md")).hash);
  const renamed = await normalize(capture, { ...options, title: "Changed" });
  assert.equal(a.id, renamed.id);
  assert.notEqual(a.contentHash, renamed.contentHash);
  assert.notEqual((await normalize(capture, { ...options, scope: "another" })).id, a.id);
  const snapshot = { ...capture, url: "https://chatgpt.com/" };
  assert.notEqual(
    (await normalize(snapshot, options)).id,
    (await normalize({ ...snapshot, messages: capture.messages.slice(1) }, options)).id
  );
  const partial = await normalize(capture, { ...options, selected: new Set([1]) });
  assert.equal(partial.extraction.completeness, "partial");
  assert.equal(partial.messages[0]?.index, 1);
  await assert.rejects(normalize(capture, { ...options, selected: new Set() }));
});
test("redaction is explicit, Unicode filenames are bounded and query secrets removed", async () => {
  const secret = "github_" + "pat_" + "S".repeat(30);
  const text = secret + " bearer " + "X".repeat(40) + " SessionID=abcdef";
  assert.ok(scan(text).length >= 3);
  assert.doesNotMatch(redact(text), /SSSS|XXXX|abcdef/);
  const source = { ...capture, title: secret };
  const redacted = await normalize(source, { ...options, redact: true, notes: text });
  assert.doesNotMatch(JSON.stringify(redacted), /SSSS|XXXX|abcdef/);
  assert.equal(source.title, secret);
  assert.equal(cleanLinks("https://a.com/report?signature=abcd"), "https://a.com/report");
  assert.equal(filename("CON"), "_CON");
  assert.ok(Buffer.byteLength(filename("../".repeat(3) + "ایران".repeat(90))) <= 160);
});
test("5000 messages preserve order and repeated turns", async () => {
  const messages = Array.from({ length: 5000 }, (_, i) => ({
    author: "You",
    content: "x".repeat(1024),
    id: String(i)
  }));
  const long = await normalize(
    { ...capture, messages },
    { ...options, selected: new Set(messages.keys()) }
  );
  assert.equal(long.messageCount, 5000);
  assert.equal(long.messages[4999]?.id, "4999");
  assert.ok((await pack(long, "both")).files["conversation.md"]!.length > 5000000);
});
