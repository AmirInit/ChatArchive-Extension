import assert from "node:assert/strict";
import test from "node:test";
import { readableMarkdown } from "../src/archive/interactive.ts";
import { captureBudget, readTurn } from "../src/content/fields.ts";
import { normalize, markdown } from "../src/archive/model.ts";
import type { Capture } from "../src/content/capture.ts";

test("DIL chart data, tables, links and static checklists become portable Markdown", () => {
  const ui =
    "<box><title>نتیجه</title><row><text>By city</text></row>" +
    '<bar-chart labels={["تهران","May"]} values={[5,0]} />' +
    "<table><tr><th>Month</th><th>Total</th></tr><tr><td>June</td><td>2</td></tr></table>" +
    '<link label="Data" href="https://example.com/doc?sig=private"/>' +
    '<checklist><checkbox label="Report" checked={true}/><checkbox label="Read" checked={false}/></checklist></box>';
  assert.equal(
    readableMarkdown(ui),
    "### نتیجه\nBy city\n| Label | Value |\n| --- | --- |\n| تهران | 5 |\n| May | 0 |\n" +
      "| Month | Total |\n| --- | --- |\n| June | 2 |\n[Data](https://example.com/doc)\n- [x] Report\n- [ ] Read\n"
  );
  const points = '<Chart data={[{"label":"A","value":-2},{"x":"B","y":3.5}]} />';
  assert.match(readableMarkdown(points), /\| A \| -2 \|\n\| B \| 3.5 \|/);
  const series =
    '<LineChart labels={["A","B"]} series={[{"name":"Net","values":[7,8]},{"name":"Gross","data":[11,12]}]} />';
  assert.match(
    readableMarkdown(series),
    /\| Label \| Net \| Gross \|\n\| --- \| --- \| --- \|\n\| A \| 7 \| 11 \|\n\| B \| 8 \| 12 \|/
  );
});

test("inert presentation ignores handlers, expressions, remote embeds, credentials and computed state", () => {
  const body =
    '<box><script>throw Error("bad")</script><button onClick={()=>secret()}>Save</button>' +
    '<iframe src="https://private.example/">Private</iframe><text>Meaningful {window.run()}</text>' +
    '<img src="https://private.example/" alt="Wind"/><a href="javascript:run()">Label</a></box>';
  const safe = readableMarkdown(body);
  assert.match(safe, /Save[\s\S]*Meaningful[\s\S]*Wind[\s\S]*Label/);
  assert.doesNotMatch(safe, /bad|secret|window\.|javascript|private|run\(|<\w/i);
  assert.match(safe, /unavailable/);
  assert.match(readableMarkdown("<box><Chart data={calculate()} /></box>"), /Data unavailable/);
  assert.match(readableMarkdown("<box>" + "{".repeat(150000)), /unavailable/);
});
test("ordinary prose, nested code fences and literal inline markup survive", () => {
  const sample = "````jsx\n```\n<box><text>    4 spaces</text></box>\n```\n````\n`<row>`";
  assert.equal(readableMarkdown(sample), sample);
  assert.equal(
    readableMarkdown("## A\n\n1. Hello\n   - [x] Nested\n$y={x}$"),
    "## A\n\n1. Hello\n   - [x] Nested\n$y={x}$"
  );
});

test("static companion survives the transport and redaction, JSON keeps raw source, typed Writing Blocks win", async () => {
  const raw = "<box><text>Current {count}</text><text>پایان</text></box>";
  const companion = "Current 9\nsecret=synthetic123";
  const first = readTurn({ author: "ChatGPT", content: raw, interactiveMarkdown: companion });
  assert.equal(captureBudget()(first), new TextEncoder().encode(raw + companion).length);
  assert.throws(() => readTurn({ author: "You", content: raw, interactiveMarkdown: companion }));
  assert.throws(() =>
    readTurn({ author: "ChatGPT", content: raw, interactiveMarkdown: " ".repeat(512 * 1024 + 1) })
  );
  const writing = "<box>Keep this prompt unchanged</box>";
  const second = readTurn({
    author: "ChatGPT",
    content: writing,
    interactiveMarkdown: "wrong",
    rich: [{ kind: "writing", start: 0, end: writing.length }]
  });
  const archive = await normalize(
    {
      provider: "chatgpt",
      url: "https://chatgpt.com/c/thread",
      title: "Sample",
      source: "api",
      strategy: "chatgpt-api",
      messages: [first, second],
      completeness: "branch"
    } as Capture,
    { title: "Sample", selected: new Set([0, 1]), redact: true }
  );
  assert.equal(archive.messages[0]?.blocks[0]?.text, raw);
  const md = markdown(archive);
  assert.match(md, /Current 9/);
  assert.match(md, /پایان/);
  assert.match(md, /<box>Keep this prompt unchanged<\/box>/);
  assert.doesNotMatch(md, /wrong|<text>|synthetic123/);
  assert.doesNotMatch(JSON.stringify(archive), /synthetic123/);
});

test("dynamic state is not guessed and the static companion cannot remove lines from a code block", () => {
  const ticks = String.fromCharCode(96).repeat(3);
  const original = ticks + "text\none\n  two\n" + ticks;
  const result = readableMarkdown(
    '<box><checkbox label="Pick" checked={selection}/></box>\n' + original,
    "Details\n" + ticks + "text\none\n" + ticks
  );
  assert.match(result, /\[State unavailable\] Pick/);
  assert.ok(result.includes(original));
});
