(function registerExtractor(globalScope) {
  const app = globalScope.ChatArchive;
  const {
    firstMatch,
    getBestScroller,
    getCleanText,
    inferAlternatingAuthor,
    isExcluded,
    normalizeWhitespace,
    queryAll
  } = app.utils;

  function collectTitle(root, adapter) {
    for (const selector of adapter.titleSelectors || ["title"]) {
      const node = root.querySelector(selector);
      if (
        !node ||
        (node.tagName !== "TITLE" && !node.classList.contains("title-text") && isExcluded(node))
      )
        continue;
      const title = normalizeWhitespace(node.textContent);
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

  function eligibleChild(node, selector) {
    const first = node.querySelector(selector);
    if (!first || !isExcluded(first)) return first;
    return queryAll(node, selector).find((child) => !isExcluded(child));
  }

  // Avoid retaining oversized text across virtual windows. UTF-16 code
  // units are a lower bound. The transport checks the exact UTF-8 byte size.
  function countText(total, content) {
    if (content.length > 8 * 1024 * 1024 || total + content.length > 64 * 1024 * 1024)
      throw new RangeError("Capture exceeds size limit.");
    return total + content.length;
  }

  // Query once per window in document order. Use actual nodes for identity, never
  // a truncated text prefix. Two identical successive replies can both be real.
  function* readWindow(root, adapter, strategies = adapter.strategies, limit = 100_000, mounts) {
    const selectors = strategies.map((s) => s.messageSelectors.join(","));
    const nodes = queryAll(root, selectors);
    const wrappers = new Set(nodes);
    const outer = new Set();
    const anchors = mounts ? [] : undefined;
    const isTurn = (node) =>
      node.hasAttribute("data-message-author-role") || node.matches(adapter.turnSelector);
    const explicit = adapter.roles && nodes.some((node) => isTurn(node) && !isExcluded(node));
    // A generic article can contain several actual turns. Prefer provider
    // boundaries in that subtree while leaving sibling fallback layouts intact.
    if (adapter.turnSelector) {
      for (const node of nodes) {
        // Writing blocks can be siblings of a role node. Keep the whole turn
        // only when it has a single visible speaker, never an exchange wrapper.
        const role =
          adapter.roles && !node.hasAttribute("data-message-author-role")
            ? eligibleChild(node, "[data-message-author-role]")
            : null;
        if (
          role &&
          app.utils.hasRichContent?.(node, role) &&
          !queryAll(node, "[data-message-author-role]").some(
            (other) => other !== role && !isExcluded(other)
          )
        ) {
          outer.add(node);
          continue;
        }
        if (isTurn(node)) {
          // A virtual turn shell can contain mounted and hidden alternatives.
          if (
            adapter.roles &&
            !node.hasAttribute("data-message-author-role") &&
            (role ||
              (node.matches("[data-testid=chat-message]") &&
                eligibleChild(node, adapter.roles.user)))
          )
            wrappers.delete(node);
          continue;
        }
        const generic = node.matches("article, [role=article], .conversation-container > div");
        if (
          (explicit &&
            generic &&
            !node.matches("[data-testid^='conversation-turn-']") &&
            !node.querySelector(
              ".prose,.markdown,.message-content,[data-testid='message-content']"
            )) ||
          eligibleChild(node, adapter.turnSelector)
        )
          wrappers.delete(node);
      }
    }
    let exclusions = new WeakMap();
    const used = new Set();
    const messages = [];
    let partial = false;
    let expected = 0;
    let units = 0;
    let index = 0;
    let firstPosition = null;
    let firstAria = false;
    let inconsistentSize = false;
    let lastPosition = null;
    const snapshot = () => ({
      strategyId: used.size > 1 ? "combined" : used.values().next().value || "none",
      messages,
      partial: partial || inconsistentSize,
      inconsistentSize,
      expected: inconsistentSize ? 0 : expected,
      anchors,
      firstAria,
      firstPosition,
      lastPosition
    });
    for (const node of nodes) {
      if (messages.length >= limit) {
        partial = true;
        break;
      }
      if (++index % 128 === 0) {
        yield snapshot();
        exclusions = new WeakMap();
      }
      if (!wrappers.has(node)) continue;
      let parent = node.parentElement;
      while (parent && !wrappers.has(parent)) parent = parent.parentElement;
      if (parent || isExcluded(node, exclusions)) continue;
      const strategy = strategies[selectors.findIndex((s) => node.matches(s))];
      const roleNode = node.hasAttribute("data-message-author-role")
        ? node
        : eligibleChild(node, "[data-message-author-role]");
      const body = roleNode || node;
      const contentNode = outer.has(node)
        ? node
        : roleNode ||
          (adapter.turnSelector && body.matches(adapter.turnSelector)
            ? body
            : firstMatch(body, strategy.contentSelectors) || body);
      if (contentNode !== node && isExcluded(contentNode, exclusions)) continue;
      const details = {};
      const content = getCleanText(contentNode, adapter, details);
      if (!content) {
        partial = true;
        continue;
      }
      units = countText(units, content);
      const role = roleNode?.getAttribute("data-message-author-role");
      let author;
      if (role === "tool" || role === "system") author = role;
      else if (role === "user") author = adapter.userLabel;
      else if (role === "assistant" || role === "model") author = adapter.assistantLabel;
      else if (adapter.roles && body.matches(adapter.roles.user)) author = adapter.userLabel;
      else if (adapter.roles && body.matches(adapter.roles.assistant))
        author = adapter.assistantLabel;
      else author = adapter.inferAuthor(node, roleNode, content);
      if (!author || author.length > 30) author = inferAlternatingAuthor(messages.length, adapter);
      const message = { author, content, strategy: strategy.id, ...details };
      // Without a marked editor this may also be a literal reply. Keep the
      // original text while warning that it could be a collapsed document.
      if (
        adapter.id === "chatgpt" &&
        author === adapter.assistantLabel &&
        /^writing$/i.test(content.trim()) &&
        !message.rich?.some((block) => block.kind === "writing") &&
        !message.omissions?.includes("writing")
      )
        (message.omissions ??= []).push("writing");
      const id =
        adapter.id === "chatgpt" && app.platforms.turnId
          ? app.platforms.turnId(node)
          : body.getAttribute("data-message-id") ||
            node.getAttribute("data-message-id") ||
            body.getAttribute("data-content-search-message-ids") ||
            body.getAttribute("data-chatgpt-search-message-ids");
      if (id && /^[\w-]{1,160}$/.test(id)) message.id = id;
      const parentId =
        body.getAttribute("data-parent-message-id") || node.getAttribute("data-parent-message-id");
      if (parentId && /^[\w-]{1,160}$/.test(parentId)) message.parentId = parentId;
      const model =
        body.getAttribute("data-message-model-slug") ||
        body.getAttribute("data-model-slug") ||
        node.getAttribute("data-message-model-slug") ||
        node.getAttribute("data-model");
      if (author === adapter.assistantLabel && model && /^[\w./:+-]{1,160}$/.test(model))
        message.model = model;
      const stamp = app.timestamp(
        body.getAttribute("data-message-timestamp") ||
          node.getAttribute("data-message-timestamp") ||
          node.querySelector("time[datetime]")?.dateTime
      );
      if (stamp) message.timestamp = stamp;
      const testId = node.getAttribute("data-testid");
      const shell = testId?.startsWith("conversation-turn-")
        ? node
        : node.parentElement?.closest("[data-testid^='conversation-turn-'],[aria-posinset]");
      const ariaNode = node.hasAttribute("aria-posinset") ? node : shell;
      const aria = ariaNode?.getAttribute("aria-posinset");
      const marker =
        aria ?? shell?.getAttribute("data-testid")?.match(/^conversation-turn-(\d+)$/)?.[1];
      const position = marker != null && /^\d{1,6}$/.test(marker) ? Number(marker) : null;
      if (position !== null) {
        if (!mounts && lastPosition != null && position !== lastPosition + 1) partial = true;
        if (firstPosition === null) firstAria = Boolean(aria);
        firstPosition ??= position;
        lastPosition = position;
      }
      const size = Number(ariaNode?.getAttribute("aria-setsize"));
      if (aria && Number.isInteger(size) && size >= position && size <= 100000 && position > 0) {
        if (expected && expected !== size) inconsistentSize = true;
        expected = size;
      }
      if (mounts) {
        const unit =
          body.getAttribute("data-content-search-unit-key") ||
          body.getAttribute("data-chatgpt-search-unit-key");
        let key = message.id
          ? "id:" + message.id
          : unit && unit.length < 240
            ? "unit:" + unit
            : position === null
              ? null
              : "pos:" + position;
        if (key === null) {
          // A recycled element can be reused for a different message, so
          // scope this ephemeral key to the row and its current payload.
          let entry = mounts.get(node);
          if (!entry || entry.message.author !== author || entry.message.content !== content) {
            entry = { key: Symbol(), message };
            mounts.set(node, entry);
          }
          key = entry.key;
        }
        anchors.push({ key, position, aria: Boolean(aria) });
      }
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

  // Combine windows by anchor and document order. A retained end cap (e.g.
  // newest answer) can follow every window, so append-only overlap math loses
  // turns. Insert new rows immediately before the next known anchor instead.
  function timeline(limit) {
    const known = new Map();
    let head, tail;
    let ambiguous = false;
    let units = 0;
    function merge(batch) {
      let next;
      let shared = false;
      const previous = tail;
      const seen = new Set();
      for (let i = batch.messages.length - 1; i >= 0; i--) {
        const message = batch.messages[i];
        const anchor = batch.anchors[i];
        let key = anchor.key;
        const prior = known.get(key)?.message;
        if (
          seen.has(key) ||
          (prior &&
            !message.id &&
            (prior.author !== message.author || prior.content !== message.content))
        ) {
          // Conflicting slot ordinals or IDs cannot safely collapse two turns.
          ambiguous = true;
          key = Symbol();
        }
        seen.add(key);
        let entry = known.get(key);
        units = countText(units - (entry?.message.content.length || 0), message.content);
        if (entry) {
          shared = true;
          if (entry.message.author !== message.author || entry.message.content !== message.content)
            ambiguous = true;
          // A virtualizer may unmount an editor while leaving its header
          // behind. Do not lose a body already read from the same message.
          if (
            message.id &&
            message.author === prior.author &&
            missingWriting(message) &&
            !missingWriting(prior) &&
            prior.rich?.some((block) => block.kind === "writing")
          ) {
            units += prior.content.length - message.content.length;
          } else entry.message = message;
          entry.anchor = anchor;
        } else {
          const prev = next ? next.prev : tail;
          entry = { prev, next, message, anchor };
          known.set(key, entry);
          if (prev) prev.next = entry;
          else head = entry;
          if (next) next.prev = entry;
          else tail = entry;
        }
        next = entry;
      }
      if (
        previous &&
        !shared &&
        (batch.firstPosition === null ||
          previous.anchor.position === null ||
          batch.firstPosition !== previous.anchor.position + 1)
      )
        ambiguous = true;
    }
    function finish() {
      const messages = [];
      let prior = null;
      for (let entry = head; entry && messages.length < limit; entry = entry.next) {
        const { position } = entry.anchor;
        if (position !== null && prior !== null && position !== prior + 1) ambiguous = true;
        prior = position;
        messages.push(entry.message);
      }
      return {
        messages,
        firstPosition: head?.anchor.position ?? null,
        firstAria: head?.anchor.aria,
        partial: ambiguous
      };
    }
    return { merge, finish, count: () => known.size, contains: (id) => known.has("id:" + id) };
  }

  // Observe only the selected container and only while a capture is running.
  // Quiet periods restart on DOM edits but have a hard deadline. Abort wakes
  // the current wait immediately, including when a provider spinner is stuck.
  function watchHistory(scroller, signal, deadline) {
    let revision = 0;
    let wake;
    const observer = new MutationObserver(() => {
      revision++;
      wake?.();
    });
    observer.observe(scroller, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "aria-busy",
        "aria-posinset",
        "data-message-id",
        "data-testid",
        "data-has-more",
        "hidden"
      ]
    });
    const settle = (quiet, cap) =>
      new Promise((resolve) => {
        if (signal.aborted) return resolve();
        const until = Math.min(deadline, Date.now() + cap);
        let timer;
        function finish() {
          clearTimeout(timer);
          signal.removeEventListener("abort", finish);
          wake = undefined;
          resolve();
        }
        signal.addEventListener("abort", finish, { once: true });
        wake = () => {
          clearTimeout(timer);
          const remaining = until - Date.now();
          if (remaining <= 0) finish();
          else timer = window.setTimeout(finish, Math.min(quiet, remaining));
        };
        wake();
      });
    return { settle, revision: () => revision, close: () => observer.disconnect() };
  }

  const missingWriting = (row) => row.omissions?.includes("writing");
  function documentWait(signal) {
    return new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const timer = window.setTimeout(done, 600);
      function done() {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      }
      signal.addEventListener("abort", done, { once: true });
    });
  }

  async function captureWhileScrolling(
    root,
    adapter,
    control = createStopController(),
    options = {}
  ) {
    const mountedOnly = options.mode === "visible";
    const endpoints = {};
    const scroller = mountedOnly ? root.documentElement : getBestScroller(root, adapter, endpoints);
    const initial = scroller.scrollTop;
    const initialUrl = globalScope.location.href;
    const deadline = Date.now() + 120000;
    const delay = Math.min(500, Math.max(1, options.scrollSpeed || 65));
    const limit = options.messageLimit || 100000;
    const progress = (count) =>
      options.onProgress?.({ messageCount: Math.min(count, limit), status: "scrolling" });
    const title = collectTitle(root, adapter);
    const bottom = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const scrollable =
      !mountedOnly && scroller.clientHeight > 0 && (bottom() > 0 || endpoints.loading);
    const initialBottom = bottom();
    const mounts = scrollable ? new WeakMap() : undefined;
    const history = scrollable ? timeline(limit) : undefined;
    const watch = scrollable
      ? watchHistory(scroller, control.controller.signal, deadline)
      : undefined;
    const loading = () =>
      scroller.matches("[aria-busy=true],[data-loading-older=true]") ||
      !!scroller.querySelector(
        "[data-testid=loading-older-messages],[data-loading-older=true],[aria-busy=true]"
      );
    const hasOlder = () =>
      scroller.matches("[data-has-more=true]") ||
      !!scroller.querySelector("[data-has-more=true],[data-testid=load-older-messages]");
    let partial = false,
      tail = false,
      inconsistentSize = false,
      expected,
      steps = 0;
    let strategyId;
    let batch;
    const interrupted = () =>
      control.stopRequested ||
      control.controller.signal.aborted ||
      Date.now() >= deadline ||
      steps >= 1200;
    const move = async (position, quiet = delay) => {
      if (globalScope.location.href !== initialUrl) throw Error("Source changed.");
      steps++;
      scroller.scrollTop = position;
      await watch.settle(quiet, Math.max(500, quiet * 2));
      if (!interrupted() && loading()) await watch.settle(1800, 4500);
    };
    // At most three affected windows. Shadow-root editor hydration does
    // not necessarily trigger a mutation on its host, so re-read once.
    let pendingWindows = 0;
    async function read(retry = false) {
      const iterator = readWindow(root, adapter, adapter.strategies, limit, mounts);
      let next = iterator.next();
      while (!next.done) {
        progress(Math.max(history?.count() ?? 0, next.value.messages.length));
        if (globalScope.scheduler?.yield) await globalScope.scheduler.yield();
        else await app.utils.wait(0);
        if (interrupted()) {
          partial = true;
          break;
        }
        next = iterator.next();
      }
      batch = next.value;
      if (
        !retry &&
        !mountedOnly &&
        !interrupted() &&
        adapter.id === "chatgpt" &&
        pendingWindows < 3 &&
        batch.messages.some(missingWriting)
      ) {
        pendingWindows++;
        const previous = batch;
        await documentWait(control.controller.signal);
        if (initialUrl !== globalScope.location.href) throw Error("Source changed.");
        if (!interrupted()) {
          // A virtualizer can move during hydration. Keep the prior window
          // when IDs disappear and never infer ownership from position.
          const refreshed = await read(true);
          const ids = new Set(refreshed.messages.map((m) => m.id).filter(Boolean));
          if (
            previous.messages.some((m) => m.id && !ids.has(m.id)) ||
            refreshed.messages.length < previous.messages.length
          ) {
            partial = true;
            history?.merge(previous);
            batch =
              !history && previous.messages.length > refreshed.messages.length
                ? previous
                : refreshed;
          } else batch = refreshed;
          options.onTrace?.({
            step: "render",
            outcome: batch.messages.some(missingWriting) ? "partial" : "ok",
            count: batch.messages.filter(missingWriting).length
          });
        }
      }
      if (retry) return batch;
      if (batch.strategyId !== "none") strategyId = batch.strategyId;
      if (batch.inconsistentSize || (batch.expected && expected && expected !== batch.expected)) {
        inconsistentSize = true;
        partial = true;
        expected = undefined;
      }
      if (!inconsistentSize && batch.expected) expected = batch.expected;
      partial ||= batch.partial;
      history?.merge(batch);
      progress(history?.count() ?? batch.messages.length);
    }
    try {
      if (scrollable && !interrupted()) {
        options.onStage?.("older");
        // Writing zero to an already top-aligned viewport does not fire a
        // scroll event. Cross the boundary once for event-driven loaders.
        if (initial <= 1 && bottom() > 0) await move(Math.min(2, bottom()));
        // A persistent newest message proves nothing about the middle. Let
        // delayed prepends settle, including browsers that re-anchor the top.
        let retries = 0;
        while (!interrupted()) {
          const height = scroller.scrollHeight;
          const grace = Math.max(150, Math.min(1200, delay * 16));
          await move(0, grace);
          if (interrupted()) break;
          if (scroller.scrollTop > 1 || height !== scroller.scrollHeight) {
            retries = 0;
            continue;
          }
          if (!hasOlder() && !loading()) break;
          if (++retries >= 2) break;
          await move(Math.min(2, bottom()));
        }
        tail = scroller.scrollTop > 1 || hasOlder() || loading();
        partial ||= tail;
      }
      options.onStage?.("rich");
      let revision = watch?.revision();
      await read();
      let stable = 0;
      let virtual = false;
      while (
        scrollable &&
        !interrupted() &&
        history.count() < limit &&
        scroller.scrollTop < bottom() - 1
      ) {
        const previous = scroller.scrollTop;
        // Large static pages may contain a single very long code block. Probe
        // intermediate viewports before taking a final sample at the bottom.
        const probe =
          !virtual &&
          stable >= 2 &&
          history.count() >= 100 &&
          (!expected || expected <= history.count());
        const step = Math.max(1, Math.floor(scroller.clientHeight * 0.75));
        await move(probe ? bottom() : Math.min(bottom(), previous + step));
        if (scroller.scrollTop <= previous) {
          partial = true;
          break;
        }
        if (watch.revision() === revision) {
          stable++;
          continue;
        }
        if (probe) {
          // A virtualizer changed the DOM. Resume from the last overlap
          // instead of stitching the far end straight onto the beginning.
          await move(Math.min(bottom(), previous + step));
        }
        virtual = true;
        stable = 0;
        revision = watch.revision();
        await read();
      }
      if (
        scrollable &&
        !interrupted() &&
        history.count() < limit &&
        ((endpoints.lastId && !history.contains(endpoints.lastId)) || expected > history.count())
      ) {
        // Slow virtualizers can publish the final window after the scroll
        // offset reaches its maximum. Give a missing known endpoint one retry.
        await watch.settle(Math.max(150, delay * 8), 1200);
        if (!interrupted() && revision !== watch.revision()) await read();
      }
      partial ||= interrupted() || (scrollable && history.count() >= limit);
    } finally {
      watch?.close();
      if (scrollable && scroller.isConnected && globalScope.location.href === initialUrl) {
        scroller.scrollTop = initial >= initialBottom - 1 ? bottom() : initial;
      }
    }
    const result = history?.finish() ?? batch;
    const { messages, firstPosition, firstAria } = result;
    if (endpoints.lastId && !messages.some((message) => message.id === endpoints.lastId))
      partial = true;
    if (expected && messages.length > expected) {
      expected = undefined;
      partial = true;
    }
    tail ||= firstPosition > 1;
    const startVerified =
      !tail && firstAria === true && firstPosition === 1 && Boolean(expected) && !result.partial;
    const historyPartial = Boolean(
      mountedOnly || partial || result.partial || tail || (expected && expected !== messages.length)
    );
    return {
      messages,
      strategyId: strategyId || "none",
      title,
      score: scoreMessages(adapter, strategyId, messages),
      expected,
      startVerified,
      tail,
      historyPartial,
      partial: historyPartial
    };
  }

  // Match a candidate to visible turns before trusting it. A known message
  // ID survives renderer changes and collapsed writing surfaces. A conflicting
  // ordinal or explicit count independently invalidates complete coverage.
  function compareMountedState(root, adapter, candidate, reject) {
    const mounted = queryAll(root, adapter.turnSelector).filter(
      (node) => !isExcluded(node) && !node.parentElement?.closest(adapter.turnSelector)
    );
    if (!mounted.length) return "no-turns";
    const ids = new Map();
    candidate.messages.forEach((m, index) => {
      if (m.id) ids.set(m.id, index);
    });
    const simplify = (text) =>
      normalizeWhitespace(text)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "") || text.trim();
    let previous = -1;
    let visible = 0;
    let expected;
    let inconsistent = false;
    for (const node of mounted) {
      const wrapper = node.closest("[aria-posinset]");
      const aria = Number(wrapper?.getAttribute("aria-posinset"));
      const size = Number(wrapper?.getAttribute("aria-setsize"));
      if (aria > 0 && Number.isInteger(size) && size >= aria && size <= 100000) {
        inconsistent ||= Boolean(expected && expected !== size);
        expected = size;
      }
      const last = Number(
        node
          .closest("[data-testid^='conversation-turn-']")
          ?.getAttribute("data-testid")
          ?.match(/^conversation-turn-(\d+)$/)?.[1]
      );
      if (
        aria > candidate.messages.length ||
        last > candidate.messages.length ||
        (aria > 0 && Number.isInteger(size) && size > candidate.messages.length && size <= 100000)
      ) {
        candidate.historyPartial = true;
        candidate.startVerified = false;
        candidate.branch = false;
        candidate.partial = true;
        candidate.tail ||= aria > candidate.messages.length || last > candidate.messages.length;
        candidate.expected = expected;
      }
      const markers =
        adapter.id === "chatgpt"
          ? app.platforms.turnIds(node)
          : [
              node.getAttribute("data-message-id") ||
                eligibleChild(node, "[data-message-id]")?.getAttribute("data-message-id")
            ].filter(Boolean);
      // Project shells can encode an array of IDs and can include hidden
      // tool nodes. Use the ordered visible intersection for validation only.
      if (markers.length && ids.size) {
        const indexes = markers.flatMap((key) => (ids.has(key) ? [ids.get(key)] : []));
        if (!indexes.length) return reject("message-id");
        for (const index of indexes) {
          if (index < previous) return reject("order");
          const author = candidate.messages[index].author;
          if (
            adapter.id === "chatgpt" &&
            ((node.matches(adapter.roles.user) && author === adapter.assistantLabel) ||
              (node.matches(adapter.roles.assistant) && author === adapter.userLabel))
          )
            return reject("role");
          if (index !== previous && ++visible > candidate.messages.length) return reject("count");
          previous = index;
        }
        continue;
      }
      if (!node.textContent?.trim()) continue;
      if (++visible > candidate.messages.length) return reject("count");
      if (node !== mounted[0] && node !== mounted.at(-1)) continue;
      const content = simplify(getCleanText(node, adapter));
      if (!content) continue;
      const author = node.matches(adapter.roles.user) ? adapter.userLabel : adapter.assistantLabel;
      if (!candidate.messages.some((m) => m.author === author && simplify(m.content) === content))
        return reject("endpoint");
    }
    if (inconsistent && candidate.historyPartial) candidate.expected = undefined;
    return visible === candidate.messages.length ? "same-window" : "longer";
  }

  // The chosen transcript owns the order and speakers. A candidate rejected
  // as a whole may still contain useful documents for an exact, unique ID.
  function enrichRecoveredDOM(dom, candidate, origin, trace, rejected = false) {
    const byId = new Map();
    const seen = new Set(),
      duplicates = new Set();
    for (const row of candidate.messages) {
      if (row.id) byId.set(row.id, byId.has(row.id) ? null : row);
    }
    for (const row of dom.messages) {
      if (row.id && seen.has(row.id)) duplicates.add(row.id);
      if (row.id) seen.add(row.id);
    }
    let matches = 0;
    for (const row of dom.messages) {
      const known = byId.get(row.id);
      if (!known || duplicates.has(row.id) || row.author !== known.author) continue;
      matches++;
      for (const field of ["timestamp", "model", "modelName", "parentId"])
        if (known[field]) row[field] = known[field];
      if (known.timestamp || known.model || known.modelName) row.metadataSource = origin;
      const documents = known.rich?.filter((item) => item.kind === "writing") ?? [];
      const needed =
        missingWriting(row) &&
        documents.length &&
        !missingWriting(known) &&
        !row.rich?.some((item) => item.kind === "writing");
      if (
        needed ||
        (known.rich?.length && !row.rich?.length && known.content.includes(row.content))
      ) {
        // Only replace the entire body if it is a placeholder or the
        // provider includes all the existing non-header text.
        const prose = row.content
          .split("\n")
          .filter((line) => !/^\s*(?:writing|\[writing block unavailable\])\s*$/i.test(line))
          .join("\n")
          .trim();
        if (!prose || known.content.includes(prose)) {
          row.content = known.content;
          row.rich = known.rich;
          if (needed) row.omissions = row.omissions.filter((kind) => kind !== "writing");
        } else if (needed) {
          // Preserve both sources when prose differs. Leave the warning in
          // place because the exact position of each document is unknown.
          for (const block of documents) {
            const text = known.content.slice(block.start, block.end);
            const start = row.content.length + 2;
            if (start + text.length > 8 * 1024 * 1024)
              throw new RangeError("Capture exceeds size limit.");
            row.content += "\n\n" + text;
            (row.rich ??= []).push({ kind: "writing", start, end: row.content.length });
          }
        }
      }
      if (known.attachments && !row.attachments) row.attachments = known.attachments;
      // A recovered document does not resolve other missing blocks in this turn.
      if (known.omissions?.length)
        row.omissions = Array.from(new Set([...(row.omissions || []), ...known.omissions]));
    }
    if (!rejected || matches) {
      if (candidate.unassignedWriting) dom.unassignedWriting = true;
      for (const key of [
        "createdAt",
        "modifiedAt",
        "language",
        "model",
        "modelName",
        "projectName"
      ]) {
        if (candidate[key]) {
          dom[key] = candidate[key];
          dom.metadataSource = origin;
        }
      }
    }
    trace(
      "enrichment",
      matches ? "ok" : "skipped",
      matches ? "matched-ids" : "no-matches",
      matches
    );
    if (!rejected && !dom.expected && candidate.expected >= dom.messages.length)
      dom.expected = candidate.expected;
    if (dom.expected > dom.messages.length) dom.historyPartial = true;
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
    const mode = options.mode ?? "auto";
    if (!["auto", "dom", "visible"].includes(mode)) throw Error("Unsupported capture mode.");
    const attempt = (source, count, unavailable = false) => {
      options.onAttempt?.({
        source,
        outcome: unavailable ? "unavailable" : count ? "found" : "empty",
        count
      });
    };
    const trace = (step, outcome, reason, count) =>
      options.onTrace?.({ step, outcome, reason, count });
    if (mode !== "auto") trace("api", "skipped", mode === "dom" ? "page-only" : "mounted-only");
    let result;
    let supplemental;
    let source = "dom";
    let recover = true;
    options.onStage?.("history");
    for (const [kind, method] of [
      ["api", "fetchConversation"],
      ["state", "extractFromState"],
      ["page", "extractFromPage"]
    ]) {
      if (mode !== "auto" || control.stopRequested || control.controller.signal.aborted) break;
      if (href !== globalScope.location.href) throw Error("Source changed.");
      if (
        !adapter[method] ||
        (kind === "api" && (options.skipApi === true || typeof globalScope.fetch !== "function"))
      ) {
        if (kind === "api")
          trace(
            "api",
            "skipped",
            !adapter[method] ? "unsupported" : options.skipApi ? "already-attempted" : "no-fetch"
          );
        continue;
      }
      try {
        const candidate = await adapter[method](globalScope, control.controller.signal, options);
        const checkTurns = kind === "state" || (kind === "api" && adapter.id === "chatgpt");
        let mismatch;
        const match =
          checkTurns && candidate.messages.length
            ? compareMountedState(root, adapter, candidate, (reason) => {
                mismatch = reason;
                return false;
              })
            : "unchecked";
        if (!match) {
          trace(kind, "rejected", mismatch, candidate.messages.length);
          // A different leaf invalidates the branch. Keep already scoped
          // rows only for exact ID + speaker enrichment of the fallback.
          if (
            adapter.id === "chatgpt" &&
            kind === "api" &&
            ["message-id", "endpoint", "count"].includes(mismatch)
          )
            supplemental = candidate;
          attempt(kind, 0, true);
          continue;
        }
        if (options.transcriptOnly && candidate.strategyId === "perplexity-page") {
          candidate.messages = candidate.messages.filter((m) => m.author !== adapter.userLabel);
        }
        attempt(kind, candidate.messages.length);
        if (!candidate.messages.length) {
          trace(kind, "empty", undefined, 0);
          continue;
        }
        candidate.historyPartial ??= Boolean(
          candidate.partial && !candidate.messages.some((m) => m.omissions?.length)
        );
        const strong = Boolean(candidate.branch && !candidate.historyPartial);
        const slice = kind === "state" && match === "same-window" && adapter.id === "chatgpt";
        trace(
          kind,
          strong && !slice ? "accepted" : "partial",
          slice
            ? "mounted-slice"
            : candidate.historyPartial
              ? "incomplete"
              : !strong
                ? "unverified"
                : undefined,
          candidate.messages.length
        );
        if (
          !result ||
          candidate.messages.length > result.messages.length ||
          (strong &&
            (!result.branch || result.historyPartial) &&
            candidate.messages.length === result.messages.length)
        ) {
          result = candidate;
          source = kind;
          // A local state dictionary may only describe mounted rows even
          // when its first parent is null. Check for older pages explicitly.
          if (slice) {
            result.startVerified = false;
            result.branch = false;
            if (!result.historyPartial) result.expected = undefined;
            recover = true;
          } else recover = Boolean(candidate.historyPartial || (!strong && checkTurns));
        }
        if (!recover) break;
      } catch (error) {
        const code = error?.code;
        trace(
          kind,
          "failed",
          [
            "identity",
            "shape",
            "ancestry",
            "duplicate",
            "size",
            "aborted",
            "timeout",
            "http",
            "json",
            "network",
            "missing-auth",
            "changed",
            "redirect",
            "ambiguous",
            "cursor",
            "overlap",
            "limit"
          ].includes(code)
            ? code
            : "unavailable"
        );
        diagnostics[kind + "Error"] = "unavailable";
        attempt(kind, 0, true);
      }
    }
    if (href !== globalScope.location.href) throw Error("Source changed.");
    if (!result || (recover && !control.stopRequested)) {
      const dom = await captureWhileScrolling(root, adapter, control, options);
      attempt("dom", dom.messages.length);
      trace(
        "dom",
        dom.messages.length ? "ok" : "empty",
        !result
          ? "no-candidate"
          : dom.messages.length > result.messages.length
            ? "more-history"
            : "stronger-candidate",
        dom.messages.length
      );
      if (!result || dom.messages.length > result.messages.length) {
        if (result) enrichRecoveredDOM(dom, result, source, trace);
        else if (supplemental) enrichRecoveredDOM(dom, supplemental, "api", trace, true);
        result = dom;
        source = "dom";
      } else if (
        dom.expected > result.messages.length ||
        (dom.tail && dom.messages.length === result.messages.length)
      ) {
        result.expected = dom.expected;
        result.tail = dom.tail;
        result.startVerified = false;
        result.historyPartial = true;
        result.branch = false;
      }
    } else options.onStage?.("rich");
    if (
      source !== "dom" &&
      adapter.id === "chatgpt" &&
      !control.stopRequested &&
      (result.unassignedWriting || result.messages.some(missingWriting)) &&
      app.platforms.reconcileDocuments
    ) {
      await documentWait(control.controller.signal);
      if (globalScope.location.href === href && !control.controller.signal.aborted) {
        app.platforms.reconcileDocuments(globalScope, result, options);
        trace(
          "render",
          result.unassignedWriting || result.messages.some(missingWriting) ? "partial" : "ok",
          undefined,
          result.messages.filter(missingWriting).length
        );
      }
    }
    if (href !== globalScope.location.href) throw Error("Source changed.");
    options.onStage?.("metadata");
    const limit = options.messageLimit || 0;
    if (limit > 0 && result.messages.length > limit) {
      result.messages.length = limit;
      result.historyPartial = true;
    }
    options.onStage?.("validate");
    if (
      control.stopRequested ||
      control.controller.signal.aborted ||
      root.querySelector(
        "[data-is-streaming=true], [data-testid='stop-button'], [data-testid='stop-generating'], main [aria-busy=true], main [data-truncated=true]"
      )
    )
      result.historyPartial = true;
    if (
      result.unassignedWriting ||
      result.historyPartial ||
      result.messages.some((row) => row.omissions?.length)
    )
      result.partial = true;
    trace(
      "selection",
      result.messages.length ? "selected" : "empty",
      source,
      result.messages.length
    );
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
