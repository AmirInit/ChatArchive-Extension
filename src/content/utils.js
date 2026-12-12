(function registerExporterUtils(globalScope) {
  const app = globalScope.ChatArchive;

  function toArray(value) {
    return Array.isArray(value) ? value : [value];
  }

  function queryAll(root, selectors) {
    return Array.from(root.querySelectorAll(toArray(selectors).join(",")));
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
      document.querySelectorAll("script[type='application/json'],script#__NEXT_DATA__")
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
    const remove = adapter.removableSelectors.join(",");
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
      if (
        ["style", "script", "noscript", "iframe", "svg", "template"].includes(tag) ||
        node.matches(remove)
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
      if (node.matches("[data-math], .katex, math")) {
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
      if (tag === "a") {
        const href = linkTarget(node.getAttribute("href"));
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
    const selector = adapter.strategies.flatMap((s) => s.messageSelectors).join(",");
    // Check ancestors of live turns first. Avoid forcing style recalculation for
    // every element in a 3,000-message page, including sidebars and code tokens.
    const turns = root.querySelectorAll(selector);
    for (const turn of [turns[0], turns[turns.length - 1]]) {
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
