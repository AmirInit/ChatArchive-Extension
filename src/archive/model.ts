import { coverage, dates, languageTag, timestamp } from "./coverage.ts";
import { getPlatformById } from "../core/platforms.ts";
import type { Segment } from "../content/fields.ts";
import type { Capture, CaptureMessage } from "../content/capture.ts";
import { inferRole } from "../core/conversation.ts";
import { cleanLinks, redact } from "./safety.ts";

export type Format = "both" | "md" | "json";
export interface Choices {
  title: string;
  selected: ReadonlySet<number>;
  scope?: string;
  tags?: string[];
  project?: string;
  notes?: string;
  redact?: boolean;
}
export async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, "0")).join("");
}

const routes: Record<string, RegExp> = {
  chatgpt: /\/(?:c|share)\/([\w-]+)\/?$/,
  claude: /^\/(?:chat|share)\/([\w-]+)\/?$/,
  gemini: /^\/(?:u\/\d+\/)?(?:app(?:\/c)?|share)\/([\w-]+)\/?$/,
  perplexity: /^\/search\/([^/]+)\/?$/,
  deepseek: /^\/a\/chat\/s\/([\w-]+)\/?$/,
  grok: /\/c\/([\w-]+)\/?$/
};
export function sourceIdentity(data: Capture) {
  const u = new URL(data.url);
  if (u.protocol !== "https:" || u.username || u.password) throw Error("Invalid source URL.");
  const path = u.pathname.replace(/\/+$/, "");
  const id = routes[data.provider]?.exec(path)?.[1];
  return { url: u.origin + path, conversationId: id || null };
}
export async function normalize(data: Capture, options: Choices, now = new Date()) {
  const clean = (s: string) => (options.redact ? redact(cleanLinks(s)) : cleanLinks(s));
  const title = clean(options.title.trim().normalize("NFC"));
  if (!title) throw Error("Enter an archive title.");
  const { url, conversationId } = sourceIdentity(data);
  const accountScope = await sha256(
    "chatarchive-account-v1:" + (options.scope?.trim().normalize("NFC") || "default")
  );
  // Ambiguous home URLs use a snapshot identity, so two chats never share one URL slot.
  const fallback = conversationId
    ? null
    : await sha256(JSON.stringify(data.messages.map((m) => [m.author, m.content])));
  const id = await sha256(
    JSON.stringify([data.provider, accountScope, conversationId ?? [url, fallback]])
  );
  const rows = data.messages.filter((_, index) => options.selected.has(index));
  const report = coverage(data, rows);
  const source =
    (["state", "dom", "api", "page", "file"] as const).find((v) => v === data.source) ?? null;
  const messages = [];
  for (const [index, m] of data.messages.entries()) {
    if (!options.selected.has(index)) continue;
    if (index > 0 && index % 500 === 0) await new Promise((r) => setTimeout(r, 0));
    const role = inferRole(m.author, "You");
    messages.push({
      index,
      id: m.id ? clean(m.id) : null,
      parentId: m.parentId ? clean(m.parentId) : null,
      role,
      author: clean(m.author),
      model: role === "assistant" && m.model ? clean(m.model) : null,
      modelName: role === "assistant" && m.modelName ? clean(m.modelName) : null,
      timestamp: timestamp(m.timestamp),
      metadataSource:
        timestamp(m.timestamp) || (role === "assistant" && (m.model || m.modelName))
          ? (m.metadataSource ?? source)
          : null,
      blocks: blocks(m, clean),
      ...(m.attachments?.length
        ? {
            attachments: m.attachments.map((f) => ({
              name: clean(f.name),
              status: "reference" as const,
              path: null,
              sha256: null,
              mimeType: f.mimeType ? clean(f.mimeType) : null,
              size: f.size ?? null
            }))
          }
        : {}),
      ...(m.omissions?.length ? { omissions: m.omissions } : {})
    });
  }
  if (!messages.length) throw Error("Select at least one message.");
  const subset = messages.length < data.messages.length;
  const completeness =
    report.history === "partial" || report.omissions.length
      ? ("partial" as const)
      : data.completeness;
  const models = [...new Set(messages.flatMap((m) => (m.model ? [m.model] : [])))];
  const body = {
    schema: "chatarchive.archive/v1" as const,
    id,
    provider: data.provider,
    providerName: getPlatformById(data.provider)?.name ?? data.provider,
    extensionVersion: globalThis.chrome?.runtime?.getManifest?.().version ?? null,
    conversationId: conversationId ? clean(conversationId) : null,
    accountScope,
    identity: conversationId ? "provider" : "snapshot",
    originalTitle: clean(data.title),
    title,
    sourceUrl: clean(url),
    ...dates(data),
    providerProject: data.projectName ? clean(data.projectName) : null,
    metadataSource:
      data.createdAt ||
      data.modifiedAt ||
      data.model ||
      data.modelName ||
      data.projectName ||
      data.language
        ? (data.metadataSource ?? source)
        : null,
    language: languageTag(data.language),
    model: data.model ? clean(data.model) : null,
    modelName: data.modelName ? clean(data.modelName) : null,
    models,
    coverage: report,
    extraction: {
      source: data.source,
      strategy: data.strategy,
      completeness,
      subset,
      redacted: !!options.redact
    },
    messageCount: messages.length,
    annotations: {
      project: clean(options.project?.trim() || ""),
      tags: (options.tags ?? []).map((t) => clean(t.trim())).filter(Boolean),
      notes: clean(options.notes ?? "")
    },
    messages
  };
  return {
    ...body,
    contentHash: await sha256(JSON.stringify(body)),
    exportedAt: now.toISOString()
  };
}

type Block = { type: "markdown"; text: string; kind?: Segment["kind"] };
function blocks(row: CaptureMessage, clean: (text: string) => string): Block[] {
  const safe = clean(row.content);
  const plain: Block[] = [{ type: "markdown", text: safe }];
  if (!row.rich?.length) return plain;
  const result: Block[] = [];
  let offset = 0;
  for (const { start, end, kind } of row.rich) {
    if (offset < start)
      result.push({ type: "markdown", text: clean(row.content.slice(offset, start)) });
    result.push({ type: "markdown", kind, text: clean(row.content.slice(start, end)) });
    offset = end;
  }
  if (offset < row.content.length)
    result.push({ type: "markdown", text: clean(row.content.slice(offset)) });
  // A URL or a credential can straddle two ranges. Whole-turn redaction takes priority.
  return result.map((b) => b.text).join("") === safe ? result : plain;
}
export type Conversation = Awaited<ReturnType<typeof normalize>>;
export function bodyText(message: Conversation["messages"][number]) {
  return message.blocks.map((b) => b.text).join(message.blocks.some((b) => b.kind) ? "" : "\n\n");
}

function singleLine(text: string) {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();
}

function readableDate(value: string | null, source: string | null) {
  return value
    ? value + (source?.startsWith("inferred") ? " (inferred from a message)" : "")
    : "Unknown";
}
function yaml(value: unknown) {
  // JSON flow collections and quoted scalars are valid YAML 1.2. Escape line
  // separators explicitly so even a title pasted from Markdown stays one scalar.
  return JSON.stringify(value).replace(
    /[\u0085\u2028\u2029]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")
  );
}
export function markdown(c: Conversation, info = true) {
  const note = c.annotations;
  const fields = {
    schema: c.schema,
    id: c.id,
    title: c.title,
    original_title: c.originalTitle,
    provider: c.provider,
    provider_name: c.providerName,
    provider_project: c.providerProject,
    metadata_source: c.metadataSource,
    writing_blocks: c.coverage.writingBlocks,
    missing_writing_turns: c.coverage.missingWritingTurns,
    unassigned_writing: c.coverage.unassignedWriting,
    missing_citation_turns: c.coverage.missingCitationTurns,
    conversation_id: c.conversationId,
    model: c.model,
    model_name: c.modelName,
    models: c.models,
    created_at: c.createdAt,
    created_at_source: c.createdAtSource,
    updated_at: c.modifiedAt,
    updated_at_source: c.modifiedAtSource,
    exported: c.exportedAt,
    exported_at: c.exportedAt,
    language: c.language,
    message_count: c.messageCount,
    completeness: c.extraction.completeness,
    source_url: c.sourceUrl,
    extraction_strategy: c.extraction.strategy,
    start_verified: c.coverage.startVerified,
    branch_verified: c.coverage.branchVerified,
    expected_count: c.coverage.expectedCount,
    missing_count: c.coverage.missingCount,
    omissions: c.coverage.omissions,
    attachment_references: c.coverage.attachments,
    extension_version: c.extensionVersion,
    project: note.project || null,
    tags: note.tags,
    redacted: c.extraction.redacted
  };
  const header = ["---", ...Object.entries(fields).map(([k, v]) => k + ": " + yaml(v)), "---"].join(
    "\n"
  );
  const display = c.models.join(", ") || c.modelName || c.model || "Unknown";
  return (
    [
      header,
      "# " + singleLine(c.title),
      info
        ? [
            "## Conversation information",
            "",
            "- **AI platform** · " + c.providerName,
            "- **Models** · " + singleLine(display),
            ...(c.providerProject
              ? ["- **Provider project** · " + singleLine(c.providerProject)]
              : []),
            "- **Created** · " + readableDate(c.createdAt, c.createdAtSource),
            "- **Last modified** · " + readableDate(c.modifiedAt, c.modifiedAtSource),
            "- **Exported** · " + c.exportedAt,
            "- **Messages** · " + c.messageCount,
            "- **Capture** · " + c.extraction.completeness + " · " + c.extraction.strategy,
            "- **Source** · <" + c.sourceUrl + ">"
          ].join("\n")
        : `**${c.extraction.completeness}** · ${c.messageCount} messages · ${c.providerName}`,
      c.extraction.redacted ? "Credential redaction enabled." : "",
      c.coverage.attachments ? "Attachment references only. Original files are not included." : "",
      c.coverage.omissions.length ? "Known omissions · " + c.coverage.omissions.join(", ") : "",
      c.coverage.unassignedWriting
        ? "A Writing Block had no verified message association. Review the original."
        : "",
      c.coverage.missingWritingTurns
        ? "Missing or unresolved Writing Block content in " +
          c.coverage.missingWritingTurns +
          " message(s)."
        : "",
      note.project ? "Project · " + singleLine(note.project) : "",
      note.notes ? "## Archive notes\n\n" + note.notes : "",
      ...c.messages.map((m) =>
        [
          "## " +
            singleLine(
              [m.index + 1, m.role, m.timestamp, m.model, m.modelName].filter(Boolean).join(" · ")
            ),
          bodyText(m),
          ...(m.attachments ?? []).map(
            (a) => "File reference · " + singleLine(a.name) + " (not downloaded)"
          ),
          m.omissions?.length ? "Omitted · " + m.omissions.join(", ") : ""
        ]
          .filter(Boolean)
          .join("\n\n")
      )
    ]
      .filter(Boolean)
      .join("\n\n") + "\n"
  );
}

export interface ArchivePackage {
  id: string;
  title: string;
  completeness: Conversation["extraction"]["completeness"];
  hash: string;
  files: Record<string, string>;
}
export async function pack(c: Conversation, format: Format): Promise<ArchivePackage> {
  const files: Record<string, string> = {};
  if (format !== "md") files["conversation.json"] = JSON.stringify(c, null, 2) + "\n";
  if (format !== "json") files["conversation.md"] = markdown(c);
  const checksums = Object.fromEntries(
    await Promise.all(Object.entries(files).map(async ([name, text]) => [name, await sha256(text)]))
  );
  const { messages, ...metadata } = c;
  if (messages.length !== metadata.messageCount) throw Error("Inconsistent message count.");
  files["metadata.json"] = JSON.stringify({ ...metadata, checksums }, null, 2) + "\n";
  return {
    id: c.id,
    title: c.title,
    completeness: c.extraction.completeness,
    hash: await sha256("package-v1:" + format + ":" + c.contentHash),
    files
  };
}
