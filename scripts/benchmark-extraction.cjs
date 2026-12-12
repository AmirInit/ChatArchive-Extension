const { createRequire } = require("node:module");
const { loadFixture } = createRequire(process.cwd() + "/package.json")(
  "./tests/helpers/load-content-scripts"
);
const count = Number(process.argv[2] || 3000);
const { window } = loadFixture("tests/fixtures/chatgpt.html", "https://chatgpt.com/c/benchmark");
const { document, ChatArchive } = window;
document.querySelector("main").innerHTML = Array.from(
  { length: count },
  (_, i) =>
    `<article data-message-author-role="${i % 2 ? "assistant" : "user"}" data-testid="conversation-turn-${i}"><div class="prose">Row ${i} ${"a".repeat(1024)}</div></article>`
).join("");
const adapter = ChatArchive.platforms.findAdapter(window.location.hostname);
global.gc?.();
const begin = process.memoryUsage().heapUsed;
const start = performance.now();
const messages = ChatArchive.extractor.pickBestExtraction(document, adapter).messages;
const elapsed = performance.now() - start;
const heapDelta = process.memoryUsage().heapUsed - begin;
const serialize = performance.now();
const json = JSON.stringify(messages);
const serializationMs = Math.round(performance.now() - serialize);
const bytes = Buffer.byteLength(json);
// The DOM, returned messages and serialized data remain reachable. A second
// collection distinguishes live heap from allocations awaiting collection.
global.gc?.();
const heapAfterGC = global.gc ? process.memoryUsage().heapUsed : null;
console.log({
  node: process.version,
  count,
  actual: messages.length,
  extractionMs: Math.round(elapsed),
  serializationMs,
  bytes,
  heapBefore: begin,
  heapAfterGC,
  heapDelta
});
if (json.length === 0 || messages.length !== count) throw Error("Message count mismatch");
window.close();
