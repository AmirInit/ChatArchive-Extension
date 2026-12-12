import { detectPlatform } from "../core/platforms.ts";

export interface CaptureMessage {
  author: string;
  content: string;
  id?: string;
  parentId?: string;
  model?: string;
  timestamp?: string;
}

export interface Capture {
  provider: string;
  url: string;
  title: string;
  source: string;
  strategy: string;
  completeness: "complete" | "branch" | "partial" | "unverified";
  messages: CaptureMessage[];
}

const MAX_MESSAGES = 100_000;
const MAX_BYTES = 64 * 1024 * 1024;

function parseTurn(value: unknown): CaptureMessage {
  if (!value || typeof value !== "object") throw Error();
  const turn = value as Record<string, unknown>;
  if (
    typeof turn.author !== "string" ||
    !turn.author ||
    turn.author.length > 64 ||
    typeof turn.content !== "string" ||
    !turn.content ||
    turn.content.length > MAX_BYTES / 8
  )
    throw Error();
  const result: CaptureMessage = { author: turn.author, content: turn.content };
  for (const key of ["id", "parentId", "model", "timestamp"] as const) {
    const field = turn[key];
    if (typeof field === "string" && /^[\w./:+-]{1,160}$/.test(field)) result[key] = field;
  }
  return result;
}

/** One main-frame port, disconnected on navigation, cancellation, timeout or completion. */
export async function capture(
  tabId: number,
  onProgress: (count: number) => void,
  signal: AbortSignal,
  limit = 0
): Promise<Capture> {
  const interrupted = "Capture interrupted. Keep the source tab open and retry.";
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
  if (!provider || !tab?.url)
    throw Error("Open a supported HTTPS conversation and use the extension there.");
  const providerId = provider.id;
  const source = new URL(tab.url);
  const url = source.origin + source.pathname;
  signal.throwIfAborted();
  const results = await chrome.scripting
    .executeScript({
      target: { tabId, frameIds: [0] },
      files: ["content.js"],
      world: "ISOLATED"
    })
    .catch(() => {
      throw Error(interrupted);
    });
  signal.throwIfAborted();
  const documentId = results[0]?.documentId;
  if (!documentId) throw Error(interrupted);
  const port = chrome.tabs.connect(tabId, { documentId, name: "archive-capture-v2" });
  return new Promise<Capture>((resolve, reject) => {
    const messages: CaptureMessage[] = [];
    let total = 0;
    const encoder = new TextEncoder();
    const timeout = setTimeout(
      () => finish(Error("Capture timed out. Retry with a message limit.")),
      180_000
    );
    const cancel = () => finish(new DOMException("Capture cancelled.", "AbortError"));
    const disconnect = () => {
      void chrome.runtime.lastError;
      finish(Error(interrupted));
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
        if (
          event.type === "progress" &&
          typeof event.count === "number" &&
          Number.isInteger(event.count) &&
          event.count >= 0 &&
          event.count <= MAX_MESSAGES
        ) {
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
            const turn = parseTurn(row);
            const bytes = encoder.encode(turn.content).length;
            if (bytes > MAX_BYTES / 8) throw Error();
            total += bytes;
            if (total > MAX_BYTES) throw Error();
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
            ((event.source === "api" && providerId === "claude") ||
              (event.source === "state" && providerId === "chatgpt"))) ||
            event.completeness === "partial" ||
            event.completeness === "unverified")
        ) {
          finish({
            provider: providerId,
            url,
            title: event.title,
            source: event.source,
            strategy: event.strategy,
            completeness: event.completeness,
            messages
          });
        } else if (event.type === "error" && event.code === "empty") {
          finish(Error("No messages found. Let the conversation finish loading and try again."));
        } else if (event.type === "error" && event.code === "size") {
          finish(Error("Capture exceeds the size limit. Retry with fewer messages."));
        } else finish(Error(interrupted));
      } catch {
        finish(Error("Invalid or oversized capture. Try a smaller conversation."));
      }
    }
    signal.addEventListener("abort", cancel, { once: true });
    port.onDisconnect.addListener(disconnect);
    port.onMessage.addListener(receive);
    try {
      port.postMessage({ type: "start", url, limit });
    } catch {
      finish(Error(interrupted));
    }
  });
}
