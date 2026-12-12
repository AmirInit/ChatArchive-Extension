export interface Profile {
  owner: string;
  repo: string;
  branch: string;
  /** Approved, repository-relative archive boundary, e.g. "conversations". */
  root: string;
}

export function parseRepository(input: string): Pick<Profile, "owner" | "repo"> {
  const match =
    /^(?:https:\/\/github\.com\/)?([a-z0-9][a-z0-9_-]{0,99})\/([a-z0-9._-]{1,104})\/?$/i.exec(
      input.trim()
    );
  const repo = match?.[2]?.replace(/\.git$/i, "");
  if (!match?.[1] || !repo || /^\.+$/.test(repo) || repo.length > 100) {
    throw new Error("Enter owner/repository or its HTTPS GitHub URL.");
  }
  return { owner: match[1], repo };
}

export function repository(profile: Profile): string {
  const { owner, repo } = parseRepository(profile.owner + "/" + profile.repo);
  if (owner !== profile.owner || repo !== profile.repo) throw new Error("Invalid repository.");
  return owner + "/" + repo;
}

export function ref(name: string) {
  if (
    !name ||
    name.length > 255 ||
    name.includes("..") ||
    name.startsWith("-") ||
    name
      .split("/")
      .some(
        (part) =>
          !/^[\p{L}\p{N}_.+-]+$/u.test(part) ||
          part.startsWith(".") ||
          part.endsWith(".") ||
          part.endsWith(".lock")
      )
  )
    throw new Error("Invalid or unsupported branch name.");
  return "heads/" + encodePath(name);
}

export const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
export const utf8 = new TextEncoder();

export function safeName(part: string) {
  return (
    part === part.normalize("NFC") &&
    utf8.encode(part).length <= 220 &&
    /^[\p{L}\p{M}\p{N}\p{Join_Control}_. ()+-]+$/u.test(part) &&
    !/^[ .]|[ .]$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)|^archive-index$/i.test(
      part.normalize("NFKC")
    )
  );
}

export function directory(root: string, relative: string) {
  const path = relative === "" ? root : root + "/" + relative;
  if (!root || path.split("/").length > 10 || !path.split("/").every(safeName)) {
    throw new Error(
      "Use up to ten folder names under an approved root. Hidden, unsafe and reserved names are blocked."
    );
  }
  return path;
}

export function slug(title: string) {
  const cleaned = title
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\p{M}\p{Join_Control}]+/gu, "-")
    .replace(/^-+/, "");
  return Array.from(cleaned).slice(0, 36).join("").replace(/-+$/, "") || "conversation";
}
