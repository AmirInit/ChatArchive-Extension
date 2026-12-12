// Deterministic generated data. Never load a provider page or personal archive.
import { compressedLocal } from "../src/archive/compress.ts";
import { normalize, markdown } from "../src/archive/model.ts";
import { zipFiles } from "../src/archive/zip.ts";
let seed = 1729;
const random = () => (seed = (1664525 * seed + 1013904223) >>> 0);
const word = () => words[Math.floor((random() / 2 ** 32) * words.length)];
const words =
  "زمان داده گفت‌وگو آماده است بررسی ذخیره example verify source chrome project memory random tree state read scan tool input output branch fix update cancel model date export Unicode issue before after title change result API archive saved current Markdown confirm".split(
    " "
  );
const paragraph = () => Array.from({ length: 14 }, word).join(" ");
const messages = [];
for (let i = 1; i <= 20; i++) {
  messages.push({ author: "You", content: paragraph() });
  if (i <= 16)
    messages.push({
      author: "tool",
      content: Array.from({ length: 232 }, (_, row) =>
        [row, random().toString(16), word(), paragraph()].join(" ")
      ).join("\n")
    });
  const body =
    Array.from({ length: i <= 8 ? 150 : 20 }, paragraph).join("\n") +
    "\n```js\n  return 42;\n```\n";
  messages.push({
    author: "ChatGPT",
    content: body,
    rich: i <= 8 ? [{ kind: "writing", start: 0, end: body.length }] : []
  });
}
const capture = {
  title: "Synthetic project",
  url: "https://chatgpt.com/c/benchmark",
  provider: "chatgpt",
  strategy: "chatgpt-api",
  source: "api",
  branchVerified: true,
  completeness: "branch",
  messages
};
const source = (includeTools) =>
  normalize(
    capture,
    { title: capture.title, selected: new Set(messages.keys()), includeTools },
    new Date(0)
  );
const c = await source(true),
  filtered = await source(false);
const text = Buffer.from(markdown(c));
const size = 559855;
let end = size;
while ((text[end] & 192) === 128) end--;
const sample = text.subarray(0, end).toString() + "\n".repeat(size - end);
if (Buffer.byteLength(sample) !== size) throw Error("Sample size changed");
console.log(process.version, "synthetic 56-turn input · 40 without tools");
for (const [name, work] of [
  ["Markdown sample", (opts) => zipFiles({ "conversation.md": sample }, opts)],
  ["Markdown + metadata", (opts) => compressedLocal(c, "md", true, [], opts)],
  ["Both + metadata", (opts) => compressedLocal(c, "both", true, [], opts)],
  ["Both without tools + metadata", (opts) => compressedLocal(filtered, "both", true, [], opts)]
]) {
  let before, after;
  const trials = [];
  for (let i = 0; i < 4; i++) {
    global.gc?.();
    const start = performance.now();
    const zip = await work({
      progress: (_, total) => {
        before = total;
      }
    });
    after = zip.length;
    if (i) trials.push(performance.now() - start);
  }
  console.log(
    name,
    before,
    after,
    ((1 - after / before) * 100).toFixed(1) + "% saved",
    trials.sort((a, b) => a - b)[1].toFixed(1) + " ms median"
  );
}
