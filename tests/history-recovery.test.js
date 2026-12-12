const test = require("node:test");
const assert = require("node:assert/strict");
const { loadFixture } = require("./helpers/load-content-scripts");

function fixture(t) {
  const { window } = loadFixture(
    "tests/fixtures/chatgpt-project-layout.html",
    "https://chatgpt.com/g/g-p-example/c/thread"
  );
  const { document, ChatArchive: app } = window;
  t.after(() => window.close());
  const main = document.querySelector("main");
  main.replaceChildren();
  return {
    window,
    document,
    app,
    main,
    read: (options = {}, control) =>
      app.extractor.extractConversation(document, control, {
        mode: "dom",
        scrollSpeed: 1,
        ...options
      })
  };
}

function scroller(element, height, initial, render) {
  let top = initial;
  element.style.overflowY = "auto";
  Object.defineProperties(element, {
    scrollTop: {
      get: () => top,
      set: (y) => {
        top = y;
        render?.(y);
      }
    },
    clientHeight: { value: 400 },
    scrollHeight: { get: () => (typeof height === "function" ? height() : height) }
  });
}
const body = (i) => (i === 1 ? "شروع first" : i === 30 ? "پایان last" : i % 3 ? "OK" : "؟");
const turn = (i, aria = false) =>
  '<article data-message-author-role="' +
  (i % 2 ? "user" : "assistant") +
  '" data-message-id="m' +
  i +
  '"' +
  (aria ? ' aria-posinset="' + i + '" aria-setsize="30"' : "") +
  ">" +
  body(i) +
  "</article>";
const range = (start, end, aria = false) =>
  Array.from({ length: end - start + 1 }, (_, i) => turn(start + i, aria)).join("");
function completeOrder(result) {
  const messages = Array.from(result.messages, (m) => [m.id, m.author, m.content]);
  assert.equal(messages.length, 30);
  assert.deepEqual(messages[0], ["m1", "You", "شروع first"]);
  assert.deepEqual(messages.at(-1), ["m30", "ChatGPT", "پایان last"]);
  assert.deepEqual(
    messages,
    Array.from({ length: 30 }, (_, index) => [
      "m" + (index + 1),
      index % 2 ? "ChatGPT" : "You",
      body(index + 1)
    ])
  );
}

for (const count of [4, 6]) {
  test(
    "delayed Project history recovers 30 ordered turns from a mounted tail of " + count,
    async (t) => {
      const { window, main, read } = fixture(t);
      let oldest = 31 - count;
      let pending = false;
      main.innerHTML = range(oldest, 30);
      scroller(
        main,
        () => 100 * (31 - oldest) + 300,
        100 * count - 100,
        (y) => {
          if (y !== 0 || pending || oldest === 1) return;
          pending = true;
          window.setTimeout(() => {
            const next = Math.max(1, oldest - 8);
            main.insertAdjacentHTML("afterbegin", range(next, oldest - 1));
            main.scrollTop = (oldest - next) * 100;
            oldest = next;
            pending = false;
          }, 60);
        }
      );
      const result = await read();
      completeOrder(result);
      assert.equal(result.completeness, "unverified");
      assert.equal(result.startVerified, false);
      assert.equal(result.expected, undefined);
    }
  );
}

test("a persistent last message does not suppress recovery of intermediate virtualized rows", async (t) => {
  const { main, read } = fixture(t);
  main.innerHTML = "<section></section>" + turn(30);
  const recycled = main.firstChild;
  const pinned = main.lastChild;
  scroller(main, 3000, 2600, (y) => {
    const first = Math.min(25, 1 + Math.floor(y / 100));
    recycled.innerHTML = range(first, first + 4);
  });
  main.scrollTop = 2600;
  const result = await read();
  assert.equal(main.lastChild, pinned);
  completeOrder(result);
  assert.equal(main.scrollTop, 2600);
  assert.equal(result.completeness, "unverified");
});

test("nearest independently scrolling subsection does not capture only the first turn", async (t) => {
  const { app, document, main, read } = fixture(t);
  main.innerHTML = "<section>" + turn(25, true) + "</section>" + range(26, 30, true);
  let wrongMoves = 0;
  scroller(main.firstChild, 2000, 500, () => wrongMoves++);
  scroller(main, 3000, 2600, (y) => {
    const first = Math.min(25, 1 + Math.floor(y / 100));
    main.innerHTML = range(first, first + 5, true);
  });
  assert.equal(app.utils.getBestScroller(document, app.platforms.findAdapter("chatgpt.com")), main);
  const result = await read();
  completeOrder(result);
  assert.equal(result.expected, 30);
  assert.equal(result.startVerified, true);
  assert.equal(result.completeness, "unverified");
  assert.equal(wrongMoves, 0);
});

test("unrecoverable ordinal tail reports missing start and provider count", async (t) => {
  const { main, read } = fixture(t);
  main.innerHTML = range(25, 30, true);
  const result = await read();
  assert.equal(result.expected, 30);
  assert.equal(result.startVerified, false);
  assert.equal(result.tail, true);
  assert.equal(result.completeness, "partial");
  assert.deepEqual(
    Array.from(result.messages, (m) => m.id),
    ["m25", "m26", "m27", "m28", "m29", "m30"]
  );
});

test("unanchored identical prompts in different virtual windows are retained as ambiguous", async (t) => {
  const { main, read } = fixture(t);
  const pair =
    '<article data-message-author-role="user">again</article><article data-message-author-role="assistant">OK</article>';
  main.innerHTML = pair;
  let previous = 300;
  scroller(main, 700, 300, (y) => {
    if (y !== previous) main.innerHTML = pair;
    previous = y;
  });
  const result = await read();
  assert.equal(result.completeness, "partial");
  assert.deepEqual(
    Array.from(result.messages, (m) => m.content),
    ["again", "OK", "again", "OK"]
  );
});

test("cancellation during pagination does not wait for the full history deadline", async (t) => {
  const { main, app, read, window } = fixture(t);
  const control = app.extractor.createStopController();
  main.innerHTML = range(25, 30, true);
  main.setAttribute("aria-busy", "true");
  scroller(main, 3000, 2600);
  window.setTimeout(() => {
    control.stopRequested = true;
    control.controller.abort();
  }, 20);
  const start = Date.now();
  const result = await read({ scrollSpeed: 500 }, control);
  assert.equal(result.completeness, "partial");
  assert.ok(Date.now() - start < 500);
  assert.equal(main.scrollTop, 2600);
});

function embedded(thread, oldest) {
  const mapping = {};
  for (let i = oldest; i <= 30; i++)
    mapping["m" + i] = {
      parent: i === oldest ? null : "m" + (i - 1),
      message: {
        id: "m" + i,
        author: { role: i % 2 ? "user" : "assistant" },
        content: { parts: [body(i)] },
        create_time: 1700000000 + i,
        metadata: { model_slug: "test-" + i }
      }
    };
  thread.window.__STATE__ = {
    conversation: {
      conversation_id: "thread",
      current_node: "m30",
      create_time: 1700000000,
      mapping
    }
  };
}

test("structured ancestry contradicted by ordinal evidence falls back to the full DOM", async (t) => {
  const thread = fixture(t);
  const { main, read } = thread;
  embedded(thread, 25);
  main.innerHTML = range(25, 30, true);
  scroller(main, 3000, 2600, (y) => {
    const first = Math.min(25, 1 + Math.floor(y / 100));
    main.innerHTML = range(first, first + 5, true);
  });
  const stages = [];
  const result = await read({ mode: "auto", onStage: (stage) => stages.push(stage) });
  completeOrder(result);
  assert.equal(result.source, "dom");
  assert.equal(result.completeness, "unverified");
  assert.equal(result.expected, 30);
  assert.equal(result.createdAt, "2023-11-14T22:13:20.000Z");
  assert.equal(result.messages[29].model, "test-30");
  assert.equal(result.messages[0].model, undefined);
  assert.equal(result.messages[0].timestamp, undefined);
  assert.deepEqual(stages, ["history", "older", "rich", "metadata", "validate"]);
});

test("matching message IDs keep the full structured branch despite collapsed rendered text", async (t) => {
  const thread = fixture(t);
  const { main, read } = thread;
  embedded(thread, 1);
  main.innerHTML = range(25, 30, true);
  main.lastChild.textContent = "collapsed";
  const result = await read({ mode: "auto" });
  completeOrder(result);
  assert.equal(result.source, "state");
  assert.equal(result.completeness, "branch");
  assert.equal(result.historyPartial, false);
  const limited = await read({ mode: "auto", messageLimit: 6 });
  assert.equal(limited.historyPartial, true);
  assert.equal(limited.expected, 30);
  assert.equal(limited.completeness, "partial");
  assert.deepEqual(
    Array.from(limited.messages, (m) => m.id),
    ["m1", "m2", "m3", "m4", "m5", "m6"]
  );
});

test("mounted per-message metadata excludes UI selection and user model hints", async (t) => {
  const { main, read } = fixture(t);
  main.innerHTML =
    '<header data-model="other">Do not inherit</header><article data-message-author-role="user" data-message-id="u" data-model="selected" data-message-timestamp="1700000000.000123">hi</article><article data-message-author-role="assistant" data-parent-message-id="u" data-model="observed"><time datetime="2024-01-01T04:30:00.123400+04:30"></time>answer</article>';
  const result = await read();
  assert.equal(result.messages[0].model, undefined);
  assert.equal(result.messages[0].timestamp, "2023-11-14T22:13:20.000123Z");
  assert.equal(result.messages[1].timestamp, "2024-01-01T00:00:00.123400Z");
  assert.equal(result.messages[1].model, "observed");
  assert.equal(result.messages[1].parentId, "u");
});

test("conflicting reported set sizes cannot provide a fabricated expected count", async (t) => {
  const { main, read } = fixture(t);
  main.innerHTML = range(1, 3, true);
  main.firstChild.setAttribute("aria-setsize", "300");
  const result = await read();
  assert.equal(result.expected, undefined);
  assert.equal(result.historyPartial, true);
});

test("initially non-overflowing scroller with a pending history signal is revisited", async (t) => {
  const { main, window, read } = fixture(t);
  main.setAttribute("data-has-more", "true");
  main.innerHTML = range(27, 30);
  scroller(main, () => main.children.length * 100, 0);
  window.setTimeout(() => {
    main.insertAdjacentHTML("afterbegin", range(1, 26));
    main.removeAttribute("data-has-more");
  }, 50);
  const result = await read();
  completeOrder(result);
  assert.equal(result.completeness, "unverified");
});

test("outer virtual shells preserve ordinal evidence when inner role nodes have their own test IDs", async (t) => {
  const { main, read } = fixture(t);
  main.innerHTML = Array.from({ length: 6 }, (_, index) => {
    const i = index + 25;
    return (
      '<section data-testid="conversation-turn-' +
      i +
      '" aria-posinset="' +
      i +
      '" aria-setsize="30">' +
      turn(i).replace("<article", '<article data-testid="message"') +
      "</section>"
    );
  }).join("");
  const result = await read();
  assert.equal(result.tail, true);
  assert.equal(result.expected, 30);
  assert.equal(result.completeness, "partial");
  assert.deepEqual(
    Array.from(result.messages, (m) => m.id),
    ["m25", "m26", "m27", "m28", "m29", "m30"]
  );
});

test("a missing initial endpoint prevents a stuck virtual list from reporting success", async (t) => {
  const { main, read } = fixture(t);
  main.innerHTML = range(25, 30);
  scroller(main, 3000, 2600, (y) => {
    if (y === 0) main.innerHTML = range(1, 6);
  });
  const result = await read();
  assert.equal(result.historyPartial, true);
  assert.equal(result.expected, undefined);
  assert.deepEqual(
    Array.from(result.messages, (m) => m.id),
    ["m1", "m2", "m3", "m4", "m5", "m6"]
  );
});

test("the DOM path rejects oversized rows before building an unbounded timeline", async (t) => {
  const { main, read } = fixture(t);
  main.innerHTML = turn(1);
  main.firstChild.textContent = "x".repeat(8 * 1024 * 1024 + 1);
  await assert.rejects(read(), /size limit/);
});

test("an embedded local dictionary describing only the six mounted rows cannot short-circuit older page loading", async (t) => {
  const thread = fixture(t);
  const { main, read } = thread;
  embedded(thread, 25);
  main.innerHTML = range(25, 30);
  scroller(main, 3000, 2600, (y) => {
    const first = Math.min(25, 1 + Math.floor(y / 100));
    main.innerHTML = range(first, first + 5);
  });
  const result = await read({ mode: "auto" });
  completeOrder(result);
  assert.equal(result.source, "dom");
  assert.equal(result.expected, undefined);
  assert.equal(result.completeness, "unverified");
});

test("production waits recover an unannounced history prepend after 450 ms", async (t) => {
  const { main, read, window } = fixture(t);
  main.innerHTML = range(25, 30);
  let page;
  scroller(
    main,
    () => main.children.length * 100,
    200,
    (y) => {
      if (y || page) return;
      page = window.setTimeout(() => {
        main.insertAdjacentHTML("afterbegin", range(1, 24));
      }, 450);
    }
  );
  const result = await read({ scrollSpeed: undefined });
  completeOrder(result);
  assert.equal(result.completeness, "unverified");
});

test("returning to an already top-aligned tail fires one real scroll transition", async (t) => {
  const { main, read } = fixture(t);
  main.innerHTML = range(25, 30);
  let before = 0;
  scroller(main, 3000, 0, (y) => {
    if (y === 0 && before > 0) main.innerHTML = range(1, 30);
    before = y;
  });
  const result = await read();
  completeOrder(result);
  assert.equal(main.scrollTop, 0);
});

test("late final virtual window is awaited when the original endpoint is missing", async (t) => {
  const { main, read, window } = fixture(t);
  main.innerHTML = range(25, 30);
  scroller(main, 3000, 2600, (y) => {
    const start = Math.min(25, 1 + Math.floor(y / 110));
    const show = () => {
      main.innerHTML = y === 2600 ? range(25, 30) : range(start, start + 5);
    };
    if (y === 2600) window.setTimeout(show, 45);
    else show();
  });
  const result = await read();
  completeOrder(result);
  assert.equal(result.completeness, "unverified");
});

test("a local state slice identical to the mounted six turns cannot certify its own beginning", async (t) => {
  const thread = fixture(t);
  embedded(thread, 25);
  thread.main.innerHTML = range(25, 30);
  const result = await thread.read({ mode: "auto" });
  assert.deepEqual(
    Array.from(result.messages, (row) => row.id),
    ["m25", "m26", "m27", "m28", "m29", "m30"]
  );
  assert.equal(result.completeness, "unverified");
  assert.equal(result.startVerified, false);
  assert.equal(result.expected, undefined);
});
