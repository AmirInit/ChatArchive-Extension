import { showStrategy } from "./strategy.ts";
import { coverage } from "../archive/coverage.ts";
import { readExport } from "./file.ts";
import { capture, type Capture } from "../content/capture.ts";
import {
  CaptureFault,
  diagnosticText,
  messages,
  type CaptureMode,
  type Report
} from "../content/diagnostics.ts";
import { getPlatformById } from "../core/platforms.ts";
import { el, on, status } from "./dom.ts";

const labels = {
  auto: "Full conversation",
  dom: "Read page",
  visible: "Visible messages",
  file: "ChatGPT export"
};
import { stageLabels as stages } from "../content/progress.ts";
async function copy(report: Report) {
  try {
    await navigator.clipboard.writeText(diagnosticText(report));
    status("Copied diagnostics without titles, links, identifiers or message text.");
  } catch {
    el("reportPanel").hidden = false;
    el("reportDetails").textContent = diagnosticText(report);
    el<HTMLDetailsElement>("reportPanel").open = true;
    status("Clipboard unavailable. Select and copy the diagnostic text.", true);
  }
}

// A hidden tab can unmount its transcript. Keep the source active while capture starts.
// Only return to this workspace if the user has not moved to another tab.
async function reveal(sourceId: number) {
  const self = await chrome.tabs.getCurrent();
  if (self?.id === undefined || self.active) return;
  const source = await chrome.tabs.get(sourceId).catch(() => undefined);
  if (source?.active && source.windowId === self.windowId)
    await chrome.tabs.update(self.id, { active: true });
}

export async function acquire(id: number, limit: () => number): Promise<Capture> {
  el("layout").hidden = true;
  const focusSource = async () => {
    try {
      await chrome.tabs.update(id, { active: true });
    } catch {
      status("Source closed. Start a new capture from the conversation.", true);
    }
  };
  on("source", focusSource);
  const requested = new URLSearchParams(location.search).get("mode");
  let mode: CaptureMode =
    requested === "file" || requested === "dom" || requested === "visible" ? requested : "auto";
  let first = !requested;
  // Each new attempt requires a click. No background retries or stored transcripts.
  for (;;) {
    const report: Report = { mode };
    const describe = () =>
      [getPlatformById(report.provider ?? "")?.name, report.route, labels[report.mode]]
        .filter(Boolean)
        .join(" · ");
    const control = new AbortController();
    on("cancel", () => control.abort());
    on("stop", async () => {
      await chrome.tabs.sendMessage(id, { type: "CHAT_ARCHIVE_STOP_AND_SAVE" }, { frameId: 0 });
    });
    el("loading").hidden = false;
    el("recovery").hidden = true;
    el("reportPanel").hidden = true;
    el<HTMLDetailsElement>("reportPanel").open = false;
    status("Extracting… Keep this page and the source tab open.");
    if (!first && mode !== "file") await focusSource();
    first = false;
    const start = performance.now();
    const show = () => reveal(id).catch(() => undefined);
    let data: Capture | undefined;
    try {
      if (mode === "file") {
        report.provider = "chatgpt";
        data = await readExport(id, control.signal);
        report.source = data.source;
        report.strategy = data.strategy;
        report.completeness = data.completeness;
        report.count = data.messages.length;
        report.coverage = coverage(data);
      } else {
        data = await capture(
          id,
          (count) => status(describe() + " · " + count + " messages found…"),
          control.signal,
          limit(),
          report,
          (stage) => status(describe() + " · " + stages[stage] + "…")
        );
      }
      report.outcome = "success";
    } catch (error) {
      report.outcome =
        error instanceof CaptureFault
          ? error.code
          : control.signal.aborted
            ? "cancelled"
            : "interrupted";
    } finally {
      report.durationMs = performance.now() - start;

      await show();
      el("loading").hidden = true;
    }
    el("reportPanel").hidden = false;
    el("reportDetails").textContent = diagnosticText(report);
    if (data) {
      showStrategy(report);
      el("layout").hidden = false;
      on("diagnostics", () => copy(report));
      return data;
    }
    const code = report.outcome === "success" ? "interrupted" : report.outcome;
    const cancelled = code === "cancelled";
    status(cancelled ? "Capture stopped." : "Capture needs attention.", !cancelled);
    el("recovery").hidden = false;
    el("stage").textContent = describe();
    el("failure").textContent = messages[code];
    on("copyFailure", () => copy(report));
    el("alternatives").hidden = code === "route" || code === "unavailable";
    el("retryFile").hidden =
      report.provider !== "chatgpt" || report.route === "unsupported" || code === "unavailable";
    el("retry").focus();
    mode = await new Promise<CaptureMode>((resolve) => {
      on("retryFile", () => resolve("file"));
      on("retry", () => resolve("auto"));
      on("retryDom", () => resolve("dom"));
      on("visible", () => resolve("visible"));
    });
  }
}
