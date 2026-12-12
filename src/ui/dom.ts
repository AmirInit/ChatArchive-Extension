export function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
export const field = (id: string) => el<HTMLInputElement>(id);
export function status(message: string, error = false) {
  const box = el("status");
  box.textContent = message;
  box.dataset.kind = error ? "error" : "info";
  if (error) box.scrollIntoView({ block: "nearest" });
}
export function problem(error: unknown) {
  status(
    error instanceof Error ? error.message : "Unable to finish. Retry in this workspace.",
    true
  );
}
export function on(id: string, handler: () => void | Promise<void>) {
  el(id).onclick = () => {
    try {
      Promise.resolve(handler()).catch(problem);
    } catch (error) {
      problem(error);
    }
  };
}
export function link(parent: HTMLElement, url: string, title: string) {
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:commit|blob)\/[\da-f]{40}(?:\/|$)/.test(url))
    return;
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener noreferrer";
  a.target = "_blank";
  a.textContent = title;
  parent.append(a);
}
