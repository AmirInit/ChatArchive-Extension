export async function openWorkspace(tabId?: number) {
  const path = "workspace.html?" + (tabId === undefined ? "settings=1" : "tab=" + tabId);
  return chrome.tabs.create({ active: tabId === undefined, url: chrome.runtime.getURL(path) });
}
export function theme(value: unknown) {
  document.documentElement.dataset.theme = value === "dark" || value === "light" ? value : "system";
}
