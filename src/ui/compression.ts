import { savings } from "../archive/compress.ts";
import { el, field } from "./dom.ts";

export function setupCompression() {
  const format = field("format");
  const zip = field("compress");
  const files = field("originalFiles");
  const update = () => {
    const supported = ["md", "json", "both"].includes(format.value);
    zip.disabled = !supported;
    if (!supported) zip.checked = false;
    el("localZipHint").textContent = supported
      ? "One verified ZIP with metadata. Compression does not encrypt files."
      : "Choose Markdown, JSON or both to enable ZIP.";
    el("originalPicker").hidden = !zip.checked;
    if (!zip.checked) files.value = "";
    el("zipStats").hidden = true;
  };
  for (const id of ["format", "compress", "destination", "githubFormat", "githubZip"])
    field(id).addEventListener("change", update);
  el("clearOriginals").onclick = () => {
    files.value = "";
  };
  update();
}

// A native modal keeps the measured selection fixed. Escape and Cancel abort
// the same stream before any download, repository planning or publication.
export async function withZip<T extends Uint8Array | { zipBytes?: Uint8Array }>(
  work: (options: {
    signal: AbortSignal;
    progress: (done: number, total: number) => void;
  }) => Promise<T>
) {
  const modal = el<HTMLDialogElement>("packing");
  const bar = el<HTMLProgressElement>("zipProgress");
  const controller = new AbortController();
  const cancel = () => {
    controller.abort();
    el("zipStage").textContent = "Cancelling…";
  };
  modal.oncancel = (event) => {
    event.preventDefault();
    cancel();
  };
  el("cancelZip").onclick = cancel;
  el("zipStats").hidden = true;
  bar.removeAttribute("value");
  el("zipStage").textContent = "Preparing selected files…";
  modal.showModal();
  let original = 0;
  try {
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.signal.throwIfAborted();
    const result = await work({
      signal: controller.signal,
      progress(done, total) {
        original = total;
        bar.max = total || 1;
        bar.value = done;
        el("zipStage").textContent =
          (done < total / 2 ? "Compressing" : "Verifying bytes") +
          " · " +
          Math.floor((100 * done) / (total || 1)) +
          "%";
      }
    });
    controller.signal.throwIfAborted();
    const bytes = result instanceof Uint8Array ? result : result.zipBytes;
    if (!bytes) throw Error("ZIP export failed.");
    const stats = savings(original, bytes.length);
    el("zipStats").textContent = "Last verified ZIP · " + stats;
    el("zipStats").hidden = false;
    return { result, stats };
  } catch (error) {
    if (controller.signal.aborted)
      throw Error("Compression cancelled. Nothing was saved.", { cause: error });
    throw error;
  } finally {
    modal.oncancel = null;
    el("cancelZip").onclick = null;
    modal.close();
  }
}
