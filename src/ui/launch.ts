export async function openWorkspace(tabId?: number, mode?: "auto" | "dom" | "visible" | "file") {
  const path = "workspace.html?" + (tabId === undefined ? "settings=1" : "tab=" + tabId);
  return chrome.tabs.create({
    active: tabId === undefined || mode === "file",
    url: chrome.runtime.getURL(path + (mode ? "&mode=" + mode : ""))
  });
}
export function theme(value: unknown) {
  document.documentElement.dataset.theme = value === "dark" || value === "light" ? value : "system";
}
