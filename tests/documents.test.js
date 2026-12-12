const test = require("node:test");
const assert = require("node:assert/strict");
require("../src/content/time.js");
require("../src/content/chatgpt.js");
const parse = (chat) => globalThis.ChatArchive.parseChatGPT(chat, "thread");

function history(count = 2) {
  const mapping = { root: { parent: null } };
  for (let i = 1; i <= count; i++) {
    const id = "n" + i;
    mapping[id] = {
      id,
      parent: i > 1 ? "n" + (i - 1) : "root",
      message: {
        id,
        author: { role: i % 2 ? "user" : "assistant" },
        recipient: "all",
        create_time: 1700000000 + i,
        content: { content_type: "text", parts: ["پیام " + i] },
        metadata: i % 2 ? {} : { model_slug: i % 4 ? "a" : "b" }
      }
    };
  }
  return { conversation_id: "thread", current_node: "n" + count, mapping };
}
function answer(parts, metadata = {}) {
  const chat = history();
  chat.mapping.n2.message.content.parts = parts;
  chat.mapping.n2.message.metadata = metadata;
  return parse(chat).messages[1];
}
function writings(row) {
  return (row.rich ?? [])
    .filter((segment) => segment.kind === "writing")
    .map((segment) => row.content.slice(segment.start, segment.end));
}

test("34 ordered Project turns and eight distinct Writing Blocks preserve their exact texts independently of the visible count", () => {
  const chat = history(34);
  const documents = [];
  const expected = Array.from({ length: 34 }, (_, index) => "پیام " + (index + 1));
  for (let i = 0; i < 8; i++) {
    const index = 4 * i + 1;
    const message = chat.mapping["n" + (index + 1)].message;
    const id = String(30000 + i);
    const prompt =
      "# Prompt " +
      i +
      "\n   Preserve\n\n" +
      Array.from({ length: 500 }, (_, n) => "    step " + n + "\t🌐  ").join("\n") +
      "\n````md\n```sh\n    text\n```\n:::\n</WritingBlock>\n````\n";
    documents.push(prompt);
    let part;
    switch (i) {
      case 0:
        part = '<WritingBlock variant="document" id="' + id + '">first revision</WritingBlock>';
        message.metadata.writing_blocks = { [id]: { content: prompt, edited: true } };
        break;
      case 1:
        part = ':::writing{variant="document" id="' + id + '"}\n' + prompt + "\n:::";
        break;
      case 2:
        part = { type: "writing_block_reference", writing_block_id: id };
        message.metadata.writing_blocks = [
          { id, message_id: message.id, content: { text: prompt } }
        ];
        break;
      case 3:
        part = '<WritingBlock id="' + id + '"/>';
        message.metadata.writing_blocks = {
          [id]: {
            current_revision_id: "current",
            revisions: [
              { id: "current", text: prompt },
              { id: "stale", text: "older version" }
            ]
          }
        };
        break;
      case 4:
        part = { content_type: "writing_block", parts: [{ type: "markdown", text: prompt }] };
        break;
      case 5:
        part = "\uE200writing\uE202" + id + "\uE201";
        message.metadata.content_references = [
          { type: "writing_block", matched_text: part, writing_block_id: id }
        ];
        message.metadata.writing_blocks = { [id]: { content: prompt } };
        break;
      case 6:
        part = "Writing";
        message.metadata.writing_blocks = { [id]: { content: prompt } };
        break;
      case 7:
        part = '<WritingBlock id="' + id + '">' + prompt + "</WritingBlock>";
        break;
    }
    message.content.parts = ["مقدمه", part, "پایان"];
    expected[index] = "مقدمه\n\n" + prompt + "\n\nپایان";
  }
  const result = parse(chat);
  assert.equal(result.messages.length, 34);
  assert.equal(result.messages[0].id, "n1");
  assert.equal(result.messages.at(-1).id, "n34");
  assert.deepEqual(
    result.messages.map((m) => m.author),
    Array.from({ length: 34 }, (_, i) => (i % 2 ? "ChatGPT" : "You"))
  );
  assert.deepEqual(result.messages.flatMap(writings), documents);
  assert.deepEqual(
    result.messages.map((m) => m.content),
    expected
  );
  assert.equal(result.branch, true);
  assert.equal(result.partial, false);
  assert.doesNotMatch(JSON.stringify(result), /writingSlots|older version|first revision/);
});

test("eight absent documents keep all 34 messages while downgrading document coverage", () => {
  const chat = history(34);
  const slots = [2, 4, 6, 8, 10, 12, 14, 16];
  chat.mapping.n1.message.content.parts = ["Writing"];
  for (const i of slots)
    chat.mapping["n" + i].message.content.parts = [
      i % 4 ? "Writing" : { content_type: "writing_block_reference", id: String(i) }
    ];
  const result = parse(chat);
  assert.equal(result.expected, 34);
  assert.equal(result.branch, true);
  assert.equal(result.partial, true);
  assert.equal(result.messages.length, 34);
  assert.equal(result.messages[0].omissions, undefined);
  assert.equal(result.messages[1].content, "Writing");
  assert.equal(result.messages.filter((m) => m.omissions?.includes("writing")).length, 8);
  assert.equal(result.messages.flatMap(writings).length, 0);
  assert.equal(result.messages.at(-1).content, "پیام 34");
  const empty = result.messages[3];
  assert.deepEqual(empty.writingSlots, [
    { id: "4", start: 0, end: empty.content.length, available: false }
  ]);
  assert.doesNotMatch(JSON.stringify(empty), /writingSlots/);
});

test("ownership conflicts, unselected, ambiguous and hidden revisions cannot supply missing documents", () => {
  for (const value of [
    { id: "d", message_id: "another", content: "wrong owner" },
    { id: "d", current_revision_id: "gone", revisions: [{ id: "old", content: "unselected" }] },
    {
      id: "d",
      current_revision_id: "a",
      revisions: [{ id: "a", content: "wrong owner", message_id: "elsewhere" }]
    },
    { id: "d", is_hidden: true, content: "hidden" },
    {
      id: "d",
      current_revision_id: "a",
      revisions: [
        { id: "a", content: "ambiguous" },
        { id: "a", content: "ambiguous" }
      ]
    }
  ]) {
    const row = answer(['<WritingBlock id="d" />'], { writing_blocks: { d: value } });
    assert.deepEqual(row.omissions, ["writing"]);
    assert.equal(row.content, "[Writing block unavailable]");
    assert.equal(row.writingSlots[0].available, false);
  }
  const row = answer(['<WritingBlock id="d" />'], {
    writing_blocks: { other: { content: "unrelated" } }
  });
  assert.equal(row.unmatchedWriting, true);
  assert.equal(row.content, "[Writing block unavailable]");
  assert.deepEqual(row.omissions, ["writing"]);
});

test("resolve a single editor label in prose and preserve CRLF inside a directive", () => {
  const row = answer(["سند\nWriting\nپایان"], {
    writing_blocks: { d: { content: "  first\n   last" } }
  });
  assert.equal(row.content, "سند\n  first\n   last\nپایان");
  assert.deepEqual(writings(row), ["  first\n   last"]);
  const doc = "  first\r\n\r\n  last";
  const serialized = ':::writing{id="d"}\r\n' + doc + "\r\n:::";
  assert.deepEqual(writings(answer([serialized])), [doc]);
});

test("typed multiline code receives a safe outer fence and examples remain literal", () => {
  const chat = history();
  const sample =
    '```md\n<Cite refs={["turn0search1"]}/>\n<WritingBlock id="example">keep</WritingBlock>\n```';
  chat.mapping.n2.message.content = {
    content_type: "code",
    language: "js",
    parts: ["    // ```", "const x = 1;"]
  };
  const row = parse(chat).messages.at(-1);
  assert.equal(row.content, "````js\n    // ```\nconst x = 1;\n````");
  assert.equal(row.rich[0].kind, "code");
  assert.equal(answer([sample]).content, sample);
  const wrapped = '<WritingBlock id="a">' + sample + "</WritingBlock>";
  assert.deepEqual(writings(answer([wrapped])), [sample]);
});

test("modern grouped web search citations and older alt-only glyphs keep their exact locations", () => {
  const glyph = "\uE200cite\uE202turn3search1\uE201";
  const body = 'منبع <Cite refs={["turn0search1","turn0search2"]}/> and ' + glyph;
  const entry = (id, url) => ({
    ref_id: { turn_index: 0, ref_type: "search", ref_index: id },
    title: "Reference " + id,
    url
  });
  const metadata = {
    content_references: [
      { matched_text: glyph, alt: "([Example](https://example.org/ref?signature=hidden))" },
      { matched_text: " ", alt: "evil" }
    ],
    search_result_groups: [
      {
        entries: [
          entry(1, "https://a.example/path?secret=hidden#discard"),
          entry(2, "https://b.example/doc")
        ]
      }
    ]
  };
  const row = answer([body], metadata);
  assert.equal(
    row.content,
    "منبع [Reference 1](https://a.example/path) [Reference 2](https://b.example/doc) and [Example](https://example.org/ref)"
  );
  assert.equal(row.omissions, undefined);
  assert.doesNotMatch(JSON.stringify(row), /hidden|discard|evil/);
});

test("unresolved citations never guess links from ambiguous or unsafe references", () => {
  const links = [
    "https://a.example",
    "https://b.example",
    "https://u:x@private.example",
    "javascript:unsafe()"
  ];
  const entries = links.map((url, i) => ({
    url,
    ref_id: { turn_index: i, ref_type: "search", ref_index: 1 }
  }));
  const row = answer(['<Cite refs={["turn123search1"]}/> <FileCite ref_id="f"/>'], {
    search_result_groups: [{ entries }]
  });
  assert.equal(row.content, "[Citation unavailable] [File citation unavailable]");
  assert.deepEqual(row.omissions, ["citation"]);
  assert.doesNotMatch(JSON.stringify(row), /https|unsafe|password/);
});

test("project display, historical model and source dates require direct provider fields", () => {
  const chat = history();
  const message = chat.mapping.n2.message;
  delete message.create_time;
  message.createdAt = "2026-03-01T10:00:00+02:00";
  message.model = { id: "real", name: "Provider model" };
  message.metadata = {};
  chat.gizmo_id = "g-p-" + "1".repeat(32);
  chat.gizmo = { id: chat.gizmo_id, display: { name: "Research" }, instructions: "unrelated" };
  chat.createdAt = 1700000000;
  chat.updatedAt = 1700001000000;
  const result = parse(chat);
  assert.equal(result.createdAt, "2023-11-14T22:13:20.000Z");
  assert.equal(result.modifiedAt, "2023-11-14T22:30:00.000Z");
  assert.equal(result.messages.at(-1).model, "real");
  assert.equal(result.messages.at(-1).modelName, "Provider model");
  assert.equal(result.messages.at(-1).timestamp, "2026-03-01T08:00:00.000Z");
  assert.equal(result.projectName, "Research");
  assert.doesNotMatch(JSON.stringify(result), /unrelated|g-p-/);
  chat.gizmo.id = "other";
  assert.equal(parse(chat).projectName, undefined);
});

test("messages with invalid shapes, ownership or ancestry report fixed categories only", () => {
  for (const [code, modify] of [
    ["ancestry", (chat) => (chat.mapping.n2.parent = "missing")],
    ["shape", (chat) => delete chat.mapping],
    ["identity", (chat) => (chat.conversation_id = "other")],
    ["duplicate", (chat) => (chat.mapping.n2.message.id = "n1")],
    ["size", (chat) => (chat.mapping.n2.message.content.parts = ["x".repeat(8 * 1024 * 1024 + 1)])]
  ]) {
    const chat = history();
    modify(chat);
    assert.throws(
      () => parse(chat),
      (error) => error.code === code && !/other|missing|thread/.test(error.message)
    );
  }
});

test("code examples and private citation metadata are never substituted as source links", () => {
  const marker = "\uE200cite\uE202turn0search2\uE201";
  const literal =
    String.fromCharCode(96) +
    '<WritingBlock id="sample">literal</WritingBlock>' +
    String.fromCharCode(96);
  const row = answer([literal + " " + marker + " \uE200memcite\uE202private-ref\uE201"], {
    content_references: [
      { matched_text: marker, items: [{ url: "https://private.example", source: "my_files" }] },
      { matched_text: marker, items: [{ url: "https://secret.example" }], type: "memory" }
    ]
  });
  assert.ok(row.content.startsWith(literal));
  assert.equal(writings(row).length, 0);
  assert.deepEqual(row.omissions, ["citation"]);
  assert.doesNotMatch(JSON.stringify(row), /private-ref|private.example|secret.example/);
});

test("visible Canvas and Artifact bodies use an explicitly current saved revision and reject conflicting owners", () => {
  const versions = [
    { id: "second", text: "    current\n  text  " },
    { id: "first", text: "stale" }
  ];
  for (const kind of ["canvas", "artifact", "document"]) {
    const item = { type: kind, current_revision_id: "second", revisions: versions, text: "old" };
    const row = answer([item]);
    assert.equal(row.content, versions[0].text);
    assert.equal(row.rich[0].kind, kind);
    for (const invalid of [
      { ...item, current_revision_id: "gone" },
      { ...item, message_id: "other" },
      { ...item, revisions: [...versions, { ...versions[0] }] },
      { ...item, revisions: [{ ...versions[0], is_hidden: true }] }
    ]) {
      const rejected = answer([invalid]);
      assert.ok(rejected.omissions.includes(kind));
      assert.doesNotMatch(rejected.content, /old|stale|current/);
    }
  }
});
