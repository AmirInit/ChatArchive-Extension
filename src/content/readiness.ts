// An empty result can precede hydration. One scoped wait and a single re-read,
// with no provider request on the second pass. Do not copy text into this signal.
export function waitForTurns(root: Document, selectors: string, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let quiet: number | undefined;
    const observer = new MutationObserver(() => {
      if (quiet !== undefined) return;
      quiet = window.setTimeout(() => {
        quiet = undefined;
        // An empty skeleton can appear before its text. Unrelated mutations
        // must not spend the one retry on that placeholder.
        const first = root.querySelector(selectors);
        if (first?.textContent?.trim() && (!first.checkVisibility || first.checkVisibility()))
          finish(true);
      }, 150);
    });
    const timeout = window.setTimeout(() => finish(true), 3000);
    const cancel = () => finish(false);
    function finish(again: boolean) {
      observer.disconnect();
      clearTimeout(quiet);
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      resolve(again);
    }
    observer.observe(root.documentElement, { childList: true, subtree: true, characterData: true });
    signal.addEventListener("abort", cancel, { once: true });
  });
}
