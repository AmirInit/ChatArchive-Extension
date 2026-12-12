import { compressedGitHub } from "../src/archive/compress.ts";
import { normalize, pack } from "../src/archive/model.ts";
import { api } from "../src/github/api.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  connect,
  connected,
  disconnect,
  folders,
  parseRepository,
  review,
  type Archive
} from "../src/github/index.ts";

const profile = {
  owner: "example",
  repo: "synthetic",
  branch: "feature/verification",
  root: "conversations"
};
const fakeToken = ["github", "pat", "synthetic_only"].join("_");
const archive: Archive = {
  id: "a".repeat(64),
  title: "نمونه Example",
  hash: "b".repeat(64),
  completeness: "complete",
  files: {
    "conversation.md": "# نمونه",
    "conversation.json": "{}",
    "metadata.json": JSON.stringify({
      id: "a".repeat(64),
      schema: "chatarchive.archive/v1",
      messageCount: 2,
      extraction: { completeness: "complete" }
    })
  }
};
const changed = {
  ...archive,
  hash: "c".repeat(64),
  title: "Renamed",
  files: { ...archive.files, "conversation.md": "# Changed" }
};
const digest = (content: string) => createHash("sha1").update(content).digest("hex");
const blob = (content: Buffer) =>
  createHash("sha1")
    .update("blob " + content.length + "\0")
    .update(content)
    .digest("hex");
const branchRef = "refs/heads/" + profile.branch;
type Change = { path: string; content: string; type: string; mode: string; sha?: string };
type Entry = { sha: string; path: string; type: string; mode: string; size?: number };

// Stateful repository double. The branch advances only on a successful PATCH. Reads
// return individual tree levels and blobs, so no client index is needed between reviews.
// ZIPs in the test file map use latin1 to round-trip all byte values.
class GitHub {
  session: Record<string, unknown> = {};
  access = "";
  allowed = true;
  token = fakeToken;
  repo = {
    id: 42,
    full_name: "example/synthetic",
    private: true,
    visibility: "private",
    default_branch: profile.branch,
    permissions: { push: true }
  };
  calls: { method: string; path: string }[] = [];
  requestsSafe = true;
  truncated = false;
  symlinks = new Set<string>();
  intercept?: (method: string, path: string) => Response | undefined;
  files = new Map<string, string>([["README.md", "hello"]]);
  candidate = new Map<string, string>();
  private trees = new Map<string, Entry[]>();
  private blobs = new Map<string, Buffer>();
  commit = digest("initial");
  staged = digest("new tree");
  parent = "";
  next = "";

  constructor() {
    Object.assign(globalThis, {
      chrome: {
        storage: {
          session: {
            get: async (key: string) => ({ [key]: this.session[key] }),
            set: async (obj: object) => Object.assign(this.session, obj),
            remove: async (key: string) => delete this.session[key],
            setAccessLevel: async ({ accessLevel }: { accessLevel: string }) =>
              (this.access = accessLevel)
          }
        },
        permissions: { request: async () => this.allowed, contains: async () => this.allowed }
      },
      fetch: async (url: string, init: RequestInit) => {
        const headers = new Headers(init.headers);
        const base = "https://api.github.com/repos/example/synthetic";
        const path = url.slice(base.length);
        const method = init.method!;
        this.calls.push({ method, path });
        this.requestsSafe &&=
          url.startsWith(base) &&
          !url.includes(this.token) &&
          headers.get("Authorization") === "Bearer " + this.token &&
          init.redirect === "error" &&
          init.cache === "no-store" &&
          init.credentials === "omit" &&
          init.referrerPolicy === "no-referrer" &&
          !!init.signal &&
          !(init.body as string | undefined)?.includes(this.token);
        const forced = this.intercept?.(method, path);
        if (forced) return forced;
        if (method === "GET") return Response.json(this.get(path));
        const body = JSON.parse(String(init.body));
        if (method === "POST" && path === "/git/blobs") {
          assert.equal(body.encoding, "base64");
          const bytes = Buffer.from(body.content, "base64");
          assert.equal(bytes.toString("base64"), body.content);
          const sha = blob(bytes);
          this.blobs.set(sha, bytes);
          return Response.json({ sha }, { status: 201 });
        }
        if (method === "POST" && path === "/git/trees") {
          assert.equal(body.base_tree, digest(this.commit + "/"));
          this.candidate = new Map(this.files);
          for (const change of body.tree as Change[]) {
            assert.equal(change.mode, "100644");
            assert.equal(change.type, "blob");
            if (change.path.endsWith(".zip")) {
              assert.equal(change.content, undefined);
              assert.ok(change.sha);
              this.candidate.set(change.path, this.blobs.get(change.sha)!.toString("latin1"));
            } else {
              assert.equal(typeof change.content, "string");
              assert.equal(change.sha, undefined);
              this.candidate.set(change.path, change.content);
            }
          }
          return Response.json({ sha: this.staged }, { status: 201 });
        }
        if (method === "POST" && path === "/git/commits") {
          assert.equal(body.tree, this.staged);
          assert.deepEqual(body.parents, [this.commit]);
          this.parent = this.commit;
          this.next = digest(this.commit + body.message);
          return Response.json({ sha: this.next }, { status: 201 });
        }
        if (method === "PATCH" && path === "/git/" + branchRef) {
          assert.deepEqual(body, { force: false, sha: this.next });
          if (this.parent !== this.commit) return new Response(null, { status: 409 });
          this.files = this.candidate;
          this.commit = this.next;
          return Response.json(this.reference());
        }
        throw new Error("Unexpected request");
      }
    });
  }

  get writes() {
    return this.calls.filter((c) => c.method !== "GET");
  }
  reference() {
    return { ref: branchRef, object: { type: "commit", sha: this.commit } };
  }
  edit(path: string, content: string) {
    this.files.set(path, content);
    this.commit = digest(this.commit + path + content);
  }

  private get(path: string) {
    if (!path) return this.repo;
    if (path === "/branches?per_page=100") return [{ name: profile.branch }];
    if (path === "/git/ref/heads/" + profile.branch) return this.reference();
    if (path === "/git/commits/" + this.commit) {
      this.trees.clear();
      for (const [file, content] of this.files) {
        let root = "/";
        const parts = file.split("/");
        for (const [i, part] of parts.entries()) {
          const id = digest(this.commit + root);
          const children = this.trees.get(id) || [];
          root += part + "/";
          if (!children.some((item) => item.path === part)) {
            if (i === parts.length - 1) {
              const bytes = Buffer.from(content, file.endsWith(".zip") ? "latin1" : "utf8");
              const sha = blob(bytes);
              this.blobs.set(sha, bytes);
              children.push({
                type: "blob",
                mode: this.symlinks.has(file) ? "120000" : "100644",
                path: part,
                sha,
                size: bytes.length
              });
            } else {
              children.push({
                type: "tree",
                mode: "040000",
                path: part,
                sha: digest(this.commit + root)
              });
            }
          }
          this.trees.set(id, children);
        }
      }
      return { tree: { sha: digest(this.commit + "/") } };
    }
    const id = path.split("/").at(-1)!;
    if (path.startsWith("/git/trees/"))
      return { tree: this.trees.get(id), truncated: this.truncated };
    if (path.startsWith("/git/blobs/"))
      return { encoding: "base64", content: Buffer.from(this.blobs.get(id)!).toString("base64") };
    throw new Error("Unexpected GET");
  }
}

async function setup() {
  const gh = new GitHub();
  await connect(profile, gh.token);
  return gh;
}

test("connect requests a session-only fine-grained token, supports replacement, retest and disconnect", async () => {
  const gh = new GitHub();
  assert.deepEqual(parseRepository("https://github.com/example/synthetic.git/"), {
    owner: profile.owner,
    repo: profile.repo
  });
  for (const invalid of [
    "http://github.com/a/b",
    "https://github.com.example.com/a/b",
    "https://u@github.com/a/b",
    "a/..",
    "a/b?x=3",
    "a/b#p",
    "a/%2e",
    "a/b/c"
  ]) {
    assert.throws(() => parseRepository(invalid));
  }
  gh.allowed = false;
  await assert.rejects(connect(profile, gh.token), /denied/);
  gh.allowed = true;
  await assert.rejects(connect(profile, "classic"), /fine-grained/);
  assert.equal(gh.calls.length, 0);
  assert.deepEqual(await connect({ ...profile, branch: "" }, gh.token), {
    branch: profile.branch,
    branches: [profile.branch]
  });
  assert.equal(gh.access, "TRUSTED_CONTEXTS");
  assert.equal(await connected(profile), true);
  assert.equal(await connected({ ...profile, repo: "another" }), false);
  gh.token += "_replacement";
  await connect(profile, gh.token);
  await connect(profile);
  const plan = await review(profile, "", archive);
  await disconnect(profile);
  assert.deepEqual(gh.session, {});
  assert.equal(await connected(profile), false);
  await assert.rejects(plan.publish("test"), /Connect/);
  assert.equal(gh.writes.length, 0);
  assert.ok(gh.requestsSafe);
});

test("rejects unsafe roots, paths, filenames, ref names, failed captures and oversized files", async () => {
  const gh = await setup();
  for (const path of [
    "../foo",
    "a/.GitHub/workflows",
    "a//b",
    "/absolute",
    "..",
    "foo\\bar",
    "%2fother",
    "x.",
    "x/",
    "archive-index",
    "CoN",
    "a\u202eb",
    "a/../b",
    "a/./b",
    "a/.. /b",
    "a/".repeat(10) + "a"
  ]) {
    await assert.rejects(review(profile, path, archive), /folder/);
  }
  for (const root of ["", ".github/workflows", "../safe"])
    await assert.rejects(review({ ...profile, root }, "", archive));
  for (const branch of ["../main", "bad?query", "a//b", ".lock", "x..y"])
    await assert.rejects(review({ ...profile, branch }, "", archive));
  await assert.rejects(
    review(profile, "", { ...archive, files: { ...archive.files, "../workflows/build.yml": "no" } })
  );
  await assert.rejects(
    review(profile, "", { ...archive, completeness: "failed" as Archive["completeness"] })
  );
  await assert.rejects(
    review(profile, "", { ...archive, files: { "conversation.md": "x".repeat(13 * 1024 * 1024) } }),
    /12 MiB/
  );
  const plan = await review(profile, "", archive);
  await assert.rejects(plan.publish("first\nsecond"), /single-line/);
  assert.equal(gh.writes.length, 0);
});

test("folder navigation uses complete nonrecursive Git trees beyond 1000 entries and blocks symlinks", async () => {
  const gh = await setup();
  for (let i = 0; i < 1001; i++) gh.files.set("conversations/dir" + i + "/nested/file", "v");
  gh.files.set("conversations/.github/file", "v");
  gh.files.set("conversations/archive-index/file", "v");
  gh.files.set("conversations/link", "../other");
  gh.symlinks.add("conversations/link");
  assert.equal((await folders(profile, "")).length, 1001);
  assert.deepEqual(await folders(profile, "dir1"), ["nested"]);
  assert.deepEqual(await folders(profile, "new"), []);
  await assert.rejects(review(profile, "link", archive), /symlink/);
  await assert.rejects(review(profile, "Dir1", archive), /Ambiguous/);
  gh.truncated = true;
  await assert.rejects(folders(profile, ""), /Incomplete/);
  assert.equal(gh.writes.length, 0);
});

test("review is read only, publication is atomic, and a fresh session finds stable files after title changes", async () => {
  const gh = await setup();
  const proposal = { ...archive, files: { ...archive.files } };
  const plan = await review(profile, "Project/نمونه", proposal);
  assert.equal(plan.action, "create");
  assert.equal(gh.writes.length, 0);
  assert.equal(plan.paths.length, 4);
  assert.match(plan.paths[0]!, /^conversations\/Project\/نمونه\/نمونه-Example--/);
  proposal.files["conversation.md"] = "modified after review";
  const result = await plan.publish("archive(example): synthetic");
  assert.equal(result.url, "https://github.com/example/synthetic/commit/" + gh.commit);
  assert.ok(result.files.every((file, i) => decodeURIComponent(file).endsWith(plan.paths[i]!)));
  assert.equal(gh.files.get(plan.paths[0]!), archive.files["conversation.md"]);
  assert.equal(gh.files.get("README.md"), "hello");
  assert.deepEqual(
    gh.writes.map((c) => c.method),
    ["POST", "POST", "PATCH"]
  );
  gh.session = {};
  await connect(profile, gh.token);
  const same = await review(profile, "elsewhere", {
    ...archive,
    files: { ...archive.files, "metadata.json": '{"exportedAt":"2026-01-01T00:00:00Z"}' }
  });
  assert.equal(same.action, "unchanged");
  await same.publish("no-op");
  assert.equal(gh.writes.length, 3);
  const update = await review(profile, "elsewhere", changed);
  assert.equal(update.action, "update");
  assert.deepEqual(update.paths, plan.paths);
  await update.publish("rename");
  assert.equal(gh.files.get(plan.paths[0]!), changed.files["conversation.md"]);
  assert.equal(gh.files.size, 5);
  assert.ok(gh.requestsSafe);
});

test("unverified, branch, and distinctly hashed partial captures cannot overwrite a complete archive", async () => {
  const gh = await setup();
  const complete = await review(profile, "", archive);
  await complete.publish("complete");
  const saved = new Map(gh.files);
  for (const [index, completeness] of (
    ["partial", "partial", "branch", "unverified"] as const
  ).entries()) {
    const item = { ...changed, completeness, hash: String(index).repeat(64) };
    const separate = await review(profile, "", item);
    assert.equal(separate.action, "create");
    assert.ok(separate.paths.every((path) => path.includes("-" + completeness)));
    await separate.publish("snapshot");
    assert.equal((await review(profile, "", item)).action, "unchanged");
  }
  for (const [path, value] of saved) assert.equal(gh.files.get(path), value);
});

test("blocks unrelated destination files, stale formats, missing indexes, manual edits and corrupted index paths", async () => {
  const gh = await setup();
  const initial = await review(profile, "", archive);
  await initial.publish("initial");
  const [md, json, , index] = initial.paths as [string, string, string, string];
  const original = gh.files.get(index)!;
  await assert.rejects(
    review(profile, "", { ...changed, files: { "conversation.md": "text" } }),
    /previously saved/
  );
  gh.edit(json, "edited");
  await assert.rejects(review(profile, "", archive), /manual edits/);
  gh.edit(json, archive.files["conversation.json"]!);
  for (const value of [
    "{",
    "{}",
    JSON.stringify({ ...JSON.parse(original), path: "../" + JSON.parse(original).path }),
    JSON.stringify({ ...JSON.parse(original), id: changed.hash }),
    JSON.stringify({ ...JSON.parse(original), path: "/" + JSON.parse(original).path }),
    JSON.stringify({ ...JSON.parse(original), version: 999 })
  ]) {
    gh.edit(index, value);
    await assert.rejects(review(profile, "", archive));
  }
  gh.files.delete(index);
  await assert.rejects(review(profile, "", archive), /unindexed/);
  gh.files.set(index, original);
  gh.symlinks.add(md);
  await assert.rejects(review(profile, "", archive), /file type/);
  assert.equal(gh.writes.length, 3);
  const extra = await setup();
  const single = await review(profile, "", { ...archive, files: { "conversation.md": "text" } });
  await single.publish("single");
  extra.edit(json, "manual");
  await assert.rejects(review(profile, "", archive), /unrelated/);
});

test("visibility and immutable repository identity are revalidated before writing", async () => {
  const gh = await setup();
  const plan = await review(profile, "", archive);
  gh.repo.visibility = "public";
  await assert.rejects(plan.publish("public"), /private/);
  await assert.rejects(connect(profile, gh.token), /private/);
  gh.repo.visibility = "private";
  gh.repo.id++;
  await assert.rejects(plan.publish("wrong repo"), /identity changed/);
  gh.repo.id--;
  gh.repo.permissions.push = false;
  await assert.rejects(review(profile, "", archive), /read-only/);
  assert.equal(gh.writes.length, 0);
  gh.repo.permissions.push = true;
  gh.intercept = (_, path) => {
    if (path === "/git/trees") gh.repo.visibility = "public";
    return undefined;
  };
  await assert.rejects(plan.publish("race"), /private/);
  assert.equal(gh.writes.length, 1);
});

test("competing updates of the same archive require a new review, unrelated changes are preserved", async () => {
  const gh = await setup();
  const initial = await review(profile, "", archive);
  await initial.publish("first");
  const plan = await review(profile, "", changed);
  const other = await review(profile, "", { ...changed, hash: "d".repeat(64) });
  gh.edit("notes.txt", "other");
  await plan.publish("rebase");
  assert.equal(gh.files.get("notes.txt"), "other");
  await assert.rejects(other.publish("racing"), /since review/);
  assert.equal(gh.writes.length, 6);
});

test("one retry after a competing fast-forward is bounded, no forced updates", async () => {
  for (const attempts of [1, 2]) {
    const gh = await setup();
    const plan = await review(profile, "", archive);
    let count = 0;
    gh.intercept = (method) => {
      if (method === "PATCH" && ++count <= attempts) {
        gh.edit("other.md", String(count));
        return new Response(null, { status: 422 });
      }
      return undefined;
    };
    if (attempts === 1) await plan.publish("retry");
    else await assert.rejects(plan.publish("retry"), /refused/);
    assert.equal(count, 2);
    assert.equal(gh.files.get("other.md"), String(attempts));
    assert.equal(gh.files.has(plan.paths[0]!), attempts === 1);
  }
});

test("safe errors for missing permissions, rate limits, offline, branch policy and ambiguous PATCH", async () => {
  const gh = await setup();
  const cases: [number, RegExp][] = [
    [401, /expired/],
    [403, /Access denied/],
    [404, /unavailable/],
    [429, /rate limit/]
  ];
  for (const [status, reason] of cases) {
    gh.intercept = () => new Response("untrusted", { status });
    await assert.rejects(review(profile, "", archive), reason);
  }
  gh.intercept = () => new Response(null, { status: 403, headers: { "retry-after": "60" } });
  await assert.rejects(review(profile, "", archive), /rate limit/);
  gh.intercept = () => {
    throw new Error(gh.token);
  };
  await assert.rejects(
    review(profile, "", archive),
    (error: Error) => !error.message.includes(gh.token) && /unavailable/.test(error.message)
  );
  gh.intercept = undefined;
  const plan = await review(profile, "", archive);
  gh.intercept = (method) => (method === "PATCH" ? new Response(null, { status: 422 }) : undefined);
  await assert.rejects(plan.publish("protected"), /branch protection/);
  gh.intercept = (method) => {
    if (method === "PATCH") throw new Error("lost");
    return undefined;
  };
  await assert.rejects(plan.publish("unknown"), /unconfirmed/);
  gh.intercept = (method) => (method === "PATCH" ? Response.json(gh.reference()) : undefined);
  await assert.rejects(plan.publish("unexpected"), /unconfirmed/);
  assert.equal(gh.files.size, 1);
});

test("the archive model and destination ignore volatile timestamps and separate accounts", async () => {
  const gh = await setup();
  const data = {
    provider: "chatgpt",
    title: "نمونه",
    url: "https://chatgpt.com/c/synthetic?foo=sensitive",
    source: "dom",
    strategy: "fixture",
    completeness: "unverified" as const,
    messages: [
      { author: "You", content: "Hello" },
      { author: "Assistant", content: "World" }
    ]
  };
  const make = async (now: number, scope: string, selected = [0, 1]) =>
    pack(
      await normalize(
        data,
        {
          title: data.title,
          scope,
          selected: new Set(selected)
        },
        new Date(now)
      ),
      "both"
    );
  const item = await make(1, "account-A");
  const plan = await review(profile, "", item);
  await plan.publish("first");
  const repeat = await review(profile, "", await make(2, "account-A"));
  assert.equal(repeat.action, "unchanged");
  assert.deepEqual(repeat.paths, plan.paths);
  const selected = await review(profile, "", await make(2, "account-A", [1]));
  assert.equal(selected.action, "create");
  assert.match(selected.paths[0]!, /-partial-/);
  const other = await review(profile, "", await make(1, "account-B"));
  assert.equal(other.action, "create");
  assert.ok(other.paths.every((path) => !plan.paths.includes(path)));
  assert.equal(gh.writes.length, 3);
  assert.ok(
    [...gh.files.values()].every(
      (text) => !text.includes("sensitive") && !text.includes("account-A")
    )
  );
});

test("internal REST client rejects requests outside the repository and selected branch", async () => {
  const gh = await setup();
  const client = await api(profile);
  const before = gh.calls.length;
  for (const path of [
    "https://example.test",
    "/../../foo",
    "/git/ref/heads/another",
    "/contents/private"
  ]) {
    await assert.rejects(client.get(path), /Unsupported/);
  }
  assert.equal(gh.calls.length, before);
  await assert.rejects(
    client.write("/git/refs/heads/another", { force: false }, "PATCH"),
    /Unsupported/
  );
  assert.equal(gh.writes.length, 0);
});

test("publication blocks a tail, lost Writing Block, shorter message or weaker provenance at the same identity", async () => {
  const gh = await setup();
  const rows = Array.from({ length: 30 }, (_, i) => ({
    id: "row" + i,
    author: i % 2 ? "ChatGPT" : "You",
    content: "turn " + i + " example"
  }));
  const make = async (
    messages: typeof rows,
    startVerified = true,
    rich = true,
    title = "Synthetic"
  ) => {
    const current = messages.map((m, i) => ({
      ...m,
      ...(i === 1 && rich
        ? { rich: [{ kind: "writing" as const, start: 0, end: m.content.length }] }
        : {})
    }));
    return pack(
      await normalize(
        {
          provider: "chatgpt",
          url: "https://chatgpt.com/g/g-p-example/c/thread",
          strategy: "combined",
          source: "dom",
          completeness: "unverified",
          startVerified,
          title: "Example",
          messages: current
        },
        { title, selected: new Set(current.keys()) }
      ),
      "both"
    );
  };
  const initial = await review(profile, "", await make(rows));
  await initial.publish("save");
  const before = new Map(gh.files);
  for (const item of [
    await make(rows.slice(-6)),
    await make(rows, false),
    await make(rows, true, false),
    await make(rows.map((m, i) => (i === 1 ? { ...m, content: "x" } : m)))
  ]) {
    await assert.rejects(review(profile, "", item), /existing archive is protected/);
  }
  assert.deepEqual(gh.files, before);
  assert.equal(gh.writes.length, 3);
  const rename = await review(profile, "", await make(rows, true, true, "New title"));
  assert.equal(rename.action, "update");
  assert.deepEqual(rename.paths, initial.paths);
});

test("legacy v1 metadata counts protect a longer archive and malformed metadata fails closed", async () => {
  for (const bad of [false, true]) {
    const gh = await setup();
    const metadata = JSON.stringify({
      id: archive.id,
      schema: "chatarchive.archive/v1",
      messageCount: 30,
      extraction: { completeness: "complete" }
    });
    const initial = await review(profile, "", {
      ...archive,
      files: { ...archive.files, "metadata.json": bad ? "invalid" : metadata }
    });
    await initial.publish("old");
    await assert.rejects(
      review(profile, "", changed),
      bad ? /verify archive metadata/ : /existing archive is protected/
    );
    assert.equal(gh.writes.length, 3);
  }
});

function zipConversation({
  title = "نمونه",
  content = "A short synthetic response.",
  subset = false,
  now = 1
} = {}) {
  const messages = [
    { author: "You", content: "مثال" },
    {
      author: "Assistant",
      content,
      rich: [{ kind: "writing" as const, start: 0, end: content.length }]
    }
  ];
  return normalize(
    {
      provider: "chatgpt",
      title: "Test",
      source: "api",
      strategy: "chatgpt-api",
      completeness: "branch",
      branchVerified: true,
      url: "https://chatgpt.com/c/synthetic",
      messages
    },
    { title, selected: new Set(subset ? [0] : [0, 1]) },
    new Date(now)
  );
}

test("binary ZIP storage uses one verified blob and an atomic metadata and index update", async () => {
  const gh = await setup();
  const content = Array.from({ length: 1500 }, (_, i) => digest("Synthetic " + i)).join("\n");
  const item = await compressedGitHub(await zipConversation({ content }), "both");
  const expected = Buffer.from(item.zipBytes!);
  assert.ok(expected.length > 24 * 1024);
  const plan = await review(profile, "", item);
  assert.equal(gh.writes.length, 0);
  assert.equal(plan.action, "create");
  assert.equal(plan.storage, "zip");
  assert.equal(plan.paths.length, 3);
  const [zip, metadata, index] = plan.paths as [string, string, string];
  assert.ok(zip.endsWith("/conversation.zip") && metadata.endsWith("/metadata.json"));
  assert.match(index, /^conversations\/archive-index\//);
  item.zipBytes!.fill(0);
  item.files["metadata.json"] = "changed";
  const result = await plan.publish("first ZIP");
  assert.ok(result.files.every((path, i) => decodeURIComponent(path).endsWith(plan.paths[i]!)));
  assert.deepEqual(
    gh.writes.map((c) => c.path),
    ["/git/blobs", "/git/trees", "/git/commits", "/git/" + branchRef]
  );
  assert.equal(gh.files.size, 4);
  assert.deepEqual(Buffer.from(gh.files.get(zip)!, "latin1"), expected);
  const meta = JSON.parse(gh.files.get(metadata)!);
  assert.equal(meta.storage.sha256, createHash("sha256").update(expected).digest("hex"));
  assert.equal(meta.storage.size, expected.length);
  assert.deepEqual(Object.keys(meta.checksums).sort(), ["conversation.json", "conversation.md"]);
  const saved = JSON.parse(gh.files.get(index)!);
  assert.equal(saved.hash, item.hash);
  assert.equal(saved.blobs["conversation.zip"], blob(expected));
  assert.equal(saved.blobs["metadata.json"], blob(Buffer.from(gh.files.get(metadata)!)));
  const repeat = await compressedGitHub(await zipConversation({ content, now: 3000 }), "both");
  assert.notDeepEqual(Buffer.from(repeat.zipBytes!), expected);
  const same = await review(profile, "", repeat);
  assert.equal(same.action, "unchanged");
  await same.publish("repeated");
  assert.equal(gh.writes.length, 4);
  assert.ok(!gh.calls.some((c) => c.path === "/git/blobs/" + blob(expected)));
  assert.ok(gh.requestsSafe);
});

test("cross-mode repeats show existing paths with no writes, and changes cannot migrate storage", async () => {
  for (const [subset, compressed] of [
    [false, false],
    [false, true],
    [true, false],
    [true, true]
  ]) {
    const gh = await setup();
    const [first, other] = compressed ? [compressedGitHub, pack] : [pack, compressedGitHub];
    const current = await zipConversation({ subset });
    const plan = await review(profile, "", await first(current, "both"));
    await plan.publish("first");
    const count = gh.writes.length;
    const item = await other(await zipConversation({ subset, now: 2000 }), "both");
    const again = await review(profile, "new", item);
    assert.equal(again.action, "unchanged");
    assert.equal(again.storage, compressed ? "zip" : "files");
    assert.deepEqual(again.paths, plan.paths);
    await again.publish("same");
    const next = await other(await zipConversation({ subset, title: "Edited" }), "both");
    if (subset) {
      // Changed excerpts have their own immutable partial snapshot key.
      const separate = await review(profile, "", next);
      assert.equal(separate.action, "create");
      assert.ok(separate.paths.every((path) => !plan.paths.includes(path)));
    } else await assert.rejects(review(profile, "", next), /storage/);
    assert.equal(gh.writes.length, count);
    gh.edit(plan.paths[0]!, "manual");
    await assert.rejects(review(profile, "", item), /manual edits/);
  }
});

test("ZIP updates protect message quality, inner formats and indexed paths", async () => {
  const gh = await setup();
  const original = await zipConversation();
  const first = await review(profile, "", await compressedGitHub(original, "md"));
  await first.publish("md");
  const more = await review(profile, "", await compressedGitHub(original, "both"));
  assert.equal(more.action, "update");
  assert.deepEqual(more.paths, first.paths);
  await more.publish("add JSON");
  for (const format of ["md", "json"] as const) {
    await assert.rejects(
      review(profile, "", await compressedGitHub(original, format)),
      /previously saved/
    );
  }
  const short = await compressedGitHub(await zipConversation({ content: "X" }), "both");
  await assert.rejects(review(profile, "", short), /existing archive is protected/);
  assert.equal(gh.writes.length, 8);
  const renamed = await compressedGitHub(await zipConversation({ title: "Renamed" }), "both");
  const update = await review(profile, "other", renamed);
  assert.equal(update.action, "update");
  assert.deepEqual(update.paths, first.paths);
  await update.publish("rename");
  const index = first.paths[2]!;
  const record = JSON.parse(gh.files.get(index)!);
  record.blobs["conversation.md"] = digest("foo");
  gh.edit(index, JSON.stringify(record));
  await assert.rejects(review(profile, "", renamed), /Invalid archive index/);
});

test("ZIP validation blocks invalid metadata, altered bytes, mixed modes and oversized files before remote review", async () => {
  const gh = await setup();
  const item = await compressedGitHub(await zipConversation(), "json");
  const before = gh.calls.length;
  const bytes = item.zipBytes!.slice();
  bytes.fill(0);
  await assert.rejects(review(profile, "", { ...item, zipBytes: bytes }), /integrity/);
  await assert.rejects(
    review(profile, "", { ...item, files: { "metadata.json": "{}" } }),
    /ZIP metadata/
  );
  await assert.rejects(
    review(profile, "", { ...item, files: { ...item.files, "conversation.md": "mixed" } }),
    /file list/
  );
  await assert.rejects(
    review(profile, "", {
      ...item,
      files: { ...item.files, "conversation.zip": "text" },
      zipBytes: undefined
    }),
    /file list/
  );
  await assert.rejects(
    review(profile, "", { ...item, zipBytes: new Uint8Array(12 * 1024 * 1024) }),
    /12 MiB/
  );
  assert.equal(gh.calls.length, before);
});

test("ZIP publication verifies binary identity, visibility and branch before updating a ref", async () => {
  const item = await compressedGitHub(await zipConversation(), "json");
  for (const failure of ["oid", "public", "denied"]) {
    const gh = await setup();
    const plan = await review(profile, "", item);
    gh.intercept = (_, path) => {
      if (path === "/git/blobs") {
        if (failure === "oid") return Response.json({ sha: "0".repeat(40) });
        if (failure === "denied") return new Response(null, { status: 403 });
        gh.repo.visibility = "public";
      }
    };
    await assert.rejects(plan.publish("test"), /blob identity|private|Access denied/);
    assert.equal(gh.writes.length, 1);
    assert.equal(gh.files.size, 1);
  }
  const gh = await setup();
  const compressed = await review(profile, "", item);
  const files = await review(profile, "", await pack(await zipConversation(), "json"));
  await files.publish("other storage");
  await assert.rejects(compressed.publish("should not publish stale paths"), /since review/);
  assert.equal(gh.writes.length, 3);
});

test("an unrelated branch retry reuses one ZIP upload and preserves the intervening change", async () => {
  const gh = await setup();
  const plan = await review(profile, "", await compressedGitHub(await zipConversation(), "md"));
  let attempts = 0;
  gh.intercept = (method) => {
    if (method === "PATCH" && ++attempts === 1) {
      gh.edit("notes.txt", "other");
      return new Response(null, { status: 422 });
    }
  };
  await plan.publish("retry");
  assert.equal(gh.files.get("notes.txt"), "other");
  assert.equal(gh.writes.filter((c) => c.path === "/git/blobs").length, 1);
  assert.equal(attempts, 2);
});
