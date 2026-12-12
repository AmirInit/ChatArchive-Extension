import type { ArchivePackage as Archive } from "../archive/model.ts";
import { api, ApiError, sha, type Api } from "./api.ts";
import {
  directory,
  encodePath,
  ref,
  repository,
  safeName,
  slug,
  utf8,
  type Profile
} from "./paths.ts";
import { head, snapshot, verifyRef } from "./tree.ts";

export { connect, connected, disconnect } from "./api.ts";
export { parseRepository, type Profile } from "./paths.ts";
export { folders } from "./tree.ts";

export type { Archive };

interface Index {
  version: 1;
  id: string;
  hash: string;
  completeness: string;
  path: string;
  blobs: Record<string, string>;
}

const allowedFiles = new Set(["conversation.md", "conversation.json", "metadata.json"]);
const isHash = (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const conflict = () =>
  new Error("Archive changed since review. Inspect the latest version and review again.");
const damaged = () =>
  new Error("Invalid archive index. Check the files and restore the index from Git history.");

function checkFiles(files: Record<string, string>) {
  const keys = Object.keys(files);
  return (
    keys.some((name) => name.startsWith("conversation.")) &&
    keys.every(
      (name) => allowedFiles.has(name) && typeof files[name] === "string" && files[name] !== ""
    )
  );
}

function validate(archive: Archive) {
  if (
    !isHash(archive.id) ||
    !isHash(archive.hash) ||
    !["complete", "branch", "unverified", "partial"].includes(archive.completeness) ||
    !checkFiles(archive.files)
  )
    throw new Error("Invalid archive identity, status or file list.");

  let bytes = 0;
  for (const content of Object.values(archive.files)) {
    bytes += utf8.encode(content).length;
    if (bytes > 12 * 1024 * 1024)
      throw new Error("Archive exceeds the 12 MiB GitHub limit in ChatArchive. Save locally.");
  }
}

function identity(archive: Archive, length: number) {
  const status = archive.completeness;
  const suffix = status === "complete" ? "" : "-" + status;
  const partial = status === "partial" ? "-" + archive.hash.slice(0, length) : "";
  return archive.id.slice(0, length) + suffix + partial;
}

async function readIndex(client: Api, id: string, archive: Archive): Promise<Index> {
  const data = await client.get<{ encoding: string; content: string }>("/git/blobs/" + sha(id));
  try {
    if (data.encoding !== "base64" || data.content.length > 24000) throw damaged();
    const bytes = Uint8Array.from(atob(data.content), (char) => char.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if ((await blobName(text)) !== id) throw damaged();
    const index: Index = JSON.parse(text);
    if (
      index.version !== 1 ||
      index.id !== archive.id ||
      index.completeness !== archive.completeness ||
      !isHash(index.hash) ||
      (archive.completeness === "partial" && index.hash !== archive.hash) ||
      !checkFiles(index.blobs) ||
      !index.path.endsWith("--" + identity(archive, 24)) ||
      !index.path.split("/").every(safeName) ||
      Object.keys(index).some(
        (key) => !["version", "id", "completeness", "hash", "path", "blobs"].includes(key)
      )
    )
      throw damaged();
    Object.values(index.blobs).forEach(sha);
    return index;
  } catch {
    throw damaged();
  }
}

// Read the indexed metadata by object ID once when a write would replace it.
// A failed or unsupported comparison must not fall through to a write.
async function protectExisting(client: Api, old: Index, archive: Archive) {
  const oid = old.blobs["metadata.json"];
  if (!oid) throw damaged();
  const file = await client.get<{ encoding: string; content: string }>("/git/blobs/" + sha(oid));
  const invalid = () =>
    new Error("Cannot verify archive metadata. Keep the existing archive and save locally.");
  let previous, next;
  try {
    if (
      file.encoding !== "base64" ||
      typeof file.content !== "string" ||
      file.content.length > 1024 * 1024
    )
      throw invalid();
    const bytes = Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if ((await blobName(text)) !== oid) throw invalid();
    previous = JSON.parse(text);
    next = JSON.parse(archive.files["metadata.json"]!);
    for (const entry of [previous, next]) {
      if (
        entry.schema !== "chatarchive.archive/v1" ||
        entry.id !== archive.id ||
        entry.extraction?.completeness !== archive.completeness ||
        !Number.isSafeInteger(entry.messageCount) ||
        entry.messageCount < 1
      )
        throw invalid();
      const fields = entry.coverage;
      if (fields !== undefined) {
        if (
          !Array.isArray(fields.omissions) ||
          typeof fields.startVerified !== "boolean" ||
          typeof fields.branchVerified !== "boolean"
        )
          throw invalid();
        for (const key of qualityCounts)
          if (!Number.isSafeInteger(fields[key]) || fields[key] < 0) throw invalid();
      }
    }
  } catch {
    throw invalid();
  }
  const before = previous.coverage,
    after = next.coverage;
  if (
    next.messageCount < previous.messageCount ||
    (before &&
      (!after ||
        qualityCounts.some((k) => after[k] < before[k]) ||
        (before.startVerified && !after.startVerified) ||
        (before.branchVerified && !after.branchVerified) ||
        after.omissions.some((o: string) => !before.omissions.includes(o)))) ||
    (previous.createdAtSource === "provider" && next.createdAtSource !== "provider") ||
    (previous.modifiedAtSource === "provider" && next.modifiedAtSource !== "provider")
  ) {
    throw Error(
      "This capture has fewer messages, less content or weaker evidence. The existing archive is protected. Retry full history or save locally."
    );
  }
}
const qualityCounts = [
  "characters",
  "writingBlocks",
  "richBlocks",
  "attachments",
  "timestamps",
  "modeled"
] as const;

type Action = "create" | "update" | "unchanged";

async function inspect(
  client: Api,
  profile: Profile,
  relative: string,
  archive: Archive,
  commit: string
) {
  const view = await snapshot(client, commit);
  const indexDir = profile.root + "/archive-index";
  const name = identity(archive, 64) + ".json";
  const entry = await view.blob(indexDir, name);
  if (entry?.size && entry.size > 16384) throw damaged();
  const old = entry && (await readIndex(client, entry.sha, archive));
  const path =
    old?.path ??
    [relative, slug(archive.title) + "--" + identity(archive, 24)].filter(Boolean).join("/");
  const parts = path.split("/");
  const folder = parts.pop()!;
  if (!safeName(folder)) throw damaged();
  const target = directory(profile.root, parts.join("/")) + "/" + folder;

  let action: Action = "create";
  if (old) {
    for (const [file, hash] of Object.entries(old.blobs)) {
      if (!Object.hasOwn(archive.files, file))
        throw new Error("Select all previously saved formats to avoid stale files.");
      const blob = await view.blob(target, file);
      if (blob?.sha !== hash)
        throw new Error(
          "Archived files changed outside ChatArchive. Reconcile manual edits before saving."
        );
    }
    for (const file of Object.keys(archive.files)) {
      if (!Object.hasOwn(old.blobs, file) && (await view.blob(target, file))) {
        throw new Error("An unrelated file already exists at the target path.");
      }
    }
    action =
      old.hash === archive.hash &&
      Object.keys(old.blobs).length === Object.keys(archive.files).length
        ? "unchanged"
        : "update";
    if (action === "update") await protectExisting(client, old, archive);
  } else if (await view.tree(target)) {
    throw new Error(
      "An unindexed destination already exists. Restore its index or choose another folder."
    );
  }
  return {
    commit,
    root: view.root,
    indexSha: entry?.sha,
    indexPath: indexDir + "/" + name,
    path,
    target,
    action
  };
}

type Review = Awaited<ReturnType<typeof inspect>>;

// GitHub's Git Data API uses SHA-1 object names. This is separate from the archive's SHA-256 integrity hash.
async function blobName(content: string) {
  const bytes = utf8.encode(content);
  const header = utf8.encode("blob " + bytes.length + "\0");
  const buffer = new Uint8Array(header.length + bytes.length);
  buffer.set(header);
  buffer.set(bytes, header.length);
  const hash = await crypto.subtle.digest("SHA-1", buffer);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function changes(archive: Archive, plan: Review) {
  const blobs: Record<string, string> = {};
  const tree = [];
  for (const [file, content] of Object.entries(archive.files)) {
    blobs[file] = await blobName(content);
    tree.push({ type: "blob", mode: "100644", path: plan.target + "/" + file, content });
  }
  const { id, hash, completeness } = archive;
  const index: Index = { version: 1, id, hash, completeness, path: plan.path, blobs };
  tree.push({
    type: "blob",
    mode: "100644",
    path: plan.indexPath,
    content: JSON.stringify(index, null, 2) + "\n"
  });
  return tree;
}

async function publish(
  profile: Profile,
  relative: string,
  archive: Archive,
  expectedId: number,
  plan: Review,
  message: string
): Promise<string> {
  if (!message.trim() || message.length > 512 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(message)) {
    throw new Error("Use a single-line commit message of up to 512 characters.");
  }
  const branch = ref(profile.branch);
  const client = await api(profile, expectedId);
  let current = await head(client, profile);
  for (let attempt = 0; attempt < 2; attempt++) {
    const view =
      current === plan.commit ? plan : await inspect(client, profile, relative, archive, current);
    if (view.target !== plan.target) throw conflict();
    if (view.action === "unchanged") return current;
    if (plan.indexSha !== view.indexSha || view.action !== plan.action) throw conflict();

    const result = await client.write<{ sha: string }>("/git/trees", {
      base_tree: view.root,
      tree: await changes(archive, view)
    });
    const commit = await client.write<{ sha: string }>("/git/commits", {
      message: message.trim(),
      tree: sha(result?.sha),
      parents: [current]
    });
    const expected = sha(commit?.sha);
    const before = await head(client, profile);
    if (before === current) {
      try {
        const updated = await client.write<Parameters<typeof verifyRef>[0]>(
          "/git/refs/" + branch,
          { sha: expected, force: false },
          "PATCH"
        );
        if (verifyRef(updated, branch) !== expected)
          throw new Error("Publication unconfirmed. Verify the branch before retrying.");
        return expected;
      } catch (error) {
        if (!(error instanceof ApiError) || ![409, 422].includes(error.status) || attempt > 0)
          throw error;
        const latest = await head(client, profile);
        if (latest === current) throw error;
        current = latest;
      }
    } else {
      current = before;
    }
  }
  throw conflict();
}

/** Review performs reads only. Call publish after the user confirms these exact paths and files. */
export async function review(input: Profile, relativePath: string, source: Archive) {
  const profile = { ...input };
  const archive = { ...source, files: { ...source.files } };
  validate(archive);
  directory(profile.root, relativePath);
  const client = await api(profile);
  const repoId = client.id;
  const plan = await inspect(client, profile, relativePath, archive, await head(client, profile));
  const paths = Object.keys(archive.files)
    .map((name) => plan.target + "/" + name)
    .concat(plan.indexPath);
  const repoUrl = "https://github.com/" + repository(profile);

  return {
    paths: [...paths],
    action: plan.action,
    async publish(message: string) {
      const commit = await publish(profile, relativePath, archive, repoId, plan, message);
      return {
        url: repoUrl + "/commit/" + commit,
        files: paths.map((path) => repoUrl + "/blob/" + commit + "/" + encodePath(path))
      };
    }
  };
}
