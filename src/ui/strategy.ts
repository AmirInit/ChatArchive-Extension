import type { Report } from "../content/diagnostics.ts";
import { readTrace, type TraceEvent } from "../content/trace.ts";
import { el } from "./dom.ts";

function explanation(events: TraceEvent[], report: Report) {
  if (report.mode === "file")
    return "The selected JSON file was read locally. No provider requests were made.";
  if (report.mode !== "auto")
    return "Page-only capture was requested. Structured requests and embedded state were skipped.";
  if (report.provider !== "chatgpt") return "Capture decisions for this tab";
  if (report.source === "state")
    return "The selected transcript came from embedded conversation data. Review the request and validation outcomes below.";
  if (report.source === "api")
    return "The website supplied the selected history. Check the document counts separately.";
  const session = events.find((e) => e.step === "session");
  const request = events.find((e) => e.step === "api" && e.reason !== "already-attempted");
  const error = events
    .filter(
      (e) =>
        e.step !== "api" &&
        e.step !== "state" &&
        (e.outcome === "failed" || e.outcome === "invalid")
    )
    .at(-1);
  const matched = events.find((e) => e.step === "enrichment" && e.outcome === "ok");
  const fallback = matched ? " Only matching turn IDs and speakers were used for enrichment." : "";
  if (request?.outcome === "rejected")
    return (
      "The structured response disagreed with the mounted conversation (" +
      request.reason +
      "). The displayed order takes priority." +
      fallback
    );
  if (request?.outcome === "partial" || request?.outcome === "accepted")
    return (
      "The structured path had weaker or shorter history. A second reader was selected." + fallback
    );
  if (session?.outcome === "skipped" || request?.outcome === "skipped")
    return "The structured request was skipped. Check the route and selected mode.";
  if (error?.status === 429)
    return "ChatGPT rate-limited the request. Wait before retrying or use a local export.";
  if (error?.status === 401 || error?.status === 403 || session?.reason === "missing-auth")
    return "ChatGPT did not authorize this read. Check the active account or open a local export.";
  if (error)
    return (
      "Structured retrieval stopped at " +
      error.step +
      " (" +
      (error.reason ?? error.outcome) +
      "). Try a local export for missing text or metadata."
    );
  return "No usable structured history was found. Check the first and last turns and each document.";
}

export function showStrategy(report: Report) {
  const trace = readTrace(report.evidence?.trace);
  el("strategyNote").textContent = explanation(trace, report);
  const list = el("strategyTrail");
  list.replaceChildren(
    ...trace.map((entry) => {
      const row = document.createElement("li");
      row.textContent = [
        entry.step,
        entry.outcome,
        entry.status ? "HTTP " + entry.status : null,
        entry.reason,
        entry.count === undefined ? null : "count " + entry.count
      ]
        .filter(Boolean)
        .join(" · ");
      row.dataset.warn = String(
        ["failed", "invalid", "partial", "rejected"].includes(entry.outcome)
      );
      return row;
    })
  );
  list.hidden = !trace.length;
}
