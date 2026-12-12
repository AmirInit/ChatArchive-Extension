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
const zipName = "conversation.zip";
const maxBytes = 12 * 1024 * 1024;
const tooLarge = () =>
  new Error("Archive exceeds the 12 MiB GitHub limit in ChatArchive. Save locally.");
const missingFormat = () => new Error("Select all previously saved formats to avoid stale files.");
const isHash = (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const conflict = () =>
  new Error("Archive changed since review. Inspect the latest version and review again.");
const damaged = () =>
  new Error("Invalid archive index. Check the files and restore the index from Git history.");

function checkFiles(files: Record<string, string>, zipped: boolean) {
  const keys = Object.keys(files);
  if (zipped)
    return (
      keys.length === 2 && Object.hasOwn(files, zipName) && Object.hasOwn(files, "metadata.json")
    );
  return (
    keys.some((name) => name.startsWith("conversation.")) &&
    keys.every(
      (name) => allowedFiles.has(name) && typeof files[name] === "string" && files[name] !== ""
    )
  );
}

// The external metadata names the original text payloads inside the ZIP.
// Validate this information without ever downloading or inflating remote archives.
function zipManifest(text: string, archive: Archive) {
  try {
    const meta = JSON.parse(text);
    const storage = meta.storage;
    const names = Object.keys(meta.checksums);
    if (
      meta.schema === "chatarchive.archive/v1" &&
      meta.id === archive.id &&
      !Object.hasOwn(meta, "localAttachments") &&
      meta.extraction?.completeness === archive.completeness &&
      Number.isSafeInteger(meta.messageCount) &&
      meta.messageCount > 0 &&
      names.length > 0 &&
      names.every(
        (name) =>
          (name === "conversation.md" || name === "conversation.json") &&
          isHash(meta.checksums[name])
      ) &&
      storage.format === "zip" &&
      storage.file === zipName &&
      Number.isSafeInteger(storage.size) &&
      storage.size > 0 &&
      storage.size <= maxBytes &&
      isHash(storage.sha256)
    )
      return { names, size: storage.size as number, sha256: storage.sha256 as string };
  } catch {
    // Keep untrusted metadata out of diagnostics.
  }
  throw new Error("Invalid ZIP metadata. Keep the existing archive and save locally.");
}

async function validate(archive: Archive) {
  const zip = archive.zipBytes;
  if (
    !isHash(archive.id) ||
    !isHash(archive.hash) ||
    !["complete", "branch", "unverified", "partial"].includes(archive.completeness) ||
    (zip === undefined
      ? !checkFiles(archive.files, false)
      : !(zip instanceof Uint8Array) ||
        Object.keys(archive.files).length !== 1 ||
        typeof archive.files["metadata.json"] !== "string")
  )
    throw new Error("Invalid archive identity, status or file list.");

  let bytes = zip?.byteLength ?? 0;
  for (const content of Object.values(archive.files)) {
    bytes += utf8.encode(content).length;
    if (bytes > maxBytes) throw tooLarge();
  }
  if (zip) {
    // Own the exact reviewed bytes across async confirmation and retries.
    archive.zipBytes = new Uint8Array(zip);
    const manifest = zipManifest(archive.files["metadata.json"]!, archive);
    if (
      manifest.size !== zip.byteLength ||
      manifest.sha256 !== (await digest("SHA-256", archive.zipBytes))
    )
      throw new Error("ZIP integrity check failed. Prepare a new archive before publishing.");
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
      !checkFiles(index.blobs, Object.hasOwn(index.blobs, zipName)) ||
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
  let previous, next, text;
  try {
    if (
      file.encoding !== "base64" ||
      typeof file.content !== "string" ||
      file.content.length > 1024 * 1024
    )
      throw invalid();
    const bytes = Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0));
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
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
  if (archive.zipBytes) {
    const saved = zipManifest(text, archive);
    const proposed = zipManifest(archive.files["metadata.json"]!, archive);
    if (saved.names.some((name) => !proposed.names.includes(name))) throw missingFormat();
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
  let names = archive.zipBytes ? [zipName, "metadata.json"] : Object.keys(archive.files);
  if (old) {
    const savedNames = Object.keys(old.blobs);
    // Both representations share a logical hash and index. Never implicitly
    // migrate an existing archive or leave its earlier files out of date.
    if (savedNames.includes(zipName) !== !!archive.zipBytes) {
      if (old.hash !== archive.hash) {
        const mode = savedNames.includes(zipName) ? "ZIP" : "regular Markdown or JSON";
        throw new Error("This archive uses " + mode + " storage. Select that mode to update it.");
      }
      names = savedNames;
    }
    for (const [file, hash] of Object.entries(old.blobs)) {
      if (!names.includes(file)) throw missingFormat();
      const blob = await view.blob(target, file);
      if (blob?.sha !== hash)
        throw new Error(
          "Archived files changed outside ChatArchive. Reconcile manual edits before saving."
        );
    }
    for (const file of names) {
      if (!Object.hasOwn(old.blobs, file) && (await view.blob(target, file))) {
        throw new Error("An unrelated file already exists at the target path.");
      }
    }
    action =
      old.hash === archive.hash && savedNames.length === names.length ? "unchanged" : "update";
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
    names,
    action
  };
}

type Review = Awaited<ReturnType<typeof inspect>>;

async function digest(algorithm: "SHA-1" | "SHA-256", bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest(algorithm, bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// GitHub's Git Data API uses SHA-1 object names. This is separate from the archive's SHA-256 integrity hash.
async function blobName(content: string | Uint8Array) {
  const bytes = typeof content === "string" ? utf8.encode(content) : content;
  const header = utf8.encode("blob " + bytes.length + "\0");
  const buffer = new Uint8Array(header.length + bytes.length);
  buffer.set(header);
  buffer.set(bytes, header.length);
  return digest("SHA-1", buffer);
}

function base64(bytes: Uint8Array) {
  const native = bytes as Uint8Array & { toBase64?: () => string };
  if (native.toBase64) return native.toBase64();
  // Older browsers need a fallback. Only pad the final chunk.
  const parts: string[] = [];
  const step = 24 * 1024;
  for (let i = 0; i < bytes.length; i += step)
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + step))));
  return parts.join("");
}

async function uploadZip(client: Api, bytes: Uint8Array) {
  const expected = await blobName(bytes);
  const result = await client.write<{ sha: string }>("/git/blobs", {
    content: base64(bytes),
    encoding: "base64"
  });
  if (sha(result?.sha) !== expected)
    throw new Error("GitHub returned an unexpected ZIP blob identity. Publication stopped.");
  return expected;
}

async function changes(archive: Archive, plan: Review, zipSha?: string) {
  const blobs: Record<string, string> = {};
  const tree = [];
  if (zipSha) {
    blobs[zipName] = zipSha;
    tree.push({ type: "blob", mode: "100644", path: plan.target + "/" + zipName, sha: zipSha });
  }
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
  let zipSha: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const view =
      current === plan.commit ? plan : await inspect(client, profile, relative, archive, current);
    if (
      view.target !== plan.target ||
      view.names.length !== plan.names.length ||
      view.names.some((name) => !plan.names.includes(name))
    )
      throw conflict();
    if (view.action === "unchanged") return current;
    if (plan.indexSha !== view.indexSha || view.action !== plan.action) throw conflict();

    // Content-addressed blobs are immutable and can be reused on a safe retry.
    if (archive.zipBytes) zipSha ??= await uploadZip(client, archive.zipBytes);
    const result = await client.write<{ sha: string }>("/git/trees", {
      base_tree: view.root,
      tree: await changes(archive, view, zipSha)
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
  await validate(archive);
  directory(profile.root, relativePath);
  const client = await api(profile);
  const repoId = client.id;
  const plan = await inspect(client, profile, relativePath, archive, await head(client, profile));
  const paths = plan.names.map((name) => plan.target + "/" + name).concat(plan.indexPath);
  const repoUrl = "https://github.com/" + repository(profile);

  return {
    paths: [...paths],
    storage: plan.names.includes(zipName) ? ("zip" as const) : ("files" as const),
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
