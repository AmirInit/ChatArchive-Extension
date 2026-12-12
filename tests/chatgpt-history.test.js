const test = require("node:test");
const assert = require("node:assert/strict");
const { loadFixture } = require("./helpers/load-content-scripts");
const origin = "https://chatgpt.com";
const endpoint = origin + "/backend-api/conversation/example";
const plural = origin + "/backend-api/conversations/example?num_turns=100";
const session = origin + "/api/auth/session";
const fake = "offline-placeholder";
const area = "/g/g-p-tests/c/example";
const body = (value) =>
  new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
const denied = (status) => new Response("No access", { status });
const content = (messages) => Array.from(messages, (message) => message.content);
function chain(count = 30) {
  const mapping = { root: { id: "root", parent: null } };
  for (let i = 1; i <= count; i++) {
    const id = "m" + i;
    const message = {
      id,
      author: { role: i % 2 ? "user" : "assistant" },
      recipient: "all",
      create_time: 1700000000 + i,
      content: { content_type: "text", parts: [i === 7 || i === 9 ? "ok" : "پیام " + i] },
      metadata:
        i % 2
          ? {}
          : { model_slug: i === 2 ? "alpha" : "beta", model_name: i === 2 ? "Alpha" : "Beta" }
    };
    mapping[id] = { id, parent: i > 1 ? "m" + (i - 1) : "root", message };
  }
  return {
    conversation_id: "example",
    current_node: "m" + count,
    title: "طرح Notes",
    language: "fa",
    create_time: "1700000000.123456",
    update_time: 1700000099789,
    mapping
  };
}
function fixture(t, path = area) {
  const { window } = loadFixture("tests/fixtures/chatgpt.html", origin + path);
  t.after(() => window.close());
  window.TextDecoder = TextDecoder;
  const { document, ChatArchive: app } = window;
  const main = document.querySelector("main");
  main.replaceChildren();
  const calls = [];
  function mock(reader) {
    window.fetch = async (url, options) => {
      calls.push({ url, options });
      return url === session
        ? body({ accessToken: fake, user: { id: "private-account" } })
        : reader(url, options);
    };
  }
  const parse = (chat) => app.parseChatGPT(chat, "example", "chatgpt-file");
  const read = (options = {}) =>
    app.extractor.extractConversation(document, undefined, {
      transcriptOnly: true,
      scrollSpeed: 1,
      ...options
    });
  return { window, document, main, app, calls, mock, parse, read };
}
for (const [path, size] of [
  [area, 4],
  ["/c/example", 6]
]) {
  test(
    "scoped history recovers all 30 ordered messages with only " + size + " mounted at " + path,
    async (t) => {
      const f = fixture(t, path + "?token=redacted#fragment");
      const chat = chain();
      chat.mapping.previous = {
        parent: "m29",
        message: {
          id: "previous",
          author: { role: "assistant" },
          content: { parts: ["OLD VARIANT"] }
        }
      };
      const expected = Array.from(
        { length: 30 },
        (_, i) => chat.mapping["m" + (i + 1)].message.content.parts[0]
      );
      f.main.innerHTML = expected
        .slice(-size)
        .map((text, i) => {
          const index = 31 - size + i;
          return (
            '<div data-message-author-role="' +
            (index % 2 ? "user" : "assistant") +
            '" data-message-id="m' +
            index +
            '">' +
            text +
            "</div>"
          );
        })
        .join("");
      f.mock(() => body(chat));
      const result = await f.read();
      assert.equal(result.source, "api");
      assert.equal(result.strategyId, "chatgpt-api");
      assert.equal(result.completeness, "branch");
      assert.equal(result.startVerified, true);
      assert.equal(result.expected, 30);
      assert.equal(result.alternateBranches, 1);
      assert.equal(result.messages[0].content, "پیام 1");
      assert.equal(result.messages.at(-1).content, "پیام 30");
      assert.deepEqual(content(result.messages), expected);
      assert.equal(result.messages[1].model, "alpha");
      assert.equal(result.messages[1].modelName, "Alpha");
      assert.equal(result.messages[3].model, "beta");
      assert.equal(result.messages[0].model, undefined);
      assert.equal(result.messages[1].timestamp, "2023-11-14T22:13:22.000Z");
      assert.equal(result.createdAt, "2023-11-14T22:13:20.123456Z");
      assert.equal(result.modifiedAt, "2023-11-14T22:14:59.789Z");
      assert.equal(result.language, "fa");
      assert.deepEqual(
        f.calls.map((c) => c.url),
        [session, endpoint]
      );
      for (const { url, options } of f.calls) {
        assert.equal(options.credentials, "same-origin");
        assert.equal(options.mode, "same-origin");
        assert.equal(options.redirect, "error");
        assert.equal(options.referrerPolicy, "no-referrer");
        assert.equal(options.cache, "no-store");
        assert.equal(options.headers.authorization, url === session ? undefined : "Bearer " + fake);
      }
      assert.doesNotMatch(
        JSON.stringify(result),
        /OLD VARIANT|private-account|offline-placeholder/
      );
      assert.equal(f.window.localStorage.length, 0);
      assert.equal(f.window.sessionStorage.length, 0);
    }
  );
}

test("structured documents preserve every whitespace character and each repeated Writing Block", (t) => {
  const { parse } = fixture(t);
  const prompt =
    Array.from({ length: 3000 }, (_, i) => "    Keep " + i + "  ").join("\n") +
    "\n\n```python\n  x = '```'\n```\n";
  const chat = chain(2);
  const answer = chat.mapping.m2.message;
  answer.content.parts = [
    'پاسخ\n<WritingBlock id="one" variant="document">older revision</WritingBlock>\nو\n<WritingBlock id="two">second</WritingBlock>',
    { type: "writing_block", text: "second" },
    { content_type: "code", language: "js", text: "  const x = '```';" }
  ];
  answer.metadata.writing_blocks = { one: { content: prompt } };
  const result = parse(chat);
  const row = result.messages[1];
  assert.equal(
    row.content,
    "پاسخ\n" + prompt + "\nو\nsecond\n\nsecond\n\n````js\n  const x = '```';\n````"
  );
  assert.deepEqual(
    Array.from(row.rich, (seg) => [seg.kind, row.content.slice(seg.start, seg.end)]),
    [
      ["writing", prompt],
      ["writing", "second"],
      ["writing", "second"],
      ["code", "````js\n  const x = '```';\n````"]
    ]
  );
  assert.equal(result.partial, false);
});

test("unknown documents and image-only turns are present as omissions with safe references", (t) => {
  const { parse } = fixture(t);
  const chat = chain(4);
  chat.mapping.m1.message.content.parts = [];
  chat.mapping.m1.message.metadata.attachments = [
    {
      name: "فایل.pdf",
      mime_type: "application/pdf",
      size: 9,
      url: "https://invalid.example/private"
    }
  ];
  chat.mapping.m2.message.content.parts = [
    {
      content_type: "image_asset_pointer",
      alt: "A mountain",
      asset_pointer: "file-service://secret"
    }
  ];
  chat.mapping.m3.message.content.parts = [{ type: "unknown-widget", secret: "hidden" }];
  chat.mapping.m4.message.content.parts = ['<WritingBlock id="missing" />'];
  const result = parse(chat);
  assert.equal(result.partial, true);
  assert.equal(result.branch, true);
  assert.equal(result.messages.length, 4);
  assert.deepEqual(content(result.messages), [
    "[File: فایل.pdf]",
    "[Image: A mountain]",
    "[Message content unavailable]",
    "[Writing block unavailable]"
  ]);
  assert.deepEqual(
    Array.from(result.messages, (row) => row.omissions[0]),
    ["attachment", "image", "unsupported", "writing"]
  );
  assert.deepEqual(
    { ...result.messages[0].attachments[0] },
    { name: "فایل.pdf", mimeType: "application/pdf", size: 9 }
  );
  assert.doesNotMatch(JSON.stringify(result), /invalid.example|file-service|secret|hidden/);
});

test("citations, generated files and formatted directives retain context and strip link parameters", (t) => {
  const { parse } = fixture(t);
  const chat = chain(2);
  const answer = chat.mapping.m2.message;
  const key = "\uE200cite\uE202source1\uE201";
  answer.content.parts = [
    ':::writing{variant="document" id="a"}\nold\n:::\nText ' +
      key +
      " [Result](sandbox:/mnt/data/example.csv)"
  ];
  answer.metadata.writing_blocks = { a: { content: "long prompt" } };
  answer.metadata.content_references = [
    { matched_text: key, items: [{ title: "Ref", url: "https://example.org/ref?token=sample" }] },
    { matched_text: " ", alt: "evil" }
  ];
  const result = parse(chat);
  assert.equal(
    result.messages[1].content,
    "long prompt\nText [Ref](https://example.org/ref) [Result](sandbox:/mnt/data/example.csv)\n\n[File: example.csv]"
  );
  assert.equal(result.messages[1].attachments[0].name, "example.csv");
  assert.equal(result.partial, true);
});

test("same-ID mounted Writing Block can supplement the API without losing older turns", async (t) => {
  const f = fixture(t);
  const chat = chain();
  f.main.innerHTML =
    '<section data-turn="assistant"><div data-message-author-role="assistant" data-message-id="m30">پیام 30</div><div data-writing-block="x"><div class="ProseMirror" contenteditable="true"><p>Visible prompt</p></div></div></section>';
  f.mock(() => body(chat));
  const result = await f.read();
  assert.equal(result.messages.length, 30);
  assert.equal(result.messages[0].content, "پیام 1");
  assert.equal(result.messages[29].content, "پیام 30\n\nVisible prompt");
  assert.equal(result.messages[29].rich[0].kind, "writing");
});

test("paged history follows a scoped start cursor and merges overlapping IDs with no text deduplication", async (t) => {
  const f = fixture(t);
  const messages = Object.values(chain().mapping)
    .slice(1)
    .map((node, i) => ({ ...node.message, parent_id: i ? node.parent : null }));
  const older = {
    conversation_id: "example",
    messages: messages.slice(0, 25),
    page_info: { has_previous_page: false, has_next_page: true }
  };
  const tail = {
    conversation_id: "example",
    current_node: "m30",
    messages: messages.slice(-6),
    page_info: { has_previous_page: true, has_next_page: false, start_cursor: "m25" }
  };
  f.mock((url) => (url === endpoint ? denied(404) : body(url === plural ? tail : older)));
  const result = await f.read();
  assert.deepEqual(
    f.calls.map((c) => c.url),
    [session, endpoint, plural, plural + "&before=m25"]
  );
  assert.equal(result.completeness, "branch");
  assert.deepEqual(
    content(result.messages),
    messages.map((m) => m.content.parts[0])
  );
});

test("pagination stops at repeated cursor, invalid ID or throttling and cannot certify a tail", async (t) => {
  for (const response of [
    () => denied(429),
    () => body({ id: "unrelated", messages: [] }),
    () =>
      body({
        id: "example",
        messages: [{ id: "old", author: { role: "user" }, content: { parts: ["older"] } }],
        page_info: { has_previous_page: true, start_cursor: "same" }
      })
  ]) {
    const f = fixture(t);
    f.mock((url) =>
      url === endpoint
        ? body({
            id: "example",
            current_node: "m1",
            messages: [chain(1).mapping.m1.message],
            page_info: { has_previous_page: true, has_next_page: false, start_cursor: "same" }
          })
        : response()
    );
    const result = await f.app.platforms
      .findAdapter("chatgpt.com")
      .fetchConversation(f.window, new f.window.AbortController().signal);
    assert.equal(result.branch, false);
    assert.equal(result.partial, true);
    assert.equal(result.startVerified, false);
    assert.equal(result.expected, undefined);
    assert.equal(f.calls.length, 3);
  }
});

test("no retry on denied session, throttling or credential expiry, no arbitrary requests", async (t) => {
  for (const code of [401, 403, 429, 500]) {
    const f = fixture(t);
    f.mock(() => denied(code));
    f.main.innerHTML = '<div data-message-author-role="user">Fallback</div>';
    const result = await f.read();
    assert.equal(result.source, "dom");
    assert.deepEqual(content(result.messages), ["Fallback"]);
    assert.deepEqual(
      f.calls.map((c) => c.url),
      [session, endpoint]
    );
    assert.doesNotMatch(JSON.stringify(result), /offline-placeholder|private-account/);
  }
  for (const path of [
    "/share/example",
    "/g/g-p-project/project",
    "/c/%2Foutside",
    "/c/example/extra"
  ]) {
    const f = fixture(t, path);
    f.mock(() => body(chain()));
    await f.read();
    assert.equal(f.calls.length, 0);
  }
  const f = fixture(t);
  f.mock(() => body(chain()));
  await f.read({ mode: "visible" });
  await f.read({ mode: "dom" });
  await f.read({ skipApi: true });
  assert.equal(f.calls.length, 0);
});

test("an aborted, redirected, oversized or wrong conversation request fails closed", async (t) => {
  const f = fixture(t);
  const adapter = f.app.platforms.findAdapter("chatgpt.com");
  const control = new f.window.AbortController();
  control.abort();
  f.mock(() => body(chain()));
  await assert.rejects(adapter.fetchConversation(f.window, control.signal));
  assert.equal(f.calls.length, 0);
  for (const response of [
    () => body({ ...chain(), conversation_id: "another" }),
    () => ({ ok: true, redirected: true, json: async () => chain() }),
    () => new Response("{}", { headers: { "content-length": "99123456" } })
  ]) {
    f.mock(response);
    await assert.rejects(
      adapter.fetchConversation(f.window, new f.window.AbortController().signal)
    );
  }
  f.window.fetch = async () => body({ accessToken: "x".repeat(262145) });
  await assert.rejects(adapter.fetchConversation(f.window, new f.window.AbortController().signal));
});

test("offline parse keeps the selected chain across 3,000 messages in scrambled node order", (t) => {
  const { parse } = fixture(t);
  const chat = chain(3000);
  chat.mapping = Object.fromEntries(Object.entries(chat.mapping).reverse());
  const result = parse(chat);
  assert.equal(result.messages.length, 3000);
  assert.equal(result.messages[0].id, "m1");
  assert.equal(result.messages[2999].id, "m3000");
  assert.deepEqual(
    Array.from(result.messages, (row) => row.id),
    Array.from({ length: 3000 }, (_, i) => "m" + (i + 1))
  );
  chat.mapping.m4.parent = "missing";
  assert.throws(() => parse(chat));
  chat.mapping.m4.parent = "m4";
  assert.throws(() => parse(chat));
});

test("structured metadata never infers UI model, raw hidden reasoning or unrelated session data", (t) => {
  const { parse } = fixture(t);
  const chat = chain(4);
  chat.default_model_slug = "selected-model";
  chat.mapping.m2.message.content = { content_type: "thoughts", parts: ["private-thought"] };
  chat.mapping.m3.message.metadata.is_visually_hidden_from_conversation = true;
  chat.mapping.m4.message.metadata = {};
  delete chat.create_time;
  delete chat.update_time;
  const result = parse(chat);
  assert.equal(result.createdAt, undefined);
  assert.equal(result.modifiedAt, undefined);
  assert.equal(result.model, undefined);
  assert.equal(result.messages[1].model, undefined);
  assert.deepEqual(content(result.messages), ["پیام 1", "پیام 4"]);
  assert.doesNotMatch(JSON.stringify(result), /private-thought|selected-model/);
  assert.throws(() => parse({ ...chat, conversation_id: "wrong" }));
});

test("timestamp parsing handles seconds, milliseconds, fractional ISO and missing metadata", (t) => {
  const {
    app: { timestamp }
  } = fixture(t);
  assert.equal(timestamp(1700000000), "2023-11-14T22:13:20.000Z");
  assert.equal(timestamp(1700000000789), "2023-11-14T22:13:20.789Z");
  assert.equal(timestamp("1700000000.123456"), "2023-11-14T22:13:20.123456Z");
  assert.equal(timestamp("2026-01-03T03:30:01.123456789+03:30"), "2026-01-03T00:00:01.123456789Z");
  for (const bad of [
    false,
    null,
    undefined,
    NaN,
    "2026-02-31T12:00:00Z",
    "2026-01-03",
    "tomorrow",
    "12345678901234567"
  ])
    assert.equal(timestamp(bad), undefined);
});

test("Claude and Gemini preserve only explicit timestamps, richer artifact text and assistant models", async (t) => {
  const f = fixture(t);
  const claude = f.app.platforms.findAdapter("claude.ai");
  const gemini = f.app.platforms.findAdapter("gemini.google.com");
  const scope = {
    document: f.document,
    location: { pathname: "/chat/example" },
    __STATE__: {
      conversation: {
        uuid: "example",
        name: "Claude transcript",
        created_at: 1700000000,
        updated_at: 1700000099789,
        chat_messages: [
          { uuid: "u", sender: "human", files: [{ file_name: "note.txt", size: 12 }] },
          {
            uuid: "a",
            sender: "assistant",
            model: "model-a",
            content: [{ type: "artifact", content: "  indented\ntext" }]
          }
        ]
      }
    }
  };
  const c = await claude.extractFromState(scope);
  assert.equal(c.createdAt, "2023-11-14T22:13:20.000Z");
  assert.equal(c.modifiedAt, "2023-11-14T22:14:59.789Z");
  assert.equal(c.messages[0].attachments[0].name, "note.txt");
  assert.equal(c.messages[1].rich[0].kind, "artifact");
  assert.equal(c.messages[1].content, "  indented\ntext");
  assert.equal(c.messages[1].model, "model-a");
  scope.location.pathname = "/app/example";
  scope.__STATE__.conversation = {
    id: "example",
    createdAt: 1700000000,
    turns: [{ query: "q", response: "a", model: "model-a", responseTimestamp: 1700000099789 }]
  };
  const g = await gemini.extractFromState(scope);
  assert.equal(g.createdAt, c.createdAt);
  assert.equal(g.messages[0].model, undefined);
  assert.equal(g.messages[1].model, "model-a");
  assert.equal(g.messages[1].timestamp, c.modifiedAt);
});
test("an ordered response needs an explicit root and every parent to certify coverage", (t) => {
  const { parse } = fixture(t);
  const sample = chain(3);
  const messages = Object.values(sample.mapping)
    .slice(1)
    .map((node) => node.message);
  const chat = {
    id: "example",
    messages,
    current_node: "m3",
    page_info: { has_previous_page: false, has_next_page: false }
  };
  for (const result of [
    parse(chat),
    parse({ ...chat, messages: [{ ...messages[0], parent_id: "missing" }, ...messages.slice(1)] })
  ]) {
    assert.equal(result.branch, false);
    assert.equal(result.startVerified, false);
    assert.equal(result.expected, undefined);
    assert.equal(result.messages.length, 3);
  }
  delete sample.mapping.root.parent;
  assert.throws(() => parse(sample));
});
test("misordered page overlaps cannot produce a complete branch", async (t) => {
  const f = fixture(t);
  const messages = Object.values(chain(4).mapping)
    .slice(1)
    .map((node, i) => ({ ...node.message, parent_id: i ? node.parent : null }));
  const chat = { id: "example", current_node: "m4" };
  f.mock((url) =>
    body(
      url === endpoint
        ? {
            ...chat,
            messages: messages.slice(-2),
            page_info: { has_previous_page: true, has_next_page: false, start_cursor: "m3" }
          }
        : {
            ...chat,
            messages: [messages[0], messages[1], messages[3]],
            page_info: { has_previous_page: false }
          }
    )
  );
  const result = await f.app.platforms
    .findAdapter("chatgpt.com")
    .fetchConversation(f.window, new f.window.AbortController().signal);
  assert.equal(result.branch, false);
  assert.equal(result.partial, true);
  assert.equal(result.expected, undefined);
  assert.deepEqual(content(result.messages), ["پیام 3", "پیام 4"]);
});
test("legacy Canvas preserves the creation text and declares omitted revisions without emitting tools or hidden reasoning", (t) => {
  const { parse } = fixture(t);
  const chat = chain(6);
  const create = chat.mapping.m2.message;
  create.recipient = "canmore.create_textdoc";
  create.content = {
    content_type: "code",
    text: JSON.stringify({ name: "hidden-title", content: "  first\n\nنسخه" })
  };
  const update = chat.mapping.m4.message;
  update.recipient = "canmore.update_textdoc";
  update.content = { content_type: "code", text: "private-patch" };
  chat.mapping.m5.message.content.parts = [{ type: "thinking", text: "private-thought" }, "ok"];
  chat.mapping.m6.message.content = {
    content_type: "writing_block",
    parts: ["  prompt", "   exact"]
  };
  const result = parse(chat);
  assert.equal(result.partial, true);
  assert.equal(result.messages[1].rich[0].kind, "canvas");
  assert.equal(result.messages[1].content, "  first\n\nنسخه");
  assert.equal(result.messages[2].omissions[0], "canvas");
  assert.equal(result.messages[3].content, "ok");
  assert.equal(result.messages[4].content, "  prompt\n   exact");
  assert.doesNotMatch(JSON.stringify(result), /hidden-title|private-patch|private-thought/);
});
