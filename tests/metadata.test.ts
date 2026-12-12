import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { timestamp, dates } from "../src/archive/coverage.ts";
import { importConversation, threadId } from "../src/archive/import.ts";
import { readTurn } from "../src/content/fields.ts";
import { bodyText, markdown, normalize, pack, sha256 } from "../src/archive/model.ts";
import type { Capture } from "../src/content/capture.ts";
import { plain, html, csv } from "../src/archive/local.ts";

const url = "https://chatgpt.com/g/g-p-work/c/example?key=hidden#discard";
const prompt = "  a\n    b\n````md\n```ts\n    x\n```\n````\n";
const data: Capture = {
  provider: "chatgpt",
  url,
  title: "عنوان",
  source: "api",
  strategy: "chatgpt-api",
  completeness: "branch",
  expected: 3,
  language: "fa",
  branchVerified: true,
  alternateBranches: 2,
  messages: [
    { author: "You", content: "x", id: "a", timestamp: 1700000000, model: "never-assign" },
    {
      author: "ChatGPT",
      content: "اول\n" + prompt + "پایان",
      id: "b",
      parentId: "a",
      timestamp: "1700000001.123456",
      model: "m1",
      modelName: "First",
      rich: [{ kind: "writing", start: 4, end: 4 + prompt.length }],
      attachments: [{ name: "notes.txt", size: 30 }]
    },
    {
      author: "ChatGPT",
      content: "x",
      id: "c",
      parentId: "b",
      timestamp: 1700000002050,
      model: "m2"
    }
  ]
};
const choices = {
  title: 'درس\n---\nkey: "x"\u2028one',
  selected: new Set([0, 1, 2]),
  tags: ["پروژه"]
};
test("Unix seconds, milliseconds, ISO offsets and precision without fabricated dates", () => {
  assert.equal(timestamp(1700000000), "2023-11-14T22:13:20.000Z");
  assert.equal(timestamp(1700000002050), "2023-11-14T22:13:22.050Z");
  assert.equal(timestamp("1700000000.001002003"), "2023-11-14T22:13:20.001002003Z");
  assert.equal(timestamp("2026-01-02T03:30:25.123456+03:30"), "2026-01-02T00:00:25.123456Z");
  for (const x of [
    undefined,
    null,
    "",
    NaN,
    "2026-02-29T00:00:00Z",
    "2026-01-01",
    "2026-01-02T03:30:25"
  ])
    assert.equal(timestamp(x), null);
  const inferred = dates(data);
  assert.equal(inferred.createdAtSource, "inferred-first-message");
  assert.equal(inferred.modifiedAtSource, "inferred-last-message");
  assert.equal(dates({ ...data, createdAt: 1700000055 }).modifiedAt, null);
  assert.equal(dates({ ...data, modifiedAt: 1600000055 }).createdAt, null);
  assert.deepEqual(
    dates({ ...data, completeness: "unverified", branchVerified: false, tail: true }),
    { createdAt: null, createdAtSource: null, modifiedAt: null, modifiedAtSource: null }
  );
});
test("archive headers, rich segments, two observed models and references agree across formats", async () => {
  const c = await normalize(
    { ...data, createdAt: 1600000000, modifiedAt: 1700000030 },
    choices,
    new Date(0)
  );
  assert.equal(c.createdAtSource, "provider");
  assert.equal(c.modifiedAtSource, "provider");
  assert.equal(c.providerName, "ChatGPT");
  assert.equal(c.conversationId, "example");
  assert.equal(c.model, null);
  assert.equal(c.messages[0]?.model, null);
  assert.deepEqual(c.models, ["m1", "m2"]);
  assert.equal(c.messages[1]?.blocks[1]?.text, prompt);
  assert.equal(bodyText(c.messages[1]!), data.messages[1]?.content);
  assert.equal(c.messages[1]?.attachments?.[0]?.status, "reference");
  assert.equal(c.coverage.attachmentCoverage, "references-only");
  assert.equal(c.coverage.writingBlocks, 1);
  assert.equal(c.coverage.timestamps, 3);
  assert.equal(c.coverage.missingCount, 0);
  const md = markdown(c);
  assert.equal(md.split("\n---\n").length, 2);
  assert.ok(md.includes('models: ["m1","m2"]'));
  assert.ok(md.includes("## 2 · assistant · 2023-11-14T22:13:21.123456Z · m1 · First"));
  assert.ok(md.includes(prompt));
  assert.doesNotMatch(md, /hidden|discard|never-assign/);
  assert.doesNotMatch(markdown(c, false), /## Conversation information/);
  assert.ok(markdown(c, false).startsWith("---\n"));
  for (const view of [plain(c), html(c), csv(c)]) {
    assert.ok(view.includes("ChatGPT"));
    assert.ok(view.includes(c.createdAt!));
  }
  const { files } = await pack(c, "both");
  const ajv = new Ajv();
  addFormats(ajv);
  for (const key of ["conversation", "metadata"]) {
    const schema = JSON.parse(readFileSync("schemas/" + key + ".v1.schema.json", "utf8"));
    const parsed = JSON.parse(files[key + ".json"]!);
    const valid = ajv.validate(schema, parsed);
    assert.equal(valid, true, ajv.errorsText());
    assert.deepEqual(parsed.coverage, c.coverage);
    assert.equal(parsed.createdAt, c.createdAt);
    assert.deepEqual(parsed.models, c.models);
  }
});
test("omissions reduce fidelity independently of branch evidence and selection", async () => {
  const result = await normalize(
    {
      ...data,
      messages: [...data.messages.slice(0, 2), { ...data.messages[2]!, omissions: ["canvas"] }]
    },
    choices
  );
  assert.equal(result.coverage.branchVerified, true);
  assert.equal(result.extraction.completeness, "partial");
  assert.equal(result.coverage.richCoverage, "omissions");
  const selection = await normalize(data, { ...choices, selected: new Set([1]) });
  assert.equal(selection.coverage.startVerified, false);
  assert.equal(selection.coverage.missingCount, 2);
  assert.equal(selection.coverage.branchVerified, false);
  assert.deepEqual(selection.models, ["m1"]);
  assert.equal(selection.id, result.id);
  assert.throws(() =>
    readTurn({ author: "You", content: "short", rich: [{ kind: "writing", start: 0, end: 6 }] })
  );
  assert.deepEqual(
    readTurn({ author: "You", content: "short", omissions: ["private-value"] }).omissions,
    ["unsupported"]
  );
});
test("v1 documents without the new optional fields still validate with their own hash", async () => {
  const c = await normalize({ ...data, messages: [data.messages[0]!], expected: 1 }, choices);
  const old = JSON.parse(JSON.stringify(c));
  for (const k of [
    "providerName",
    "language",
    "models",
    "model",
    "modelName",
    "createdAtSource",
    "modifiedAtSource",
    "extensionVersion",
    "coverage",
    "contentHash",
    "exportedAt"
  ])
    delete old[k];
  delete old.messages[0].modelName;
  const hash = await sha256(JSON.stringify(old));
  const document = { ...old, contentHash: hash, exportedAt: c.exportedAt };
  const metadata = {
    ...document,
    checksums: { "conversation.json": await sha256(JSON.stringify(document)) }
  };
  delete metadata.messages;
  const ajv = new Ajv();
  addFormats(ajv);
  for (const [key, value] of Object.entries({ conversation: document, metadata })) {
    const schema = JSON.parse(readFileSync("schemas/" + key + ".v1.schema.json", "utf8"));
    assert.ok(ajv.validate(schema, value), ajv.errorsText());
  }
});
const body = 'عنوان ] } " \\ { ['.repeat(9000);
const chat = {
  id: "example",
  current_node: "a",
  mapping: {
    a: {
      parent: null,
      message: {
        author: { role: "user" },
        id: "a",
        content: { content_type: "text", parts: [body] }
      }
    }
  }
};
test("offline JSON reader crosses UTF-8 chunks and returns only the exact Project thread", async () => {
  assert.equal(threadId(url), "example");
  for (const file of [chat, [{ id: "unrelated", text: "never include" }, chat, { id: "other" }]]) {
    const c = await importConversation(new Blob([JSON.stringify(file)]), url);
    assert.equal(c.messages.length, 1);
    assert.equal(c.messages[0]?.content, body);
    assert.equal(c.source, "file");
    assert.equal(c.branchVerified, true);
    assert.doesNotMatch(JSON.stringify(c), /hidden|discard|never include/);
  }
});
test("reject cross-origin, ambiguous IDs, malformed JSON and extraneous data", async () => {
  const raw = JSON.stringify(chat);
  for (const s of [
    "",
    "[]",
    "[{}]",
    raw + "{}",
    raw + "]",
    "[" + raw + ",]",
    "[" + raw,
    JSON.stringify([chat, chat]),
    JSON.stringify({ ...chat, conversation_id: "different" })
  ])
    await assert.rejects(importConversation(new Blob([s]), url));
  for (const bad of [
    "https://example.com/c/example",
    "https://chatgpt.com/g/other",
    "https://chatgpt.com/c/other",
    "https://chatgpt.com/share/example"
  ])
    await assert.rejects(importConversation(new Blob([raw]), bad));
});
