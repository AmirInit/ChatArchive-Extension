import type { Capture, CaptureMessage } from "../content/capture.ts";
import "../content/time.js";

export function timestamp(raw: unknown): string | null {
  const parser = (
    globalThis as unknown as { ChatArchive: { timestamp: (value: unknown) => string | undefined } }
  ).ChatArchive.timestamp;
  return parser(raw) ?? null;
}
export function languageTag(value: unknown) {
  if (
    typeof value !== "string" ||
    value.length > 35 ||
    !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(value)
  )
    return null;
  try {
    return Intl.getCanonicalLocales(value)[0] ?? null;
  } catch {
    return null;
  }
}

export function dates(data: Capture) {
  const created = timestamp(data.createdAt);
  const modified = timestamp(data.modifiedAt);
  const branch =
    data.branchVerified || data.completeness === "branch" || data.completeness === "complete";
  const first =
    (data.startVerified || branch) && !data.tail ? timestamp(data.messages[0]?.timestamp) : null;
  const last = branch ? timestamp(data.messages.at(-1)?.timestamp) : null;
  const createdAt = created ?? first;
  const modifiedAt = modified ?? last;
  const inverted = createdAt && modifiedAt && Date.parse(modifiedAt) < Date.parse(createdAt);
  return {
    createdAt: inverted && !created ? null : createdAt,
    createdAtSource: created ? "provider" : first && !inverted ? "inferred-first-message" : null,
    modifiedAt: inverted && (!modified || created) ? null : modifiedAt,
    modifiedAtSource:
      inverted && (!modified || created)
        ? null
        : modified
          ? "provider"
          : last
            ? "inferred-last-message"
            : null
  };
}

// Coverage dimensions intentionally do not collapse into one confidence score.
export function coverage(data: Capture, rows: readonly CaptureMessage[] = data.messages) {
  const subset = rows.length !== data.messages.length;
  const expectedCount =
    data.expected && data.expected >= data.messages.length ? data.expected : null;
  const missingCount = expectedCount === null ? null : expectedCount - rows.length;
  const partial = !!(
    subset ||
    data.tail ||
    missingCount ||
    data.historyPartial ||
    (data.completeness === "partial" && !data.branchVerified && data.historyPartial !== false)
  );
  const branch =
    !partial &&
    (data.branchVerified === true ||
      data.completeness === "branch" ||
      data.completeness === "complete");
  const startVerified =
    !data.tail && !!(branch || data.startVerified) && rows[0] === data.messages[0];
  let attachments = 0,
    richBlocks = 0,
    writingBlocks = 0,
    missingWritingTurns = 0,
    missingCitationTurns = 0,
    characters = 0,
    timestamps = 0,
    modeled = 0;
  const omissions = new Set<string>();
  if (data.unassignedWriting) omissions.add("writing");
  for (const row of rows) {
    characters += row.content.length;
    attachments += row.attachments?.length ?? 0;
    for (const segment of row.rich ?? []) {
      richBlocks++;
      if (segment.kind === "writing") writingBlocks++;
    }
    for (const code of row.omissions ?? []) omissions.add(code);
    if (row.omissions?.includes("writing")) missingWritingTurns++;
    if (row.omissions?.includes("citation")) missingCitationTurns++;
    if (timestamp(row.timestamp)) timestamps++;
    if (row.model) modeled++;
  }
  return {
    history: partial
      ? "partial"
      : branch
        ? "selected-branch"
        : !startVerified
          ? "possible-tail"
          : "unverified",
    startVerified,
    branchVerified: branch,
    tail: !!data.tail,
    expectedCount,
    missingCount,
    capturedCount: data.messages.length,
    alternateBranches: data.alternateBranches ?? null,
    fidelity: omissions.size ? "omissions" : "unverified",
    richCoverage: [...omissions].some((k) => !["image", "attachment", "citation"].includes(k))
      ? "omissions"
      : richBlocks
        ? "captured"
        : "unknown",
    richBlocks,
    writingBlocks,
    missingWritingTurns,
    unassignedWriting: data.unassignedWriting === true,
    missingCitationTurns,
    characters,
    attachments,
    attachmentCoverage: attachments ? "references-only" : "unknown",
    omissions: [...omissions].sort(),
    timestamps,
    modeled
  };
}
export type Coverage = ReturnType<typeof coverage>;
