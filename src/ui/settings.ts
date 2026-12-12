import type { Profile } from "../github/paths.ts";
export interface SavedProfile extends Profile {
  folder: string;
  branches: string[];
  favorites: string[];
  recent: string[];
}
export interface Settings {
  version: 2;
  theme: string;
  template: string;
  metadata: boolean;
  format: string;
  limit: number;
  scope: string;
  githubFormat: string;
  profiles: SavedProfile[];
  preferred: string;
  history: { url: string; date: string }[];
}
export const profileKey = (p: Profile) => p.owner + "/" + p.repo + " · " + p.root;
export function migrate(raw: Record<string, unknown>): Settings {
  const saved = raw.archiveSettings as Settings | undefined;
  if (saved?.version === 2) return saved;
  if (saved)
    throw Error("Settings require a newer version. Existing settings have been preserved.");
  return {
    version: 2,
    theme: "system",
    template: typeof raw.filenameTemplate === "string" ? raw.filenameTemplate : "",
    metadata: raw.includeMetadata !== false,
    format: ["json", "txt", "csv", "html", "pdf", "obsidian"].includes(String(raw.exportFormat))
      ? String(raw.exportFormat)
      : "md",
    limit: Math.min(100000, Math.max(0, Math.floor(Number(raw.messageLimit) || 0))),
    scope: "",
    githubFormat: "both",
    profiles: [],
    preferred: "",
    history: []
  };
}
const previous = new WeakMap<Settings, Settings>();
async function snapshot() {
  await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  return migrate(
    await chrome.storage.local.get([
      "archiveSettings",
      "filenameTemplate",
      "includeMetadata",
      "exportFormat",
      "messageLimit"
    ])
  );
}
export async function readSettings() {
  const value = await snapshot();
  previous.set(value, structuredClone(value));
  return value;
}

// Extension storage can return object keys in sorted order. Array order still matters.
function comparable(value: unknown) {
  return JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]])
        )
      : item
  );
}

// Never let another open review tab restore an old profile or undo unrelated changes.
export function mergePreferences(before: Settings, after: Settings, latest: Settings): Settings {
  const merged = { ...latest };
  for (const key of Object.keys(after) as (keyof Settings)[]) {
    const old = comparable(before[key]);
    const next = comparable(after[key]);
    if (old === next) continue;
    const current = comparable(latest[key]);
    if (current !== old && current !== next)
      throw Error(
        "Preferences changed in another tab. Reopen settings before changing the same preference."
      );
    Object.assign(merged, { [key]: after[key] });
  }
  return merged;
}
export function saveSettings(value: Settings) {
  const after = structuredClone(value);
  return navigator.locks.request("chatarchive-preferences", async () => {
    const data = mergePreferences(previous.get(value)!, after, await snapshot());
    await chrome.storage.local.set({ archiveSettings: data });
    previous.set(value, after);
  });
}
