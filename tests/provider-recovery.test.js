const test = require("node:test");
const assert = require("node:assert/strict");
const { loadFixture } = require("./helpers/load-content-scripts");

const layouts = [
  ["chatgpt-project", "https://chatgpt.com/g/g-p-example-project/c/example", "ChatGPT"],
  ["claude-response", "https://claude.ai/chat/example", "Claude"],
  ["gemini-history", "https://gemini.google.com/u/2/app/example", "Gemini"],
  ["perplexity-group", "https://www.perplexity.ai/search/example", "Perplexity"]
];

function page(t, index = 0) {
  const [name, url] = layouts[index];
  const dom = loadFixture("tests/fixtures/" + name + "-layout.html", url);
  const { window } = dom;
  const { document, ChatArchive: app } = window;
  t.after(() => window.close());
  function read(options = {}) {
    return app.extractor.extractConversation(document, undefined, {
      scrollSpeed: 1,
      transcriptOnly: true,
      ...options
    });
  }
  return { dom, window, document, read };
}
const text = (result) => Array.from(result.messages, (row) => row.content);
function state(document, conversation, id = "__NEXT_DATA__") {
  const script = document.createElement("script");
  script.id = id;
  script.type = "application/json";
  script.textContent = JSON.stringify({ props: { pageProps: { conversation } } });
  document.head.append(script);
  return script;
}

for (const [index, [name, , assistant]] of layouts.entries()) {
  test(name + " recovers four mounted messages in order", async (t) => {
    const { read } = page(t, index);
    const attempts = [];
    const result = await read({ onAttempt: (event) => attempts.push(event) });
    assert.equal(result.source, "dom");
    assert.equal(result.strategyId, name.split("-")[0] + "-turns");
    assert.equal(result.completeness, "unverified");
    assert.deepEqual(
      Array.from(result.messages, (row) => row.author),
      ["You", assistant, "You", assistant]
    );
    assert.deepEqual(JSON.parse(JSON.stringify(attempts.at(-1))), {
      source: "dom",
      outcome: "found",
      count: 4
    });
    assert.doesNotMatch(JSON.stringify(attempts), /question|fixture|sample|example/);
    const visible = await read({ mode: "visible" });
    assert.equal(visible.completeness, "partial");
    assert.deepEqual(text(visible), text(result));
    if (index === 0) {
      assert.deepEqual(text(result), ["First question?", "Answer one.", "چرا؟", "۲"]);
      assert.deepEqual(
        Array.from(result.messages, (m) => m.id),
        ["a", "b", undefined, undefined]
      );
    }
    if (index === 1) assert.deepEqual(text(result), ["Explain this?", "One.\n\nTwo.", "?", "OK"]);
    if (index === 2) assert.deepEqual(text(result), ["Any news?", "Ready.", "Shorter?", "Y"]);
    if (index === 3) assert.equal(result.messages[1].content, "Yes [1](https://example.org/ref)");
  });
}

test("explicit DOM modes skip provider calls, state and page readers, and retry can skip just API", async (t) => {
  const { document, window, read } = page(t, 1);
  document.cookie = "lastActiveOrg=org";
  let calls = 0;
  window.fetch = async () => {
    calls++;
    throw Error("synthetic API failure");
  };
  const attempts = [];
  await read({ onAttempt: (event) => attempts.push(event) });
  assert.equal(calls, 1);
  assert.equal(attempts[0].outcome, "unavailable");
  for (const mode of ["dom", "visible"]) {
    const tried = [];
    const result = await read({ mode, onAttempt: (event) => tried.push(event.source) });
    assert.equal(result.messages.length, 4);
    assert.deepEqual(tried, ["dom"]);
  }
  await read({ skipApi: true });
  assert.equal(calls, 1);
  await assert.rejects(read({ mode: "unrecognized" }), /Unsupported capture mode/);
});

test("visible capture reads the mounted window once without touching scroll position", async (t) => {
  const { document, read } = page(t);
  const main = document.querySelector("main");
  let writes = 0;
  main.style.overflowY = "auto";
  Object.defineProperties(main, {
    scrollTop: { get: () => 200, set: () => writes++ },
    scrollHeight: { value: 3000 },
    clientHeight: { value: 600 }
  });
  const result = await read({ mode: "visible", messageLimit: 2 });
  assert.equal(writes, 0);
  assert.equal(result.completeness, "partial");
  assert.deepEqual(text(result), ["First question?", "Answer one."]);
});

test("new project layouts ignore stale answers, drafts, controls, hidden ancestors and unrelated cards", async (t) => {
  const { document, read } = page(t);
  document.body.innerHTML = `
    <nav><div data-turn="assistant">history</div></nav>
    <aside><div data-turn="user">search</div></aside>
    <main>
      <article>unrelated recommendation</article>
      <div role="dialog"><div data-turn="user">edit</div></div>
      <div data-chatgpt-search-unit-key="a:user" data-chatgpt-search-message-ids="a">ok</div>
      <div data-turn="assistant">
        <div aria-hidden="true"><div data-message-author-role="assistant">regenerated</div></div>
        <div data-message-author-role="assistant">new answer</div>
      </div>
      <div style="display:none"><div data-turn="assistant">other branch</div></div>
      <div data-turn="user" inert>hidden</div>
      <div role="tabpanel" data-state="inactive"><div data-turn="user">inactive</div></div>
      <div data-turn="assistant" style="visibility:hidden">hidden</div>
      <div data-chatgpt-composer><div data-turn="user">unsubmitted</div></div>
      <div data-chatgpt-search-unit-key="b:user">ok</div>
      <div data-chatgpt-search-unit-key="b:assistant"><span style="display:none">hidden</span>2</div>
    </main>`;
  const result = await read();
  assert.deepEqual(text(result), ["ok", "new answer", "ok", "2"]);
});

test("project data selects the active branch and ignores private context, stale leaves and SPA history", async (t) => {
  const { document, read, dom } = page(t);
  document.querySelector("main").replaceChildren();
  const turn = (parent, id, role, value, content_type = "text") => ({
    parent,
    message: { id, author: { role }, content: { content_type, parts: [value] } }
  });
  const mapping = {
    draft: turn("q", "draft", "assistant", "stale draft"),
    answer: turn("q", "answer", "assistant", "answer"),
    q: turn("settings", "q", "user", "question"),
    settings: turn(null, "settings", "user", "context", "user_editable_context")
  };
  state(document, { conversation_id: "example", current_node: "answer", mapping });
  const result = await read();
  assert.equal(result.source, "state");
  assert.equal(result.completeness, "branch");
  assert.deepEqual(text(result), ["question", "answer"]);
  document.querySelector("main").innerHTML =
    '<div data-turn="user">question</div><div data-turn="assistant">edited answer</div>';
  assert.deepEqual(text(await read()), ["question", "edited answer"]);
  dom.reconfigure({ url: "https://chatgpt.com/c/another" });
  document.querySelector("main").replaceChildren();
  assert.equal((await read()).messages.length, 0);
});

test("an already-injected adapter can retry a hydrated Gemini thread without stale state", async (t) => {
  const { document, read } = page(t, 2);
  const chat = document.querySelector("#chat-history");
  const rows = Array.from(chat.children);
  chat.replaceChildren();
  state(document, { conversationId: "other", turns: [{ query: "earlier", response: "answer" }] });
  assert.equal((await read()).messages.length, 0);
  chat.append(...rows);
  state(document, {
    conversationId: "example",
    turns: [
      { query: "Any news?", response: "Ready." },
      { query: "Shorter?", response: "stale answer" }
    ]
  });
  const retry = await read({ skipApi: true });
  assert.equal(retry.source, "dom");
  assert.deepEqual(text(retry), ["Any news?", "Ready.", "Shorter?", "Y"]);
});

test("Claude embedded conversation recovery requires a matching ID and excludes private thinking", async (t) => {
  const { document, read } = page(t, 1);
  document.querySelector("main").replaceChildren();
  const rows = [
    { uuid: "q", sender: "human", text: "prompt", parent_message_uuid: null },
    { uuid: "old", sender: "assistant", text: "old", parent_message_uuid: "q" },
    {
      uuid: "r",
      sender: "assistant",
      parent_message_uuid: "q",
      content: [
        { type: "thinking", thinking: "secret" },
        { type: "text", text: "reply" }
      ]
    }
  ];
  state(document, { uuid: "other", chat_messages: rows, current_leaf_message_uuid: "old" });
  assert.equal((await read()).messages.length, 0);
  state(document, { uuid: "example", chat_messages: rows, current_leaf_message_uuid: "r" });
  const result = await read({ skipApi: true });
  assert.equal(result.source, "state");
  assert.equal(result.strategyId, "claude-state");
  assert.equal(result.completeness, "unverified");
  assert.deepEqual(text(result), ["prompt", "reply"]);
  assert.equal((await read({ mode: "dom" })).messages.length, 0);
});

test("anonymous unrelated state and client bootstrap scripts are not transcripts", async (t) => {
  const { document, read } = page(t);
  document.querySelector("main").replaceChildren();
  const mapping = {
    a: { parent: null, message: { author: { role: "user" }, content: { parts: ["unrelated"] } } }
  };
  state(document, { mapping }, "unknown");
  state(document, { id: "example", current_node: "a", mapping }, "client-bootstrap");
  assert.equal((await read()).messages.length, 0);
});

test("Perplexity can recover a one-character answer without exporting a title as a prompt", async (t) => {
  const { document, read } = page(t, 3);
  document.querySelector("main").innerHTML =
    '<div class="prose">Y</div><aside><div class="prose">sidebar</div></aside>';
  const result = await read();
  assert.deepEqual(text(result), ["Y"]);
  assert.equal(result.messages[0].author, "Perplexity");
  document.querySelector("main").innerHTML = '<div class="prose">Y</div>';
  const fallback = await read();
  assert.equal(fallback.completeness, "partial");
  assert.deepEqual(text(fallback), ["Y"]);
});

test("explicit role shells loaded in overlapping windows remain in source order", async (t) => {
  const { document, read } = page(t);
  const main = document.querySelector("main");
  let offset = 600;
  main.style.overflowY = "auto";
  Object.defineProperties(main, {
    scrollTop: {
      get: () => offset,
      set: (value) => {
        offset = value;
        const start = Math.floor(offset / 100);
        main.innerHTML = Array.from(
          { length: 10 },
          (_, i) =>
            `<section data-testid="conversation-turn-${i}" data-turn="${i % 2 ? "assistant" : "user"}">${i >= start && i < start + 4 ? "row " + i : ""}</section>`
        ).join("");
      }
    },
    clientHeight: { value: 400 },
    scrollHeight: { value: 1000 }
  });
  main.scrollTop = 600;
  const result = await read({ mode: "dom" });
  assert.deepEqual(
    text(result),
    Array.from({ length: 10 }, (_, i) => "row " + i)
  );
  assert.equal(offset, 600);
  assert.equal(result.completeness, "partial");
});

test("Claude generic chat wrappers respect nested user roles and ignore inactive drafts", async (t) => {
  const { document, read } = page(t, 1);
  document.querySelector("main").innerHTML = `
    <div data-testid="chat-message"><div data-role="user">hi</div></div>
    <div class="inactive-branch"><div class="font-claude-response">abandoned</div></div>
    <div data-testid="chat-message"><div class="font-claude-response">hello</div></div>`;
  const result = await read({ mode: "dom" });
  assert.deepEqual(
    Array.from(result.messages, (row) => row.author),
    ["You", "Claude"]
  );
  assert.deepEqual(text(result), ["hi", "hello"]);
});

test("project camel-case state aliases require the same conversation ID", async (t) => {
  const { document, read } = page(t);
  document.querySelector("main").replaceChildren();
  const mapping = {
    a: { parent: null, message: { author: { role: "user" }, content: { parts: ["hi"] } } }
  };
  const first = state(document, { conversationId: "other", currentNode: "a", mapping });
  assert.equal((await read()).messages.length, 0);
  first.remove();
  state(document, { conversationId: "example", currentNode: "a", mapping });
  const result = await read();
  assert.equal(result.completeness, "branch");
  assert.deepEqual(text(result), ["hi"]);
});

test("one ordered traversal retains interleaved old and new markers across batch boundaries", async (t) => {
  const { document, read } = page(t);
  const main = document.querySelector("main");
  main.innerHTML = Array.from(
    { length: 140 },
    (_, i) =>
      `<article data-message-author-role="user">question ${i}</article>
     <div data-turn-key="${i}"><div data-chatgpt-search-unit-key="${i}:assistant">answer ${i}<span class="sr-only">control</span><span class="inactive">stale</span></div></div>
     <div contenteditable="plaintext-only"><span data-user-message-bubble="true">draft</span></div>
     <div class="inactive-branch"><div data-role="assistant">stale</div></div>`
  ).join("");
  const result = await read({ mode: "visible" });
  assert.equal(result.strategyId, "combined");
  assert.deepEqual(
    text(result),
    Array.from({ length: 140 }, (_, i) => ["question " + i, "answer " + i]).flat()
  );
});

test("Claude keeps generic reply articles with transcript markup beside explicit user turns", async (t) => {
  const { document, read } = page(t, 1);
  document.querySelector("main").innerHTML =
    '<div data-testid="user-message">question</div><article><div class="prose">reply</div></article><article>Related stories</article>';
  const result = await read();
  assert.deepEqual(text(result), ["question", "reply"]);
  assert.equal(result.messages[1].author, "Claude");
});

test("Perplexity query headings retain short Markdown answers", async (t) => {
  const { document, read } = page(t, 3);
  document.querySelector("main").innerHTML =
    '<h1 class="group/query">q?</h1><div class="markdown">response</div>';
  const result = await read();
  assert.deepEqual(text(result), ["# q?", "response"]);
  assert.equal(result.messages[1].author, "Perplexity");
});

test("a hidden nested role cannot suppress the visible text of a regenerated turn", async (t) => {
  const { document, read } = page(t);
  document.querySelector("main").innerHTML =
    '<div data-turn="assistant"><div hidden data-message-author-role="assistant">old</div><div>current</div></div>';
  const result = await read();
  assert.deepEqual(text(result), ["current"]);
  assert.equal(result.messages[0].author, "ChatGPT");
});

test("a stable long list with an ordinal gap stays partial without duplicating windows", async (t) => {
  const { document, read } = page(t);
  const main = document.querySelector("main");
  main.style.overflowY = "auto";
  main.innerHTML = Array.from(
    { length: 120 },
    (_, i) =>
      '<article data-message-author-role="user" aria-posinset="' +
      (i + (i < 60 ? 1 : 2)) +
      '">row ' +
      i +
      "</article>"
  ).join("");
  let offset = 4000;
  let moves = 0;
  Object.defineProperties(main, {
    scrollTop: {
      get: () => offset,
      set: (value) => {
        moves++;
        offset = value;
      }
    },
    clientHeight: { value: 400 },
    scrollHeight: { value: 4400 }
  });
  const result = await read({ mode: "dom" });
  assert.equal(result.completeness, "partial");
  assert.deepEqual(
    text(result),
    Array.from({ length: 120 }, (_, i) => "row " + i)
  );
  assert.ok(moves <= 6);
  assert.equal(offset, 4000);
});
