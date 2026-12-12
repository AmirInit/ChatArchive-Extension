import { api, sha, type Api } from "./api.ts";
import { directory, ref, safeName, type Profile } from "./paths.ts";

type Entry = { path: string; type: string; mode: string; sha: string; size?: number };
const isTree = (node: Entry) => node.type === "tree" && node.mode === "040000";
const key = (part: string) => part.normalize("NFKC").toLowerCase();

export async function head(client: Api, profile: Profile) {
  const branch = ref(profile.branch);
  const response = await client.get<{ ref: string; object: { type: string; sha: string } }>(
    "/git/ref/" + branch
  );
  return verifyRef(response, branch);
}

export function verifyRef(
  response: { ref: string; object: { type: string; sha: string } },
  branch: string
) {
  if (
    response?.ref !== "refs/" + decodeURIComponent(branch) ||
    response.object?.type !== "commit"
  ) {
    throw new Error("Branch could not be verified. Check its current state.");
  }
  return sha(response.object.sha);
}

// Browse only the non-recursive trees on a target path, pinned to one commit.
// A missing component is safe for creation. A symlink, ambiguous name or partial tree is not.
export async function snapshot(client: Api, commit: string) {
  const state = await client.get<{ tree: { sha: string } }>("/git/commits/" + sha(commit));
  const root = sha(state?.tree?.sha);
  const cache = new Map<string, Entry[]>();

  async function entries(id: string) {
    const cached = cache.get(id);
    if (cached) return cached;
    const result = await client.get<{ tree: Entry[]; truncated: boolean }>("/git/trees/" + sha(id));
    if (result?.truncated !== false || !Array.isArray(result.tree)) {
      throw new Error("Incomplete directory listing. Choose a smaller archive root.");
    }
    cache.set(id, result.tree);
    return result.tree;
  }

  function file(nodes: Entry[], part: string) {
    const normalized = key(part);
    const matches = nodes.filter((item) => key(item.path) === normalized);
    const item = matches[0];
    if (matches.length > 1 || (item && part !== item.path)) {
      throw new Error("Ambiguous directory or file name. Check case and Unicode spelling.");
    }
    return item;
  }

  async function tree(path: string) {
    let current = root;
    for (const part of path.split("/")) {
      const item = file(await entries(current), part);
      if (!item) return;
      if (!isTree(item)) throw new Error("A file, symlink or submodule blocks this directory.");
      current = sha(item.sha);
    }
    return entries(current);
  }

  async function blob(path: string, name: string) {
    const nodes = await tree(path);
    if (!nodes) return;
    const item = file(nodes, name);
    if (!item) return;
    if (item.type !== "blob" || item.mode !== "100644") {
      throw new Error("Refusing to overwrite an unexpected file type.");
    }
    return { sha: sha(item.sha), size: item.size };
  }

  return { root, tree, blob };
}

export async function folders(input: Profile, relativePath: string): Promise<string[]> {
  const profile = { ...input };
  const path = directory(profile.root, relativePath);
  const client = await api(profile);
  const view = await snapshot(client, await head(client, profile));
  const nodes = await view.tree(path);
  return (nodes || [])
    .filter((node) => isTree(node) && safeName(node.path))
    .map((node) => node.path)
    .sort((a, b) => a.localeCompare(b));
}
