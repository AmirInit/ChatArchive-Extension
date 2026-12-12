import type { Capture } from "../content/capture.ts";
import { captureBudget, readTurn, sourceFields } from "../content/fields.ts";
import "../content/chatgpt.js";

type Chat = Record<string, unknown>;
const MiB = 1024 * 1024;
function invalid(): never {
  throw Error("Invalid or oversized ChatGPT export.");
}
export function threadId(url: string) {
  const source = new URL(url);
  if (source.origin !== "https://chatgpt.com" || source.password || source.username) return;
  return source.pathname.match(/^\/(?:g\/[^/]+\/)?c\/([\w-]{1,160})\/?$/)?.[1];
}

// Stream a top-level array of conversation objects. At most one unrelated
// record is parsed at a time. Never return account-wide data to the workspace.
async function matchingRecord(file: Blob, id: string) {
  if (file.size === 0 || file.size > 512 * MiB) invalid();
  let state: "first" | "item" | "comma" | "done" = "first",
    array = false,
    allowEnd = false;
  let depth = 0,
    quoted = false,
    escaped = false,
    record = "",
    candidate: Chat | undefined;
  const reader = file
    .stream()
    .pipeThrough(new TextDecoderStream("utf-8", { fatal: true }))
    .getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      let start = 0;
      for (let i = 0; i < value.length; i++) {
        const c = value[i];
        if (depth === 0) {
          if (c === " " || c === "\n" || c === "\r" || c === "\t") continue;
          if (state === "first") {
            if (c === "[") {
              array = true;
              state = "item";
              allowEnd = true;
              continue;
            }
            state = "item";
          }
          if (array && c === "]" && (allowEnd || state === "comma")) {
            state = "done";
            allowEnd = false;
            continue;
          }
          if (state === "comma" && c === ",") {
            state = "item";
            continue;
          }
          if (state !== "item" || c !== "{") invalid();
          start = i;
          depth = 1;
          allowEnd = false;
          continue;
        }
        if (quoted) {
          if (escaped) escaped = false;
          else if (c === "\\") escaped = true;
          else if (c === '"') quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === "{" || c === "[") {
          if (++depth > 256) invalid();
        } else if ((c === "}" || c === "]") && --depth === 0) {
          record += value.slice(start, i + 1);
          if (record.length > 32 * MiB) invalid();
          const current: Chat = JSON.parse(record);
          if ([current.id, current.conversation_id, current.conversationId].includes(id)) {
            if (candidate) invalid();
            candidate = current;
          }
          record = "";
          state = array ? "comma" : "done";
        }
      }
      if (depth) record += value.slice(start);
      if (record.length > 32 * MiB) invalid();
    }
  } finally {
    await reader.cancel();
  }
  if (depth || state !== "done") invalid();
  if (!candidate) throw Error("No matching conversation.");
  return candidate;
}

export async function importConversation(file: Blob, url: string): Promise<Capture> {
  const id = threadId(url);
  if (!id) invalid();
  const raw = await matchingRecord(file, id);
  const { parseChatGPT } = (
    globalThis as unknown as {
      ChatArchive: { parseChatGPT: (chat: Chat, id: string, strategy: string) => Chat };
    }
  ).ChatArchive;
  const parsed = parseChatGPT(raw, id, "chatgpt-export");
  if (!Array.isArray(parsed.messages) || !parsed.messages.length || parsed.messages.length > 100000)
    invalid();
  const charge = captureBudget();
  const messages = parsed.messages.map((row) => {
    const msg = readTurn(row);
    charge(msg);
    return msg;
  });
  const origin = new URL(url);
  return {
    ...sourceFields(parsed),
    provider: "chatgpt",
    url: origin.origin + origin.pathname,
    title: typeof parsed.title === "string" ? parsed.title.slice(0, 500) : "",
    messages,
    source: "file",
    strategy: "chatgpt-export",
    branchVerified: parsed.branch === true && !parsed.historyPartial,
    completeness: parsed.partial ? "partial" : parsed.branch ? "branch" : "unverified"
  };
}
