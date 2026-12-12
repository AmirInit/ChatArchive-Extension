import test from "node:test";
import assert from "node:assert/strict";
import { diagnosticText, evidence } from "../src/content/diagnostics.ts";
import { normalize, markdown, pack } from "../src/archive/model.ts";
import type { Capture } from "../src/content/capture.ts";
import { readTrace, sessionAvailability } from "../src/content/trace.ts";
import { readTurn, sourceFields } from "../src/content/fields.ts";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { readFileSync } from "node:fs";

test("allowlist session availability, HTTP, validation and fallback while discarding hostile fields", (t) => {
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: { runtime: { getManifest: () => ({ version: "test" }) } }
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "chrome");
  });
  const privateData = "private-value";
  const injected = {
    id: privateData,
    url: "https://chatgpt.com/c/" + privateData,
    headers: privateData,
    error: privateData,
    token: privateData,
    cookie: privateData
  };
  const input = {
    trace: [
      { ...injected, step: "session", outcome: "ok", status: 200 },
      { ...injected, step: "detail", outcome: "ok", status: 200, reason: privateData },
      { ...injected, step: "parse", outcome: "ok", count: 34, status: 200 },
      { step: "api", outcome: "rejected", reason: "message-id", count: 34 },
      { step: "dom", outcome: "ok", count: 34 },
      { step: "selection", outcome: "selected", reason: "dom", count: 34 },
      {
        step: "detail",
        outcome: "failed",
        status: 987654,
        reason: privateData,
        count: privateData
      },
      { step: privateData, outcome: "failed" },
      { step: "dom", outcome: privateData }
    ]
  };
  const text = diagnosticText({ mode: "auto", evidence: evidence(input) });
  assert.doesNotMatch(text, /private-value|chatgpt.com|987654|headers|token|cookie/);
  const report = JSON.parse(text);
  assert.equal(report.authentication, "available");
  assert.equal(report.trace.length, 7);
  assert.deepEqual(report.trace[2], { step: "parse", outcome: "ok", count: 34 });
  assert.equal(report.trace[3].reason, "message-id");
  assert.equal(report.trace[5].reason, "dom");
  assert.deepEqual(report.trace[6], { step: "detail", outcome: "failed" });
  assert.equal(readTrace(Array(1000).fill(input.trace[0])).length, 32);
  for (const [status, value] of [
    [401, "unavailable"],
    [429, "unknown"],
    [500, "unknown"]
  ] as const) {
    assert.equal(
      sessionAvailability(readTrace([{ step: "session", outcome: "failed", status }])),
      value
    );
  }
  assert.equal(
    sessionAvailability(readTrace([{ step: "session", outcome: "skipped", reason: "route" }])),
    "not-checked"
  );
});

test("34 valid turns and a verified history can still have eight document omissions", async () => {
  const rows = Array.from({ length: 34 }, (_, index) =>
    readTurn({
      id: "n" + index,
      author: index % 2 ? "ChatGPT" : "You",
      content: "Turn " + index,
      timestamp: index ? 1700000000 + index : undefined,
      model: index % 2 ? "alpha" : undefined,
      metadataSource: "api",
      omissions: index % 4 === 3 ? ["writing"] : index === 5 ? ["citation"] : []
    })
  );
  const data: Capture = {
    ...sourceFields({
      projectName: "Synthetic project",
      createdAt: 1700000000,
      language: "fa",
      metadataSource: "api"
    }),
    messages: rows,
    source: "dom",
    strategy: "chatgpt-turns",
    provider: "chatgpt",
    url: "https://chatgpt.com/g/g-p-work/c/example",
    title: "Test",
    completeness: "partial",
    historyPartial: false,
    startVerified: true,
    expected: 34
  };
  const opts = { title: data.title, selected: new Set(rows.keys()), project: "Custom note" };
  const c = await normalize(data, opts);
  assert.equal(c.coverage.missingCount, 0);
  assert.equal(c.coverage.missingWritingTurns, 8);
  assert.equal(c.coverage.missingCitationTurns, 1);
  assert.equal(c.coverage.history, "unverified");
  assert.equal(c.coverage.fidelity, "omissions");
  assert.equal(c.metadataSource, "api");
  assert.equal(c.messages[1]?.metadataSource, "api");
  assert.equal(c.providerProject, "Synthetic project");
  assert.equal(c.annotations.project, "Custom note");
  assert.equal(c.modifiedAt, null);
  assert.equal(c.createdAtSource, "provider");
  assert.match(markdown(c), /missing_writing_turns: 8/);
  assert.equal(c.messages[0]?.metadataSource, null);
  const saved = await pack(c, "both");
  const ajv = new Ajv();
  addFormats(ajv);
  for (const key of ["conversation", "metadata"]) {
    const schema = JSON.parse(readFileSync("schemas/" + key + ".v1.schema.json", "utf8"));
    assert.ok(ajv.validate(schema, JSON.parse(saved.files[key + ".json"]!)), ajv.errorsText());
  }
  const noOwner = await normalize(
    {
      ...data,
      branchVerified: true,
      unassignedWriting: true,
      messages: rows.map((m) => ({ ...m, omissions: [] }))
    },
    opts
  );
  assert.equal(noOwner.coverage.history, "selected-branch");
  assert.equal(noOwner.coverage.unassignedWriting, true);
  assert.equal(noOwner.coverage.fidelity, "omissions");
  assert.equal(noOwner.extraction.completeness, "partial");
  assert.equal(noOwner.id, c.id);
  assert.deepEqual(noOwner.coverage.omissions, ["writing"]);
  assert.equal(
    sourceFields({ projectName: "invalid\nlabel", metadataSource: "account" }).projectName,
    undefined
  );
});
