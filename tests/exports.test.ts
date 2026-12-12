import test from "node:test";
import { importConversation } from "../src/archive/import.ts";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { normalize, markdown, pack, sha256 } from "../src/archive/model.ts";
import {
  compressedLocal,
  compressedGitHub,
  githubFiles,
  savings
} from "../src/archive/compress.ts";
import { collectFiles } from "../src/archive/originals.ts";
import type { Capture } from "../src/content/capture.ts";

const prompt = "    Prompt سلام\n```html\n<box><text>Preserve</text></box>\n```\n  Last line\n";
const name = "یادداشت.md",
  text = "  سلام\nOriginal\n";
const original = new File([text], name, { type: "text/markdown" });
const data: Capture = {
  provider: "chatgpt",
  source: "api",
  strategy: "chatgpt-api",
  url: "https://chatgpt.com/c/synthetic",
  title: "تست",
  expected: 3,
  branchVerified: true,
  completeness: "branch",
  messages: [
    {
      author: "You",
      content: "Question",
      attachments: [{ name, size: original.size, mimeType: "text/markdown" }]
    },
    { author: "tool", content: "first\n```\nlast" },
    {
      author: "ChatGPT",
      content: prompt,
      rich: [{ kind: "writing", start: 0, end: prompt.length }]
    }
  ]
};
const options = { title: data.title, selected: new Set([0, 1, 2]) };

function unpack(bytes: Uint8Array) {
  const dir = mkdtempSync(join(tmpdir(), "archive-roundtrip-"));
  execFileSync(
    "python3",
    [
      "-c",
      [
        "from io import BytesIO",
        "import sys, zipfile",
        "with zipfile.ZipFile(BytesIO(sys.stdin.buffer.read())) as z:",
        "  assert z.testzip() is None",
        "  assert all(f.compress_type == 8 for f in z.infolist())",
        "  z.extractall(sys.argv[1])"
      ].join("\n"),
      dir
    ],
    { input: bytes }
  );
  return dir;
}
const verify = (dir: string) => spawnSync(process.execPath, ["scripts/verify.mjs", dir]);

test("all three local ZIP formats round-trip the exact uncompressed local exports with checked originals", async () => {
  const c = await normalize(data, options);
  const full = markdown(c, false);
  assert.match(full, /````text\nfirst\n```\nlast\n````/);
  assert.ok(full.includes(prompt));
  for (const format of ["md", "json", "both"] as const) {
    const dir = unpack(await compressedLocal(c, format, false, [original]));
    const meta = JSON.parse(readFileSync(join(dir, "metadata.json"), "utf8"));
    assert.equal(meta.localAttachments[0].sha256, await sha256(text));
    const path = "attachments/1-1-" + name;
    assert.equal(meta.localAttachments[0].path, path);
    assert.equal(readFileSync(join(dir, path), "utf8"), text);
    if (format !== "md")
      assert.equal(
        readFileSync(join(dir, "conversation.json"), "utf8"),
        JSON.stringify(c, null, 2)
      );
    if (format !== "json") assert.equal(readFileSync(join(dir, "conversation.md"), "utf8"), full);
    assert.equal(verify(dir).status, 0);
    writeFileSync(join(dir, path), "tampered");
    assert.notEqual(verify(dir).status, 0);
  }
  assert.equal(c.messages[0]?.attachments?.[0]?.status, "reference");
});

test("tool scope never changes identity or loses a document, exports an explicit partial subset, and ignores system messages", async () => {
  const all = await normalize(data, options);
  const filtered = await normalize(data, { ...options, includeTools: false });
  assert.equal(all.id, filtered.id);
  assert.notEqual(all.contentHash, filtered.contentHash);
  assert.equal(filtered.extraction.omittedToolOutputs, 1);
  assert.equal(filtered.extraction.completeness, "partial");
  assert.equal(filtered.coverage.branchVerified, false);
  assert.deepEqual(
    filtered.messages.map((m) => m.index),
    [0, 2]
  );
  assert.match(markdown(filtered), /intentionally excluded/);
  assert.ok(markdown(filtered).includes(prompt));
  const result = await normalize(
    { ...data, messages: [...data.messages, { author: "system", content: "hidden" }] },
    { ...options, selected: new Set([0, 1, 2, 3]) }
  );
  assert.equal(result.messageCount, 3);
  assert.doesNotMatch(JSON.stringify(result), /hidden/);
  assert.equal(verify(unpack(await compressedLocal(filtered, "both", true, []))).status, 0);
});

test("GitHub ZIP digest and extracted metadata are verifiable, with stable logical hash, no duplicate payloads", async () => {
  const c = await normalize(data, options);
  const normal = await pack(c, "both");
  const zipped = await compressedGitHub(c, "both");
  assert.equal(normal.hash, zipped.hash);
  assert.deepEqual(Object.keys(zipped.files), ["metadata.json"]);
  const dir = mkdtempSync(join(tmpdir(), "archive-outer-"));
  writeFileSync(join(dir, "metadata.json"), zipped.files["metadata.json"]!);
  writeFileSync(join(dir, "conversation.zip"), zipped.zipBytes!);
  assert.equal(verify(dir).status, 0);
  writeFileSync(join(dir, "conversation.zip"), "changed");
  assert.notEqual(verify(dir).status, 0);
  const inner = unpack(zipped.zipBytes!);
  assert.equal(verify(inner).status, 0);
  for (const [name, text] of Object.entries(normal.files))
    assert.equal(readFileSync(join(inner, name), "utf8"), text);
  assert.equal(savings(559855, 159985), "559,855 bytes → 159,985 bytes · 71.4% saved");
  assert.match(savings(10, 11), /10.0% larger/);
});

test("local originals must be unique, bounded, unambiguous and type-checked and never bypass redaction", async () => {
  const c = await normalize(data, options);
  await assert.rejects(collectFiles(c, [original, original]), /distinct/);
  await assert.rejects(collectFiles(c, [new File(["x"], "unrelated.txt")]), /uniquely/);
  await assert.rejects(collectFiles(c, [new File(["x"], name)]), /size/);
  await assert.rejects(
    collectFiles(c, [new File([new Uint8Array(8 * 1024 * 1024 + 1)], name)]),
    /8 MiB/
  );
  await assert.rejects(
    collectFiles(c, [new File([text], name, { type: "image/png" })]),
    /mismatched/
  );
  await assert.rejects(
    collectFiles(await normalize(data, { ...options, redact: true }), [original]),
    /redacted/
  );
  const attached = async (name: string) =>
    normalize(
      { ...data, messages: [{ author: "You", content: "pic", attachments: [{ name }] }] },
      options
    );
  const png = readFileSync("assets/icon-16.png");
  const sample = await attached("تصویر.png");
  const valid = await collectFiles(sample, [
    new File([new Uint8Array(png)], "تصویر.png", { type: "image/png" })
  ]);
  assert.equal(valid.originals[0]?.mimeType, "image/png");
  await assert.rejects(collectFiles(sample, [new File(["fake"], "تصویر.png")]), /type check/);
  await assert.rejects(
    collectFiles(await attached("notes.txt"), [new File(["password=" + "example"], "notes.txt")]),
    /credentials/
  );
  const aborted = AbortSignal.abort();
  await assert.rejects(compressedLocal(c, "both", true, [original], { signal: aborted }), {
    name: "AbortError"
  });
});

test("new Markdown projections and tool credentials cannot bypass preflight or redaction", async () => {
  const secret = "pass" + "word=example";
  const injected = {
    ...data,
    messages: [
      { author: "ChatGPT", content: "<Box><Text>pass<span>word</span>=example</Text></Box>" }
    ]
  };
  const raw = await normalize(injected, options);
  assert.ok(markdown(raw).includes(secret));
  for (const destination of [githubFiles, compressedGitHub]) {
    await assert.rejects(destination(raw, "md"), /Sensitive/);
    await assert.rejects(destination(raw, "json"), /Sensitive/);
    const safe = await normalize(injected, { ...options, redact: true });
    assert.ok(!markdown(safe).includes(secret));
    assert.ok(!JSON.stringify(safe).includes("=example"));
    assert.match(markdown(safe), /REDACTED/);
    await destination(safe, "md");
  }
  const credentials = { ...data, messages: [{ author: "tool", content: secret }] };
  await assert.rejects(normalize(credentials, options), /credentials/);
  assert.match(markdown(await normalize(credentials, { ...options, redact: true })), /REDACTED/);
});

test("the JSON importer refuses an external ZIP before expansion", async () => {
  const bytes = await compressedLocal(await normalize(data, options), "both", true, []);
  await assert.rejects(importConversation(new Blob([bytes]), data.url));
});
