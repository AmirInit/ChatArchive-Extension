const test = require("node:test");
const assert = require("node:assert/strict");
require("../src/content/time.js");
require("../src/content/chatgpt.js");

function answer(part, metadata = {}, role = "assistant") {
  const row = {
    id: "r",
    parent: null,
    message: {
      id: "r",
      author: { role },
      content: { content_type: "text", parts: [part] },
      metadata
    }
  };
  return globalThis.ChatArchive.parseChatGPT(
    { id: "chat", mapping: { r: row }, current_node: "r" },
    "chat"
  ).messages[0];
}

test("single text DIL reply extracts the explicit static companion only, preserving current source and resolving nested citations", () => {
  const text = "<box><text>نتیجه {total}</text></box>";
  const marker = "\uE200cite\uE202turn2search1\uE201";
  const metadata = {
    model_dil_v2: {
      fallbackMarkdown: "نتیجه 10 " + marker,
      code: "compiled-private",
      appData: { hidden: "private" }
    },
    content_references: [
      {
        matched_text: marker,
        items: [{ sources: [{ url: "https://site.test/path?secret=hidden", name: "Reference" }] }]
      }
    ]
  };
  const row = answer(text, metadata);
  assert.equal(row.content, text);
  assert.equal(row.interactiveMarkdown, "نتیجه 10 [Reference](https://site.test/path)");
  assert.deepEqual(row.omissions, ["interactive"]);
  assert.doesNotMatch(JSON.stringify(row), /hidden|private/);
  assert.equal(answer(text, metadata, "user").interactiveMarkdown, undefined);
  assert.equal(answer("plain", metadata).interactiveMarkdown, undefined);
  assert.equal(
    answer(text, { model_dil_v2: { ...metadata.model_dil_v2, is_hidden: true } })
      .interactiveMarkdown,
    undefined
  );
  assert.equal(
    answer(text + '<WritingBlock id="a">saved text</WritingBlock>', metadata).interactiveMarkdown,
    undefined
  );
});
test("tagged citations use nested public reference IDs on the same turn, reject ambiguous and hidden groups", () => {
  const source = {
    ref_id: "turn4search1",
    refs: [{ title: "Source", url: "https://public.test/guide#frag" }]
  };
  const row = answer('<Cite refs={["turn4search1"]}/> <Cite refs={["turn4search2"]}/>', {
    citations: [
      source,
      { type: "memory", refs: [{ ref_id: "turn4search2", url: "https://hidden.test/" }] }
    ]
  });
  assert.equal(row.content, "[Source](https://public.test/guide) [Citation unavailable]");
  assert.deepEqual(row.omissions, ["citation"]);
  const conflict = answer('<Cite refs={["turn4search1"]}/>', {
    citations: [source, { ref_id: "turn4search1", url: "https://other.test/" }]
  });
  assert.equal(conflict.content, "[Citation unavailable]");
});

test("partly readable citation groups report incompleteness without exposing private labels", () => {
  const marker = "\uE200cite\uE202turn2search1\uE201";
  const row = answer(marker, {
    content_references: [
      {
        matched_text: marker,
        items: [
          { title: "Good", url: "https://site.test/" },
          { type: "connector", items: [{ title: "Bad", url: "https://bad.test/" }] }
        ]
      }
    ]
  });
  assert.equal(row.content, "[Good](https://site.test/)");
  assert.deepEqual(row.omissions, ["citation"]);
});

test("explicit public title without a URL remains identified as missing", () => {
  const marker = "\uE200cite\uE202turn2search1\uE201";
  const row = answer(marker, {
    content_references: [{ matched_text: marker, type: "webpage", title: "Public source" }]
  });
  assert.equal(row.content, "Public source [Citation URL unavailable]");
  assert.deepEqual(row.omissions, ["citation"]);
});
