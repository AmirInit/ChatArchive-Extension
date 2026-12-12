const test = require("node:test");
const assert = require("node:assert/strict");
const { loadFixture } = require("./helpers/load-content-scripts");

function fixture(t, markup) {
  const { window } = loadFixture(
    "tests/fixtures/chatgpt-project-layout.html",
    "https://chatgpt.com/g/g-p-fixture/c/topic"
  );
  t.after(() => window.close());
  const root = window.document.querySelector("main");
  root.innerHTML = markup;
  const app = window.ChatArchive;
  return {
    root,
    render() {
      const details = {};
      const content = app.utils.getCleanText(
        root,
        app.platforms.findAdapter("chatgpt.com"),
        details
      );
      return { content, ...details };
    },
    capture: () =>
      app.extractor.extractConversation(window.document, undefined, {
        mode: "dom",
        transcriptOnly: true,
        scrollSpeed: 1
      })
  };
}
const documents = (row) =>
  Array.from(row.rich || [], ({ kind, start, end }) => [kind, row.content.slice(start, end)]);
const shell = (body) => `<section data-testid="writing-block-container">
<div data-testid="writing-block-header-surface">Writing<button>Copy</button><button>Edit</button></div>
${body}</section>`;
const editor = (body) =>
  `<div class="writing-block-editor"><div class="ProseMirror markdown prose" contenteditable="true" data-writing-block-fullscreen-editor-region="true">${body}</div></div>`;
const turns = () =>
  Array.from({ length: 17 }, (_, i) => {
    const number = i + 1;
    return `<div data-turn-key="item-${number}">
    <div data-content-search-unit-key="q${number}:user" data-content-search-message-ids="q${number}"><div data-user-message-bubble="true">Question ${number}</div></div>
    <div data-content-search-unit-key="a${number}:assistant" data-content-search-message-ids="a${number}"><div data-markdown-text-style="assistant-message">${number % 2 === 0 ? shell(editor("")) : "پاسخ " + number}</div></div>
  </div>`;
  }).join("");
test("34 Project turns preserve eight complete documents without the Writing label or controls", async (t) => {
  const { root, capture } = fixture(t, turns());
  const expected = Array.from(
    { length: 8 },
    (_, index) =>
      "## Document " +
      (index + 1) +
      "\n\n" +
      Array.from({ length: 350 }, (_, line) => "  " + line + " \tBody فارسی <tag>  ").join("\n") +
      "\n\n````md\n```ts\n    work();\n```\n````\n"
  );
  root.querySelectorAll(".ProseMirror").forEach((node, index) => {
    node.textContent = expected[index];
  });
  const result = await capture();
  assert.equal(result.messages.length, 34);
  assert.equal(result.messages[0].content, "Question 1");
  assert.equal(result.messages.at(-1).content, "پاسخ 17");
  assert.equal(result.messages.filter((m) => m.author === "You").length, 17);
  assert.equal(result.messages.filter((m) => m.author === "ChatGPT").length, 17);
  assert.equal(result.strategyId, "chatgpt-turns");
  for (let i = 0; i < 17; i++) {
    const q = result.messages[2 * i],
      a = result.messages[2 * i + 1];
    assert.equal(q.id, "q" + (i + 1));
    assert.equal(q.content, "Question " + (i + 1));
    assert.equal(a.id, "a" + (i + 1));
    const body = expected[(i - 1) / 2];
    assert.equal(a.content, body ?? "پاسخ " + (i + 1));
    assert.deepEqual(documents(a), body ? [["writing", body]] : []);
    assert.equal(a.omissions, undefined);
  }
});
test("eight unloaded shells remain eight explicit omissions in a 34-turn transcript", async (t) => {
  const { capture } = fixture(t, turns());
  const result = await capture();
  assert.equal(result.messages.length, 34);
  assert.equal(result.completeness, "partial");
  const missing = result.messages.filter((m) => m.omissions?.includes("writing"));
  assert.equal(missing.length, 8);
  assert.deepEqual(
    Array.from(missing, (m) => m.id),
    ["a2", "a4", "a6", "a8", "a10", "a12", "a14", "a16"]
  );
  assert.ok(missing.every((m) => !m.rich?.length && m.content === "[Writing block unavailable]"));
});
test("header-only, busy and unmounted editors retain explicit omission evidence", (t) => {
  for (const body of [
    '<button data-testid="writing-block-header-surface">Writing</button>',
    "<div data-oai-writing-block-surface><span>Writing</span></div>",
    '<div data-writing-block><div aria-busy="true">Loading…</div></div>',
    shell(
      '<div class="writing-block-editor"><div hidden><div class="ProseMirror" contenteditable>stale</div></div></div>'
    ),
    '<div data-writing-block-fullscreen-fallback-target="inline"></div>',
    '<button data-testid="chatgpt-writing-block">Writing</button>'
  ]) {
    const { render } = fixture(t, body);
    const row = render();
    assert.deepEqual(Array.from(row.omissions ?? []), ["writing"], body);
    assert.deepEqual(documents(row), []);
    assert.equal(row.content, "[Writing block unavailable]");
  }
});
test("a document can hydrate inside a shadow tree, with a second document preserved separately", (t) => {
  const { root, render } = fixture(
    t,
    `<div data-oai-writing-block-surface data-writing-block-id="alpha"><fixture-editor></fixture-editor></div>${shell(editor("<p>Second</p>"))}`
  );
  const shadow = root.querySelector("fixture-editor").attachShadow({ mode: "open" });
  assert.ok(render().omissions.includes("writing"));
  shadow.innerHTML = editor("<p>  Keep</p><p>  spaces </p>");
  const row = render();
  assert.deepEqual(documents(row), [
    ["writing", "  Keep\n\n  spaces "],
    ["writing", "Second"]
  ]);
  assert.equal(row.rich[0].blockId, "alpha");
  assert.doesNotMatch(JSON.stringify(row), /alpha/);
  assert.equal(row.omissions, undefined);
});
test("unwrapped fullscreen editor stays distinct from composer and controls", (t) => {
  const { render } = fixture(
    t,
    `<div data-testid="writing-block-header-surface">Writing</div>
 <div data-writing-block-fullscreen-editor-region="true" class="ProseMirror" role="textbox" contenteditable><p>Only this</p></div>
 <div contenteditable class="ProseMirror">unrelated</div><form data-chatgpt-composer>${editor("draft")}</form>
 <div data-testid="composer">${shell(editor("unsent"))}</div>`
  );
  const row = render();
  assert.equal(row.content, "Only this");
  assert.equal(row.omissions, undefined);
  assert.deepEqual(documents(row), [["writing", "Only this"]]);
});
test("multiline code outside pre gets an escaped fence, including in a document", (t) => {
  const { render } = fixture(
    t,
    '<code class="language-markdown">```sh\n    echo test\n```</code>' +
      shell(editor('<p>Before</p><code data-language="py">line\n    next</code><p>After</p>'))
  );
  const row = render();
  assert.deepEqual(documents(row), [
    ["code", "````markdown\n```sh\n    echo test\n```\n````"],
    ["writing", "Before\n\n```py\nline\n    next\n```\n\nAfter"]
  ]);
});
test("citation buttons keep safe references and report a missing target without following it", (t) => {
  const { render } = fixture(
    t,
    `<p>Reference <span role="button" data-testid="citation-pill"><a href="https://example.org/manual?a=1#frag">Manual</a></span></p>
 <button data-citation-url="https://example.net/info?signed=private">Info</button>
 <button data-citation-target="opaque">Missing source</button>
 <button data-citation-url="javascript:alert(2)">Unsafe link</button><button>Copy</button>`
  );
  const row = render();
  assert.match(row.content, /\[Manual\]\(https:\/\/example.org\/manual\)/);
  assert.match(row.content, /\[Info\]\(https:\/\/example.net\/info\)/);
  assert.match(row.content, /Missing source/);
  assert.deepEqual(Array.from(row.omissions), ["citation"]);
  assert.doesNotMatch(row.content, /signed|private|opaque|javascript|Copy|frag/);
});
test("explicit generated-file link and file-name attributes are references only", (t) => {
  const { render } = fixture(
    t,
    `<a href="sandbox:/mnt/data/test%20data.csv?token=never">Download file</a><div data-file-name="Report.md"></div>`
  );
  const row = render();
  assert.deepEqual(
    Array.from(row.attachments, (f) => f.name),
    ["test data.csv", "Report.md"]
  );
  assert.deepEqual(Array.from(row.omissions), ["attachment"]);
  assert.doesNotMatch(row.content, /never|sandbox/);
});

test("a shared shell keeps two IDs, rejecting ambiguous versions of a single body", (t) => {
  const { render } = fixture(
    t,
    shell(
      '<div data-writing-block-id="one">' +
        editor("One") +
        '</div><div data-writing-block-id="two">' +
        editor("Two") +
        "</div>"
    ) + shell(editor("draft") + editor("other draft"))
  );
  const row = render();
  assert.deepEqual(documents(row), [
    ["writing", "One"],
    ["writing", "Two"]
  ]);
  assert.deepEqual(
    Array.from(row.rich, (item) => item.blockId),
    ["one", "two"]
  );
  assert.deepEqual(Array.from(row.omissions), ["writing"]);
  assert.doesNotMatch(row.content, /draft/);
});
test("explicit foreign message IDs cannot donate an editor to a neighboring assistant turn", async (t) => {
  const { capture } = fixture(
    t,
    '<section data-turn="assistant" data-message-id="here">' +
      shell('<div data-message-id="elsewhere">' + editor("sensitive other turn") + "</div>") +
      "</section>"
  );
  const result = await capture();
  assert.equal(result.messages.length, 1);
  assert.deepEqual(Array.from(result.messages[0].omissions), ["writing"]);
  assert.doesNotMatch(result.messages[0].content, /sensitive/);
});
test("only recognized citations produce safe transient merge evidence", (t) => {
  const { root } = fixture(
    t,
    '<a href="https://example.org/">Ordinary</a><a data-citation-index="2" href="https://example.com/guide?private=secret#fragment">Guide</a><button data-testid="webpage-citation-pill"><a href="https://example.net/info">Nested</a></button><button data-citation-target="#id">Unknown</button>'
  );
  const app = root.ownerDocument.defaultView.ChatArchive;
  const details = {};
  const text = app.utils.getCleanText(root, app.platforms.findAdapter("chatgpt.com"), details);
  assert.deepEqual(
    Array.from(details.citations, (entry) => ({ ...entry })),
    [
      { target: "https://example.com/guide", title: "Guide" },
      { target: "https://example.net/info", title: "Nested" }
    ]
  );
  assert.doesNotMatch(text, /secret|fragment|#id/);
  assert.equal(JSON.stringify(details).includes("example.net"), false);
  assert.deepEqual(Array.from(details.omissions), ["citation"]);
});

test("a nested open shadow editor preserves line breaks without leaking the page composer", (t) => {
  const { root, render } = fixture(
    t,
    shell("<fixture-editor></fixture-editor>") +
      '<div id="prompt-textarea" class="ProseMirror" contenteditable>Draft</div>'
  );
  const shadow = root.querySelector("fixture-editor").attachShadow({ mode: "open" });
  shadow.innerHTML =
    '<div class="ProseMirror" contenteditable><p>Line<br>  Next</p><p>End</p></div>';
  const row = render();
  assert.deepEqual(documents(row), [["writing", "Line\n  Next\n\nEnd"]]);
  assert.equal(row.omissions, undefined);
  assert.doesNotMatch(row.content, /Draft/);
});
