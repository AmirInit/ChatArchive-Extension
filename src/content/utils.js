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
    "iframe",
    "svg"
  ]);

  // This guard is shared by the row reader and nested Markdown renderer. Use
  // cheap attribute checks instead of running long selector lists per element.
  function isUi(node) {
    const role = node.getAttribute("role");
    const testId = node.getAttribute("data-testid");
    const editable = node.getAttribute("contenteditable");
    return (
      uiTags.has(node.localName) ||
      role === "navigation" ||
      role === "dialog" ||
      role === "textbox" ||
      role === "toolbar" ||
      (role === "tabpanel" && node.getAttribute("data-state") === "inactive") ||
      testId === "sidebar" ||
      testId === "composer" ||
      node.hasAttribute("hidden") ||
      node.hasAttribute("inert") ||
      node.getAttribute("aria-hidden")?.toLowerCase() === "true" ||
      (editable !== null && editable.toLowerCase() !== "false") ||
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

  // Read only. Avoid cloning live page elements, firing image requests or
  // flattening code indentation through an innerText/whitespace round trip.
  function getCleanText(element, adapter) {
    if (!element) return "";
    function children(node) {
      return Array.from(node.childNodes, render).join("");
    }

    function render(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent;
        return text.includes("\n") && !text.trim() ? "" : text.replace(/\r\n?/g, "\n");
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const tag = node.tagName.toLowerCase();
      if (isUi(node)) return "";
      if (
        tag === "button" &&
        !node.hasAttribute("data-citation") &&
        !node.hasAttribute("data-filename") &&
        !node.hasAttribute("data-pplx-citation-url")
      )
        return "";
      if (tag === "br") return "\n";
      if (tag === "pre") {
        const code = node.querySelector("code") || node;
        const lang =
          code.getAttribute("data-language") ||
          node.getAttribute("data-language") ||
          (code.className + " " + node.className).match(/(?:lang|language)-([\w.#+-]+)/)?.[1];
        return "\n\n" + fence(code.textContent, lang) + "\n\n";
      }
      if (tag === "code") {
        const text = node.textContent;
        const ticks = text.includes("`") ? "``" : "`";
        return ticks + text + ticks;
      }
      if (tag === "img" || node.hasAttribute("data-filename")) {
        const label =
          node.getAttribute("data-filename") ||
          node.getAttribute("alt") ||
          node.getAttribute("title");
        return "[" + (tag === "img" ? "Image" : "File") + (label ? ": " + label : "") + "]";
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
        const rows = Array.from(node.rows || [], (row) =>
          Array.from(row.cells, (cell) =>
            children(cell).trim().replace(/\|/g, "\\|").replace(/\n+/g, " ")
          )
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
      if (tag === "ul" || tag === "ol") {
        const prefix = tag === "ul" ? "- " : "1. ";
        return (
          "\n" +
          Array.from(
            node.children,
            (item) =>
              prefix +
              children(item)
                .trim()
                .replace(/\n/g, "\n" + " ".repeat(prefix.length))
          ).join("\n") +
          "\n"
        );
      }
      const childText = children(node);
      if (tag === "blockquote") return "\n> " + childText.trim().replace(/\n/g, "\n> ") + "\n\n";
      if (/^h[1-6]$/.test(tag)) return "#".repeat(Number(tag[1])) + " " + childText.trim() + "\n\n";
      if (["p", "div", "section", "article"].includes(tag)) return childText.trim() + "\n\n";
      if (tag === "strong" || tag === "b") return "**" + childText + "**";
      if (tag === "em" || tag === "i") return "*" + childText + "*";
      return childText;
    }

    let text = render(element).trim();
    for (const pattern of adapter.headerCleanupPatterns) text = text.replace(pattern, "").trim();
    return text;
  }

  function inferAlternatingAuthor(index, adapter) {
    if (index % 2 === 0) {
      return adapter.userLabel;
    }

    return adapter.assistantLabel;
  }

  function getBestScroller(root, adapter) {
    const selectors = adapter.strategies.flatMap((s) => s.messageSelectors);
    // Check ancestors of live turns first. Avoid forcing style recalculation for
    // every element in a 3,000-message page, including sidebars and code tokens.
    const turns = queryAll(root, selectors);
    const first = turns.find((node) => !isExcluded(node));
    const last = turns.findLast((node) => !isExcluded(node));
    for (const turn of [first, last]) {
      for (let node = turn?.parentElement; node; node = node.parentElement) {
        if (
          node.clientHeight > 0 &&
          node.scrollHeight > node.clientHeight &&
          !matchesAnySelector(node, adapter.excludedScrollSelectors) &&
          ["auto", "scroll"].includes(globalScope.getComputedStyle(node).overflowY)
        )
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
