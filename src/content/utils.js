(function registerExporterUtils(globalScope) {
  const app = globalScope.ChatArchive;

  function toArray(value) {
    return Array.isArray(value) ? value : [value];
  }

  // Keep mixed layouts in document order without running separate queries for
  // each fallback. Grouping also avoids repeated selector-list scans in jsdom.
  function queryAll(root, selectors) {
    return Array.from(root.querySelectorAll(`:is(${toArray(selectors).join(",")})`));
  }

  function queryAllDeep(root, selectors, nodes = []) {
    const walker = (node) => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.matches(toArray(selectors).join(","))) {
          nodes.push(node);
        }
        if (node.shadowRoot) {
          Array.from(node.shadowRoot.childNodes).forEach(walker);
        }
      }
      Array.from(node.childNodes).forEach(walker);
    };
    walker(root);
    return nodes;
  }

  function firstMatch(root, selectors) {
    for (const selector of toArray(selectors)) {
      const match = root.querySelector(selector);
      if (match) return match;
    }
    return null;
  }

  function firstMatchDeep(root, selectors) {
    let match = null;
    const walker = (node) => {
      if (match) return;
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.matches(toArray(selectors).join(","))) {
          match = node;
          return;
        }
        if (node.shadowRoot) {
          Array.from(node.shadowRoot.childNodes).forEach(walker);
        }
      }
      Array.from(node.childNodes).forEach(walker);
    };
    walker(root);
    return match;
  }

  function matchesAnySelector(element, selectors) {
    return toArray(selectors).some((selector) => {
      if (!selector) {
        return false;
      }

      return element.matches(selector) || Boolean(element.closest(selector));
    });
  }

  // Exclude stale branches, sidebars and composer text. Leave off-screen rows
  // eligible. checkVisibility() tests CSS rendering, not viewport intersection.
  const uiClasses =
    /(?:^|\s)(?:inactive-branch|inactive|action-buttons|copy-button|sr-only|v-tooltip|code-block-decoration)(?:\s|$)/;
  const uiTags = new Set([
    "nav",
    "aside",
    "thinking-overlay",
    "template",
    "textarea",
    "script",
    "noscript",
    "style",
    "svg"
  ]);

  // This guard is shared by the row reader and nested Markdown renderer. Use
  // cheap attribute checks instead of running long selector lists per element.
  function isUi(node, allowEditor = false) {
    const role = node.getAttribute("role");
    const testId = node.getAttribute("data-testid");
    const editable = node.getAttribute("contenteditable");
    return (
      uiTags.has(node.localName) ||
      role === "navigation" ||
      role === "dialog" ||
      (!allowEditor && role === "textbox") ||
      role === "toolbar" ||
      (role === "tabpanel" && node.getAttribute("data-state") === "inactive") ||
      testId === "sidebar" ||
      testId === "composer" ||
      testId === "composer-text-input" ||
      node.id === "prompt-textarea" ||
      node.hasAttribute("hidden") ||
      node.hasAttribute("inert") ||
      node.getAttribute("aria-hidden")?.toLowerCase() === "true" ||
      (!allowEditor && editable !== null && editable.toLowerCase() !== "false") ||
      node.hasAttribute("data-chatgpt-composer") ||
      node.getAttribute("data-markdown-text-tone") === "tertiary" ||
      uiClasses.test(node.getAttribute("class") || "") ||
      (node.hasAttribute("style") &&
        (node.style.display === "none" ||
          node.style.visibility === "hidden" ||
          node.style.contentVisibility === "hidden"))
    );
  }

  function isExcluded(node, cache) {
    if (
      node.checkVisibility &&
      !node.checkVisibility({ visibilityProperty: true }) &&
      globalScope.getComputedStyle(node).display !== "contents"
    )
      return true;
    // A window can have thousands of siblings. Check shared ancestors once
    // per synchronous batch and discard this cache across event-loop yields.
    const path = [];
    let blocked = false;
    for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
      if (cache?.has(ancestor)) {
        blocked = cache.get(ancestor);
        break;
      }
      if (cache) path.push(ancestor);
      if (isUi(ancestor)) {
        blocked = true;
        break;
      }
    }
    for (const ancestor of path) cache.set(ancestor, blocked);
    return blocked;
  }

  function normalizeWhitespace(text) {
    return (text || "")
      .replace(/\r\n/g, "\n")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/[ \t]{2,}/g, " ")
      .trim();
  }

  function getCookieValue(name) {
    const cookieString = `; ${document.cookie}`;
    const parts = cookieString.split(`; ${name}=`);
    if (parts.length !== 2) {
      return "";
    }

    return parts.pop().split(";").shift() || "";
  }

  function parseJsonSafely(text) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  function collectStatePayloads(globalObject) {
    const payloads = [];
    const stateKeys = [
      "__NEXT_DATA__",
      "__NEXT_ROUTER_DATA__",
      "__INITIAL_STATE__",
      "__PRELOADED_STATE__",
      "__APOLLO_STATE__",
      "__DATA__",
      "__STATE__"
    ];

    stateKeys.forEach((key) => {
      const value = globalObject[key];
      if (value && typeof value === "object") {
        payloads.push({
          source: `window.${key}`,
          value
        });
      }
    });

    let remaining = 32 * 1024 * 1024;
    Array.from(
      document.querySelectorAll(
        "script[type='application/json']:not(#client-bootstrap),script#__NEXT_DATA__"
      )
    ).forEach((script, index) => {
      if (remaining <= 0) return;
      const text = script.textContent?.trim();
      if (!text || (remaining -= text.length) < 0) {
        return;
      }

      if (script.type === "application/json" || script.id === "__NEXT_DATA__") {
        const parsed = parseJsonSafely(text);
        if (parsed && typeof parsed === "object") {
          payloads.push({
            source: script.id ? `script#${script.id}` : `script[${index}]`,
            value: parsed
          });
        }
      }
    });

    return payloads;
  }

  function flattenStateText(value) {
    if (typeof value === "string") {
      return value;
    }

    if (Array.isArray(value)) {
      return value
        .map((item) => flattenStateText(item))
        .filter(Boolean)
        .join("\n\n");
    }

    if (!value || typeof value !== "object") {
      return "";
    }

    const preferredKeys = [
      "text",
      "parts",
      "content",
      "message",
      "body",
      "value",
      "description",
      "caption"
    ];

    for (const key of preferredKeys) {
      if (key in value) {
        const text = flattenStateText(value[key]);
        if (text) {
          return text;
        }
      }
    }

    return "";
  }

  function fence(text, language = "") {
    let ticks = 3;
    for (const match of text.matchAll(/`+/g)) ticks = Math.max(ticks, match[0].length + 1);
    const marker = "`".repeat(ticks);
    const label = /^[A-Za-z0-9._+#-]{1,32}$/.test(language) ? language : "";
    return (
      marker +
      label +
      "\n" +
      text.replace(/\r\n?/g, "\n") +
      (text.endsWith("\n") ? "" : "\n") +
      marker
    );
  }

  function linkTarget(href) {
    if (!href) return "";
    try {
      const url = new URL(href, globalScope.location.href);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
      const path = url.pathname === "/" && !href.endsWith("/") ? "" : url.pathname;
      return url.origin + path.replace(/\(/g, "%28").replace(/\)/g, "%29");
    } catch {
      return "";
    }
  }

  // A role element and a document can be siblings under the same message turn.
  const surfaces = [
    ["writing", "data-writing-block", "writing-block"],
    ["canvas", "data-canvas-id", "canvas-document"],
    ["artifact", "data-artifact-id", "artifact-content"],
    ["document", "data-document-id", "document-content"],
    ["document", "data-copyable-prompt", "copyable-prompt"],
    ["summary", "data-reasoning-summary", "reasoning-summary"],
    ["interactive", "data-interactive-content", "interactive-content"]
  ];
  const richSelector =
    surfaces.map(([, attr, id]) => `[${attr}],[data-testid="${id}"]`).join(",") +
    ",[data-filename],img,iframe,canvas,a[download]";
  function hasRichContent(ancestor, except = null) {
    for (const node of ancestor.querySelectorAll(richSelector)) {
      if (!except?.contains(node) && !isExcluded(node)) return true;
    }
    return false;
  }

  // Read only. Avoid cloning live page elements, firing image requests or
  // flattening code indentation through an innerText/whitespace round trip.
  function getCleanText(element, adapter, details = {}) {
    if (!element) return "";
    let insideDocument = false;
    let depth = 0;
    let unsupported = 0;
    let separator;
    const kinds = [];
    // Mark boundaries through trimming, nesting and Markdown indentation.
    // The per-message nonce never leaves this function. Equal text may repeat.
    function marked(kind, body) {
      if (insideDocument) return body;
      if (kinds.length >= 4096) {
        omit("truncated");
        return body;
      }
      separator ??= "\0" + globalScope.crypto.randomUUID() + "\0";
      kinds.push(kind);
      return separator + body + separator;
    }

    function omit(reason) {
      const reasons = (details.omissions ??= []);
      if (!reasons.includes(reason)) reasons.push(reason);
    }
    function children(node) {
      const parts =
        node.localName === "slot"
          ? node.assignedNodes({ flatten: true })
          : (node.shadowRoot || node).childNodes;
      return Array.from(parts, render).join("");
    }

    function eligible(node, boundary, allowEditor = false) {
      for (let current = node; current && current !== boundary; current = current.parentElement) {
        if (isUi(current, allowEditor && current === node)) return false;
        if (
          current.checkVisibility &&
          !current.checkVisibility({ visibilityProperty: true }) &&
          globalScope.getComputedStyle(current).display !== "contents"
        )
          return false;
      }
      return true;
    }

    function documentText(host, kind) {
      const scope = host.shadowRoot || host;
      const title = scope.querySelector(
        '[data-testid="writing-block-header-surface"],[data-document-title]'
      );
      const heading = title && eligible(title, scope) ? children(title).trim() : "";
      // Prefer the actual editor over wrappers that also carry a content marker.
      const editors = scope.querySelectorAll(".ProseMirror");
      const candidates = editors.length
        ? editors
        : scope.querySelectorAll(
            '[data-writing-block-content],[data-testid="writing-block-content"],[data-document-content]'
          );
      const editor = Array.from(candidates).find((node) => eligible(node, scope, true));
      const body = editor || scope;
      const nested = insideDocument;
      const previousOmissions = unsupported;
      insideDocument = true;
      let text = "";
      if (editor || !candidates.length) {
        text = children(body);
        if (body.children.length) text = text.replace(/\n\n$/, "");
      }
      insideDocument = nested;
      let result = heading ? "**" + heading + "**\n\n" : "";
      if (unsupported > previousOmissions || !text.trim()) {
        omit(kind);
        if (text.trim()) result += text + "\n\n";
        result += kind === "writing" ? "[Writing block unavailable]" : "[" + kind + " unavailable]";
      } else result += marked(kind, text);
      return result + "\n\n";
    }

    // Bound recursive descent through untrusted rich content and code decorations.
    function descend(node, reader) {
      if (depth >= 128) {
        omit("truncated");
        return "";
      }
      depth++;
      const text = reader(node);
      depth--;
      return text;
    }
    function codeText(node) {
      return descend(node, readCode);
    }
    function readCode(node) {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent;
      if (node.nodeType !== Node.ELEMENT_NODE || isUi(node) || node.localName === "button")
        return "";
      if (node.localName === "br") return "\n";
      return Array.from(node.childNodes, codeText).join("");
    }

    function codeBlock(node) {
      const candidates = node.querySelectorAll(".cm-content,code");
      const code = candidates.length
        ? Array.from(candidates).find((el) =>
            eligible(el, node, el.classList.contains("cm-content"))
          )
        : node;
      if (!code) {
        omit("truncated");
        return "[Code unavailable]";
      }
      const language =
        code.getAttribute("data-language") ||
        node.getAttribute("data-language") ||
        (code.className + " " + node.className).match(/(?:lang|language)-([\w.#+-]+)/)?.[1];
      if (code.querySelector(".cm-gap,.cm-collapsePlaceholder,[data-truncated=true]"))
        omit("truncated");
      const lines = code.querySelectorAll(":scope > .cm-line");
      const text = lines.length
        ? Array.from(lines, (line) =>
            line.childNodes.length === 1 && line.firstChild.localName === "br" ? "" : codeText(line)
          ).join("\n")
        : Array.from(code.childNodes, codeText).join("");
      if (!text.trim()) {
        omit("truncated");
        return "[Code unavailable]";
      }
      return "\n\n" + marked("code", fence(text, language)) + "\n\n";
    }

    function attachment(node) {
      const image = node.localName === "img";
      const label =
        node.getAttribute("data-filename") ||
        node.getAttribute("download") ||
        node.getAttribute("alt") ||
        node.getAttribute("title") ||
        node.getAttribute("aria-label") ||
        "";
      omit(image ? "image" : "attachment");
      const size = node.getAttribute("data-size");
      const mimeType = node.getAttribute("data-mime-type");
      if (label.length > 1024 || details.attachments?.length >= 512) omit("truncated");
      else if (label) {
        const record = { name: label };
        if (mimeType && /^[\w+.-]{1,80}\/[\w+.-]{1,100}$/.test(mimeType))
          record.mimeType = mimeType;
        if (size && /^\d+$/.test(size) && Number.isSafeInteger(Number(size)))
          record.size = Number(size);
        (details.attachments ??= []).push(record);
      }
      return "[" + (image ? "Image" : "File") + (label ? ": " + label : "") + "]";
    }

    function list(node) {
      const items = Array.from(node.children).filter((el) => el.localName === "li" && !isUi(el));
      const reversed = node.hasAttribute("reversed");
      let number = node.hasAttribute("start") ? node.start : reversed ? items.length : 1;
      const rows = items.map((item) => {
        if (item.hasAttribute("value")) number = item.value;
        const prefix = node.localName === "ul" ? "- " : number + ". ";
        number += reversed ? -1 : 1;
        const text = children(item).trim();
        return prefix + text.replace(/\n/g, "\n" + " ".repeat(prefix.length));
      });
      return "\n" + rows.join("\n") + "\n";
    }

    function render(node) {
      return descend(node, read);
    }
    function read(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent;
        return text.includes("\n") && !text.trim() ? "" : text.replace(/\r\n?/g, "\n");
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const tag = node.localName;
      // Editable text is eligible only inside an identified document. Never
      // promote generic textbox or composer content into a message.
      if (isUi(node, node.hasAttribute("data-writing-block"))) return "";
      if (
        insideDocument &&
        (node.getAttribute("data-testid") === "writing-block-header-surface" ||
          node.hasAttribute("data-document-title"))
      )
        return "";
      if (
        tag === "img" ||
        node.hasAttribute("data-filename") ||
        (tag === "a" && node.hasAttribute("download"))
      )
        return attachment(node);
      if (tag === "canvas" || tag === "iframe" || tag === "object" || tag === "embed") {
        const reason = tag === "iframe" ? "iframe" : "interactive";
        const label = node.getAttribute("aria-label") || node.getAttribute("title") || "";
        omit(reason);
        unsupported++;
        return "[" + reason + " unavailable" + (label ? ": " + label : "") + "]";
      }
      if (
        (tag === "button" || node.getAttribute("role") === "button") &&
        !node.hasAttribute("data-citation") &&
        !node.hasAttribute("data-pplx-citation-url")
      )
        return "";
      if (tag === "input")
        return node.type === "checkbox" && node.closest("li")
          ? node.checked
            ? "[x] "
            : "[ ] "
          : "";
      if (tag === "br") return node.classList.contains("ProseMirror-trailingBreak") ? "" : "\n";
      if (tag === "pre" || node.classList.contains("cm-editor")) return codeBlock(node);
      if (tag === "details" && !node.open) {
        omit("unsupported");
        const summary = node.querySelector(":scope > summary");
        return summary && !isUi(summary)
          ? children(summary) + "\n\n"
          : "[Collapsed content unavailable]";
      }
      if (tag === "code") {
        const text = codeText(node);
        let width = 1;
        for (const ticks of text.matchAll(/`+/g)) width = Math.max(width, ticks[0].length + 1);
        const ticks = "`".repeat(width);
        const space = text.startsWith("`") || text.endsWith("`") ? " " : "";
        return ticks + space + text + space + ticks;
      }
      if (node.hasAttributes()) {
        const testId = node.getAttribute("data-testid");
        for (const [kind, attribute, id] of surfaces) {
          if (node.hasAttribute(attribute) || testId === id) return documentText(node, kind);
        }
      }
      if (tag === "math" || node.hasAttribute("data-math") || node.classList.contains("katex")) {
        const source =
          node.getAttribute("data-math") ||
          node.querySelector("annotation[encoding='application/x-tex']")?.textContent;
        if (source) {
          const marker = node.closest(".katex-display, [display='block']") ? "$$" : "$";
          return marker + source + marker;
        }
      }
      if (tag === "table") {
        const rows = Array.from(node.rows || [])
          .filter((row) => eligible(row, node))
          .map((row) =>
            Array.from(row.cells)
              .filter((cell) => !isUi(cell))
              .map((cell) => children(cell).trim().replace(/\|/g, "\\|").replace(/\n+/g, " "))
          );
        if (!rows.length) return "";
        rows.splice(
          1,
          0,
          rows[0].map(() => "---")
        );
        return "\n\n" + rows.map((row) => "| " + row.join(" | ") + " |").join("\n") + "\n\n";
      }
      if (tag === "a" || node.hasAttribute("data-pplx-citation-url")) {
        const href = linkTarget(
          node.getAttribute("data-pplx-citation-url") || node.getAttribute("href")
        );
        const label = children(node).trim() || node.getAttribute("aria-label") || href;
        if (!href) return label;
        return "[" + label.replace(/\]/g, "\\]") + "](" + href + ")";
      }
      if (tag === "ul" || tag === "ol") return list(node);
      const childText = children(node);
      if (tag === "blockquote") return "\n> " + childText.trim().replace(/\n/g, "\n> ") + "\n\n";
      if (/^h[1-6]$/.test(tag))
        return childText.trim()
          ? "#".repeat(Number(tag[1])) + " " + childText.trim().replace(/\n+/g, " ") + "\n\n"
          : "";
      if (["p", "div", "section", "article"].includes(tag))
        return (insideDocument ? childText : childText.trim()) + "\n\n";
      if (tag === "strong" || tag === "b") return "**" + childText + "**";
      if (tag === "em" || tag === "i") return "*" + childText + "*";
      return childText;
    }

    let text = render(element).trim();
    for (const pattern of adapter.headerCleanupPatterns) text = text.replace(pattern, "").trim();
    if (!separator) return text;
    const chunks = text.split(separator);
    const rich = [];
    let position = 0;
    for (const [index, chunk] of chunks.entries()) {
      if (index % 2 === 1) {
        rich.push({ kind: kinds[(index - 1) / 2], start: position, end: position + chunk.length });
      }
      position += chunk.length;
    }
    details.rich = rich;
    return chunks.join("");
  }

  function inferAlternatingAuthor(index, adapter) {
    if (index % 2 === 0) {
      return adapter.userLabel;
    }

    return adapter.assistantLabel;
  }

  function getBestScroller(root, adapter, endpoints = {}) {
    // Prefer a scrollable ancestor shared by both ends of the transcript.
    // The first turn can live inside its own scrolling document or code viewer.
    const turns = queryAll(
      root,
      adapter.strategies.flatMap((s) => s.messageSelectors)
    );
    const first = turns.find((node) => !isExcluded(node));
    const last = turns.findLast((node) => !isExcluded(node));
    const lastId = last?.closest("[data-message-id]")?.getAttribute("data-message-id");
    if (lastId && /^[\w-]{1,160}$/.test(lastId)) endpoints.lastId = lastId;
    for (let node = first?.parentElement; node; node = node.parentElement) {
      if (!node.contains(last) || !node.clientHeight) continue;
      if (node.matches("article, pre, code, textarea, [role=textbox], [data-writing-block]"))
        continue;
      // Some providers use "history" on the transcript itself. A site's
      // generic sidebar hints must not veto an ancestor of every visible turn.
      if (node.closest("nav, aside, [role=navigation], [data-testid*=sidebar]")) continue;
      const style = globalScope.getComputedStyle(node);
      if (!["auto", "scroll", "overlay"].includes(style.overflowY || style.overflow)) continue;
      if (node.scrollHeight > node.clientHeight) return node;
      // Pagination may be pending before the list first overflows its frame.
      if (
        node.matches("[data-has-more=true],[aria-busy=true],[data-loading-older=true]") ||
        node.querySelector("[data-testid=loading-older-messages],[data-loading-older=true]")
      ) {
        endpoints.loading = true;
        return node;
      }
    }
    return root.scrollingElement || root.documentElement;
  }

  function wait(milliseconds) {
    return new Promise((resolve) => globalScope.setTimeout(resolve, milliseconds));
  }

  function slugifyTitle(title) {
    return normalizeWhitespace(title)
      .replace(/[<>:"/\\|?*]/g, "_")
      .replace(/\s+/g, " ")
      .slice(0, 100);
  }

  app.utils = {
    collectStatePayloads,
    fence,
    flattenStateText,
    firstMatch,
    firstMatchDeep,
    getCleanText,
    hasRichContent,
    getBestScroller,
    inferAlternatingAuthor,
    isExcluded,
    getCookieValue,
    matchesAnySelector,
    normalizeWhitespace,
    queryAll,
    queryAllDeep,
    parseJsonSafely,
    slugifyTitle,
    wait
  };
})(window);
