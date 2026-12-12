import { compressedGitHub, githubFiles } from "../archive/compress.ts";
import { withZip } from "./compression.ts";
import {
  connect,
  connected,
  disconnect,
  folders,
  parseRepository,
  review
} from "../github/index.ts";
import { directory, ref, type Profile } from "../github/paths.ts";
import { type Settings, type SavedProfile, profileKey, saveSettings } from "./settings.ts";
import { el, field, link, on, status, problem } from "./dom.ts";
import { scan } from "../archive/safety.ts";
import { type Conversation, type Format } from "../archive/model.ts";

export function repositories(settings: Settings, prepare: () => Promise<Conversation>) {
  const select = el<HTMLSelectElement>("profile");
  const connection = el<HTMLDetailsElement>("connection");
  const modal = el<HTMLDialogElement>("confirmation");
  const saved = () => settings.profiles.find((p) => profileKey(p) === select.value);
  const path = () => field("folder").value.trim().normalize("NFC");
  const persist = () => saveSettings(settings);
  function renderProfiles(key: string) {
    select.replaceChildren(
      new Option("New profile…", ""),
      ...settings.profiles.map((p) => new Option(profileKey(p), profileKey(p)))
    );
    select.value = key;
  }
  function list(id: string, values: string[]) {
    el(id).replaceChildren(...values.map((value) => new Option(value, value)));
  }
  function bookmarks() {
    const p = saved();
    list("saved", p ? [...new Set([...p.favorites, ...p.recent])] : []);
    el("favorite").textContent = p?.favorites.includes(path()) ? "★" : "☆";
  }
  function profile(): Profile {
    const p = saved();
    if (
      !p ||
      field("repo").value.trim() !== p.owner + "/" + p.repo ||
      field("root").value.trim() !== p.root
    )
      throw Error("Connect and approve the repository and root first.");
    const branch = field("branch").value.trim();
    if (scan(path() + " " + branch).length) throw Error("Remove credentials from the destination.");
    ref(branch);
    directory(p.root, path());
    return { owner: p.owner, repo: p.repo, branch, root: p.root };
  }
  async function load() {
    const p = saved();
    field("repo").value = p ? p.owner + "/" + p.repo : "";
    field("root").value = p?.root || "conversations";
    field("branch").value = p?.branch || "";
    list("branches", p?.branches ?? []);
    field("folder").value = p?.folder || "";
    el("base").textContent = field("root").value;
    field("token").value = "";
    el("browser").hidden = true;
    bookmarks();
    const ok = p && (await connected(p));
    if (p !== saved()) return;
    el("connected").textContent = ok ? "Session connected · private only" : "Session disconnected";
    connection.open = !ok;
  }
  function history() {
    const box = el("recent");
    box.textContent = settings.history.length ? "" : "No commits saved on this device.";
    for (const record of settings.history) {
      const row = document.createElement("p");
      link(
        row,
        record.url,
        record.date + " · " + record.url.split("/")[4] + " · " + record.url.slice(-7)
      );
      box.append(row);
    }
  }
  history();
  on("clear", async () => {
    settings.history = [];
    history();
    await persist();
  });
  function destination() {
    const github = field("destination").value === "github";
    el("github").hidden = el("review").hidden = !github;
    el("local").hidden = el("localActions").hidden = github;
    if (!github) field("token").value = "";
  }
  field("destination").value = settings.preferred ? "github" : "local";
  field("destination").onchange = () => {
    destination();
    if (field("destination").value === "local") {
      settings.preferred = "";
      persist().catch(problem);
    }
  };
  renderProfiles(
    settings.preferred || (settings.profiles[0] ? profileKey(settings.profiles[0]) : "")
  );
  destination();
  void load().catch(problem);
  select.onchange = () => load().catch(problem);
  async function busy(text: string, run: () => Promise<void>) {
    status(text);
    el("layout").inert = true;
    for (const id of ["connect", "browse", "review"]) field(id).disabled = true;
    try {
      await run();
    } finally {
      el("layout").inert = false;
      for (const id of ["connect", "browse", "review"]) field(id).disabled = false;
    }
  }
  on("connect", () =>
    busy("Checking repository visibility and branch…", async () => {
      const token = field("token").value;
      field("token").value = "";
      const input = {
        ...parseRepository(field("repo").value),
        root: field("root").value.trim().normalize("NFC"),
        branch: field("branch").value.trim()
      };
      if (scan([input.owner, input.repo, input.root, input.branch].join(" ")).length)
        throw Error("Check profile fields for credentials.");
      const result = await connect(input, token);
      const key = profileKey(input);
      const old = settings.profiles.find((p) => profileKey(p) === key);
      const p: SavedProfile = {
        ...input,
        ...result,
        folder: old?.folder ?? "",
        favorites: old?.favorites ?? [],
        recent: old?.recent ?? []
      };
      settings.profiles = [p, ...settings.profiles.filter((item) => item !== old)];
      renderProfiles(key);
      await persist();
      await load();
      status("Connected to a private repository. Write access is checked on save.");
    })
  );
  for (const id of ["disconnect", "forget"])
    on(id, async () => {
      const p = saved();
      if (!p) throw Error("Select an existing profile.");
      await disconnect(p);
      if (id === "forget") {
        settings.profiles = settings.profiles.filter((x) => x !== p);
        if (profileKey(p) === settings.preferred) settings.preferred = "";
        renderProfiles("");
        await persist();
      }
      await load();
      status("Disconnected. Revoke the token separately on GitHub if needed.");
    });
  on("default", async () => {
    const target = profile();
    const p = saved()!;
    p.folder = path();
    p.branch = target.branch;
    settings.preferred = profileKey(p);
    await persist();
    status("Default destination saved. Each export still requires confirmation.");
  });
  on("favorite", async () => {
    profile();
    const folder = path();
    if (!folder || scan(folder).length)
      throw Error("Choose a non-empty folder without credentials.");
    const p = saved()!;
    p.favorites = p.favorites.includes(folder)
      ? p.favorites.filter((v) => v !== folder)
      : [folder, ...p.favorites].slice(0, 30);
    bookmarks();
    await persist();
  });
  for (const id of ["folder", "branch", "root", "repo"])
    field(id).oninput = () => {
      el("browser").hidden = true;
      bookmarks();
    };
  async function browse() {
    await busy("Reading folders…", async () => {
      const current = path();
      const names = await folders(profile(), current);
      const box = el("folders");
      field("filter").value = "";
      function show() {
        const q = field("filter").value.toLowerCase();
        const items = names.filter((name) => name.toLowerCase().includes(q));
        box.textContent = items.length ? "" : "No subfolders. Type a new path above.";
        for (const name of items.slice(0, 100)) {
          const button = document.createElement("button");
          button.textContent = name;
          button.dir = "auto";
          button.onclick = () => {
            field("folder").value = [current, name].filter(Boolean).join("/");
            bookmarks();
            el("browser").hidden = true;
            browse().catch(problem);
          };
          box.append(button);
        }
        if (items.length > 100) box.append("Filter to narrow " + items.length + " matches.");
      }
      field("filter").oninput = show;
      show();
      el("browser").hidden = false;
      field("up").disabled = !current;
      status("Current folder selected. Enter a new path or review the archive.");
    });
  }
  on("browse", browse);
  on("up", () => {
    field("folder").value = path().split("/").slice(0, -1).join("/");
    bookmarks();
    return browse();
  });
  on("back", () => modal.close());
  modal.onclose = () => {
    el("publish").onclick = null;
  };
  on("review", () =>
    busy("Checking sensitive patterns and existing files…", async () => {
      const target = profile();
      const folder = path();
      const p = saved()!;
      const format = field("githubFormat").value as Format;
      const zipped = field("githubZip").checked;
      const data = await prepare();
      const prepared = zipped
        ? await withZip((options) => compressedGitHub(data, format, options))
        : null;
      const archive = prepared?.result ?? (await githubFiles(data, format));
      const plan = await review(target, folder, archive);
      const same = plan.action === "unchanged";
      el("heading").textContent = same
        ? "Already archived"
        : plan.action === "update"
          ? "Update existing archive"
          : "Create private archive";
      el("details").textContent =
        `${target.owner}/${target.repo} · ${target.branch} · ${data.messageCount} messages · ${archive.completeness} · ${data.extraction.redacted ? "redaction enabled" : "original text"}`;
      el("details").append(
        plan.storage === "zip" ? " · ZIP + readable metadata" : " · Individual files"
      );
      if (prepared && !same) el("details").append(" · " + prepared.stats);
      if (same && zipped !== (plan.storage === "zip"))
        el("details").append(" · Same content. Existing storage kept.");
      el("paths").textContent = plan.paths.join("\n");
      field("commit").value = `archive(${data.provider}): ${data.title.replace(/\s+/g, " ")}`.slice(
        0,
        512
      );
      field("commit").disabled = field("publish").disabled = same;
      status(
        same ? "No content changes. No commit needed." : "Review the files and commit message."
      );
      on("publish", async () => {
        const message = field("commit").value;
        if (scan(message).length) {
          field("commit").setCustomValidity("Remove sensitive patterns.");
          field("commit").reportValidity();
          return;
        }
        modal.close();
        await busy("Publishing… Keep this tab open until GitHub confirms the branch.", async () => {
          const result = await plan.publish(message);
          status("Saved on GitHub. ");
          link(el("status"), result.url, "View commit");
          result.files.forEach((url, i) =>
            link(el("status"), url, plan.paths[i]!.split("/").at(-1)!)
          );
          el("status").scrollIntoView({ block: "nearest" });
          if (folder) p.recent = [folder, ...p.recent.filter((x) => x !== folder)].slice(0, 8);
          settings.history = [
            { url: result.url, date: new Date().toISOString().slice(0, 10) },
            ...settings.history
          ].slice(0, 20);
          bookmarks();
          history();
          try {
            await persist();
          } catch {
            el("status").append(" Local history unavailable.");
          }
        });
      });
      field("commit").setCustomValidity("");
      field("commit").oninput = () => field("commit").setCustomValidity("");
      modal.showModal();
    })
  );
}
