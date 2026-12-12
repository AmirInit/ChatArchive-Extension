import { contextBundle } from "./context.ts";
import { bodyText, markdown, type Conversation } from "./model.ts";
import { filename } from "./safety.ts";
export function details(c: Conversation) {
  return [
    c.providerName,
    c.models.join(", ") || c.modelName || c.model || "Unknown model",
    "Created " +
      (c.createdAt ?? "unknown") +
      (c.createdAtSource?.startsWith("inferred") ? " (inferred)" : ""),
    "Modified " +
      (c.modifiedAt ?? "unknown") +
      (c.modifiedAtSource?.startsWith("inferred") ? " (inferred)" : ""),
    "Exported " + c.exportedAt,
    c.extraction.completeness,
    c.messageCount + " messages",
    c.coverage.attachments ? "File references only" : "",
    c.coverage.omissions.length ? "Omitted · " + c.coverage.omissions.join(", ") : ""
  ]
    .filter(Boolean)
    .join(" · ");
}
export function heading(m: Conversation["messages"][number]) {
  return [m.role, m.timestamp, m.model, m.modelName].filter(Boolean).join(" · ");
}
export function plain(c: Conversation) {
  return [c.title, details(c), ...c.messages.map((m) => heading(m) + "\n" + bodyText(m))].join(
    "\n\n"
  );
}
export function html(c: Conversation) {
  const esc = (text: string) =>
    text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(c.title)}</title><style>body{max-width:48rem;margin:3rem auto;padding:1rem;font:16px/1.6 system-ui;color:#16223a}pre{white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext;font:inherit}h2{font-size:1rem;color:#036755}</style><h1 dir="auto">${esc(c.title)}</h1>${esc(details(c))}${c.messages.map((m) => `<h2>${esc(heading(m))}</h2><pre dir="auto">${esc(bodyText(m))}</pre>`).join("")}`;
}
export function csv(c: Conversation) {
  const quote = (s: string) =>
    '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"';
  return [
    "index,role,content,completeness,provider,created_at,created_at_source,modified_at,modified_at_source,exported_at,timestamp,model",
    ...c.messages.map((m) =>
      [
        m.index,
        m.role,
        quote(bodyText(m)),
        c.extraction.completeness,
        quote(c.providerName),
        c.createdAt,
        c.createdAtSource,
        c.modifiedAt,
        c.modifiedAtSource,
        c.exportedAt,
        m.timestamp,
        quote(m.model ?? "")
      ].join(",")
    )
  ].join("\r\n");
}
export function downloadBase(c: Conversation, template: string) {
  const values: Record<string, string> = {
    platform: c.provider,
    title: c.title,
    date: c.exportedAt.slice(0, 10),
    time: c.exportedAt.slice(11, 19).replaceAll(":", "-"),
    source: c.extraction.source,
    strategy: c.extraction.strategy,
    count: String(c.messageCount)
  };
  const base = filename(
    (template || "{title}").replace(/\{(\w+)\}/g, (_, key: string) =>
      Object.hasOwn(values, key) ? values[key]! : ""
    )
  );
  return base + "--" + c.extraction.completeness + "-" + c.id.slice(0, 10);
}
export function download(c: Conversation, format: string, template: string, metadata: boolean) {
  const ext = format === "obsidian" ? "md" : format === "context" ? "context.md" : format;
  const content =
    format === "context"
      ? contextBundle(c)
      : format === "json"
        ? JSON.stringify(c, null, 2)
        : format === "html"
          ? html(c)
          : format === "txt"
            ? plain(c)
            : format === "csv"
              ? csv(c)
              : markdown(c, metadata || format === "obsidian");
  downloadBytes(downloadBase(c, template) + "." + ext, content);
}
export function downloadBytes(name: string, content: string | Uint8Array<ArrayBuffer>) {
  const link = document.createElement("a");
  link.download = name;
  link.href = URL.createObjectURL(new Blob([content], { type: "application/octet-stream" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
