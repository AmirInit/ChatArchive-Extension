import { directory, ref, repository, type Profile } from "./paths.ts";

const host = { origins: ["https://api.github.com/*"] };
const tokenPattern = /^github_pat_[A-Za-z0-9_]{8,200}$/;
const sessionKey = (profile: Profile) => "github:" + repository(profile).toLowerCase();
type Session = { token: string; id: number };

export function sha(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{40}$/.test(value)) {
    throw new Error("Missing Git object identity. Check the branch and retry.");
  }
  return value;
}

export class ApiError extends Error {
  status: number;
  constructor(response: Response) {
    const { status, headers } = response;
    const rateLimited =
      status === 429 ||
      (status === 403 &&
        (headers.has("retry-after") || headers.get("x-ratelimit-remaining") === "0"));
    const reasons: Record<number, string> = {
      401: "Token invalid or expired. Reconnect with a new fine-grained token.",
      403: "Access denied. Check Contents read/write, repository approval and branch protection.",
      404: "Repository or branch unavailable. Check the token scope and initialize the branch.",
      409: "Branch conflict. Check the current files and review again.",
      413: "Upload too large. Download locally instead.",
      422: "GitHub refused this change. Check branch protection and review the current files."
    };
    super(
      rateLimited
        ? "GitHub rate limit reached. Wait for the limit to reset before retrying."
        : reasons[status] ||
            "GitHub request failed (" + status + "). Check branch state before retrying."
    );
    this.status = rateLimited ? 429 : status;
  }
}

// Keep access scoped to the explicit repository and selected branch even if a future
// destination caller accidentally passes user input as an endpoint.
function checkRoute(profile: Profile, method: string, route: string) {
  if (method === "GET") {
    if (
      route === "" ||
      route === "/branches?per_page=100" ||
      /^\/git\/(?:trees|blobs|commits)\/[a-f0-9]{40}$/.test(route) ||
      route === "/git/ref/" + ref(profile.branch)
    )
      return;
  }
  if (method === "POST" && ["/git/blobs", "/git/trees", "/git/commits"].includes(route)) return;
  if (method === "PATCH" && route === "/git/refs/" + ref(profile.branch)) return;
  throw new Error("Unsupported GitHub operation.");
}

// Never echo response bodies, request headers, paths or low-level errors into diagnostics.
async function request<T>(
  profile: Profile,
  token: string,
  route: string,
  method = "GET",
  data?: unknown
): Promise<T> {
  checkRoute(profile, method, route);
  const url = "https://api.github.com/repos/" + repository(profile) + route;
  if (!tokenPattern.test(token)) throw new Error("Use a fine-grained GitHub token.");
  if (!(await chrome.permissions.contains(host)))
    throw new Error("Grant API access by reconnecting.");
  const timeout = AbortSignal.timeout(30_000);
  try {
    const response = await fetch(url, {
      method,
      signal: timeout,
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": "2026-03-10"
      },
      body: data ? JSON.stringify(data) : undefined
    });
    if (!response.ok) throw new ApiError(response);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let remaining = 8 * 1024 * 1024;
    let json = "";
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      remaining -= part.value.length;
      if (remaining < 0) {
        await reader.cancel();
        throw new Error();
      }
      json += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(json + decoder.decode());
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw unavailable(method, timeout.aborted);
  }
}

function unavailable(method: string, timedOut: boolean) {
  if (method === "PATCH")
    return new Error("Publication unconfirmed. Review the branch again before retrying.");
  return new Error(
    timedOut
      ? "GitHub timed out. Check your connection."
      : "GitHub unavailable or returned invalid or oversized data. Check your connection and repository."
  );
}

async function metadata(profile: Profile, token: string, expectedId?: number) {
  const repo = await request<{
    id: number;
    full_name: string;
    private: boolean;
    visibility: string;
    default_branch: string;
    archived: boolean;
    disabled: boolean;
    permissions?: { push?: boolean };
  }>(profile, token, "");
  if (repo?.private !== true || repo.visibility !== "private") {
    throw new Error("Only private GitHub repositories are supported.");
  }
  if (
    !Number.isSafeInteger(repo.id) ||
    repo.full_name?.toLowerCase() !== repository(profile).toLowerCase() ||
    (expectedId !== undefined && expectedId !== repo.id)
  ) {
    throw new Error("Repository identity changed. Check ownership and reconnect.");
  }
  if (repo.archived || repo.disabled || repo.permissions?.push === false) {
    throw new Error("This repository is read-only. Check access and repository settings.");
  }
  return repo;
}

async function session(profile: Profile): Promise<Session | undefined> {
  const key = sessionKey(profile);
  const entry = (await chrome.storage.session.get(key))[key] as Session | undefined;
  if (entry && tokenPattern.test(entry.token) && Number.isSafeInteger(entry.id)) return entry;
}

export async function connect(input: Profile, token = "") {
  const profile = { ...input };
  directory(profile.root, "");
  const key = sessionKey(profile);
  if (!(await chrome.permissions.request(host)))
    throw new Error("GitHub API permission was denied.");
  await chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  const old = await session(profile);
  token = token.trim() || old?.token || "";
  const repo = await metadata(profile, token, old?.id);
  const branch = profile.branch || repo.default_branch;
  const branchRef = ref(branch);
  const branches = await request<{ name: string }[]>(profile, token, "/branches?per_page=100");
  if (!branches.length)
    throw new Error("Create an initial commit in the private repository first.");
  const names = new Set(branches.map((item) => item.name));
  if (!names.has(branch)) {
    await request({ ...profile, branch }, token, "/git/ref/" + branchRef);
    names.add(branch);
  }
  await chrome.storage.session.set({ [key]: { token, id: repo.id } });
  return { branch, branches: Array.from(names) };
}

export async function disconnect(profile: Profile) {
  await chrome.storage.session.remove(sessionKey(profile));
}

export async function connected(profile: Profile): Promise<boolean> {
  return Boolean(await session(profile)) && chrome.permissions.contains(host);
}

export async function api(profile: Profile, expectedId?: number) {
  const active = await session(profile);
  if (!active) throw new Error("Connect this private repository for this session.");
  const repo = await metadata(profile, active.token, expectedId ?? active.id);
  if (repo.id !== active.id) throw new Error("Reconnect this repository.");
  return {
    id: repo.id,
    get: <T>(path: string) => request<T>(profile, active.token, path),
    async write<T>(path: string, data: unknown, method: "POST" | "PATCH" = "POST") {
      const current = await session(profile);
      if (current?.token !== active.token || current.id !== active.id)
        throw new Error("Session changed. Review again.");
      await metadata(profile, active.token, active.id);
      return request<T>(profile, active.token, path, method, data);
    }
  };
}

export type Api = Awaited<ReturnType<typeof api>>;
