// Closed vocabulary for provider attempts. Apply before crossing the port and
// again when showing a report. Never forward provider text, headers or errors.
const steps = [
  "session",
  "detail",
  "pages",
  "parse",
  "documents",
  "api",
  "state",
  "page",
  "dom",
  "enrichment",
  "render",
  "selection"
] as const;
const outcomes = [
  "ok",
  "skipped",
  "failed",
  "invalid",
  "empty",
  "partial",
  "accepted",
  "rejected",
  "selected"
] as const;
const reasons = [
  "route",
  "unavailable",
  "missing-auth",
  "http",
  "network",
  "timeout",
  "aborted",
  "changed",
  "redirect",
  "size",
  "json",
  "identity",
  "shape",
  "ancestry",
  "duplicate",
  "cursor",
  "overlap",
  "limit",
  "incomplete",
  "unverified",
  "unmatched",
  "ambiguous",
  "page-only",
  "mounted-only",
  "already-attempted",
  "no-fetch",
  "unsupported",
  "message-id",
  "role",
  "order",
  "count",
  "endpoint",
  "mounted-slice",
  "stronger-candidate",
  "more-history",
  "no-candidate",
  "matched-ids",
  "missing-writing",
  "no-matches",
  "no-id",
  "loading",
  "api",
  "state",
  "page",
  "dom",
  "file"
] as const;
function pick<T extends string>(keys: readonly T[], value: unknown) {
  return keys.find((key) => key === value);
}
export function traceEvent(raw: unknown) {
  if (!raw || typeof raw !== "object") return;
  const event = raw as Record<string, unknown>;
  const step = pick(steps, event.step),
    outcome = pick(outcomes, event.outcome);
  if (!step || !outcome) return;
  const { count, status } = event;
  return {
    step,
    outcome,
    reason: pick(reasons, event.reason),
    status:
      typeof status === "number" &&
      Number.isInteger(status) &&
      status >= 100 &&
      status <= 599 &&
      ["session", "detail", "pages"].includes(step)
        ? status
        : undefined,
    count:
      typeof count === "number" && Number.isSafeInteger(count) && count >= 0
        ? Math.min(count, 100000)
        : undefined
  };
}
export type TraceEvent = NonNullable<ReturnType<typeof traceEvent>>;
export function readTrace(raw: unknown) {
  return Array.isArray(raw)
    ? raw
        .slice(0, 32)
        .map(traceEvent)
        .filter((entry): entry is TraceEvent => !!entry)
    : [];
}

export function sessionAvailability(events: TraceEvent[]) {
  const session = events.find((e) => e.step === "session");
  if (!session || session.outcome === "skipped") return "not-checked";
  if (session.outcome === "ok") return "available";
  if (session.reason === "missing-auth" || session.status === 401) return "unavailable";
  return "unknown";
}
