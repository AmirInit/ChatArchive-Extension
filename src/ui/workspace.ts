import { readableMarkdown } from "../archive/interactive.ts";
import { compressedLocal } from "../archive/compress.ts";
import { downloadBase, downloadBytes } from "../archive/local.ts";
import { setupCompression, withZip } from "./compression.ts";
import type { Format } from "../archive/model.ts";
import { showReport } from "./report.ts";
import { acquire } from "./recovery.ts";
import {
  normalize,
  markdown,
  bodyText,
  sourceIdentity,
  type Conversation
} from "../archive/model.ts";
import { download, details, heading as messageHeading } from "../archive/local.ts";
import { redact, scan, cleanLinks } from "../archive/safety.ts";
import { inferRole } from "../core/conversation.ts";
import { openWorkspace, theme } from "./launch.ts";
import { readSettings, saveSettings } from "./settings.ts";
import { repositories } from "./repository.ts";
import { el, field, on, status, problem } from "./dom.ts";

function print(c: Conversation) {
  const paper = el("paper");
  const title = document.createElement("h1");
  title.dir = "auto";
  title.textContent = c.title;
  paper.replaceChildren(title, details(c));
  for (const message of c.messages) {
    const heading = document.createElement("h2");
    heading.textContent = messageHeading(message);
    const pre = document.createElement("pre");
    pre.textContent = bodyText(message);
    pre.dir = "auto";
    paper.append(heading, pre);
  }
  try {
    window.print();
  } finally {
    paper.replaceChildren();
  }
}

async function init() {
  document.querySelector<HTMLImageElement>(".mark")!.src = "assets/icon-48.png";
  const settings = await readSettings();
  theme(settings.theme);
  const params = new URLSearchParams(location.search);
  const settingsOnly = !params.has("tab");
  const selected = new Set<number>();
  for (const key of ["theme", "format", "template", "scope", "githubFormat"] as const) {
    const input = field(key);
    input.value = settings[key];
    input.onchange = () => {
      if (scan(input.value).length) {
        status("Remove credential patterns from preferences.", true);
        input.value = settings[key];
        return;
      }
      settings[key] = input.value;
      if (key === "theme") theme(input.value);
      saveSettings(settings).catch(problem);
    };
  }
  field("metadata").checked = settings.metadata;
  field("metadata").onchange = () => {
    settings.metadata = field("metadata").checked;
    saveSettings(settings).catch(problem);
  };
  field("limit").value = String(settings.limit);
  field("limit").onchange = () => {
    const n = Number(field("limit").value);
    if (!Number.isInteger(n) || n < 0 || n > 100000) {
      field("limit").value = String(settings.limit);
      return;
    }
    settings.limit = n;
    saveSettings(settings).catch(problem);
  };
  if (settingsOnly) {
    el("layout").hidden = false;
    repositories(settings, async () => {
      throw Error("Capture a conversation first.");
    });
    el("layout").className = "settings";
    el("section").textContent = "Settings";
    el("settings").hidden = true;
    el("annotations").hidden = true;
    el<HTMLDetailsElement>("preferences").open = true;
    status("Preferences are saved on this device. Choose GitHub to manage connections.");
    return;
  }
  on("settings", async () => {
    await openWorkspace();
  });
  const id = Number(params.get("tab"));
  const data = await acquire(id, () => settings.limit);
  const prepare = async () => {
    status("Preparing export…");
    const result = await normalize(data, {
      title: field("title").value,
      selected: new Set(selected),
      scope: field("scope").value,
      tags: field("tags").value.split(","),
      notes: field("notes").value,
      project: field("project").value,
      redact: field("redact").checked
    });
    return result;
  };
  repositories(settings, prepare);
  setupCompression();

  const rows = data.messages;
  const tools = new Set<number>();
  let toolBytes = 0;
  const encoder = new TextEncoder();
  const findings = new Map<number, string[]>();
  for (const [index, row] of rows.entries()) {
    const role = inferRole(row.author, "You");
    if (role === "tool") {
      tools.add(index);
      toolBytes += encoder.encode(row.content).byteLength;
    }
    const projected =
      role === "assistant" && !row.rich?.length
        ? readableMarkdown(row.content, row.interactiveMarkdown)
        : undefined;
    const matches = [
      ...new Set(
        [
          row.content,
          projected !== row.content ? projected : undefined,
          row.interactiveMarkdown,
          row.model,
          row.modelName,
          ...(row.attachments ?? []).map((f) => f.name)
        ].flatMap((s) => (s ? scan(s) : []))
      )
    ];
    if (matches.length) findings.set(index, matches);
    selected.add(index);
    if (index > 0 && index % 500 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  el("toolControls").hidden = !tools.size;
  const toggleTools = field("includeTools");
  toggleTools.onchange = () => {
    for (const index of tools) {
      if (toggleTools.checked) selected.add(index);
      else selected.delete(index);
    }
    render();
  };
  const labels = {
    complete: "Complete",
    branch: "Selected branch verified",
    partial: "Partial capture",
    unverified: "Unverified history"
  };
  el("provider").textContent = `${data.provider} · ${data.source} / ${data.strategy}`;
  field("title").value = (data.title.trim() || data.provider + " conversation").slice(0, 300);
  el("quality").textContent =
    labels[data.completeness] +
    ". " +
    (data.completeness === "unverified"
      ? "Check the first and last turns against the source."
      : data.completeness === "partial"
        ? "GitHub will save a separate snapshot."
        : data.completeness === "branch"
          ? "Other branches are not included."
          : "") +
    (sourceIdentity(data).conversationId
      ? ""
      : " No stable provider ID. Changes create new snapshots.");
  showReport(data, id, jump);
  let visible = Array.from(rows.keys());
  const pageSize = 30;
  let page = 0;
  function count() {
    const included = [...tools].filter((index) => selected.has(index)).length;
    toggleTools.indeterminate = included > 0 && included < tools.size;
    toggleTools.checked = included === tools.size;
    el("toolCount").textContent =
      included +
      " of " +
      tools.size +
      " included · " +
      toolBytes.toLocaleString("en-US") +
      " bytes available";
    const subset = selected.size !== rows.length;
    el("summary").textContent =
      `${selected.size} of ${rows.length} selected${subset ? " · partial" : ""}`;
    for (const id of ["download", "copy", "review"]) field(id).disabled = !selected.size;
    const affected = [...findings.keys()].filter((index) => selected.has(index));
    const metadata = [
      data.title,
      data.model ?? "",
      data.modelName ?? "",
      data.projectName ?? "",
      ...["title", "tags", "project", "notes"].map((key) => field(key).value)
    ].some((s) => scan(s).length);
    el("risk").dataset.flagged = String(Boolean(affected.length || metadata));
    el("risk").textContent =
      affected.length || metadata
        ? `Potential secrets${metadata ? " in metadata" : ""}${
            affected.length
              ? " in messages " +
                affected
                  .slice(0, 10)
                  .map((i) => i + 1)
                  .join(", ")
              : ""
          }${affected.length > 10 ? "…" : ""}. ${field("redact").checked ? "Redaction enabled." : "Review before saving."}`
        : "No common secret patterns found.";
  }
  function render() {
    const box = el("messages");
    box.textContent = visible.length ? "" : "No messages match your filter.";
    for (const index of visible.slice(page * pageSize, (page + 1) * pageSize)) {
      const row = rows[index]!;
      const item = document.createElement("article");
      item.tabIndex = -1;
      item.className = "message " + inferRole(row.author, "You");
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = selected.has(index);
      check.onchange = () => {
        if (check.checked) selected.add(index);
        else selected.delete(index);
        count();
      };
      label.append(
        check,
        `${index + 1} · ${row.author}${row.timestamp ? " · " + row.timestamp : ""}${row.model ? " · " + row.model : ""}${row.rich?.some((block) => block.kind === "writing") ? " · Writing block" : ""}${findings.has(index) ? " · " + findings.get(index)!.join(", ") : ""}`
      );
      const content = document.createElement("pre");
      content.dir = "auto";
      const text = cleanLinks(
        !row.rich?.length && inferRole(row.author, "You") === "assistant"
          ? readableMarkdown(row.content, row.interactiveMarkdown)
          : row.content
      );
      content.textContent = field("redact").checked ? redact(text) : text;
      item.append(label, content);
      if (row.omissions?.length || row.attachments?.length) {
        const note = document.createElement("small");
        note.textContent = [
          row.attachments?.length ? row.attachments.length + " file references · no originals" : "",
          row.omissions?.length ? "Omitted · " + row.omissions.join(", ") : ""
        ]
          .filter(Boolean)
          .join(" · ");
        item.append(note);
      }
      box.append(item);
    }
    count();
    field("previous").disabled = !page;
    field("next").disabled = (page + 1) * pageSize >= visible.length;
    el("page").textContent = `${page + 1} / ${Math.max(1, Math.ceil(visible.length / pageSize))}`;
  }
  function move(step: number) {
    page += step;
    render();
    el("summary").scrollIntoView();
  }
  on("previous", () => move(-1));
  on("next", () => move(1));
  for (const mode of ["all", "none", "assistant", "latest", "dialogue", "fullArchive"]) {
    on(mode, () => {
      selected.clear();
      for (let i = rows.length - 1; i >= 0; i--) {
        if (
          mode === "all" ||
          mode === "fullArchive" ||
          (mode === "dialogue" && inferRole(rows[i]!.author, "You") === "user") ||
          (mode !== "none" && inferRole(rows[i]!.author, "You") === "assistant")
        ) {
          selected.add(i);
          if (mode === "latest") break;
        }
      }
      render();
    });
  }
  let timer: number;
  function jump(index: number) {
    window.clearTimeout(timer);
    field("search").value = "";
    visible = Array.from(rows.keys());
    page = Math.floor(index / pageSize);
    render();
    const item = el("messages").querySelector<HTMLElement>(
      "article:nth-child(" + ((index % pageSize) + 1) + ")"
    );
    item?.focus();
    item?.scrollIntoView({ block: "start" });
  }
  on("firstTurn", () => jump(0));
  on("lastTurn", () => jump(rows.length - 1));
  field("search").oninput = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const q = field("search").value.toLowerCase();
      visible = Array.from(rows.keys()).filter(
        (index) => !q || rows[index]!.content.toLowerCase().includes(q)
      );
      page = 0;
      render();
    }, 180);
  };
  for (const id of ["title", "project", "tags", "notes"]) field(id).oninput = count;
  field("redact").onchange = render;
  on("copy", async () => {
    await navigator.clipboard.writeText(markdown(await prepare(), settings.metadata));
    status("Copied Markdown.");
  });
  on("download", async () => {
    const format = field("format").value;
    if (field("compress").checked && ["md", "json", "both"].includes(format)) {
      const files = Array.from(field("originalFiles").files ?? []);
      const { result, stats } = await withZip(async (options) => {
        const c = await prepare();
        options.signal.throwIfAborted();
        const bytes = await compressedLocal(c, format as Format, settings.metadata, files, options);
        return { zipBytes: bytes, name: downloadBase(c, settings.template) + ".zip" };
      });
      downloadBytes(result.name, result.zipBytes);
      status(
        "Verified ZIP · " + stats + " · " + files.length + " local originals · Download requested."
      );
      return;
    }
    const c = await prepare();
    if (format === "pdf") {
      print(c);
      status("Print view closed.");
      return;
    }
    for (const ext of format === "both" ? ["md", "json"] : [format])
      download(c, ext, settings.template, settings.metadata);
    status(
      format === "both"
        ? "Requested both files. Allow multiple downloads if prompted."
        : "Download requested. Check your browser downloads."
    );
  });
  render();
  el("capture").hidden = el("export").hidden = false;
  status("Ready for review. Check completeness and select messages.");
}
void init().catch(problem);
