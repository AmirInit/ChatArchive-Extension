const test = require("node:test");
const assert = require("node:assert/strict");
const { loadFixture } = require("./helpers/load-content-scripts");
const origin = "https://chatgpt.com/g/g-p-project/c/example";
const prompt = (i) => "  Prompt " + i + "\n    Keep whitespace.\n";
function sample(t) {
  const { window } = loadFixture("tests/fixtures/chatgpt-project-layout.html", origin);
  t.after(() => window.close());
  const root = window.document.querySelector("main");
  const mapping = { root: { parent: null } },
    html = [],
    expected = [],
    events = [];
  for (let n = 1; n <= 34; n++) {
    const id = "m" + n,
      role = n % 2 ? "user" : "assistant",
      writing = (n % 4 === 0 && n !== 32) || n === 34;
    const body = "پیام " + n;
    const content = writing ? '<WritingBlock id="doc">' + prompt(n) + "</WritingBlock>" : body;
    expected.push(writing ? prompt(n) : body);
    mapping[id] = {
      id,
      parent: n === 1 ? "root" : "m" + (n - 1),
      message: {
        id,
        author: { role },
        content: { content_type: "text", parts: [content] },
        create_time: 1700000000 + n,
        metadata: n % 2 ? {} : { model_slug: "synthetic" }
      }
    };
    html.push(
      `<div data-content-search-unit-key="a:${n}:${role}" data-content-search-message-ids='["${id}"]'>${writing ? "Writing" : body}</div>`
    );
  }
  root.innerHTML = html.join("");
  const graph = {
    conversation_id: "example",
    current_node: "m34",
    mapping,
    create_time: 1700000000,
    project_name: "Sample",
    language: "fa"
  };
  const fetch = async (url) =>
    Response.json(url.endsWith("session") ? { accessToken: "offline-example" } : graph);
  window.fetch = fetch;
  return {
    root,
    graph,
    window,
    expected,
    events,
    read: (mode = "auto") =>
      window.ChatArchive.extractor.extractConversation(window.document, undefined, {
        mode,
        onTrace: (e) => events.push(e)
      })
  };
}
test("a JSON array containing one Project ID can anchor a document-only endpoint", async (t) => {
  const f = sample(t),
    result = await f.read();
  assert.equal(result.source, "api");
  assert.equal(result.completeness, "branch");
  assert.deepEqual(
    Array.from(result.messages, (m) => m.content),
    f.expected
  );
  assert.equal(result.messages.length, 34);
  assert.equal(result.messages.filter((m) => m.rich?.[0]?.kind === "writing").length, 8);
  assert.equal(result.messages[33].model, "synthetic");
  assert.equal(result.projectName, "Sample");
  assert.ok(f.events.some((e) => e.step === "parse" && e.count === 34));
  assert.ok(f.events.some((e) => e.step === "selection" && e.reason === "api"));
});
test("a changed leaf rejects the branch and only exact matching IDs can enrich the 34 DOM rows", async (t) => {
  const f = sample(t);
  f.root.lastElementChild.setAttribute("data-content-search-message-ids", "new-answer");
  f.root.lastElementChild.textContent = "replacement";
  const result = await f.read();
  assert.equal(result.source, "dom");
  assert.equal(result.messages.length, 34);
  assert.equal(result.messages[33].content, "replacement");
  assert.equal(result.messages[33].model, undefined);
  assert.equal(result.messages[33].timestamp, undefined);
  assert.deepEqual(
    Array.from(result.messages, (m) => m.content),
    [...f.expected.slice(0, -1), "replacement"]
  );
  assert.equal(result.messages[3].metadataSource, "api");
  assert.equal(result.createdAt, "2023-11-14T22:13:20.000Z");
  assert.ok(
    f.events.some((e) => e.step === "api" && e.reason === "message-id" && e.outcome === "rejected")
  );
  assert.ok(f.events.some((e) => e.step === "enrichment" && e.count === 33));
  assert.equal(result.branch, undefined);
});
test("a mismatched conversation, speaker or reversed order never supplies documents", async (t) => {
  for (const kind of ["identity", "role", "order"]) {
    const f = sample(t);
    if (kind === "identity") f.graph.conversation_id = "other";
    if (kind === "role")
      f.root.children[3].setAttribute("data-content-search-unit-key", "d:4:user");
    if (kind === "order") f.root.children[4].before(f.root.children[6]);
    const result = await f.read();
    assert.equal(result.source, "dom");
    assert.equal(result.messages.length, 34);
    assert.ok(result.messages.every((m) => !m.timestamp && !m.content.includes("Keep whitespace")));
    assert.equal(result.createdAt, undefined);
    assert.ok(f.events.some((e) => e.reason === kind));
  }
});
test("deferred editor hydration is sampled once, while unresolved headers remain omissions", async (t) => {
  const f = sample(t);
  f.window.fetch = async () => new Response(null, { status: 401 });
  const last = f.root.lastElementChild;
  f.window.setTimeout(() => {
    last.innerHTML =
      '<section data-testid="writing-block-container"><div data-testid="writing-block-header-surface">Writing</div><div class="writing-block-editor"><div class="ProseMirror" contenteditable="true">  resolved\\n    prompt</div></div></section>'.replace(
        "\\n",
        "\n"
      );
  }, 80);
  const result = await f.read();
  assert.equal(result.messages.length, 34);
  assert.equal(result.messages.filter((m) => m.omissions?.includes("writing")).length, 7);
  assert.equal(result.messages.at(-1).content, "  resolved\n    prompt");
  assert.equal(result.completeness, "partial");
  assert.equal(result.historyPartial, false);
  assert.equal(f.events.filter((e) => e.step === "render").length, 1);
  assert.equal(f.events.find((e) => e.step === "session")?.status, 401);
});
