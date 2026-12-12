import test from "node:test";
import assert from "node:assert/strict";
import { cleanLinks, hasSensitive, redact, scan } from "../src/archive/safety.ts";

test("scan nested archive strings before JSON escaping can hide credentials", () => {
  const values = [
    "First line\n" + ["github", "pat", "synthetic_only"].join("_"),
    "First line\npassword=example",
    '{"password": "Synthetic"}',
    "First line\nAuthorization: Basic U3ludGhldGljVGVzdA=="
  ];
  for (const text of values) {
    const data = { metadata: null, turns: [{ blocks: [{ text }] }] };
    assert.equal(hasSensitive(data), true);
    assert.equal(hasSensitive(data), true);
    assert.equal(hasSensitive(redact(text)), false);
  }
  assert.equal(
    hasSensitive({ note: "Ordinary basic examples", tags: ["ایران", null], count: 3 }),
    false
  );
});

test("redaction consumes basic credentials, quoted values and escapes through the end of the value", () => {
  const examples = [
    "Authorization: Basic U3ludGhldGljVGVzdA==",
    '"password": "Synthetic, with spaces"',
    "'api_key': 'synthetic with spaces; commas, and \\'quotes\\''",
    '"token":"embedded \\"quote\\" and text"',
    'session_id="unfinished, synthetic'
  ];
  for (const text of examples) {
    assert.ok(scan(text).length);
    assert.equal(redact(text + "\nPublic"), "[REDACTED]\nPublic");
  }
  assert.equal(redact('{"password": "example, with spaces","flag":1}'), '{[REDACTED],"flag":1}');
});

test("drop sensitive URL data without splitting parenthesized paths or consuming Markdown punctuation", () => {
  const base = "https://example.test/wiki/Document_(topic)";
  for (const suffix of [
    "?access_token=example",
    "?%74oken=example",
    "#token%3Ddemo",
    "#%74oken=demo",
    "?q=" + ["github", "pat", "synthetic_only"].join("_")
  ]) {
    assert.equal(cleanLinks("[Read](" + base + suffix + ")."), "[Read](" + base + ").");
  }
  assert.equal(
    cleanLinks("[Read](" + base + "?q=1#heading)."),
    "[Read](" + base + "?q=1#heading)."
  );
  assert.equal(
    cleanLinks("https://user:example@example.test/doc#heading"),
    "https://example.test/doc#heading"
  );
});

test("large repeated near misses and unterminated quoted credentials stay bounded", () => {
  assert.equal(hasSensitive("eyJ-test-".repeat(20000)), false);
  assert.equal(redact('password="' + '\\"'.repeat(100000)), "[REDACTED]");
  const punctuation = ")".repeat(100000);
  assert.equal(
    cleanLinks("https://example.test/x?sig=test" + punctuation),
    "https://example.test/x" + punctuation
  );
});
