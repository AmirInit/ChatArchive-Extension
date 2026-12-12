import type { Capture, CaptureMessage } from "./capture.ts";
import { languageTag, timestamp } from "../archive/coverage.ts";

export const stages = [
  "detected",
  "waiting",
  "history",
  "older",
  "rich",
  "metadata",
  "validate"
] as const;
export type Stage = (typeof stages)[number];
export const richKinds = [
  "writing",
  "document",
  "artifact",
  "canvas",
  "summary",
  "interactive",
  "code"
] as const;
export type Segment = { kind: (typeof richKinds)[number]; start: number; end: number };
export type Attachment = { name: string; mimeType?: string; size?: number };
const reasons = new Set([
  "writing",
  "citation",
  "document",
  "iframe",
  "image",
  "attachment",
  "interactive",
  "unsupported",
  "truncated",
  "artifact",
  "canvas",
  "summary"
]);
const identifier = (s: unknown) =>
  typeof s === "string" && /^[\w./:+-]{1,160}$/.test(s) ? s : undefined;
const label = (s: unknown) =>
  typeof s === "string" && s.length > 0 && s.length <= 160 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(s)
    ? s
    : undefined;
function integer(n: unknown, max: number): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max;
}
const metadataSource = (raw: unknown) =>
  (["api", "state", "page", "dom", "file"] as const).find((k) => k === raw);
export function sourceFields(event: Record<string, unknown>): Partial<Capture> {
  return {
    unassignedWriting: event.unassignedWriting === true,
    historyPartial: typeof event.historyPartial === "boolean" ? event.historyPartial : undefined,
    projectName: label(event.projectName),
    metadataSource: metadataSource(event.metadataSource),
    createdAt: timestamp(event.createdAt) ?? undefined,
    modifiedAt: timestamp(event.modifiedAt) ?? undefined,
    model: identifier(event.model),
    modelName: label(event.modelName),
    language: languageTag(event.language) ?? undefined,
    expected: integer(event.expected, 10000000) && event.expected > 0 ? event.expected : undefined,
    alternateBranches: integer(event.alternateBranches, 100000)
      ? event.alternateBranches
      : undefined,
    startVerified: event.startVerified === true,
    tail: event.tail === true
  };
}

export function readTurn(value: unknown): CaptureMessage {
  if (!value || typeof value !== "object") throw Error();
  const t = value as Record<string, unknown>;
  if (
    !label(t.author) ||
    typeof t.author !== "string" ||
    t.author.length > 64 ||
    typeof t.content !== "string" ||
    !t.content ||
    t.content.length > 8 * 1024 * 1024
  )
    throw Error();
  const result: CaptureMessage = { author: t.author, content: t.content };
  if (t.interactiveMarkdown !== undefined) {
    if (
      result.author !== "ChatGPT" ||
      typeof t.interactiveMarkdown !== "string" ||
      !t.interactiveMarkdown.trim() ||
      t.interactiveMarkdown.length > 512 * 1024
    )
      throw Error();
    result.interactiveMarkdown = t.interactiveMarkdown;
  }
  for (const key of ["id", "parentId", "model"] as const) {
    const val = identifier(t[key]);
    if (val) result[key] = val;
  }
  if (metadataSource(t.metadataSource)) result.metadataSource = metadataSource(t.metadataSource);
  const time = timestamp(t.timestamp);
  if (time) result.timestamp = time;
  if (label(t.modelName)) result.modelName = label(t.modelName);
  if (t.attachments !== undefined) {
    if (!Array.isArray(t.attachments) || t.attachments.length > 512) throw Error();
    result.attachments = t.attachments.map((f) => {
      if (!f || typeof f.name !== "string" || !f.name || f.name.length > 1024) throw Error();
      const a: Attachment = { name: f.name };
      if (integer(f.size, Number.MAX_SAFE_INTEGER)) a.size = f.size;
      if (typeof f.mimeType === "string" && /^[\w.+-]{1,80}\/[\w.+-]{1,100}$/.test(f.mimeType))
        a.mimeType = f.mimeType;
      return a;
    });
  }
  if (t.rich !== undefined) {
    if (!Array.isArray(t.rich) || t.rich.length > 4096) throw Error();
    let last = 0;
    result.rich = t.rich.map((s) => {
      if (
        !s ||
        !richKinds.includes(s.kind) ||
        !integer(s.start, result.content.length) ||
        !integer(s.end, result.content.length) ||
        s.start < last ||
        s.end <= s.start
      )
        throw Error();
      last = s.end;
      return { kind: s.kind, start: s.start, end: s.end };
    });
  }
  if (t.omissions !== undefined) {
    if (!Array.isArray(t.omissions) || t.omissions.length > 4096) throw Error();
    result.omissions = [
      ...new Set<string>(t.omissions.map((o) => (reasons.has(o) ? o : "unsupported")))
    ];
  }
  return result;
}

// Charge rich spans and reference labels as well as text. Use a single rolling
// budget on both sides of the port, the clipboard route and the offline worker.
export function captureBudget() {
  const encoder = new TextEncoder();
  let total = 0;
  return (turn: CaptureMessage) => {
    const bytes = encoder.encode(turn.content).length;
    const cost =
      bytes +
      (turn.interactiveMarkdown ? encoder.encode(turn.interactiveMarkdown).length : 0) +
      (turn.attachments ?? []).reduce((n, file) => n + encoder.encode(file.name).length + 256, 0) +
      (turn.rich?.length ?? 0) * 64;
    total += cost;
    if (bytes > 8 * 1024 * 1024 || total > 64 * 1024 * 1024)
      throw new RangeError("Capture exceeds size limit.");
    return cost;
  };
}
