import test from "node:test";
import assert from "node:assert/strict";
import { migrate, mergePreferences } from "../src/ui/settings.ts";
import { contextBundle } from "../src/archive/context.ts";
import { normalize } from "../src/archive/model.ts";
test("migration carries only known preferences and refuses future versions", () => {
  const value = migrate({
    includeMetadata: false,
    messageLimit: 400000,
    unknown: true,
    exportFormat: "csv",
    filenameTemplate: "{platform}"
  });
  assert.equal(value.limit, 100000);
  assert.equal(value.format, "csv");
  assert.equal(value.metadata, false);
  assert.equal(value.template, "{platform}");
  assert.ok(!("unknown" in value));
  assert.throws(() => migrate({ archiveSettings: { version: 3 } }));
});
test("stale workspaces preserve unrelated changes and cannot silently replace a newer profile", () => {
  const start = migrate({});
  const saved = { ...start, preferred: "profile", theme: "dark" };
  assert.deepEqual(mergePreferences(start, { ...start, format: "json" }, saved), {
    ...saved,
    format: "json"
  });
  assert.throws(() => mergePreferences(start, { ...start, preferred: "another" }, saved));
});
test("context bundle uses quoted selected evidence and explicit notes without raw account links", async () => {
  const data = await normalize(
    {
      provider: "claude",
      url: "https://claude.ai/chat/abc",
      title: "Example",
      source: "dom",
      strategy: "test",
      completeness: "unverified",
      messages: [
        { author: "You", content: "Omit this" },
        { author: "Claude", content: "Example\n# Embedded heading" }
      ]
    },
    { title: "نام", selected: new Set([1]), notes: "Open question" }
  );
  const bundle = contextBundle(data);
  assert.match(bundle, /partial/);
  assert.match(bundle, /> Open question/);
  assert.match(bundle, /> Example\n> # Embedded heading/);
  assert.doesNotMatch(bundle, /Omit this|claude\.ai/);
  assert.equal(contextBundle(data), bundle);
});

test("storage key ordering is not a competing edit", () => {
  const value = migrate({});
  const profile = {
    owner: "example",
    repo: "synthetic",
    root: "archive",
    branch: "main",
    folder: "",
    branches: ["main"],
    recent: [],
    favorites: []
  };
  const before = { ...value, profiles: [profile] };
  const reordered = {
    ...value,
    profiles: [Object.fromEntries(Object.entries(profile).reverse()) as typeof profile]
  };
  const next = { ...value, profiles: [{ ...profile, folder: "work" }] };
  assert.deepEqual(mergePreferences(before, next, reordered), next);
});
