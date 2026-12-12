import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type Route
} from "@playwright/test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const dist = resolve("dist");
const sourceUrl = "https://chatgpt.com/c/abc";
const repo = "example/synthetic";
const token = ["github", "pat", "synthetic_only"].join("_");
const syntheticSecret = ["ghp", "synthetic_message_value"].join("_");

// Test output paths are unique per run. Reject real network requests, including DNS
// resolution for anything that could bypass the fixture routes.
async function isolated(extension: string, profile = "") {
  return chromium.launchPersistentContext(profile, {
    headless: true,
    channel: "chromium",
    executablePath: process.env.CA_CHROMIUM,
    args: [
      "--host-resolver-rules=MAP * ~NOTFOUND",
      "--disable-extensions-except=" + extension,
      "--load-extension=" + extension
    ]
  });
}

async function worker(context: BrowserContext) {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
}

test("production build opens without site permissions, migrates preferences and keeps theme after restart", async () => {
  const profile = test.info().outputPath("temp-profile");
  const context = await isolated(dist, profile);
  let base: string;
  try {
    await context.route(/^https?:/, (route) => route.abort());
    const extension = await worker(context);
    base = new URL("/", extension.url()).href;
    await extension.evaluate(() => chrome.storage.local.set({ exportFormat: "csv" }));
    expect(
      await extension.evaluate(async () => (await chrome.permissions.getAll()).origins ?? [])
    ).toEqual([]);
    const popup = await context.newPage();
    const errors: string[] = [];
    popup.on("pageerror", (error) => errors.push(error.name));
    await popup.goto(base + "popup.html");
    await expect(popup.locator("#provider")).toHaveText("No supported page");
    await expect(popup.locator("#quick")).toBeDisabled();
    const opened = context.waitForEvent("page");
    await popup.locator("#settings").click();
    const page = await opened;
    page.on("pageerror", (error) => errors.push(error.name));
    await expect(page).toHaveURL(base + "workspace.html?settings=1");
    await expect(page.locator("#format")).toHaveValue("csv");
    const theme = page.locator("#theme");
    await theme.selectOption("dark");
    await page.reload();
    await expect(theme).toHaveValue("dark");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
  const restarted = await isolated(dist, profile);
  try {
    await restarted.route(/^https?:/, (route) => route.abort());
    const page = await restarted.newPage();
    await page.goto(base + "workspace.html?settings=1");
    await expect(page.locator("#theme")).toHaveValue("dark");
    await expect(page.locator("#format")).toHaveValue("csv");
  } finally {
    await restarted.close();
  }
});

async function quickArchive(
  context: BrowserContext,
  url: string,
  provider: string,
  errors: string[],
  existing?: Page,
  control?: Page
) {
  const extension = control ?? (await worker(context));
  const popup = await context.newPage();
  const source = existing ?? (await context.newPage());
  if (existing) await source.bringToFront();
  else await source.goto(url);
  const query = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  const activeTab = async () =>
    "goto" in extension ? extension.evaluate(query) : extension.evaluate(query);
  if (!existing) expect((await activeTab())?.url).toBeUndefined();
  const cdp = await context.browser()!.newBrowserCDPSession();
  const tabs = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
  const target = tabs.targetInfos.find((tab) => tab.url === url)!;
  await cdp.send("Extensions.triggerAction", {
    id: new URL(extension.url()).hostname,
    targetId: target.targetId
  });
  const selected = await activeTab();
  expect(selected?.url).toBe(url);
  const id = selected!.id;
  await cdp.detach();

  popup.on("pageerror", (error) => errors.push(error.name));
  // Load the popup document in a background page so the chat stays active.
  await popup.goto(new URL("/popup.html", extension.url()).href);
  await expect(popup.locator("#provider")).toContainText(provider);
  const opened = context.waitForEvent("page");
  const start = performance.now();
  await popup.locator("#quick").click();
  const page = await opened;
  page.on("pageerror", (error) => errors.push(error.name));
  await expect(page).toHaveURL(new URL("/workspace.html?tab=" + id, extension.url()).href);
  return { page, start, source };
}

const hash = (letter: string) => letter.repeat(40);
const committed = hash("f");
const ref = (sha: string) => ({ ref: "refs/heads/main", object: { type: "commit", sha } });
const tree = (path: string, sha: string) => ({
  truncated: false,
  tree: [{ type: "tree", mode: "040000", path, sha }]
});

function fakeRepository() {
  const state = {
    writes: [] as string[],
    files: [] as { path: string; content: string }[],
    message: "",
    unsafe: false
  };
  async function serve(route: Route) {
    const request = route.request();
    const endpoint = request.url().slice(("https://api.github.com/repos/" + repo).length);
    const method = request.method();
    state.unsafe ||=
      request.headers().authorization !== "Bearer " + token ||
      (request.postData() || "").includes(token) ||
      request.url().includes(token);
    const read = new Map<string, unknown>([
      [
        "",
        { id: 100, private: true, visibility: "private", full_name: repo, default_branch: "main" }
      ],
      ["/branches?per_page=100", [{ name: "main" }]],
      ["/git/ref/heads/main", ref(hash("a"))],
      ["/git/commits/" + hash("a"), { tree: { sha: hash("b") } }],
      ["/git/trees/" + hash("b"), tree("conversations", hash("c"))],
      ["/git/trees/" + hash("c"), tree("Engineering", hash("d"))],
      ["/git/trees/" + hash("d"), { truncated: false, tree: [] }]
    ]);
    if (method === "GET" && read.has(endpoint)) return route.fulfill({ json: read.get(endpoint) });
    state.writes.push(method + " " + endpoint);
    if (method === "POST" && endpoint === "/git/trees") {
      const body = request.postDataJSON();
      state.unsafe ||= body.base_tree !== hash("b");
      state.files = body.tree;
      return route.fulfill({ status: 201, json: { sha: hash("e") } });
    }
    if (method === "POST" && endpoint === "/git/commits") {
      const body = request.postDataJSON();
      state.message = body.message;
      state.unsafe ||= body.tree !== hash("e") || body.parents[0] !== hash("a");
      return route.fulfill({ status: 201, json: { sha: committed } });
    }
    if (method === "PATCH" && endpoint === "/git/refs/heads/main") {
      const body = request.postDataJSON();
      state.unsafe ||= body.force !== false || body.sha !== committed;
      return route.fulfill({ json: ref(committed) });
    }
    return route.abort();
  }
  return { state, serve };
}

test("synthetic capture, selection, local download and confirmed GitHub commit", async () => {
  // Pregrant only the mocked API origin in a temporary manifest. The native
  // optional-host prompt requires manual acceptance. Provider access still uses activeTab.
  const copy = test.info().outputPath("test-extension");
  cpSync(dist, copy, { recursive: true });
  const path = resolve(copy, "manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  manifest.host_permissions = ["https://api.github.com/*"];
  delete manifest.optional_host_permissions;
  writeFileSync(path, JSON.stringify(manifest));

  const profile = test.info().outputPath("temp-profile");
  const context = await isolated(copy, profile);
  let base: string;
  try {
    const extension = await worker(context);
    base = new URL("/", extension.url()).href;
    const remote = fakeRepository();
    await context.route(/^https?:/, (route) => route.abort());
    await context.route(
      (url) =>
        url.origin === "https://api.github.com" &&
        (url.pathname === "/repos/" + repo || url.pathname.startsWith("/repos/" + repo + "/")),
      remote.serve
    );
    await context.route(sourceUrl, (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: readFileSync("tests/fixtures/chatgpt.html", "utf8").replace(
          "Here is a plan.",
          "Here is a plan. &lt;img id=untrusted&gt; " + syntheticSecret
        )
      })
    );
    const errors: string[] = [];
    const { page } = await quickArchive(context, sourceUrl, "ChatGPT", errors);
    const messages = page.locator("#messages");
    await expect(messages).toContainText("Here is a plan.");
    await expect(messages.locator("#untrusted")).toHaveCount(0);
    await expect(page.locator("#risk")).toContainText("Potential secrets");
    const checks = messages.getByRole("checkbox");
    await expect(checks).toHaveCount(3);
    const title = "آزمایش Archive";
    await page.locator("#title").fill(title);
    await page.locator("#none").click();
    await checks.nth(1).check();
    await page.locator("#format").selectOption("json");
    const downloading = page.waitForEvent("download");
    await page.locator("#download").click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/partial.*\.json$/);
    const localPath = await download.path();
    expect(JSON.parse(readFileSync(localPath, "utf8"))).toMatchObject({
      title,
      provider: "chatgpt",
      messageCount: 1,
      sourceUrl,
      extraction: { subset: true, completeness: "partial" },
      messages: [{ role: "assistant" }]
    });

    await page.locator("#all").click();
    await page.locator("#destination").selectOption("github");
    if (!(await page.locator("#repo").isVisible()))
      await page.locator("#connection summary").click();
    await page.locator("#repo").fill(repo);
    await page.locator("#token").fill(token);
    await page.locator("#connect").click();
    await expect(page.locator("#connected")).toHaveText("Session connected · private only");
    await expect(page.locator("#token")).toHaveValue("");
    await page.locator("#browse").click();
    await page.getByText("Engineering", { exact: true }).click();
    await expect(page.locator("#folder")).toHaveValue("Engineering");
    await page.locator("#default").click();
    await expect(page.locator("#status")).toContainText("Default destination saved");
    await page.locator("#review").click();
    await expect(page.locator("#status")).toContainText("Sensitive patterns remain");
    await expect(page.locator("#confirmation")).not.toBeVisible();
    await page.locator("#redact").check();
    await expect(messages).toContainText("[REDACTED]");
    await page.locator("#review").click();
    await expect(page.locator("#confirmation #details")).toContainText(
      repo + " · main · 3 messages"
    );
    await expect(page.locator("#reportDetails")).not.toContainText(repo);
    await expect(page.locator("#paths")).toContainText("conversation.md");
    await expect(page.locator("#paths")).toContainText("conversation.json");
    await expect(page.locator("#publish")).toBeEnabled();
    expect(remote.state.writes).toEqual([]);
    const message = "archive(chatgpt): synthetic test";
    await page.locator("#commit").fill(message);
    await page.locator("#publish").click();
    await expect(
      page.locator('a[href="https://github.com/' + repo + "/commit/" + committed + '"]').first()
    ).toBeVisible();
    expect(remote.state.unsafe).toBe(false);
    expect(remote.state.message).toBe(message);
    expect(JSON.stringify(remote.state.files)).not.toContain(syntheticSecret);
    expect(readFileSync(localPath, "utf8")).toContain(syntheticSecret);
    expect(remote.state.writes).toEqual([
      "POST /git/trees",
      "POST /git/commits",
      "PATCH /git/refs/heads/main"
    ]);
    const conversation = remote.state.files.find((file) =>
      file.path.endsWith("/conversation.json")
    );
    expect(conversation?.path).toMatch(/^conversations\/Engineering\//);
    expect(JSON.parse(conversation!.content)).toMatchObject({ title, messageCount: 3 });
    expect(
      remote.state.files.some((file) => file.path.startsWith("conversations/archive-index/"))
    ).toBe(true);
    expect(
      await extension.evaluate(
        async (secret) => JSON.stringify(await chrome.storage.local.get(null)).includes(secret),
        token
      )
    ).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
  // Simulate replacing a build in the same folder and opening a fresh browser session.
  // This checks a manifest version bump using identical code, not an actual Vivaldi upgrade.
  const parts: number[] = manifest.version.split(".").map(Number);
  manifest.version = [...parts.slice(0, -1), parts.at(-1)! + 1].join(".");
  writeFileSync(path, JSON.stringify(manifest));
  const updated = await isolated(copy, profile);
  try {
    await updated.route(/^https?:/, (route) => route.abort());
    const page = await updated.newPage();
    await page.goto(base + "workspace.html?settings=1");
    expect(await page.evaluate(() => chrome.runtime.getManifest().version)).toBe(manifest.version);
    await expect(page.locator("#destination")).toHaveValue("github");
    await expect(page.locator("#repo")).toHaveValue(repo);
    await expect(page.locator("#folder")).toHaveValue("Engineering");
    await expect(page.locator("#connected")).toHaveText("Session disconnected");
    await expect(page.locator("#token")).toHaveValue("");
    await page.locator("#history summary").click();
    await expect(page.locator("#recent a")).toHaveAttribute(
      "href",
      "https://github.com/" + repo + "/commit/" + committed
    );
  } finally {
    await updated.close();
  }
});

test("production build keeps Claude, Gemini and Perplexity previews isolated", async () => {
  const fixtures = [
    { name: "Claude", url: "https://claude.ai/chat/claude-test", text: "Refactor the repo." },
    {
      name: "Gemini",
      url: "https://gemini.google.com/app/gemini-test",
      text: "Show me a roadmap."
    },
    {
      name: "Perplexity",
      url: "https://www.perplexity.ai/search/research-test",
      text: "How do I make that reliable?"
    }
  ];
  const context = await isolated(dist);
  try {
    await context.route(/^https?:/, (route) => route.abort());
    const errors: string[] = [];
    const previews = [];
    for (const fixture of fixtures) {
      const provider = fixture.name.toLowerCase();
      await context.route(fixture.url, (route) =>
        route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: readFileSync("tests/fixtures/" + provider + ".html", "utf8")
        })
      );
      const { page } = await quickArchive(context, fixture.url, fixture.name, errors);
      await expect(page.locator("#provider")).toContainText(provider);
      await expect(page.locator("#summary")).toHaveText("4 of 4 selected");
      await expect(page.locator("#quality")).toContainText("Unverified history");
      previews.push({ page, fixture });
    }
    // Keep every source and review open. A late capture must leave earlier tabs alone.
    for (const { page, fixture } of previews) {
      const messages = page.locator("#messages");
      await expect(messages).toContainText(fixture.text);
      for (const other of fixtures) {
        if (other !== fixture) await expect(messages).not.toContainText(other.text);
      }
      await page.bringToFront();
      await page.locator("#format").selectOption("json");
      const downloading = page.waitForEvent("download");
      await page.locator("#download").click();
      const saved = await downloading;
      expect(JSON.parse(readFileSync(await saved.path(), "utf8"))).toMatchObject({
        sourceUrl: fixture.url,
        provider: fixture.name.toLowerCase(),
        messageCount: 4,
        extraction: { completeness: "unverified", source: "dom" }
      });
    }
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("production build pages a 3,000-message DOM and downloads every turn in order", async () => {
  const context = await isolated(dist);
  try {
    await context.route(/^https?:/, (route) => route.abort());
    const errors: string[] = [];
    const row = (i: number) => "Synthetic turn " + String(i).padStart(4, "0") + " · متن آزمایشی";
    const transcript = Array.from(
      { length: 3000 },
      (_, i) =>
        '<article data-message-author-role="' +
        (i % 2 ? "assistant" : "user") +
        '" data-message-id="turn-' +
        i +
        '"><div class="prose">' +
        row(i) +
        "</div></article>"
    ).join("");
    await context.route(sourceUrl, (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><title>Long transcript</title><main>" + transcript + "</main>"
      })
    );
    const { page, start } = await quickArchive(context, sourceUrl, "ChatGPT", errors);
    await expect(page.locator("#summary")).toHaveText("3000 of 3000 selected", { timeout: 30000 });
    console.log(
      "3,000 mounted messages from Quick Archive click to observed summary: " +
        Math.round(performance.now() - start) +
        " ms"
    );
    const rows = page.locator("#messages article");
    await expect(rows).toHaveCount(30);
    await expect(rows.first()).toContainText(row(0));
    await expect(page.locator("#page")).toHaveText("1 / 100");
    await page.locator("#next").click();
    await expect(rows.first()).toContainText(row(30));
    await page.locator("#search").fill(row(2999));
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(row(2999));
    await page.locator("#format").selectOption("json");
    const downloading = page.waitForEvent("download");
    await page.locator("#download").click();
    const saved = await downloading;
    const archive = JSON.parse(readFileSync(await saved.path(), "utf8"));
    expect(archive.messageCount).toBe(3000);
    expect(archive.messages).toHaveLength(3000);
    expect(
      archive.messages.every(
        (m: { index: number; blocks: { text: string }[] }, i: number) =>
          m.index === i && m.blocks[0]?.text === row(i)
      )
    ).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("a foreground review survives MV3 worker termination during a provider request", async () => {
  const context = await isolated(dist);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const url = "https://claude.ai/chat/worker-test";
    const endpoint = "https://claude.ai/api/organizations/example/chat_conversations/worker-test";
    await context.route(/^https?:/, (route) => route.abort());
    await context.addCookies([{ name: "lastActiveOrg", value: "example", url }]);
    await context.route(url, (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Worker test</title>" })
    );
    await context.route(endpoint + "**", async (route) => {
      await gate;
      await route.fulfill({
        json: {
          uuid: "worker-test",
          chat_messages: [
            { uuid: "row1", sender: "human", text: "Synthetic prompt during worker shutdown" }
          ]
        }
      });
    });
    const requested = context.waitForEvent("request", (req) => req.url().startsWith(endpoint));
    const errors: string[] = [];
    const { page, source } = await quickArchive(context, url, "Claude", errors);
    await requested;
    const cdp = await context.newCDPSession(source);
    const script = (await worker(context)).url();
    let versionId = "";
    let stopped = false;
    cdp.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
      for (const version of versions)
        if (version.scriptURL === script) {
          if (version.runningStatus === "running") versionId = version.versionId;
          if (version.runningStatus === "stopped") stopped = true;
        }
    });
    await cdp.send("ServiceWorker.enable");
    await expect.poll(() => versionId).not.toBe("");
    await cdp.send("ServiceWorker.stopWorker", { versionId });
    await expect.poll(() => stopped).toBe(true);
    await expect(page.locator("#loading")).toBeVisible();
    release();
    await expect(page.locator("#messages")).toContainText(
      "Synthetic prompt during worker shutdown"
    );
    await expect(page.locator("#provider")).toContainText("claude-api");
    expect(errors).toEqual([]);
  } finally {
    release();
    await context.close();
  }
});

test("new layout fallbacks preserve four turns per provider, including a ChatGPT Project", async () => {
  const context = await isolated(dist);
  try {
    await context.route(/^https?:/, (route) => route.abort());
    const errors: string[] = [];
    for (const [name, url, fixture] of [
      ["ChatGPT", "https://chatgpt.com/g/g-p-work/c/example", "chatgpt-project"],
      ["Claude", "https://claude.ai/chat/example", "claude-response"],
      ["Gemini", "https://gemini.google.com/u/2/app/example", "gemini-history"],
      ["Perplexity", "https://www.perplexity.ai/search/example", "perplexity-group"]
    ] as const) {
      const body = readFileSync("tests/fixtures/" + fixture + "-layout.html", "utf8");
      await context.route(url, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body }));
      const { page } = await quickArchive(context, url, name, errors);
      await expect(page.locator("#summary")).toHaveText("4 of 4 selected");
      await expect(page.locator("#quality")).toContainText("Unverified");
      await expect(page.locator("#provider")).toContainText("dom");
      if (name === "ChatGPT") {
        await expect(page.locator("#messages")).toContainText("چرا؟");
        await expect(page.locator("#messages")).not.toContainText("Unsent draft");
      }
    }
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

async function emptySource(context: BrowserContext, url = sourceUrl) {
  await context.route(/^https?:/, (route) => route.abort());
  await context.route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Private fixture</title><main>Private fixture</main>"
    })
  );
  const errors: string[] = [];
  return { ...(await quickArchive(context, url, "ChatGPT", errors)), errors };
}
const mount = () => {
  const turn = document.createElement("article");
  turn.dataset.messageAuthorRole = "user";
  turn.textContent = "Delayed prompt";
  document.querySelector("main")!.replaceChildren(turn);
};

test("capture waits for foreground hydration before activating the workspace", async () => {
  const context = await isolated(dist);
  try {
    const { source, page, errors } = await emptySource(context);
    await expect(page.locator("#status")).toContainText("Waiting for conversation");
    const sourceId = Number(new URL(page.url()).searchParams.get("tab"));
    expect(await page.evaluate(async (id) => (await chrome.tabs.get(id)).active, sourceId)).toBe(
      true
    );
    await source.evaluate(() =>
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) document.querySelector("main")!.replaceChildren();
      })
    );
    await source.evaluate(() =>
      document.querySelector("main")!.replaceChildren(document.createElement("article"))
    );
    await source.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 2200)));
    expect(await page.evaluate(async (id) => (await chrome.tabs.get(id)).active, sourceId)).toBe(
      true
    );
    await source.evaluate(mount);
    await expect(page.locator("#messages")).toContainText("Delayed prompt");
    await expect
      .poll(() => page.evaluate(async () => (await chrome.tabs.getCurrent())?.active))
      .toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("empty recovery is sanitized, returns to source and retries in partial mode", async () => {
  const context = await isolated(dist);
  try {
    const { source, page, errors } = await emptySource(
      context,
      "https://chatgpt.com/g/g-p-private/c/hidden-id?token=private"
    );
    await expect(page.locator("#recovery")).toBeVisible({ timeout: 10000 });
    await expect(page.locator("#layout")).toBeHidden();
    const report = await page.locator("#reportDetails").textContent();
    expect(report).not.toMatch(/hidden-id|private|token|https:|fixture/i);
    expect(JSON.parse(report!)).toMatchObject({
      provider: "chatgpt",
      route: "project",
      mode: "auto",
      outcome: "empty",
      count: 0,
      waited: true,
      matched: 0
    });
    await page.locator("#copyFailure").click();
    await expect(page.locator("#status")).toContainText(/Copied diagnostics|Clipboard unavailable/);
    await page.locator("#source").click();
    await expect
      .poll(() => page.evaluate(async () => (await chrome.tabs.getCurrent())?.active))
      .toBe(false);
    await source.evaluate(mount);
    await page.bringToFront();
    await page.locator("#visible").click();
    await expect(page.locator("#quality")).toContainText("Partial capture");
    await expect(page.locator("#summary")).toHaveText("1 of 1 selected");
    await expect(page.locator("#recovery")).toBeHidden();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("SPA changes interrupt the previous capture, direct page retry reads only the new thread", async () => {
  const context = await isolated(dist);
  try {
    const { page, source, errors } = await emptySource(context);
    await expect(page.locator("#status")).toContainText("Waiting for conversation");
    await source.evaluate(() => history.pushState(null, "", "/c/fresh"));
    await source.evaluate(mount);
    await expect(page.locator("#failure")).toContainText("conversation changed");
    await page.locator("#retryDom").click();
    await expect(page.locator("#messages")).toContainText("Delayed prompt");
    await expect(page.locator("#provider")).toContainText("dom");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("unsupported route avoids capture, then cancellation and normal retry work in place", async () => {
  const context = await isolated(dist);
  try {
    const { page, source, errors } = await emptySource(
      context,
      "https://chatgpt.com/settings/profile"
    );
    await expect(page.locator("#failure")).toContainText("settings");
    await expect(page.locator("#alternatives")).toBeHidden();
    await source.evaluate(() => history.pushState(null, "", "/c/ready"));
    await page.locator("#retry").click();
    await expect(page.locator("#status")).toContainText("Waiting for conversation");
    await page.locator("#cancel").click();
    await expect(page.locator("#failure")).toContainText("cancelled");
    await source.evaluate(mount);
    await page.locator("#retry").click();
    await expect(page.locator("#messages")).toContainText("Delayed prompt");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("reloading the unpacked extension can reacquire an already open background conversation", async () => {
  // Exercise the real Developer Mode reload button in a disposable Chromium profile.
  // The runtime API and command-line-only installations can behave differently.
  const context = await chromium.launchPersistentContext("", {
    headless: true,
    channel: "chromium",
    executablePath: process.env.CA_CHROMIUM,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--host-resolver-rules=MAP * ~NOTFOUND", "--enable-unsafe-extension-debugging"]
  });
  try {
    await context.route(/^https?:/, (route) => route.abort());
    const manager = await context.newPage();
    await manager.goto("chrome://extensions/");
    const toggle = manager.locator("extensions-toolbar #devMode");
    if (!(await toggle.evaluate((n) => n.hasAttribute("checked"))))
      await toggle.click({ timeout: 3000 });
    const cdp = await context.browser()!.newBrowserCDPSession();
    await cdp.send("Extensions.loadUnpacked", { path: dist });
    await cdp.detach();
    await context.route(sourceUrl, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: readFileSync("tests/fixtures/chatgpt.html", "utf8")
      })
    );
    const errors: string[] = [];
    const { page, source } = await quickArchive(context, sourceUrl, "ChatGPT", errors);
    await expect(page.locator("#summary")).toHaveText("3 of 3 selected");
    const extension = await worker(context);
    await extension.evaluate(() => chrome.storage.session.set({ reloadMarker: true }));
    const unloaded = page.waitForEvent("close", { timeout: 8000 });
    await manager.bringToFront();
    await manager
      .locator("extensions-item")
      .filter({ hasText: "ChatArchive" })
      .locator("#dev-reload-button")
      .click({ timeout: 4000 });
    await unloaded;
    const control = await context.newPage();
    const settings = new URL("/workspace.html?settings=1", extension.url()).href;
    await expect
      .poll(
        async () => {
          try {
            await control.goto(settings);
            return await control.evaluate(
              async () =>
                chrome.runtime.getURL("") && (await chrome.storage.session.get("reloadMarker"))
            );
          } catch {
            return "pending";
          }
        },
        { timeout: 10000 }
      )
      .toEqual({});
    await source.evaluate(mount);
    const again = await quickArchive(context, sourceUrl, "ChatGPT", errors, source, control);
    await expect(again.page.locator("#summary")).toHaveText("1 of 1 selected");
    await expect(again.page.locator("#messages")).toContainText("Delayed prompt");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
