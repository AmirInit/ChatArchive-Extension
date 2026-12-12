import type { Capture } from "../content/capture.ts";
import { coverage, dates } from "../archive/coverage.ts";
import { getPlatformById } from "../core/platforms.ts";
import { openWorkspace } from "./launch.ts";
import { el, on } from "./dom.ts";

export function showReport(data: Capture, id: number, jump: (index: number) => void) {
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
  field("Rich content", info.richCoverage);
  field("Rich blocks", info.richBlocks + " detected · " + info.writingBlocks + " writing");
  field("Unresolved writing", info.missingWritingTurns + " affected messages");
  field("Citations", info.missingCitationTurns ? "Missing sources" : "No known gaps · unverified");
  field("Missing citations", info.missingCitationTurns + " affected messages");
  field("Known omissions", info.omissions.join(", ") || "None detected · fidelity unverified");
  field("Attachment coverage", info.attachmentCoverage);
  field("File references", info.attachments + " · originals not downloaded");
  field("Platform", name + " · " + data.strategy);
  field("Provider project", data.projectName ?? "Unknown");
  field("Language", data.language ?? "Unknown");
  const source = data.metadataSource ?? data.source;
  field(
    "Metadata evidence",
    data.createdAt ||
      data.modifiedAt ||
      data.projectName ||
      data.model ||
      data.modelName ||
      data.language
      ? source + " · explicit fields"
      : "No conversation metadata exposed"
  );
  field(
    "Model evidence",
    info.modeled +
      " messages with a model ID" +
      (info.modeled ? " · " : "") +
      [
        ...new Set(data.messages.filter((m) => m.model).map((m) => m.metadataSource ?? data.source))
      ].join(", ")
  );
  field(
    "Date evidence",
    [estimate.createdAtSource ?? "unknown", estimate.modifiedAtSource ?? "unknown"].join(" / ")
  );
  if (
    !data.createdAt ||
    !data.modifiedAt ||
    info.timestamps < data.messages.length ||
    !models.length
  )
    field(
      "Unavailable fields",
      data.source === "dom"
        ? "The page may omit dates and model names. A current model selection is not historical evidence."
        : "The selected data did not expose every date or model. Only verified endpoints support inferred dates."
    );
  field("Reported models", models.join(", ") || data.modelName || data.model || "Unknown");
  field("Message timestamps", info.timestamps + " of " + data.messages.length);
  field("Created", time(estimate.createdAt, estimate.createdAtSource));
  field("Last modified", time(estimate.modifiedAt, estimate.modifiedAtSource));
  const warnings = [];
  if (info.unassignedWriting) {
    warnings.push("A Writing Block could not be linked to a verified message.");
    el("writingWarning").hidden = false;
  }
  if (info.missingWritingTurns) {
    warnings.push(
      "Writing Block text may be missing in " +
        info.missingWritingTurns +
        " message(s). Check the affected turns before saving."
    );
    el("writingWarning").hidden = false;
    const jumps = el("writingJumps");
    for (const [index, row] of data.messages.entries()) {
      if (!row.omissions?.includes("writing")) continue;
      if (jumps.childElementCount >= 24) break;
      const link = document.createElement("button");
      link.type = "button";
      link.className = "quiet";
      link.textContent = "Turn " + (index + 1);
      link.onclick = () => jump(index);
      jumps.append(link);
    }
  }
  if (info.tail || (!info.startVerified && data.completeness !== "unverified"))
    warnings.push("This may be only the end of the conversation. Check the first and last turns.");
  if (info.missingCount) warnings.push(info.missingCount + " messages missing.");
  if (info.omissions.length)
    warnings.push("Unable to preserve some content · " + info.omissions.join(", ") + ".");
  if (info.attachments)
    warnings.push("File references only. Add matching originals to a local ZIP if available.");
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
