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
export async function readSettings() {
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
export function saveSettings(value: Settings) {
  return chrome.storage.local.set({ archiveSettings: value });
}
