import type { PlatformInfo, PlatformKind } from "./types.ts";

/** "fixture" records synthetic test coverage only. No level guarantees live compatibility. */
export type SupportLevel = "fixture" | "experimental";

export interface PlatformEntry extends PlatformInfo {
  /** `host` or `host/path-prefix`. Only named origins are supported. */
  hosts: string[];
  support: SupportLevel;
  userLabel: string;
  assistantLabel: string;
  note?: string;
}

function entry(
  id: string,
  name: string,
  kind: PlatformKind,
  support: SupportLevel,
  hosts: string[],
  extra: Partial<Pick<PlatformEntry, "userLabel" | "assistantLabel" | "note">> = {}
): PlatformEntry {
  return {
    id,
    name,
    kind,
    support,
    hosts,
    userLabel: extra.userLabel ?? "You",
    assistantLabel: extra.assistantLabel ?? name,
    ...(extra.note ? { note: extra.note } : {})
  };
}

export const PLATFORMS: readonly PlatformEntry[] = [
  // Hand-written adapters (src/content/platforms.js).
  entry("chatgpt", "ChatGPT", "chat", "fixture", ["chatgpt.com"]),
  entry("gemini", "Gemini", "chat", "fixture", ["gemini.google.com"]),
  entry("deepseek", "DeepSeek", "chat", "fixture", ["chat.deepseek.com"]),
  entry("grok", "Grok", "chat", "fixture", ["grok.com"]),
  entry("perplexity", "Perplexity", "chat", "fixture", ["perplexity.ai", "www.perplexity.ai"]),
  entry("claude", "Claude", "chat", "fixture", ["claude.ai"]),
  entry("mistral", "Mistral", "chat", "experimental", ["chat.mistral.ai"]),
  entry("huggingchat", "HuggingChat", "chat", "experimental", ["huggingface.co/chat"]),
  entry("meta-ai", "Meta AI", "chat", "experimental", ["meta.ai"]),
  entry("poe", "Poe", "chat", "experimental", ["poe.com"]),
  entry("copilot", "Copilot", "chat", "fixture", [
    "copilot.microsoft.com",
    "bing.com/chat",
    "www.bing.com/chat"
  ]),
  entry("phind", "Phind", "chat", "experimental", ["phind.com"]),
  entry("you", "You.com", "chat", "experimental", ["you.com", "www.you.com"]),

  entry("qwen", "Qwen Chat", "chat", "experimental", ["chat.qwen.ai", "qwen.ai"]),
  entry("kimi", "Kimi", "chat", "experimental", ["kimi.moonshot.cn", "kimi.com"])
];

export function matchesHostPattern(pattern: string, hostname: string, pathname = ""): boolean {
  const slash = pattern.indexOf("/");
  const host = slash === -1 ? pattern : pattern.slice(0, slash);
  const pathPrefix = slash === -1 ? "" : pattern.slice(slash);
  const normalizedHost = hostname.toLowerCase();

  const hostMatches = normalizedHost === host;
  if (!hostMatches) {
    return false;
  }
  if (!pathPrefix) {
    return true;
  }
  // `/chat` must match `/chat` and `/chat/abc` but not `/chatter`.
  return pathname === pathPrefix || pathname.startsWith(`${pathPrefix}/`);
}

export function detectPlatformByLocation(hostname: string, pathname = ""): PlatformEntry | null {
  return (
    PLATFORMS.find((platform) =>
      platform.hosts.some((pattern) => matchesHostPattern(pattern, hostname, pathname))
    ) ?? null
  );
}

export function detectPlatform(url: string | undefined | null): PlatformEntry | null {
  if (!url) {
    return null;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.port || parsed.username || parsed.password)
      return null;
    return detectPlatformByLocation(parsed.hostname, parsed.pathname);
  } catch {
    return null;
  }
}

export function getPlatformById(id: string): PlatformEntry | undefined {
  return PLATFORMS.find((platform) => platform.id === id);
}

export function toPlatformInfo(platform: PlatformEntry): PlatformInfo {
  return { id: platform.id, name: platform.name, kind: platform.kind };
}
