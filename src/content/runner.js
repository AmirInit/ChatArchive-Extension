import { traceEvent } from "./trace.ts";
import { waitForTurns } from "./readiness.ts";
import { normalize, markdown } from "../archive/model.ts";
import { captureBudget, readTurn, sourceFields } from "./fields.ts";
import { progressCard } from "./progress.ts";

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
        const charge = captureBudget();
        const data = await normalize(
          {
            ...sourceFields(result),
            provider: result.adapter.id,
            url: url(),
            title: result.title || result.adapter.displayName,
            source: result.source,
            strategy: result.strategyId,
            completeness: result.completeness,
            branchVerified: result.branch === true && !result.historyPartial,
            messages: result.messages.map((value) => {
              const row = readTurn(value);
              charge(row);
              return row;
            })
          },
          {
            title: result.title || result.adapter.displayName,
            selected: new Set(result.messages.keys())
          }
        );
        if (location.href !== start) throw Error();
        await navigator.clipboard.writeText(markdown(data));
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
    const charge = captureBudget();
    let closed = false;
    let progress;
    const timeout = setTimeout(() => fail("timeout"), 180_000);
    const attempts = [];
    const trace = [];
    let waited = false;
    const streaming = () =>
      Boolean(
        document.querySelector(
          "[data-is-streaming=true],[data-testid='stop-button'],[data-testid='stop-generating'],main [aria-busy=true]"
        )
      );
    const evidence = () => ({
      attempts,
      trace,
      ready: document.readyState,
      hidden: document.hidden,
      streaming: streaming(),
      waited
    });
    const changed = () => {
      if (location.href !== start) fail("changed");
    };
    // Detect SPA history transitions even when the previous view stays mounted.
    globalScope.navigation?.addEventListener("currententrychange", changed);
    globalScope.addEventListener("popstate", changed);

    function cleanup() {
      closed = true;
      progress?.close();
      clearTimeout(timeout);
      globalScope.navigation?.removeEventListener("currententrychange", changed);
      globalScope.removeEventListener("popstate", changed);
      control.stopRequested = true;
      control.controller.abort();
      if (current === control) current = null;
      result = null;
      port.onMessage.removeListener(receive);
      port.onDisconnect.removeListener(cleanup);
    }

    function fail(code = "interrupted", matched) {
      if (closed) return;
      try {
        port.postMessage({ type: "error", code, evidence: { ...evidence(), matched } });
      } finally {
        cleanup();
      }
    }

    // One acknowledgement per batch bounds pending cross-context copies.
    function sendNext() {
      if (closed) return;
      if (location.href !== start) return fail("changed");
      if (offset >= result.messages.length) {
        port.postMessage({
          type: "done",
          provider: result.adapter.id,
          url: url(),
          title: (result.title || "").slice(0, 500),
          source: result.source,
          strategy: result.strategyId,
          completeness: result.completeness,
          count: offset,
          expected: result.expected,
          branchVerified: result.branch === true && !result.historyPartial,
          alternateBranches: result.alternateBranches,
          startVerified: result.startVerified,
          tail: result.tail,
          createdAt: result.createdAt,
          modifiedAt: result.modifiedAt,
          model: result.model,
          modelName: result.modelName,
          language: result.language,
          unassignedWriting: result.unassignedWriting === true,
          historyPartial: result.historyPartial === true,
          projectName: result.projectName,
          metadataSource: result.metadataSource,
          evidence: evidence()
        });
        cleanup();
        return;
      }
      const first = offset;
      const rows = [];
      let size = 0;
      while (offset < result.messages.length && offset - first < 256 && size < 262144) {
        const turn = readTurn(result.messages[offset++]);
        size += charge(turn);
        rows.push(turn);
      }
      port.postMessage({ type: "chunk", start: first, rows });
    }

    async function receive(event) {
      try {
        if (event?.type === "next" && result && offset === event.start) return sendNext();
        if (current) return fail("busy");
        if (event?.url !== url()) return fail("changed");
        const mode = event.mode ?? "auto";
        if (
          event?.type !== "start" ||
          !["auto", "dom", "visible"].includes(mode) ||
          !Number.isInteger(event.limit) ||
          event.limit < 0 ||
          event.limit > 100_000
        )
          return fail();
        current = control;
        progress = progressCard(() => fail("cancelled"));
        let last = -Infinity;
        const adapter = app.platforms.findAdapter(location.hostname);
        if (!adapter) return fail("route");
        const selectors = adapter.strategies.flatMap((s) => s.messageSelectors).join(",");
        const run = (skipApi) =>
          app.extractor.extractConversation(document, control, {
            transcriptOnly: true,
            mode,
            skipApi,
            onStage: (stage) => {
              if (!closed) {
                progress.stage(stage);
                port.postMessage({ type: "stage", stage, evidence: evidence() });
              }
            },
            onTrace: (value) => {
              if (closed || trace.length >= 32) return;
              const record = traceEvent(value);
              if (!record) return;
              trace.push(record);
              // A first response can precede a navigation or an interrupted read.
              // Include the bounded trace with the next stage or final event.
            },
            onAttempt: (step) => {
              if (attempts.length < 8) attempts.push(step);
            },
            messageLimit: event.limit,
            onProgress: ({ messageCount }) => {
              if (!closed && performance.now() - last >= 250) {
                last = performance.now();
                progress.count(messageCount);
                port.postMessage({ type: "progress", count: messageCount });
              }
            }
          });
        result = await run(false);
        if (closed) return;
        if (!result.messages.length && mode !== "visible" && !control.stopRequested) {
          waited = true;
          progress.stage("waiting");
          port.postMessage({ type: "waiting", evidence: evidence() });
          const ready = await waitForTurns(document, selectors, control.controller.signal);
          if (closed) return;
          if (location.href !== start) return fail("changed");
          if (ready) result = await run(true);
        }
        if (closed) return;
        if (!result.messages.length) {
          const matched = document.querySelectorAll(selectors).length;
          if (control.stopRequested) return fail("cancelled", matched);
          return fail(
            streaming() || document.readyState === "loading"
              ? "loading"
              : matched
                ? "filtered"
                : "empty",
            matched
          );
        }
        if (mode === "visible") result.completeness = "partial";
        if (result.messages.length > 100_000) return fail("size");
        sendNext();
      } catch (error) {
        fail(
          location.href !== start ? "changed" : error instanceof RangeError ? "size" : "interrupted"
        );
      }
    }
    port.onMessage.addListener(receive);
    port.onDisconnect.addListener(cleanup);
  });
})(window);
