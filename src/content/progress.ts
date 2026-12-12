import type { Stage } from "./fields.ts";

export const stageLabels: Record<Stage, string> = {
  detected: "Identifying conversation",
  waiting: "Waiting for conversation turns",
  history: "Retrieving history",
  older: "Recovering older messages",
  rich: "Processing rich content",
  metadata: "Collecting metadata",
  validate: "Validating completeness"
};

// The review tab stays in the background so a hidden source cannot drop its history.
// Keep provider-visible changes minimal. No URLs, credentials or message text.
export function progressCard(cancel: () => void) {
  let host: HTMLElement | undefined, label: HTMLElement | undefined;
  let stage: Stage = "detected",
    count = 0;
  function render() {
    const next = stageLabels[stage] + (count ? " · " + count + " messages" : "") + "…";
    if (label && label.textContent !== next) label.textContent = next;
  }
  const timer = window.setTimeout(() => {
    host = document.createElement("aside");
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `:host{all:initial!important;position:fixed!important;inset:auto 16px 16px auto!important;z-index:2147483647!important}
   div{display:flex;align-items:center;gap:14px;max-width:85vw;padding:14px 18px;font:14px/1.5 system-ui;color:#f8fafc;background:#15203b;border:1px solid #57617a;border-radius:14px;box-shadow:0 6px 24px #17203633;direction:ltr}
   strong{display:block;color:#89edda}button{background:transparent;color:inherit;font:inherit;border:1px solid #818ca9;border-radius:8px;padding:5px 10px;cursor:pointer}`;
    const body = document.createElement("div"),
      copy = document.createElement("span"),
      brand = document.createElement("strong"),
      button = document.createElement("button");
    brand.textContent = "ChatArchive";
    label = document.createElement("span");
    label.role = "status";
    button.textContent = "Cancel";
    button.type = "button";
    button.onclick = (event) => {
      if (event.isTrusted) cancel();
    };
    copy.append(brand, label);
    body.append(copy, button);
    root.append(style, body);
    render();
    document.documentElement.append(host);
  }, 550);
  return {
    stage(value: Stage) {
      stage = value;
      render();
    },
    count(value: number) {
      count = value;
      render();
    },
    close() {
      clearTimeout(timer);
      host?.remove();
      host = undefined;
      label = undefined;
    }
  };
}
