import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classify, diagnosticText, evidence, type Report } from "../src/content/diagnostics.ts";

test("route categories distinguish project conversations from unsupported pages", () => {
  for (const [provider, path, want] of [
    ["chatgpt", "/g/g-p-id-work/c/example", "project"],
    ["chatgpt", "/g/g-p-id-work/project", "unsupported"],
    ["chatgpt", "/share/example", "shared"],
    ["gemini", "/u/1/app/example", "conversation"],
    ["claude", "/project/example", "unsupported"],
    ["perplexity", "/settings/privacy", "unsupported"],
    ["chatgpt", "/future/example", "other"]
  ] as const)
    assert.equal(classify(provider, path), want);
});

test("technical diagnostics drop all unknown strings, identifiers and oversized evidence", (t) => {
  const version = JSON.parse(readFileSync("manifest.json", "utf8")).version;
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: { runtime: { getManifest: () => ({ version }) } }
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "chrome");
  });
  const secret = "private-example";
  const report = {
    provider: secret,
    mode: secret,
    route: secret,
    strategy: secret,
    outcome: secret,
    source: secret,
    completeness: secret,
    title: secret,
    token: secret,
    url: "https://example.org/c/" + secret,
    count: -1,
    durationMs: Infinity,
    evidence: {
      ready: secret,
      streaming: true,
      hidden: secret,
      matched: 900000,
      attempts: [
        { source: secret, outcome: secret },
        ...Array(20).fill({ source: "dom", outcome: "empty", count: 0, body: secret })
      ]
    }
  } as unknown as Report;
  const text = diagnosticText(report);
  assert.ok(!text.includes(secret));
  assert.deepEqual(JSON.parse(text), {
    version,
    count: 0,
    durationMs: 180000,
    hidden: false,
    streaming: true,
    waited: false,
    matched: 100000,
    attempts: Array(7).fill({ source: "dom", outcome: "empty", count: 0 })
  });
  assert.equal(
    JSON.parse(
      diagnosticText({
        provider: "chatgpt",
        strategy: "chatgpt-turns",
        source: "dom",
        mode: "dom",
        evidence: evidence(null)
      })
    ).strategy,
    "chatgpt-turns"
  );
});

test("workspace selectors never alias publishing and recovery elements", () => {
  const ids = Array.from(
    readFileSync("workspace.html", "utf8").matchAll(/\bid="([^"]+)"/g),
    (m) => m[1]
  );
  assert.ok(ids.includes("reportDetails") && ids.includes("details"));
  assert.equal(new Set(ids).size, ids.length);
});
