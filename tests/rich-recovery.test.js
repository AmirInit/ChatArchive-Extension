const test = require("node:test");
const assert = require("node:assert/strict");
const { loadFixture } = require("./helpers/load-content-scripts");

function fixture(t, html) {
  const { window } = loadFixture(
    "tests/fixtures/chatgpt.html",
    "https://chatgpt.com/g/g-p-example/c/example"
  );
  t.after(() => window.close());
  const { document, ChatArchive: app } = window;
  const root = document.querySelector("main");
  root.innerHTML = html;
  const adapter = app.platforms.findAdapter(window.location.hostname);
  const details = {};
  return {
    root,
    document,
    details,
    render: () => app.utils.getCleanText(root, adapter, details),
    capture: () =>
      app.extractor.extractConversation(document, undefined, {
        mode: "dom",
        transcriptOnly: true,
        scrollSpeed: 1
      })
  };
}
const ranges = (text, record) =>
  Array.from(record.rich || [], ({ kind, start, end }) => [kind, text.slice(start, end)]);

test("writing block editor keeps a 4,000-line exact prompt between two Persian paragraphs", (t) => {
  const { root, render, details } = fixture(
    t,
    `<p>شروع</p><div data-writing-block="draft">
 <div data-testid="writing-block-header-surface">Prompt<button>Copy</button></div>
 <div role="textbox" class="ProseMirror" contenteditable="true"></div></div><p>پایان</p>`
  );
  const prompt =
    Array.from({ length: 4000 }, (_, i) => "  " + i + "\\t\tcode: English / متن 🧩  ").join("\n") +
    "\n\n";
  root.querySelector(".ProseMirror").textContent = prompt;
  const text = render();
  assert.ok(text.includes(prompt));
  assert.ok(text.startsWith("شروع"));
  assert.ok(text.endsWith("پایان"));
  assert.equal(text.indexOf(prompt), text.lastIndexOf(prompt));
  assert.deepEqual(ranges(text, details), [["writing", prompt]]);
  assert.doesNotMatch(text, /Copy/);
});

test("writing blocks next to assistant role survive extraction as one ordered turn", async (t) => {
  const { capture } = fixture(
    t,
    `<section data-turn="assistant">
   <div data-message-author-role="assistant" data-message-id="turn-a">قبل</div>
   <div data-writing-block><div class="ProseMirror" contenteditable="true"><p>Body</p><p>Part two</p></div></div>
   <div data-writing-block><div class="ProseMirror" contenteditable="true">Body</div></div>
   <div data-chatgpt-composer><div contenteditable>Draft</div></div></section>`
  );
  const result = await capture();
  assert.equal(result.messages.length, 1);
  const [row] = result.messages;
  assert.equal(row.id, "turn-a");
  assert.equal(row.content, "قبل\n\nBody\n\nPart two\n\nBody");
  assert.deepEqual(ranges(row.content, row), [
    ["writing", "Body\n\nPart two"],
    ["writing", "Body"]
  ]);
});

test("only scoped writing editors are eligible and an inaccessible block is explicit", (t) => {
  const { render, details } = fixture(
    t,
    `<aside><div data-writing-block>excluded</div></aside>
 <div role="textbox" contenteditable>excluded</div>
 <div data-chatgpt-composer><div data-writing-block><div class="ProseMirror" contenteditable>excluded</div></div></div>
 <div data-writing-block><div data-testid="writing-block-header-surface">Document title</div>
   <div hidden><div class="ProseMirror" contenteditable>excluded</div></div></div>
 <div data-writing-block><div class="ProseMirror" role="textbox" contenteditable><p>Visible</p>
  <div data-testid="composer" role="textbox">excluded</div><script>excluded</script>
  <span hidden>excluded</span><button>excluded</button><div class="inactive-branch">excluded</div>
 </div></div>`
  );
  const text = render();
  assert.doesNotMatch(text, /excluded/);
  assert.match(text, /Document title/);
  assert.match(text, /Writing block unavailable/);
  assert.deepEqual(Array.from(details.omissions), ["writing"]);
  assert.deepEqual(ranges(text, details), [["writing", "Visible"]]);
});

test("open shadow document and assigned slots preserve text without duplicated controls", (t) => {
  const { root, render, details } = fixture(
    t,
    `<example-editor data-writing-block><span slot="section">Second</span><span>unslotted</span></example-editor>
 <div data-canvas-id="test"><p>Plan</p></div><div data-artifact-id="demo"><p>Artifact</p></div>`
  );
  root.querySelector("example-editor").attachShadow({ mode: "open" }).innerHTML =
    `<div class="ProseMirror" contenteditable="true"><p>First</p><p><slot name="section"></slot></p><button>Copy</button></div>`;
  const text = render();
  assert.deepEqual(ranges(text, details), [
    ["writing", "First\n\nSecond"],
    ["canvas", "Plan"],
    ["artifact", "Artifact"]
  ]);
  assert.doesNotMatch(text, /unslotted|Copy/);
});

test("nested fences, CodeMirror lines and list values retain source formatting", (t) => {
  const { render, details } = fixture(
    t,
    `<ol start="8"><li>eight<ul><li>inner</li></ul></li><li>nine</li><li value="12">twelve</li></ol>
 <ul><li><input type="checkbox" checked disabled>Done</li><li><input type="checkbox" disabled>Todo</li></ul>
 <pre data-language="markdown"><div>Markdown<button>Copy code</button></div>
 <div class="cm-content" contenteditable="true"><div class="cm-line">&#96;&#96;&#96;js</div><div class="cm-line">    run()</div>
 <div class="cm-line"><br></div><div class="cm-line">&#96;&#96;&#96;</div></div></pre>
 <pre><button>Copy</button><code>    retained<span hidden>excluded</span></code></pre>`
  );
  const text = render();
  assert.match(text, /8\. eight\n   - inner\n9\. nine\n12\. twelve/);
  assert.match(text, /- \[x\] Done\n- \[ \] Todo/);
  assert.deepEqual(ranges(text, details), [
    ["code", "````markdown\n```js\n    run()\n\n```\n````"],
    ["code", "```\n    retained\n```"]
  ]);
  assert.doesNotMatch(text, /Copy|excluded/);
});

test("file labels, references and omitted interactive resources are explicit and passive", (t) => {
  const { render, details } = fixture(
    t,
    `<p>Before</p><button data-filename="notes.txt" data-mime-type="text/plain" data-size="24">Download</button>
 <img src="https://example.org/o?token=x" alt="Trail plan"><iframe src="https://example.org/a?token=y" title="Report"></iframe>
 <canvas aria-label="Map"></canvas><p>After</p>`
  );
  const text = render();
  assert.match(text, /\[File: notes.txt\]/);
  assert.match(text, /Trail plan/);
  assert.match(text, /Report/);
  assert.match(text, /Map/);
  assert.doesNotMatch(text, /token|https:|Download/);
  assert.deepEqual(JSON.parse(JSON.stringify(details.attachments)), [
    { name: "notes.txt", mimeType: "text/plain", size: 24 },
    { name: "Trail plan" }
  ]);
  assert.deepEqual(Array.from(details.omissions), ["attachment", "image", "iframe", "interactive"]);
});

test("nested editor wrappers, direct writing roots and copyable prompts preserve only submitted content", (t) => {
  const { render, details } = fixture(
    t,
    `<div data-writing-block><div data-writing-block-content><div class="ProseMirror" contenteditable><p>  A</p><p>B  </p></div></div></div>
 <div data-writing-block contenteditable role="textbox">Second</div>
 <div data-copyable-prompt><div data-document-content>  Third</div><button>Copy</button></div>
 <div data-document-id="example"><div data-testid="composer"><div class="ProseMirror" contenteditable>Draft</div></div></div>
 <div data-reasoning-summary><p>Published summary</p><thinking-overlay>not for display</thinking-overlay></div>
 <div data-interactive-content><p>Chart points</p><table><tr><th>Month</th><th>Total</th></tr><tr><td>June</td><td>2</td></tr></table></div>`
  );
  const text = render();
  assert.deepEqual(ranges(text, details).slice(0, 4), [
    ["writing", "  A\n\nB  "],
    ["writing", "Second"],
    ["document", "  Third"],
    ["summary", "Published summary"]
  ]);
  assert.equal(details.rich[4].kind, "interactive");
  assert.match(text, /\| June \| 2 \|/);
  assert.doesNotMatch(text, /Draft|Copy|not for display/);
  assert.deepEqual(Array.from(details.omissions), ["document"]);
});

test("inaccessible documents, missing code and iframe previews cannot count as recovered text", (t) => {
  const { render, details } = fixture(
    t,
    `<div data-writing-block><iframe title="Document preview"></iframe></div>
 <div data-artifact-id="demo"></div><pre><div class="cm-content"><div class="cm-gap"></div></div></pre>`
  );
  const text = render();
  assert.deepEqual(Array.from(details.omissions).sort(), [
    "artifact",
    "iframe",
    "truncated",
    "writing"
  ]);
  assert.match(text, /Document preview/);
  assert.deepEqual(ranges(text, details), []);
});

test("a rich document containing native formatted paragraphs preserves code and heading boundaries", (t) => {
  const { render, details } = fixture(
    t,
    `<div data-writing-block><div class="ProseMirror" contenteditable>
 <h2><button>Copy</button></h2><h2>Title</h2><p>Before <strong>this</strong></p><pre data-language="js"><code>  const message = "ok";</code></pre>
 <p>After <a href="https://example.org/ref?token=sample">source</a></p></div></div>`
  );
  const text = render();
  assert.equal(details.rich.length, 1);
  assert.equal(details.rich[0].kind, "writing");
  assert.match(text, /^## Title\n\nBefore \*\*this\*\*/);
  assert.match(text, /```js\n  const message = "ok";\n```/);
  assert.match(text, /After \[source\]\(https:\/\/example.org\/ref\)/);
  assert.doesNotMatch(text, /Copy|sample/);
});

test("long attachment inventories and pathological nesting retain bounded metadata", (t) => {
  const { render, details } = fixture(
    t,
    '<span data-filename="' +
      "X".repeat(1025) +
      '"></span>' +
      '<span data-filename="ref"></span>'.repeat(515) +
      "<div>".repeat(180) +
      "nested" +
      "</div>".repeat(180)
  );
  const text = render();
  assert.equal(details.attachments.length, 512);
  assert.ok(details.omissions.includes("truncated"));
  assert.ok(text.includes("X".repeat(1025)));
  assert.ok(!text.includes("nested"));
});

test("code surfaces work without pre and omit inaccessible editor bodies", (t) => {
  const { render, details } = fixture(
    t,
    `<div class="cm-editor" data-language="js"><button>Copy code</button>
 <div role="textbox" class="cm-content" contenteditable><div class="cm-line">    command()</div></div></div>
 <pre><div>Python</div><code hidden>private</code></pre>`
  );
  const text = render();
  assert.deepEqual(ranges(text, details), [["code", "```js\n    command()\n```"]]);
  assert.match(text, /Code unavailable/);
  assert.doesNotMatch(text, /private|Copy code|Python/);
  assert.deepEqual(Array.from(details.omissions), ["truncated"]);
});

test("hidden table cells and collapsed details cannot leak into a visible summary", (t) => {
  const { render, details } = fixture(
    t,
    `<details><summary>Visible summary</summary><p>excluded</p></details>
 <table><tr><th>Plan</th><th hidden>excluded</th></tr><tr hidden><td>excluded</td></tr><tr><td>Allowed</td></tr></table>`
  );
  const text = render();
  assert.match(text, /Visible summary/);
  assert.match(text, /\| Plan \|\n\| --- \|\n\| Allowed \|/);
  assert.doesNotMatch(text, /excluded/);
  assert.deepEqual(Array.from(details.omissions), ["unsupported"]);
});
