import { readTrace, sessionAvailability } from "./trace.ts";
import type { Coverage } from "../archive/coverage.ts";
import { getPlatformById } from "../core/platforms.ts";

export type CaptureMode = "auto" | "dom" | "visible" | "file";
export const messages = {
  absent:
    "That file does not contain this ChatGPT conversation. Check the export date and select the correct JSON file or part.",
  invalidFile:
    "Unsupported or oversized export. Select an extracted ChatGPT conversations JSON file with a valid selected branch.",
  unavailable:
    "The source is closed or site access expired. Return to the conversation and click the extension again.",
  route:
    "This is a settings, sign-in or project overview page. Open an individual conversation, then retry.",
  changed:
    "The source conversation changed. Return to the source, check which conversation is open and retry.",
  interrupted:
    "Capture interrupted. Keep the source tab open and retry. After an extension update, refresh the conversation if needed.",
  busy: "Another capture is using this conversation. Finish it or cancel it first.",
  timeout: "Capture timed out. Set a smaller message limit or try visible messages.",
  invalid: "Invalid or oversized capture. Try a smaller conversation.",
  size: "Capture exceeds the size limit. Retry with fewer messages.",
  cancelled: "Capture cancelled. Nothing was saved.",
  loading:
    "The page is still loading or generating a reply. Wait for it to finish or capture only mounted messages.",
  empty:
    "No conversation turns matched this layout. Return to the conversation, expand the thread and try reading the page directly.",
  filtered:
    "Message containers were found, but no readable turns were available. Check for collapsed replies or an overlay, then retry."
};
export type Failure = keyof typeof messages;
export class CaptureFault extends Error {
  code: Failure;
  constructor(code: Failure) {
    super(messages[code]);
    this.code = code;
  }
}

export function classify(provider: string, path: string) {
  if (/^\/(?:settings|login|auth|account|signin|logout|register|signup|admin)(?:\/|$)/i.test(path))
    return "unsupported";
  if (provider === "chatgpt") {
    if (/^\/g\/[^/]+\/c\/[^/]+/.test(path)) return "project";
    if (/^\/(?:g\/[^/]+\/project|projects?|library|gpts|explore)\/?$/.test(path))
      return "unsupported";
  }
  if (provider === "claude" && /^\/(?:projects?|chats|recents)(?:\/[^/]+)?\/?$/.test(path))
    return "unsupported";
  if (/\/share\//.test(path)) return "shared";
  if (/\/(?:c|chat|app|search|thread)\/[^/]+/.test(path)) return "conversation";
  return path === "/" || path === "/app" ? "home" : "other";
}
// Only extension-defined names are suitable for copying to a public issue.
const strategies =
  "combined role-attributes article-blocks generic-articles chatgpt-turns semantic-tags conversation-blocks container-fallback gemini-turns deepseek-generic grok-bubbles grok-generic perplexity-thread perplexity-generic perplexity-turns testid-selectors claude-layout claude-turns prose-bubbles data-message-role data-turn class-prefix shadow-dom aria-labels data-testids experimental-role chatgpt-api chatgpt-export chatgpt-state gemini-state claude-api claude-state deepseek-api perplexity-page copilot-shadow copilot-fallback".split(
    " "
  );
const phases = ["api", "state", "page", "dom", "file"] as const;
const outcomes = ["found", "unavailable", "empty"] as const;
function pick<T extends string>(value: unknown, keys: readonly T[]): T | undefined {
  return keys.find((k) => k === value);
}
function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? Math.min(value, 100000)
    : 0;
}
export function evidence(raw: unknown) {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const attempts = Array.isArray(input.attempts)
    ? input.attempts.slice(0, 8).flatMap((step) => {
        const source = pick(step?.source, phases);
        const outcome = pick(step?.outcome, outcomes);
        return source && outcome ? [{ source, outcome, count: count(step.count) }] : [];
      })
    : [];
  const trace = readTrace(input.trace);
  return {
    attempts,
    ...(trace.length ? { trace, authentication: sessionAvailability(trace) } : {}),
    ready: pick(input.ready, ["loading", "interactive", "complete"] as const),
    hidden: input.hidden === true,
    streaming: input.streaming === true,
    waited: input.waited === true,
    matched: input.matched === undefined ? undefined : count(input.matched)
  };
}
export interface Report {
  mode: CaptureMode;
  coverage?: Coverage;
  provider?: string;
  route?: ReturnType<typeof classify>;
  evidence?: ReturnType<typeof evidence>;
  count?: number;
  source?: string;
  strategy?: string;
  outcome?: Failure | "success";
  durationMs?: number;
  completeness?: string;
}
// Construct a fresh allowlist. Never stringify a thrown error, raw adapter result or event.
export function diagnosticText(report: Report) {
  return JSON.stringify(
    {
      version: chrome.runtime.getManifest().version,
      provider: getPlatformById(report.provider ?? "")?.id,
      route: pick(report.route, [
        "conversation",
        "project",
        "home",
        "shared",
        "other",
        "unsupported"
      ]),
      mode: pick(report.mode, ["auto", "dom", "visible", "file"]),
      outcome: pick(report.outcome, [...Object.keys(messages), "success"]),
      completeness: pick(report.completeness, ["unverified", "partial", "branch"]),
      source: pick(report.source, phases),
      strategy: pick(report.strategy, strategies),
      count: count(report.count),
      durationMs: Math.min(180000, Math.max(0, Math.round(Number(report.durationMs) || 0))),
      ...(report.coverage
        ? {
            coverage: {
              startVerified: report.coverage.startVerified === true,
              branchVerified: report.coverage.branchVerified === true,
              expected:
                report.coverage.expectedCount == null ? null : count(report.coverage.expectedCount),
              missing:
                report.coverage.missingCount == null ? null : count(report.coverage.missingCount),
              tail: report.coverage.tail === true,
              writingBlocks: count(report.coverage.writingBlocks),
              unassignedWriting: report.coverage.unassignedWriting === true,
              missingWritingTurns: count(report.coverage.missingWritingTurns),
              missingCitationTurns: count(report.coverage.missingCitationTurns),
              richBlocks: count(report.coverage.richBlocks),
              omittedKinds: count(report.coverage.omissions?.length),
              attachmentReferences: count(report.coverage.attachments),
              timestamps: count(report.coverage.timestamps),
              modeled: count(report.coverage.modeled)
            }
          }
        : {}),
      ...evidence(report.evidence)
    },
    null,
    2
  );
}
