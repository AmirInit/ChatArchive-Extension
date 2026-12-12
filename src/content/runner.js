import { cleanLinks } from "../archive/safety.ts";

(function registerRunner(globalScope) {
  const app = globalScope.ChatArchive;
  const runtime = globalScope.chrome?.runtime;
  if (!runtime?.onConnect || app.runnerVersion === app.version) return;
  app.runnerVersion = app.version;

  const url = () => location.origin + location.pathname;
  const trusted = (sender) =>
    sender?.id === runtime.id && sender.url?.startsWith(runtime.getURL(""));
  let current = null;

  // Active commands never receive credentials or arbitrary URLs from the page.
  runtime.onMessage.addListener((message, sender, respond) => {
    if (!trusted(sender)) return;
    if (message?.type === "CHAT_ARCHIVE_STOP_AND_SAVE") {
      if (current) {
        current.stopRequested = true;
        current.stopAndSaveRequested = true;
        current.controller.abort();
      }
      respond({ ok: Boolean(current) });
      return;
    }
    if (message?.type !== "CHAT_ARCHIVE_COPY_TO_CLIPBOARD") return;
    if (current) {
      respond({ ok: false, error: "Capture already in progress." });
      return;
    }

    current = app.extractor.createStopController();
    const start = location.href;
    app.extractor
      .extractConversation(document, current, { transcriptOnly: true })
      .then(async (result) => {
        if (!result.messages.length || location.href !== start) throw Error();
        const payload = app.exporters.buildExportPayload("md", result.adapter, result.messages, {
          includeMetadata: true,
          title: result.title,
          source: result.source,
          strategyId: result.strategyId,
          partial: result.partial
        });
        await navigator.clipboard.writeText(
          `Capture: ${result.completeness}\n\n${cleanLinks(payload.content)}`
        );
        respond({ ok: true });
      })
      .catch(() => respond({ ok: false, error: "Copy failed. Use the export workspace." }))
      .finally(() => {
        current = null;
      });
    return true;
  });

  runtime.onConnect.addListener((port) => {
    if (port.name !== "archive-capture-v2" || !trusted(port.sender)) {
      port.disconnect();
      return;
    }

    const start = location.href;
    const control = app.extractor.createStopController();
    let result;
    let offset = 0;
    let bytes = 0;
    let closed = false;
    const encoder = new TextEncoder();
    const timeout = setTimeout(() => fail(), 180_000);

    function cleanup() {
      closed = true;
      clearTimeout(timeout);
      control.stopRequested = true;
      control.controller.abort();
      if (current === control) current = null;
      result = null;
      port.onMessage.removeListener(receive);
      port.onDisconnect.removeListener(cleanup);
    }

    function fail(code = "interrupted") {
      if (closed) return;
      try {
        port.postMessage({ type: "error", code });
      } finally {
        cleanup();
      }
    }

    // One acknowledgement per batch bounds pending cross-context copies.
    function sendNext() {
      if (closed) return;
      if (location.href !== start) return fail();
      if (offset >= result.messages.length) {
        port.postMessage({
          type: "done",
          provider: result.adapter.id,
          url: url(),
          title: (result.title || "").slice(0, 500),
          source: result.source,
          strategy: result.strategyId,
          completeness: result.completeness,
          count: offset
        });
        cleanup();
        return;
      }
      const first = offset;
      let size = 0;
      while (offset < result.messages.length && offset - first < 256 && size < 262144) {
        const length = encoder.encode(result.messages[offset++].content).length;
        if (length > 8 * 1024 * 1024 || (bytes += length) > 64 * 1024 * 1024) return fail("size");
        size += length;
      }
      port.postMessage({ type: "chunk", start: first, rows: result.messages.slice(first, offset) });
    }

    async function receive(event) {
      try {
        if (event?.type === "next" && result && offset === event.start) return sendNext();
        if (
          current ||
          event?.type !== "start" ||
          event.url !== url() ||
          !Number.isInteger(event.limit) ||
          event.limit < 0 ||
          event.limit > 100_000
        )
          return fail();
        current = control;
        let last = -Infinity;
        result = await app.extractor.extractConversation(document, control, {
          transcriptOnly: true,
          messageLimit: event.limit,
          onProgress: ({ messageCount }) => {
            if (!closed && performance.now() - last >= 250) {
              last = performance.now();
              port.postMessage({ type: "progress", count: messageCount });
            }
          }
        });
        if (closed) return;
        if (!result.messages.length) return fail("empty");
        if (result.messages.length > 100_000) return fail("size");
        sendNext();
      } catch {
        fail();
      }
    }
    port.onMessage.addListener(receive);
    port.onDisconnect.addListener(cleanup);
  });
})(window);
