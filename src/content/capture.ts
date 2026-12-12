import {
  stages,
  captureBudget,
  readTurn,
  sourceFields,
  type Segment,
  type Attachment,
  type Stage
} from "./fields.ts";
import { coverage } from "../archive/coverage.ts";
import {
  CaptureFault,
  classify,
  evidence,
  messages as errors,
  type Failure,
  type Report
} from "./diagnostics.ts";
import { detectPlatform } from "../core/platforms.ts";

export type MetadataSource = "api" | "state" | "dom" | "file" | "page";
export interface CaptureMessage {
  metadataSource?: MetadataSource;
  author: string;
  content: string;
  interactiveMarkdown?: string;
  id?: string;
  parentId?: string;
  model?: string;
  timestamp?: string | number;
  modelName?: string;
  rich?: Segment[];
  omissions?: string[];
  attachments?: Attachment[];
}

export interface Capture {
  metadataSource?: MetadataSource;
  projectName?: string;
  historyPartial?: boolean;
  unassignedWriting?: boolean;
  provider: string;
  createdAt?: string | number;
  modifiedAt?: string | number;
  model?: string;
  modelName?: string;
  language?: string;
  expected?: number;
  alternateBranches?: number;
  startVerified?: boolean;
  branchVerified?: boolean;
  tail?: boolean;
  url: string;
  title: string;
  source: string;
  strategy: string;
  completeness: "complete" | "branch" | "partial" | "unverified";
  messages: CaptureMessage[];
}

const MAX_MESSAGES = 100_000;

/** One main-frame port, disconnected on navigation, cancellation, timeout or completion. */
export async function capture(
  tabId: number,
  onProgress: (count: number) => void,
  signal: AbortSignal,
  limit = 0,
  report: Report = { mode: "auto" },
  onStage?: (stage: Stage) => void
): Promise<Capture> {
  const interrupted = new CaptureFault("interrupted");
  if (
    !Number.isInteger(tabId) ||
    tabId < 0 ||
    !Number.isInteger(limit) ||
    limit < 0 ||
    limit > MAX_MESSAGES
  ) {
    throw Error("Invalid tab or message limit.");
  }
  signal.throwIfAborted();
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  const provider = detectPlatform(tab?.url);
  if (!provider || !tab?.url) throw new CaptureFault("unavailable");
  const providerId = provider.id;
  const source = new URL(tab.url);
  const url = source.origin + source.pathname;
  report.provider = providerId;
  report.route = classify(providerId, source.pathname);
  onStage?.("detected");
  if (report.route === "unsupported") throw new CaptureFault("route");

  signal.throwIfAborted();
  const results = await chrome.scripting
    .executeScript({
      target: { tabId, frameIds: [0] },
      files: ["content.js"],
      world: "ISOLATED"
    })
    .catch(() => {
      throw interrupted;
    });
  signal.throwIfAborted();
  const documentId = results[0]?.documentId;
  if (!documentId) throw interrupted;
  const port = chrome.tabs.connect(tabId, { documentId, name: "archive-capture-v2" });
  return new Promise<Capture>((resolve, reject) => {
    const messages: CaptureMessage[] = [];
    const charge = captureBudget();
    const timeout = setTimeout(() => finish(new CaptureFault("timeout")), 180_000);
    const cancel = () => finish(new DOMException("Capture cancelled.", "AbortError"));
    const disconnect = () => {
      void chrome.runtime.lastError;
      finish(interrupted);
    };
    function finish(outcome: Capture | Error) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      port.onDisconnect.removeListener(disconnect);
      port.onMessage.removeListener(receive);
      port.disconnect();
      if (outcome instanceof Error || outcome instanceof DOMException) reject(outcome);
      else resolve(outcome);
    }
    function receive(event: Record<string, unknown>) {
      try {
        if (event.type === "stage" && stages.some((s) => s === event.stage)) {
          if (event.evidence) report.evidence = evidence(event.evidence);
          onStage?.(event.stage as Stage);
        } else if (event.type === "waiting") {
          report.evidence = evidence(event.evidence);
          onStage?.("waiting");
        } else if (
          event.type === "progress" &&
          typeof event.count === "number" &&
          Number.isInteger(event.count) &&
          event.count >= 0 &&
          event.count <= MAX_MESSAGES
        ) {
          report.count = event.count;
          onProgress(event.count);
        } else if (
          event.type === "chunk" &&
          Array.isArray(event.rows) &&
          event.rows.length > 0 &&
          event.rows.length <= 256 &&
          event.start === messages.length &&
          messages.length + event.rows.length <= (limit || MAX_MESSAGES)
        ) {
          for (const row of event.rows) {
            const turn = readTurn(row);
            charge(turn);
            messages.push(turn);
          }
          port.postMessage({ type: "next", start: messages.length });
        } else if (
          event.type === "done" &&
          event.count === messages.length &&
          messages.length &&
          event.provider === providerId &&
          event.url === url &&
          typeof event.title === "string" &&
          event.title.length <= 500 &&
          typeof event.source === "string" &&
          ["api", "state", "page", "dom"].includes(event.source) &&
          typeof event.strategy === "string" &&
          /^[a-z0-9-]{1,64}$/.test(event.strategy) &&
          ((event.completeness === "branch" &&
            ((event.source === "api" && (providerId === "claude" || providerId === "chatgpt")) ||
              (event.source === "state" && providerId === "chatgpt"))) ||
            event.completeness === "partial" ||
            event.completeness === "unverified")
        ) {
          report.evidence = evidence(event.evidence);
          report.source = event.source;
          report.strategy = event.strategy;
          report.count = event.count;
          const fields = sourceFields(event);
          const completeness =
            report.mode === "visible" ||
            fields.tail ||
            fields.historyPartial ||
            fields.unassignedWriting ||
            messages.some((m) => m.omissions?.length) ||
            (fields.expected && fields.expected !== messages.length)
              ? "partial"
              : event.completeness;
          report.completeness = completeness;
          const data: Capture = {
            ...fields,
            historyPartial: report.mode === "visible" ? true : fields.historyPartial,
            branchVerified:
              event.branchVerified === true &&
              report.mode === "auto" &&
              ((providerId === "chatgpt" && ["api", "state"].includes(event.source)) ||
                (providerId === "claude" && event.source === "api")),
            provider: providerId,
            url,
            title: event.title,
            source: event.source,
            strategy: event.strategy,
            completeness,
            messages
          };
          report.coverage = coverage(data);
          finish(data);
        } else if (
          event.type === "error" &&
          typeof event.code === "string" &&
          Object.hasOwn(errors, event.code)
        ) {
          report.evidence = evidence(event.evidence);
          finish(new CaptureFault(event.code as Failure));
        } else finish(interrupted);
      } catch (error) {
        finish(new CaptureFault(error instanceof RangeError ? "size" : "invalid"));
      }
    }
    signal.addEventListener("abort", cancel, { once: true });
    port.onDisconnect.addListener(disconnect);
    port.onMessage.addListener(receive);
    try {
      port.postMessage({
        type: "start",
        url,
        limit,
        ...(report.mode === "auto" ? {} : { mode: report.mode })
      });
    } catch {
      finish(interrupted);
    }
  });
}
