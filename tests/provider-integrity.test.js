const test = require("node:test");
const assert = require("node:assert/strict");
const { loadFixture } = require("./helpers/load-content-scripts");

function fixture(t, url = "https://chatgpt.com/c/example", name = "chatgpt") {
  const { window } = loadFixture(`tests/fixtures/${name}.html`, url);
  t.after(() => window.close());
  const { document, ChatArchive: app } = window;
  return {
    window,
    document,
    app,
    capture: (options = {}, control) =>
      app.extractor.extractConversation(document, control, {
        transcriptOnly: true,
        scrollSpeed: 1,
        ...options
      })
  };
}

test("extension registry and content adapters agree on exact HTTPS origins and paths", async (t) => {
  const { app } = fixture(t);
  const { PLATFORMS, detectPlatform } = await import("../src/core/platforms.ts");
  const find = (url) => {
    const { hostname, pathname } = new URL(url);
    return app.platforms.findAdapter(hostname, pathname);
  };
  assert.equal(PLATFORMS.length, app.platforms.adapters.length);
  for (const { id, hosts } of PLATFORMS) {
    for (const host of hosts) {
      const url = "https://" + host + "/example";
      assert.equal(find(url)?.id, id);
      assert.equal(detectPlatform(url)?.id, id);
    }
  }
  for (const url of [
    "https://notperplexity.ai/",
    "https://chatgpt.com.invalid/c/2",
    "https://bing.com/chatter",
    "https://huggingface.co/models",
    "https://fake.claude.ai/"
  ]) {
    assert.equal(detectPlatform(url), null);
    assert.equal(find(url), null);
  }
  for (const url of ["http://chatgpt.com", "https://claude.ai:9999/chat/a", "data:text/plain,x"]) {
    assert.equal(detectPlatform(url), null);
    await assert.rejects(fixture(t, url).capture(), /Unsupported/);
  }
});

test("nested role wrappers, repeated turns, short text and shared prefixes retain source order", async (t) => {
  const { document, capture } = fixture(t);
  const expected = [
    "ok",
    "hello",
    "hello",
    "You can",
    "Young",
    "x".repeat(160) + "b",
    "x".repeat(160) + "c"
  ];
  document.querySelector("main").innerHTML = expected
    .map(
      (text, i) =>
        `<article data-testid="conversation-turn-${i}"><div data-message-author-role="user">
      <div class="prose">${text}</div></div></article>`
    )
    .join("");
  const result = await capture();
  assert.equal(result.completeness, "unverified");
  assert.deepEqual(
    Array.from(result.messages, (m) => m.content),
    expected
  );
});

test("markup retains code, indentation, math, escaped table cells, and safe references", async (t) => {
  const { document, capture } = fixture(t);
  document.querySelector("main").innerHTML = `
    <article data-message-author-role="assistant" data-message-id="msg1" data-message-model-slug="test">
      <p>Mixed زبان چت and camelCase</p>
      <pre><code class="language-python">if True:
    print("ok")</code></pre>
      <span class="katex"><math><annotation encoding="application/x-tex">x^2</annotation></math><span>x2</span></span>
      <table><tr><th>One</th><th>Two</th></tr><tr><td>1|2</td><td>3</td></tr></table>
      <a href="https://example.org/p?token=sample">1</a><a href="javascript:noop()">Unsafe</a>
      <img src="https://example.org/invisible" alt="image caption">
      <span data-filename="notes.txt"></span>
      <script>ignored()</script><button>Copy code</button></article>`;
  const result = await capture();
  const [{ content, id, model }] = result.messages;
  assert.equal(id, "msg1");
  assert.equal(model, "test");
  assert.match(content, /زبان چت and camelCase/);
  assert.match(content, /```python\nif True:\n    print\("ok"\)\n```/);
  assert.match(content, /\$x\^2\$/);
  assert.match(content, /\| --- \| --- \|\n\| 1\\\|2 \| 3 \|/);
  assert.match(content, /\[1\]\(https:\/\/example.org\/p\)/);
  assert.match(content, /\[Image: image caption\]/);
  assert.match(content, /\[File: notes.txt\]/);
  assert.doesNotMatch(content, /token|javascript|Copy code|ignored|invisible/);
});

test("ChatGPT state selects parent ancestry and excludes unrelated and hidden data", async (t) => {
  const { window, document, capture } = fixture(t);
  document.querySelector("main").replaceChildren();
  const message = (id, role, text, parent) => ({
    parent,
    message: {
      id,
      author: { role },
      content: { parts: [text] },
      create_time: 1700000000,
      metadata: { model_slug: "fixture" }
    }
  });
  window.__STATE__ = {
    conversation: {
      id: "example",
      current_node: "b",
      title: "Selected",
      mapping: {
        c: message("c", "assistant", "stale branch", "a"),
        b: message("b", "assistant", "second", "a"),
        a: message("a", "user", "first", "root"),
        root: { parent: null }
      }
    },
    recent: [message("d", "user", "private", "root")]
  };
  const result = await capture();
  assert.equal(result.completeness, "branch");
  assert.deepEqual(
    Array.from(result.messages, (m) => m.content),
    ["first", "second"]
  );
  assert.equal(result.messages[1].parentId, "a");
  assert.equal(result.messages[1].timestamp, "2023-11-14T22:13:20.000Z");
  window.__STATE__.conversation.mapping.b.message.metadata.finish_details = { type: "length" };
  assert.equal((await capture()).completeness, "partial");
  window.__STATE__.conversation.mapping.b.parent = "b";
  assert.equal((await capture()).messages.length, 0);
  window.__STATE__.conversation.id = "not-this-chat";
  assert.equal((await capture()).messages.length, 0);
});

test("Gemini state ignores history messages and unrelated conversation IDs", async (t) => {
  const { window, document, capture } = fixture(
    t,
    "https://gemini.google.com/app/current",
    "gemini"
  );
  window.__STATE__ = {
    conversation: { conversationId: "other", turns: [{ query: "other", response: "secret" }] },
    history: [{ conversationId: "other", query: "secret" }]
  };
  const result = await capture();
  assert.equal(result.source, "dom");
  assert.equal(result.messages.length, 4);
  assert.doesNotMatch(JSON.stringify(result.messages), /secret/);
  document.querySelector(".conversation-container").replaceChildren();
  window.__STATE__.conversation = {
    conversationId: "current",
    turns: [
      { query: "again", response: "ok" },
      { query: "again", response: "ok" }
    ]
  };
  const selected = await capture();
  assert.equal(selected.source, "state");
  assert.equal(selected.messages.length, 4);
});

test("Claude enforces same-origin requests and linked branch selection without raw thinking", async (t) => {
  const { window, document, capture } = fixture(t, "https://claude.ai/chat/demo", "claude");
  document.cookie = "lastActiveOrg=org";
  window.fetch = async (url, options) => {
    assert.equal(new URL(url).origin, "https://claude.ai");
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.referrerPolicy, "no-referrer");
    return {
      ok: true,
      json: async () => ({
        uuid: "demo",
        name: "Branch",
        current_leaf_message_uuid: "b",
        chat_messages: [
          { uuid: "c", parent_message_uuid: "a", sender: "assistant", text: "other branch" },
          { uuid: "a", parent_message_uuid: null, sender: "human", text: "prompt" },
          {
            uuid: "b",
            parent_message_uuid: "a",
            sender: "assistant",
            content: [
              { type: "thinking", thinking: "private thought", summary: "visible summary" },
              { type: "text", text: "answer" }
            ]
          }
        ]
      })
    };
  };
  const result = await capture();
  assert.equal(result.completeness, "branch");
  assert.deepEqual(
    Array.from(result.messages, (m) => m.content),
    ["prompt", "visible summary\n\nanswer"]
  );
  document.cookie = "lastActiveOrg=../invalid";
  window.fetch = () => {
    throw Error("do not log this");
  };
  const fallback = await capture();
  assert.equal(fallback.source, "dom");
  assert.doesNotMatch(JSON.stringify(fallback.diagnostics), /do not log|lastActiveOrg|invalid/);
});

test("Perplexity captures multi-turn DOM before single-page fallback and never uses a title as a prompt", async (t) => {
  const url = "https://www.perplexity.ai/search/example";
  const { capture } = fixture(t, url, "perplexity");
  const thread = await capture();
  assert.equal(thread.messages.length, 4);
  assert.equal(thread.completeness, "unverified");
  const page = await fixture(t, url, "perplexity-page").capture();
  assert.equal(page.completeness, "partial");
  assert.equal(page.messages.length, 1);
  assert.equal(page.messages[0].author, "Perplexity");
});

test("selector fixtures for secondary and experimental adapters", async (t) => {
  const examples = [
    [
      "chat.qwen.ai",
      '<div class="chat-content-item-user">prompt</div><div class="chat-content-item-assistant">reply</div>'
    ],
    [
      "kimi.com",
      '<div class="segment-user">prompt</div><div class="segment-assistant">reply</div>'
    ],
    ["chat.mistral.ai", '<div class="bg-subtle">prompt</div><div class="prose">reply</div>'],
    [
      "huggingface.co/chat",
      '<div data-message-role="user">prompt</div><div data-message-role="assistant">reply</div>'
    ],
    ["meta.ai", '<div data-turn="user">prompt</div><div data-turn="assistant">reply</div>'],
    [
      "poe.com",
      '<div class="Message_humanMessageBubble">prompt</div><div class="Message_botMessageBubble">reply</div>'
    ],
    [
      "phind.com",
      '<div aria-label="User Message">prompt</div><div aria-label="Phind Response">reply</div>'
    ],
    [
      "you.com",
      '<div data-testid="youchat-user-query">prompt</div><div data-testid="youchat-answer">reply</div>'
    ]
  ];
  for (const [site, html] of examples) {
    const { document, capture } = fixture(t, "https://" + site + "/demo");
    document.querySelector("main").innerHTML = html;
    const result = await capture();
    assert.deepEqual(
      Array.from(result.messages, (m) => m.author),
      ["You", result.adapter.assistantLabel],
      site
    );
    assert.equal(result.completeness, "unverified");
  }
});

test("overlapping recycled DOM windows preserve order and restore the original scroll offset", async (t) => {
  const { document, capture } = fixture(t);
  const main = document.querySelector("main");
  let scroll = 600;
  main.style.overflowY = "auto";
  Object.defineProperties(main, {
    scrollTop: {
      get: () => scroll,
      set: (n) => {
        scroll = n;
        const start = Math.floor(n / 100);
        main.innerHTML = Array.from(
          { length: 4 },
          (_, i) =>
            `<article aria-posinset="${start + i + 1}" aria-setsize="10" data-message-author-role="user" data-message-id="r${start + i}">same</article>`
        ).join("");
      }
    },
    clientHeight: { value: 400 },
    scrollHeight: { value: 1000 }
  });
  main.scrollTop = 600;
  const counts = [];
  const result = await capture({ onProgress: ({ messageCount }) => counts.push(messageCount) });
  assert.equal(result.completeness, "unverified");
  assert.deepEqual(
    Array.from(result.messages, (m) => m.id),
    Array.from({ length: 10 }, (_, i) => "r" + i)
  );
  assert.deepEqual(counts, [4, 7, 10]);
  assert.equal(main.scrollTop, 600);
  const limited = await capture({ messageLimit: 5 });
  assert.equal(limited.messages.length, 5);
  assert.equal(limited.completeness, "partial");
});

test("gap, streaming and interrupted snapshots cannot be marked complete", async (t) => {
  const { document, capture, app } = fixture(t);
  const main = document.querySelector("main");
  main.children[1].remove();
  assert.equal((await capture()).completeness, "partial");
  main.innerHTML =
    '<article data-message-author-role="assistant" data-is-streaming="true">reply</article>';
  assert.equal((await capture()).completeness, "partial");
  main.innerHTML = Array.from(
    { length: 300 },
    (_, i) => `<article data-message-author-role="user">${i}</article>`
  ).join("");
  const control = app.extractor.createStopController();
  const stopped = await capture(
    {
      onProgress: () => {
        control.stopRequested = true;
      }
    },
    control
  );
  assert.equal(stopped.completeness, "partial");
  assert.ok(stopped.messages.length > 0 && stopped.messages.length < 300);
});

test("legacy export sanitizes source URLs and escapes spreadsheet formulas", (t) => {
  const { app } = fixture(t, "https://chatgpt.com/c/example?token=sample#fragment");
  const adapter = app.platforms.findAdapter("chatgpt.com");
  const payload = app.exporters.buildExportPayload(
    "csv",
    adapter,
    [{ author: "You", content: "=10+2" }],
    { includeMetadata: true }
  );
  assert.doesNotMatch(payload.content, /token|fragment/);
  assert.match(payload.content, /'=10\+2/);
});
