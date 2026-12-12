const test = require("node:test");
const assert = require("node:assert/strict");

const source = "https://chatgpt.com/c/example";
const done = {
  type: "done",
  provider: "chatgpt",
  url: source,
  title: "Synthetic conversation",
  source: "dom",
  strategy: "role-attributes",
  completeness: "unverified"
};

function listeners() {
  const handlers = new Set();
  return {
    addListener: (handler) => handlers.add(handler),
    removeListener: (handler) => handlers.delete(handler),
    emit: (event) => handlers.forEach((handler) => handler(event)),
    count: () => handlers.size
  };
}

function mockChrome(t, n, respond) {
  const tabs = Array.from({ length: n }, (_, id) => ({
    id,
    url: id === n - 1 ? source + "?token=sample#fragment" : "https://example.org/"
  }));
  const counts = { get: 0, inject: 0, connect: 0, sent: 0, received: 0, closed: 0 };
  const port = {
    onMessage: listeners(),
    onDisconnect: listeners(),
    postMessage(request) {
      counts.sent++;
      queueMicrotask(() =>
        respond(
          request,
          (event) => {
            counts.received++;
            port.onMessage.emit(event);
          },
          port
        )
      );
    },
    disconnect() {
      counts.closed++;
    }
  };
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: {
      runtime: {},
      tabs: {
        async get(id) {
          counts.get++;
          assert.equal(id, n - 1);
          return tabs[id];
        },
        query() {
          assert.fail("Unexpected enumeration");
        },
        sendMessage() {
          assert.fail("Unexpected message");
        },
        connect(id, options) {
          counts.connect++;
          assert.equal(id, n - 1);
          assert.deepEqual(options, { documentId: "fixture", name: "archive-capture-v2" });
          return port;
        }
      },
      scripting: {
        async executeScript(options) {
          counts.inject++;
          assert.deepEqual(options, {
            target: { tabId: n - 1, frameIds: [0] },
            files: ["content.js"],
            world: "ISOLATED"
          });
          return [{ documentId: "fixture" }];
        }
      }
    }
  });
  t.after(() => {
    delete globalThis.chrome;
    assert.equal(port.onDisconnect.count(), 0);
    assert.equal(port.onMessage.count(), 0);
    assert.equal(counts.closed, 1);
  });
  return counts;
}

for (const n of [1, 3000]) {
  test(`3,000 messages in a single document with ${n} simulated open tabs`, async (t) => {
    const { capture } = await import("../src/content/capture.ts");
    const counts = mockChrome(t, n, (request, emit) => {
      if (request.type === "start") {
        assert.deepEqual(request, { type: "start", url: source, limit: 0 });
        emit({ type: "progress", count: 3000 });
      }
      const start = request.start || 0;
      if (start === 3000) return emit({ ...done, count: 3000 });
      const rows = Array.from({ length: Math.min(256, 3000 - start) }, (_, i) => ({
        author: "You",
        content: `message ${i + start}`,
        arbitrary: "discard"
      }));
      emit({ type: "chunk", start, rows });
    });
    const progress = [];
    const result = await capture(n - 1, (x) => progress.push(x), new AbortController().signal);
    assert.deepEqual(progress, [3000]);
    assert.equal(result.messages.length, 3000);
    assert.deepEqual(result.messages[2999], { author: "You", content: "message 2999" });
    assert.deepEqual(counts, { get: 1, inject: 1, connect: 1, sent: 13, received: 14, closed: 1 });
  });
}

test("aborting a running capture disconnects the isolated port", async (t) => {
  const { capture } = await import("../src/content/capture.ts");
  const controller = new AbortController();
  mockChrome(t, 3000, () => controller.abort());
  await assert.rejects(
    capture(2999, () => {}, controller.signal),
    { name: "AbortError" }
  );
});

test("source navigation or lost content port rejects a partial stream", async (t) => {
  const { capture } = await import("../src/content/capture.ts");
  mockChrome(t, 1, (request, emit, port) => {
    if (request.type === "start")
      emit({ type: "chunk", rows: [{ author: "You", content: "demo" }], start: 0 });
    else port.onDisconnect.emit();
  });
  await assert.rejects(
    capture(0, () => {}, new AbortController().signal),
    /interrupted/
  );
});

for (const [name, event] of [
  ["missing chunk", { type: "chunk", start: 42, rows: [{ author: "You", content: "x" }] }],
  ["malformed data", { type: "chunk", start: 1, rows: [{ author: "You", content: 42 }] }],
  ["privileged request", { type: "publish", access: "forbidden" }],
  ["wrong URL", { ...done, url: "https://chatgpt.com/c/other", count: 1 }],
  ["unsupported completeness", { ...done, completeness: "complete", count: 1 }]
]) {
  test("invalid content event fails closed for " + name, async (t) => {
    const { capture } = await import("../src/content/capture.ts");
    mockChrome(t, 1, (request, emit) => {
      if (request.type === "start")
        emit({ type: "chunk", rows: [{ author: "You", content: "demo" }], start: 0 });
      else emit(event);
    });
    await assert.rejects(
      capture(0, () => {}, new AbortController().signal),
      /interrupted|Invalid/
    );
  });
}
