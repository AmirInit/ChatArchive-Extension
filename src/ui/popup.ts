import { detectPlatform } from "../core/platforms.ts";
import { openWorkspace, theme } from "./launch.ts";
import { readSettings } from "./settings.ts";
async function init() {
  document.querySelector<HTMLImageElement>(".mark")!.src = "assets/icon-48.png";
  document.querySelector("#settings")!.addEventListener("click", () => openWorkspace());
  const [settings, [tab], commands] = await Promise.all([
    readSettings(),
    chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.commands.getAll()
  ]);
  theme(settings.theme);
  const provider = detectPlatform(tab?.url);
  const set = (id: string, text: string) => {
    document.getElementById(id)!.textContent = text;
  };
  if (!provider || !tab?.id) {
    set("provider", "No supported page");
    set("page", "Open a conversation");
    set("hint", "Start from a supported site such as ChatGPT, Claude, Gemini or Perplexity.");
    set("shortcut", "Access is limited to the active tab");
    return;
  }
  set(
    "provider",
    provider.name + " · " + (provider.support === "fixture" ? "Fixture tested" : "Experimental")
  );
  set("page", tab.title || provider.name);
  const quick = document.querySelector<HTMLButtonElement>("#quick")!;
  const file = document.querySelector<HTMLOptionElement>("#fromExport")!;
  if (
    provider.id === "chatgpt" &&
    /^\/(?:g\/[^/]+\/)?c\/[\w-]{1,160}\/?$/.test(new URL(tab.url!).pathname)
  ) {
    file.disabled = false;
    file.hidden = false;
  }
  quick.disabled = false;
  quick.onclick = async () => {
    quick.disabled = true;
    const mode = document.querySelector<HTMLSelectElement>("#captureMode")!.value;
    await openWorkspace(
      tab.id,
      mode === "file" || mode === "dom" || mode === "visible" ? mode : undefined
    );
    window.close();
  };
  const shortcut = commands.find((c) => c.name === "quick-archive")?.shortcut;
  if (shortcut) set("shortcut", shortcut + " · Opens a separate review tab");
}
void init();
