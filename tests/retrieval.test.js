const test = require("node:test");
const assert = require("node:assert/strict");
const { loadFixture } = require("./helpers/load-content-scripts");

const origin = "https://chatgpt.com";
const project = "/g/g-p-" + "a".repeat(32) + "-sample/c/thread-id";
const endpoint = origin + "/backend-api/conversation/thread-id";
const session = origin + "/api/auth/session";
const page = origin + "/backend-api/conversations/thread-id?num_turns=100";
const synthetic = "fake-memory-value";
const json = (value) =>
  new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
const success = () => json({ accessToken: synthetic, user: { id: "private-account" } });

function thread(count = 2) {
  const mapping = {
    "client-created-root": { id: "client-created-root", parent: null, message: null }
  };
  for (let i = 1; i <= count; i++) {
    const id = "row-" + i;
    const message = {
      id,
      create_time: 1700000000 + i,
      author: { role: i % 2 ? "user" : "assistant" },
      recipient: "all",
      content: { content_type: "text", parts: ["Turn " + i] },
      metadata: i % 2 ? {} : { model_slug: "synthetic-model" }
    };
    mapping[id] = { id, parent: i > 1 ? "row-" + (i - 1) : "client-created-root", message };
  }
  return {
    conversation_id: "thread-id",
    mapping,
    current_node: "row-" + count,
    create_time: 1700000000,
    update_time: 1700000400,
    title: "synthetic-title"
  };
}
function fixture(t, url = origin + project + "?private-parameter=discard") {
  const { window } = loadFixture("tests/fixtures/chatgpt-project-layout.html", url);
  t.after(() => window.close());
  window.TextDecoder = TextDecoder;
  const { document, ChatArchive: app } = window;
  const main = document.querySelector("main");
  main.replaceChildren();
  const control = new window.AbortController();
  const calls = [],
    events = [];
  const options = { onTrace: (step) => events.push({ ...step }) };
  const read = () =>
    app.platforms.findAdapter("chatgpt.com").fetchConversation(window, control.signal, options);
  const mock = (...handlers) => {
    window.fetch = async (url, params) => {
      calls.push(url);
      assert.equal(params.mode, "same-origin");
      assert.equal(params.redirect, "error");
      assert.equal(params.credentials, "same-origin");
      assert.equal(params.method, "GET");
      return handlers.shift()(url);
    };
  };
  t.after(() =>
    assert.doesNotMatch(
      JSON.stringify(events),
      /thread-id|fake-memory|private-|synthetic-|https:|row-|Turn \d+|Authorization|Writing secret/
    )
  );
  return { window, app, main, control, read, calls, events, options, mock };
}

test("structured request traces distinguish unavailable auth, failure, JSON and identity rejection", async (t) => {
  const http = (code) => () =>
    new Response("private-response", { status: code, statusText: "private-status" });
  const badJSON = () => new Response("<html>private-page</html>");
  for (const [handlers, event] of [
    [[http(401)], { step: "session", status: 401, reason: "http", outcome: "failed" }],
    [
      [() => json({ user: { id: "private-account" } })],
      { step: "session", status: 200, reason: "missing-auth", outcome: "invalid" }
    ],
    [[badJSON], { step: "session", status: 200, reason: "json", outcome: "invalid" }],
    [[success, http(403)], { step: "detail", status: 403, reason: "http", outcome: "failed" }],
    [[success, http(429)], { step: "detail", status: 429, reason: "http", outcome: "failed" }],
    [[success, badJSON], { step: "detail", status: 200, reason: "json", outcome: "invalid" }],
    [
      [
        success,
        () => {
          throw Error("private-exception");
        }
      ],
      { step: "detail", reason: "network", outcome: "failed" }
    ],
    [
      [success, () => ({ ok: true, status: 200, redirected: true })],
      { step: "detail", status: 200, reason: "redirect", outcome: "failed" }
    ],
    [
      [success, () => new Response("{}", { headers: { "content-length": "67108865" } })],
      { step: "detail", status: 200, reason: "size", outcome: "failed" }
    ],
    [
      [success, () => json({ ...thread(), id: "wrong" })],
      { step: "detail", status: 200, reason: "identity", outcome: "invalid" }
    ],
    [
      [success, () => json({ conversation_id: "other", data: { conversation: thread() } })],
      { step: "detail", status: 200, reason: "identity", outcome: "invalid" }
    ],
    [
      [success, () => json({ conversation: thread(), data: thread() })],
      { step: "detail", status: 200, reason: "ambiguous", outcome: "invalid" }
    ]
  ]) {
    const f = fixture(t);
    f.mock(...handlers);
    await assert.rejects(f.read(), /Provider unavailable/);
    assert.deepEqual(f.calls, [session, endpoint].slice(0, handlers.length));
    assert.deepEqual(f.events.at(-1), event);
  }
});

test("no session on Project landing page, navigation or aborted capture", async (t) => {
  const overview = fixture(t, origin + "/g/g-p-test/project");
  overview.mock(success);
  assert.equal((await overview.read()).messages.length, 0);
  assert.deepEqual(overview.events, [{ step: "session", reason: "route", outcome: "skipped" }]);
  assert.equal(overview.calls.length, 0);
  const moved = fixture(t);
  moved.mock(() => {
    moved.window.history.pushState({}, "", "/c/other");
    return success();
  });
  await assert.rejects(moved.read());
  assert.deepEqual(moved.calls, [session]);
  assert.equal(moved.events.at(-1).reason, "changed");
  const cancelled = fixture(t);
  cancelled.mock(success);
  cancelled.control.abort();
  await assert.rejects(cancelled.read());
  assert.equal(cancelled.calls.length, 0);
  assert.equal(cancelled.events.at(-1).reason, "aborted");
});

test("an explicitly scoped unsupported graph gets one independent ordered read", async (t) => {
  const f = fixture(t);
  const broken = thread();
  broken.mapping["row-2"].parent = "missing";
  const messages = Object.values(thread(4).mapping)
    .slice(1)
    .map((m, i) => ({ ...m.message, parent_id: i ? m.parent : null }));
  const current = {
    conversation_id: "thread-id",
    messages,
    current_node: "row-4",
    page_info: { has_previous_page: false, has_next_page: false }
  };
  f.mock(
    success,
    () => json(broken),
    () => json(current)
  );
  const result = await f.read();
  assert.deepEqual(f.calls, [session, endpoint, page]);
  assert.deepEqual(f.events.slice(0, 5), [
    { step: "session", status: 200, outcome: "ok" },
    { step: "detail", status: 200, outcome: "ok" },
    { step: "parse", outcome: "invalid", reason: "ancestry" },
    { step: "pages", outcome: "ok", status: 200, count: 1 },
    { step: "parse", outcome: "ok", count: 4 }
  ]);
  assert.deepEqual(
    Array.from(result.messages, (m) => m.content),
    ["Turn 1", "Turn 2", "Turn 3", "Turn 4"]
  );
  assert.equal(result.branch, true);
});

test("a wrapped response, explicit cursor and wrapped rows preserve order on a partial page", async (t) => {
  const f = fixture(t);
  const recent = thread(4);
  const rows = Object.values(recent.mapping).slice(1);
  rows[0].parent = null;
  const part = (messages, cursor) => ({
    conversation_id: "thread-id",
    current_node: "row-4",
    messages,
    page_info: { has_previous_page: true, has_next_page: false, start_cursor: cursor }
  });
  f.mock(
    success,
    () => json({ data: { conversation: part(rows.slice(2), "private-cursor") } }),
    () => json({ conversation: part(rows.slice(0, 3), "private-cursor") })
  );
  const result = await f.read();
  assert.deepEqual(f.calls, [session, endpoint, page + "&before=private-cursor"]);
  assert.deepEqual(
    Array.from(result.messages, (m) => m.id),
    ["row-1", "row-2", "row-3", "row-4"]
  );
  assert.equal(result.partial, true);
  assert.equal(result.branch, false);
  assert.equal(f.events.find((e) => e.step === "pages").reason, "cursor");
});

const editor = (id, text) =>
  '<div data-writing-block-id="' +
  id +
  '"><div data-testid="writing-block-header-surface">Writing</div><div class="ProseMirror" contenteditable="true">' +
  text +
  "</div></div>";
const turn = (id, html) =>
  '<article data-turn="assistant" data-content-search-message-ids=\'["' +
  id +
  "\"]'>" +
  html +
  "</article>";

test("34 Project turns retain all eight deferred documents with simultaneous replacement and exact ranges", async (t) => {
  const f = fixture(t);
  const history = thread(34);
  const expected = [];
  for (let i = 1; i <= 34; i++) {
    const message = history.mapping["row-" + i].message;
    if (i % 4 === 0) {
      message.content.parts = ['قبل <WritingBlock id="doc' + i + '"/> بعد'];
      f.main.innerHTML += turn(
        message.id,
        '<div data-writing-block-id="doc' +
          i +
          '"><div data-testid="writing-block-header-surface">Writing</div></div>'
      );
      expected.push("قبل Prompt " + i + "\n    English\n\n```ts\n  log()\n``` بعد");
    } else expected.push("Turn " + i);
  }
  f.mock(success, () => json({ conversation: history }));
  const result = await f.read();
  assert.equal(result.messages.length, 34);
  assert.equal(result.branch, true);
  assert.equal(result.partial, true);
  assert.equal(result.messages.filter((r) => r.omissions?.includes("writing")).length, 8);
  for (let i = 4; i <= 32; i += 4) {
    const el = f.main.querySelector('[data-writing-block-id="doc' + i + '"]');
    el.outerHTML = editor("doc" + i, "Prompt " + i + "\n    English\n\n```ts\n  log()\n```");
  }
  f.app.platforms.reconcileDocuments(f.window, result, f.options);
  f.app.platforms.reconcileDocuments(f.window, result, f.options);
  assert.equal(result.messages[0].content, "Turn 1");
  assert.equal(result.messages.at(-1).content, "Turn 34");
  assert.deepEqual(
    Array.from(result.messages, (r) => r.content),
    expected
  );
  assert.equal(result.messages.filter((r) => r.author === "You").length, 17);
  assert.equal(result.messages.filter((r) => r.author === "ChatGPT").length, 17);
  assert.equal(result.messages.filter((r) => r.rich?.length === 1).length, 8);
  assert.equal(result.partial, false);
  assert.equal(result.messages.at(-1).model, "synthetic-model");
  assert.equal(result.messages.at(-1).timestamp, "2023-11-14T22:13:54.000Z");
  assert.deepEqual(f.calls, [session, endpoint]);
});

test("multiple documents are matched by explicit block ID and not by DOM order", async (t) => {
  const f = fixture(t);
  const data = thread();
  data.mapping["row-2"].message.content.parts = [
    'X<WritingBlock id="first"/>Y<WritingBlock id="second"/>Z',
    { type: "code", text: "   result", language: "js" }
  ];
  f.main.innerHTML = turn(
    "row-2",
    editor("second", "second document") + editor("first", "first document")
  );
  f.mock(success, () => json(data));
  const result = await f.read();
  const answer = result.messages[1];
  assert.equal(answer.content, "Xfirst documentYsecond documentZ\n\n```js\n   result\n```");
  assert.deepEqual(
    Array.from(answer.rich, (d) => answer.content.slice(d.start, d.end)),
    ["first document", "second document", "```js\n   result\n```"]
  );
  assert.equal(result.partial, false);
});

test("a matched Writing label uses an editor only with unambiguous owner, ID and speaker", async (t) => {
  for (const marker of [
    '<article data-turn="user" data-message-id="row-2">',
    '<article data-turn="assistant" data-message-id="row-3">',
    '<article data-turn="assistant" data-content-search-message-ids="row-2,row-3">',
    '<article data-turn="assistant" data-content-search-message-ids=\'["row-2","row-3"]\'>',
    '<article data-turn="assistant" data-message-id="row-2"><div data-message-id="row-3"></div>',
    '<article data-turn="assistant" data-message-id="row-2"><div data-message-author-role="user"></div>'
  ]) {
    const f = fixture(t);
    const chat = thread();
    chat.mapping["row-2"].message.content.parts = ["Writing"];
    f.main.innerHTML = marker + editor("doc", "Writing secret") + "</article>";
    f.mock(success, () => json(chat));
    const result = await f.read();
    assert.equal(result.messages[1].content, "Writing");
    assert.equal(result.messages[1].omissions.includes("writing"), true);
    assert.equal(result.partial, true);
    assert.doesNotMatch(JSON.stringify(result), /Writing secret/);
  }
});

test("visible citation labels supplement only exact owners, without URL secrets or requests", async (t) => {
  const f = fixture(t);
  f.main.innerHTML =
    turn(
      "row-2",
      '<a data-testid="webpage-citation-pill" href="https://example.org/doc?q=private-query#fragment">Source</a>'
    ) + turn("unrelated", '<a data-citation href="https://unrelated.test/">Ignore</a>');
  f.mock(success, () => json(thread()));
  const result = await f.read();
  assert.equal(result.messages[1].content, "Turn 2\n\n[Source](https://example.org/doc)");
  assert.doesNotMatch(JSON.stringify(result), /private-query|unrelated\.test/);
  assert.deepEqual(f.calls, [session, endpoint]);
});

test("visible Writing surfaces without one owner raise capture omissions without guessing", async (t) => {
  for (const shell of [
    '<div data-testid="writing-block-header-surface">Writing</div>',
    "<div data-oai-writing-block-surface>Writing</div>",
    '<div data-turn="assistant" data-content-search-message-ids="row-1 row-2">' +
      editor("foreign", "Writing secret") +
      "</div>",
    '<article data-message-id="other" data-turn="assistant">' +
      editor("foreign", "Writing secret") +
      "</article>"
  ]) {
    const f = fixture(t);
    f.main.innerHTML = shell;
    f.mock(success, () => json(thread()));
    const result = await f.read();
    assert.equal(result.branch, true);
    assert.equal(result.partial, true);
    assert.equal(result.unassignedWriting, true);
    assert.deepEqual(
      Array.from(result.messages, (m) => m.content),
      ["Turn 1", "Turn 2"]
    );
    assert.equal(
      result.messages.some((m) => m.omissions),
      false
    );
  }
  const f = fixture(t);
  f.main.innerHTML =
    "<aside>" +
    editor("other", "Writing secret") +
    "</aside><form data-chatgpt-composer>" +
    editor("other", "Writing secret") +
    "</form>" +
    editor("saved", "earlier draft");
  const history = thread();
  history.mapping["row-2"].message.content.parts = [
    '<WritingBlock id="saved">canonical text</WritingBlock>'
  ];
  f.mock(success, () => json(history));
  const result = await f.read();
  assert.equal(result.messages[1].content, "canonical text");
  assert.equal(result.unassignedWriting, false);
  assert.equal(result.partial, false);
});

test("Project validation accepts singleton ID arrays even when an endpoint has been abbreviated", async (t) => {
  const f = fixture(t);
  const history = thread(34);
  const expected = [],
    markup = [];
  for (let i = 1; i <= 34; i++) {
    const message = history.mapping["row-" + i].message;
    const doc = i % 4 === 0;
    if (doc) {
      message.content.parts = ['<WritingBlock id="doc' + i + '"/>'];
      message.metadata.writing_blocks = { ["doc" + i]: { content: "Original prompt " + i } };
    }
    expected.push(doc ? "Original prompt " + i : "Turn " + i);
    markup.push(
      `<div data-content-search-unit-key="case:${i}:${message.author.role}" data-content-search-message-ids='["${message.id}"]'>${doc ? "Writing" : i === 34 ? "Collapsed final" : "Turn " + i}</div>`
    );
  }
  f.main.innerHTML = markup.join("");
  f.mock(success, () => json(history));
  const result = await f.app.extractor.extractConversation(f.window.document, undefined, {
    transcriptOnly: true,
    scrollSpeed: 1,
    ...f.options
  });
  assert.deepEqual(f.calls, [session, endpoint]);
  assert.equal(result.source, "api");
  assert.equal(result.strategyId, "chatgpt-api");
  assert.equal(result.messages.length, 34);
  assert.deepEqual(
    Array.from(result.messages, (row) => row.content),
    expected
  );
  assert.equal(result.messages.filter((row) => row.model).length, 17);
  assert.equal(result.messages.filter((row) => row.timestamp).length, 34);
  assert.equal(
    result.messages.filter((row) => row.rich?.some((block) => block.kind === "writing")).length,
    8
  );
  assert.equal(result.createdAt, "2023-11-14T22:13:20.000Z");
  assert.equal(result.modifiedAt, "2023-11-14T22:20:00.000Z");
});

test("a single unambiguous Project turn shell can bind its sibling editor", async (t) => {
  const f = fixture(t);
  const chat = thread();
  chat.mapping["row-2"].message.content.parts = ["Writing"];
  f.main.innerHTML =
    '<article data-testid="conversation-turn-2"><div data-message-author-role="assistant" data-message-id="row-2">Writing</div>' +
    editor("p", "Actual document") +
    "</article>";
  f.mock(success, () => json(chat));
  const result = await f.read();
  assert.equal(result.messages[1].content, "Actual document");
  assert.equal(result.partial, false);
});
