import type { Capture } from "../content/capture.ts";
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
  const messages = [];
  for (const [index, m] of data.messages.entries()) {
    if (!options.selected.has(index)) continue;
    if (index > 0 && index % 500 === 0) await new Promise((r) => setTimeout(r, 0));
    messages.push({
      index,
      id: m.id ? clean(m.id) : null,
      parentId: m.parentId ? clean(m.parentId) : null,
      role: inferRole(m.author, "You"),
      author: clean(m.author),
      model: m.model ? clean(m.model) : null,
      timestamp:
        m.timestamp && Number.isFinite(Date.parse(m.timestamp))
          ? new Date(m.timestamp).toISOString()
          : null,
      blocks: [{ type: "markdown" as const, text: clean(m.content) }]
    });
  }
  if (!messages.length) throw Error("Select at least one message.");
  const subset = messages.length < data.messages.length;
  const completeness = subset ? ("partial" as const) : data.completeness;
  const body = {
    schema: "chatarchive.archive/v1" as const,
    id,
    provider: data.provider,
    conversationId: conversationId ? clean(conversationId) : null,
    accountScope,
    identity: conversationId ? "provider" : "snapshot",
    originalTitle: clean(data.title),
    title,
    sourceUrl: clean(url),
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
export type Conversation = Awaited<ReturnType<typeof normalize>>;
export function bodyText(message: Conversation["messages"][number]) {
  return message.blocks.map((b) => b.text).join("\n\n");
}

export function markdown(c: Conversation, metadata = true) {
  const header = metadata
    ? `---\nschema: ${c.schema}\nid: "${c.id}"\nprovider: ${JSON.stringify(c.provider)}\nexported: ${c.exportedAt}\ntags: ${JSON.stringify(c.annotations.tags)}\n---\n\n`
    : "";
  const note = c.annotations;
  return (
    [
      header + "# " + c.title,
      `**${c.extraction.completeness}** · ${c.messageCount} messages · ${c.provider}${c.extraction.redacted ? " · redacted" : ""}`,
      metadata ? `Source <${c.sourceUrl}>` : "",
      note.project ? "Project · " + note.project : "",
      note.notes ? "## Archive notes\n\n" + note.notes : "",
      ...c.messages.map(
        (m) =>
          `## ${m.index + 1} · ${m.role}${m.timestamp ? " · " + m.timestamp : ""}\n\n${bodyText(m)}`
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
