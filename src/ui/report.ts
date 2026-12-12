import type { Capture } from "../content/capture.ts";
import { coverage, dates } from "../archive/coverage.ts";
import { getPlatformById } from "../core/platforms.ts";
import { openWorkspace } from "./launch.ts";
import { el, on } from "./dom.ts";

export function showReport(data: Capture, id: number) {
  const info = coverage(data);
  const estimate = dates(data);
  const target = el("reportGrid");
  const models = [...new Set(data.messages.flatMap((m) => (m.model ? [m.model] : [])))];
  const name = getPlatformById(data.provider)?.name ?? data.provider;
  const field = (title: string, value: string) => {
    const term = document.createElement("dt"),
      description = document.createElement("dd");
    term.textContent = title;
    description.dir = "auto";
    description.textContent = value;
    target.append(term, description);
  };
  const number = (n: number | null) => (n === null ? "Unknown" : String(n));
  const time = (value: string | null, source: string | null) =>
    value ? value + (source?.startsWith("inferred") ? " (inferred)" : "") : "Unknown";
  field(
    "History",
    info.history === "possible-tail" ? "Beginning not verified · possible tail" : info.history
  );
  field("Captured / expected", data.messages.length + " / " + number(info.expectedCount));
  field("Missing messages", number(info.missingCount));
  field("Start verified", info.startVerified ? "Yes" : "No");
  field("Branch verified", info.branchVerified ? "Yes" : "No");
  field("Other branches", number(info.alternateBranches));
  field("Rich blocks", info.richBlocks + " detected · " + info.writingBlocks + " writing");
  field("Known omissions", info.omissions.join(", ") || "None detected · fidelity unverified");
  field("File references", info.attachments + " · originals not downloaded");
  field("Platform", name + " · " + data.strategy);
  field("Language", data.language ?? "Unknown");
  field("Reported models", models.join(", ") || data.modelName || data.model || "Unknown");
  field("Message timestamps", info.timestamps + " of " + data.messages.length);
  field("Created", time(estimate.createdAt, estimate.createdAtSource));
  field("Last modified", time(estimate.modifiedAt, estimate.modifiedAtSource));
  const warnings = [];
  if (info.tail || !info.startVerified)
    warnings.push("This may be only the end of the conversation. Check the first and last turns.");
  if (info.missingCount) warnings.push(info.missingCount + " messages missing.");
  if (info.omissions.length)
    warnings.push("Unable to preserve some content · " + info.omissions.join(", ") + ".");
  if (info.attachments) warnings.push("File references only. Original files are not included.");
  el("quality").textContent += warnings.length ? " " + warnings.join(" ") : "";
  el("fileReview").hidden =
    data.provider !== "chatgpt" ||
    !/^\/(?:g\/[^/]+\/)?c\/[\w-]+\/?$/.test(new URL(data.url).pathname);
  el("historyHint").textContent =
    (data.provider === "chatgpt"
      ? "Try a local ChatGPT export for an older or missing Writing Block. "
      : "") +
    "You can also expand collapsed turns, load earlier history and read the page again. A new review keeps this one open.";
  for (const [key, mode] of [
    ["fullReview", "auto"],
    ["domReview", "dom"],
    ["visibleReview", "visible"],
    ["fileReview", "file"]
  ] as const) {
    on(key, async () => {
      const tab = await chrome.tabs.get(id).catch(() => undefined);
      if (!tab?.url)
        throw new Error("Source closed or access expired. Start again from the conversation.");
      const current = new URL(tab.url);
      if (current.origin + current.pathname !== data.url)
        throw new Error("Source changed. Start a new capture from that conversation.");
      await openWorkspace(id, mode);
    });
  }
}
