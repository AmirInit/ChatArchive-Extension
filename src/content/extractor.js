(function registerExtractor(globalScope) {
  const app = globalScope.ChatArchive;
  const {
    firstMatch,
    getBestScroller,
    getCleanText,
    inferAlternatingAuthor,
    normalizeWhitespace,
    queryAll,
    wait
  } = app.utils;

  function collectTitle(root, adapter) {
    for (const selector of adapter.titleSelectors || ["title"]) {
      const node = root.querySelector(selector);
      const title = normalizeWhitespace(node?.textContent);
      if (
        title &&
        title.toLowerCase() !== adapter.displayName.toLowerCase() &&
        !adapter.titleIgnorePatterns?.some((pattern) => pattern.test(title))
      )
        return title;
    }
    return "";
  }

  function createStopController() {
    return { stopRequested: false, stopAndSaveRequested: false, controller: new AbortController() };
  }

  function scoreMessages(adapter, strategyId, messages) {
    if (!messages.length) return 0;
    const authors = new Set(messages.map((message) => message.author));
    return (
      messages.length * 9 +
      (authors.size > 1 ? 15 : -20) +
      (/role|semantic/.test(strategyId) ? 10 : 0)
    );
  }

  function estimateConfidence(result) {
    if (!result?.messages.length) return 0;
    return Math.max(0.2, Math.min(0.99, result.score / result.messages.length / 14));
  }

  // Query once per window in document order. Use actual nodes for identity, never
  // a truncated text prefix. Two identical successive replies can both be real.
  function* readWindow(root, adapter, strategies = adapter.strategies, limit = 100_000) {
    const selectors = strategies.map((s) => s.messageSelectors.join(","));
    const nodes = queryAll(root, selectors);
    const wrappers = new Set(nodes);
    // A generic article can contain several actual turns. Prefer provider
    // boundaries in that subtree while leaving sibling fallback layouts intact.
    if (adapter.turnSelector) {
      for (const node of nodes) {
        if (!node.matches(adapter.turnSelector) && node.querySelector(adapter.turnSelector))
          wrappers.delete(node);
      }
    }
    const used = new Set();
    const messages = [];
    let partial = false;
    let expected = 0;
    let index = 0;
    let firstPosition = null;
    let lastPosition = null;
    const snapshot = () => ({
      strategyId: used.size > 1 ? "combined" : used.values().next().value || "none",
      messages,
      partial,
      expected,
      firstPosition,
      lastPosition
    });
    for (const node of nodes) {
      if (messages.length >= limit) {
        partial = true;
        break;
      }
      if (++index % 128 === 0) yield snapshot();
      if (!wrappers.has(node)) continue;
      let parent = node.parentElement;
      while (parent && !wrappers.has(parent)) parent = parent.parentElement;
      if (parent || node.closest("nav, aside, [hidden], [aria-hidden=true]")) continue;
      const strategy = strategies[selectors.findIndex((s) => node.matches(s))];
      const roleNode = node.hasAttribute("data-message-author-role")
        ? node
        : node.querySelector("[data-message-author-role]");
      const body = roleNode || node;
      const contentNode =
        roleNode ||
        (adapter.turnSelector && body.matches(adapter.turnSelector)
          ? body
          : firstMatch(body, strategy.contentSelectors) || body);
      const content = getCleanText(contentNode, adapter);
      if (!content) {
        partial = true;
        continue;
      }
      const role = roleNode?.getAttribute("data-message-author-role");
      let author =
        role === "tool"
          ? "tool"
          : role === "system"
            ? "system"
            : adapter.inferAuthor(node, roleNode, content);
      if (!author || author.length > 30) author = inferAlternatingAuthor(messages.length, adapter);
      const message = { author, content, strategy: strategy.id };
      const id = body.getAttribute("data-message-id") || node.getAttribute("data-message-id");
      if (id && /^[\w-]{1,160}$/.test(id)) message.id = id;
      const model = body.getAttribute("data-message-model-slug") || node.getAttribute("data-model");
      if (model && /^[\w./:+-]{1,160}$/.test(model)) message.model = model;
      const stamp = node.querySelector("time[datetime]")?.dateTime;
      if (
        stamp &&
        /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d\d:\d\d)$/.test(stamp) &&
        Number.isFinite(Date.parse(stamp))
      ) {
        message.timestamp = new Date(stamp).toISOString();
      }
      const ordinal =
        node.getAttribute("aria-posinset") ||
        node
          .closest("[data-testid^='conversation-turn-']")
          ?.getAttribute("data-testid")
          ?.match(/^conversation-turn-(\d+)$/)?.[1];
      if (ordinal != null && /^\d+$/.test(ordinal)) {
        const position = Number(ordinal);
        if (lastPosition != null && position !== lastPosition + 1) partial = true;
        firstPosition ??= position;
        lastPosition = position;
      }
      const size = Number(node.getAttribute("aria-setsize"));
      if (size > expected) expected = size;
      used.add(strategy.id);
      messages.push(message);
    }
    return snapshot();
  }

  function readSync(iterator) {
    let next = iterator.next();
    while (!next.done) next = iterator.next();
    return next.value;
  }

  function collectMessagesForStrategy(root, adapter, strategy) {
    return readSync(readWindow(root, adapter, [strategy])).messages;
  }

  function pickBestExtraction(root, adapter) {
    const result = readSync(readWindow(root, adapter));
    return {
      ...result,
      title: collectTitle(root, adapter),
      score: scoreMessages(adapter, result.strategyId, result.messages)
    };
  }

  function same(a, b) {
    return a.id && b.id ? a.id === b.id : a.author === b.author && a.content === b.content;
  }

  // The head of the new viewport should overlap the tail of the previous one.
  // Prefer ordinals, then provider IDs. Without anchors keep unique windows but
  // flag the gap instead of silently claiming full history.
  function mergeWindow(all, batch, priorEnd) {
    if (!all.length) {
      for (const message of batch.messages) all.push(message);
      return batch.firstPosition > 1;
    }
    const rows = batch.messages;
    if (!rows.length) return true;
    let overlap = 0;
    if (batch.firstPosition != null && priorEnd != null) {
      const amount = priorEnd - batch.firstPosition + 1;
      if (amount >= 0 && amount <= rows.length && amount <= all.length) overlap = amount;
    } else {
      // Match only the tail, avoiding search through all older messages.
      for (let i = Math.max(0, all.length - rows.length); i < all.length; i++) {
        if (!same(all[i], rows[0])) continue;
        let j = 1;
        while (i + j < all.length && same(all[i + j], rows[j])) j++;
        if (i + j === all.length) {
          overlap = j;
          break;
        }
      }
    }
    let gap = !overlap && !(priorEnd != null && batch.firstPosition === priorEnd + 1);
    for (let i = 0; i < overlap; i++) {
      const index = all.length - overlap + i;
      if (!same(all[index], rows[i])) gap = true;
      all[index] = rows[i];
    }
    for (let i = overlap; i < rows.length; i++) all.push(rows[i]);
    return gap;
  }

  async function captureWhileScrolling(
    root,
    adapter,
    control = createStopController(),
    options = {}
  ) {
    const scroller = getBestScroller(root, adapter);
    const initial = scroller.scrollTop;
    const deadline = Date.now() + 120_000;
    const delay = Math.min(500, Math.max(1, options.scrollSpeed || 150));
    const limit = options.messageLimit || 100_000;
    const progress = (count) =>
      options.onProgress?.({ messageCount: Math.min(count, limit), status: "scrolling" });
    const messages = [];
    const title = collectTitle(root, adapter);
    let partial = false;
    let expected = 0;
    let strategyId = "none";
    let lastPosition = null;
    let steps = 0;
    const interrupted = () => control.stopRequested || Date.now() >= deadline || ++steps > 1200;
    const move = async (position) => {
      scroller.scrollTop = position;
      await wait(delay);
    };
    const scrollable = scroller.clientHeight > 0 && scroller.scrollHeight > scroller.clientHeight;
    // A fully mounted transcript is common. Track the final row to avoid
    // thousands of no-op scrolls and repeated scans of an unchanged long DOM.
    const selector = adapter.strategies.flatMap((s) => s.messageSelectors).join(",");
    const initialNodes = scrollable ? scroller.querySelectorAll(selector) : [];
    const tail = initialNodes[initialNodes.length - 1];
    const tailId = tail?.getAttribute("data-message-id");
    const tailText = tail?.textContent;
    const tailPresent = () =>
      tail?.isConnected &&
      tail.getAttribute("data-message-id") === tailId &&
      tail.textContent === tailText;
    try {
      if (scrollable && !control.stopRequested) {
        // Two quiet samples at the top allow history prepends and scroll anchoring.
        let stable = 0;
        while (stable < 2 && !interrupted()) {
          const height = scroller.scrollHeight;
          await move(0);
          stable = scroller.scrollTop <= 1 && height === scroller.scrollHeight ? stable + 1 : 0;
        }
      }
      let staticList =
        scrollable &&
        initial >= scroller.scrollHeight - scroller.clientHeight - 1 &&
        initialNodes.length > 1 &&
        tailPresent();
      while (true) {
        const iterator = readWindow(root, adapter, adapter.strategies, limit);
        let batch = iterator.next();
        while (!batch.done) {
          progress(Math.max(messages.length, batch.value.messages.length));
          // Yield on large, already-mounted DOMs so Stop and Save can run.
          if (globalScope.scheduler?.yield) await globalScope.scheduler.yield();
          else await wait(0);
          if (control.stopRequested || Date.now() >= deadline) {
            partial = true;
            break;
          }
          batch = iterator.next();
        }
        const window = batch.value;
        partial = mergeWindow(messages, window, lastPosition) || window.partial || partial;
        lastPosition = window.lastPosition;
        strategyId = window.strategyId;
        expected = Math.max(expected, window.expected);
        progress(messages.length);
        if (interrupted() || messages.length >= limit) {
          partial = true;
          break;
        }
        if (!scrollable || staticList) break;
        const previous = scroller.scrollTop;
        const bottom = scroller.scrollHeight - scroller.clientHeight;
        if (previous >= bottom - 1) {
          await wait(delay);
          if (scroller.scrollHeight - scroller.clientHeight <= previous + 1) break;
        }
        await move(
          Math.min(
            scroller.scrollHeight - scroller.clientHeight,
            previous + Math.max(1, Math.floor(scroller.clientHeight * 0.75))
          )
        );
        if (scroller.scrollTop <= previous) {
          partial = true;
          break;
        }
        // If a non-virtual list was opened mid-thread, a final sample at the
        // bottom loads newer turns without traversing every mounted paragraph.
        if (messages.length >= 100 && tailPresent() && initialNodes[0]?.isConnected) {
          const first = initialNodes[0];
          await move(scroller.scrollHeight - scroller.clientHeight);
          staticList = first.isConnected && tailPresent();
          if (!staticList) {
            partial = true;
            await move(previous + Math.max(1, Math.floor(scroller.clientHeight * 0.75)));
          }
        }
      }
    } finally {
      if (scrollable && scroller.isConnected) scroller.scrollTop = initial;
    }
    messages.length = Math.min(messages.length, limit);
    return {
      messages,
      strategyId,
      title,
      score: scoreMessages(adapter, strategyId, messages),
      partial: partial || expected > messages.length
    };
  }

  async function extractConversation(
    root = document,
    control = createStopController(),
    options = {}
  ) {
    const { hostname, protocol, port, href } = globalScope.location;
    const adapter = app.platforms.findAdapter(hostname);
    if (!adapter || protocol !== "https:" || port) throw Error("Unsupported conversation origin.");
    const diagnostics = {};
    let result;
    let source = "dom";
    for (const [kind, method] of [
      ["api", "fetchConversation"],
      ["state", "extractFromState"],
      ["page", "extractFromPage"]
    ]) {
      if (!adapter[method] || control.stopRequested) continue;
      try {
        const candidate = await adapter[method](globalScope, control.controller.signal);
        if (candidate.messages.length) {
          result = candidate;
          source = kind;
          break;
        }
      } catch {
        diagnostics[kind + "Error"] = "unavailable";
      }
    }
    if (href !== globalScope.location.href) throw Error("Source changed.");
    if (!result) result = await captureWhileScrolling(root, adapter, control, options);
    if (href !== globalScope.location.href) throw Error("Source changed.");
    // Preserve legacy fixture semantics only in the low-level page reader.
    // The exported transcript should never present a page title as a real turn.
    if (options.transcriptOnly && result.strategyId === "perplexity-page") {
      result.messages = result.messages.filter((m) => m.author !== adapter.userLabel);
    }
    const limit = options.messageLimit || 0;
    if (limit > 0 && result.messages.length > limit) {
      result.messages.length = limit;
      result.partial = true;
    }
    if (
      control.stopRequested ||
      root.querySelector(
        "[data-is-streaming=true], [data-testid='stop-button'], [data-testid='stop-generating'], main [aria-busy=true], main [data-truncated=true]"
      )
    )
      result.partial = true;
    return {
      ...result,
      diagnostics,
      title: result.title || collectTitle(root, adapter),
      adapter,
      source,
      partial: Boolean(result.partial),
      completeness: result.partial ? "partial" : result.branch ? "branch" : "unverified"
    };
  }

  app.extractor = {
    captureWhileScrolling,
    collectMessagesForStrategy,
    collectTitle,
    createStopController,
    estimateConfidence,
    extractConversation,
    pickBestExtraction,
    scoreMessages
  };
})(window);
