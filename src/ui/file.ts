import type { Capture } from "../content/capture.ts";
import { CaptureFault } from "../content/diagnostics.ts";
import { el, field, on, status } from "./dom.ts";

export async function readExport(tabId: number, signal: AbortSignal) {
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  if (!tab?.url) throw new CaptureFault("unavailable");
  const source = new URL(tab.url);
  if (
    source.origin !== "https://chatgpt.com" ||
    !/^\/(?:g\/[^/]+\/)?c\/[\w-]+\/?$/.test(source.pathname)
  )
    throw new CaptureFault("route");
  el("filePanel").hidden = false;
  el("loading").hidden = true;
  status("Select the JSON file containing this conversation.");
  try {
    const file = await new Promise<File>((resolve, reject) => {
      const input = field("localExport");
      input.value = "";
      input.onchange = () => {
        if (input.files?.[0]) resolve(input.files[0]);
      };
      on("cancelImport", () => reject(new CaptureFault("cancelled")));
    });
    el("filePanel").hidden = true;
    el("loading").hidden = false;
    el("stop").hidden = true;
    status("Reading the selected ChatGPT export locally…");
    const result = await new Promise<Capture>((resolve, reject) => {
      const worker = new Worker(chrome.runtime.getURL("import-reader.js"), { type: "module" });
      const cancel = () => finish(new CaptureFault("cancelled"));
      const timer = window.setTimeout(() => finish(new CaptureFault("timeout")), 120000);
      function finish(result: Capture | CaptureFault) {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        worker.terminate();
        if (result instanceof CaptureFault) reject(result);
        else resolve(result);
      }
      signal.addEventListener("abort", cancel, { once: true });
      worker.onmessage = ({ data }) =>
        finish(
          data.capture ?? new CaptureFault(data.error === "absent" ? "absent" : "invalidFile")
        );
      worker.onerror = (e) => {
        e.preventDefault();
        finish(new CaptureFault("invalidFile"));
      };
      worker.postMessage({ file, url: source.origin + source.pathname });
    });
    const end = await chrome.tabs.get(tabId).catch(() => undefined);
    if (end?.url !== tab.url) throw new CaptureFault("changed");
    return result;
  } finally {
    field("localExport").onchange = null;
    field("localExport").value = "";
    el("filePanel").hidden = true;
    el("stop").hidden = false;
  }
}
