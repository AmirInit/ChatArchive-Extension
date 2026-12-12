// Pure parser for the isolated reader and the local JSON importer.
// No browser state, resource fetching or provider credentials enter this module.
(function registerChatGPT(app) {
  const maxRows = 100_000;
  const maxMessage = 8 * 1024 * 1024;
  const maxTotal = 64 * 1024 * 1024;
  const hidden = new Set([
    "user_editable_context",
    "model_editable_context",
    "thoughts",
    "thinking",
    "redacted_thinking",
    "encrypted_content",
    "reasoning",
    "reasoning_recap",
    "system_error",
    "internal_thoughts",
    "analysis"
  ]);
  const text = (value) => (typeof value === "string" ? value : "");
  const identifier = (value) =>
    typeof value === "string" && /^[\w./:+-]{1,160}$/.test(value) ? value : undefined;
  const display = (value) =>
    typeof value === "string" && value.trim() && value.length <= 160 && !/[\n\r]/.test(value)
      ? value
      : undefined;

  function check(condition) {
    if (!condition) throw Error("Incomplete or unsupported ChatGPT conversation.");
  }

  // Never rely on node insertion order, creation dates or a presumed newest answer.
  function selected(chat, scoped) {
    const leaf = chat.current_node || chat.currentNode;
    const incomplete = Boolean(
      chat.has_more ||
      chat.hasMore ||
      chat.page_info?.has_previous_page ||
      chat.page_info?.has_next_page
    );
    if (!chat.mapping) {
      check(Array.isArray(chat.messages) && chat.messages.length <= maxRows && scoped);
      const rows = [];
      let linked = true;
      let consistent = true;
      for (const entry of chat.messages) {
        const message = entry?.message || entry;
        check(message && typeof message === "object");
        const parent = Object.hasOwn(entry, "parent")
          ? entry.parent
          : Object.hasOwn(message, "parent_id")
            ? message.parent_id
            : message.metadata?.parent_id;
        const expected = rows.length ? rows.at(-1).message.id : null;
        if (!identifier(message.id) || parent === undefined) linked = false;
        if (parent !== undefined && parent !== expected) consistent = false;
        rows.push({ message, parent });
      }
      const start = chat.page_info?.has_previous_page === false && !chat.has_more && !chat.hasMore;
      const branch = Boolean(
        start &&
        chat.page_info.has_next_page === false &&
        linked &&
        consistent &&
        leaf &&
        leaf === rows.at(-1)?.message.id
      );
      return {
        rows,
        branch,
        startVerified: start && linked && consistent,
        historyPartial: Boolean(
          incomplete || !consistent || (leaf && rows.at(-1)?.message.id !== leaf)
        )
      };
    }
    check(typeof chat.mapping === "object" && !Array.isArray(chat.mapping));
    const nodes = chat.mapping;
    const keys = Object.keys(nodes);
    check(keys.length <= maxRows);
    if (!leaf) {
      // Some old Next.js payloads are flat dictionaries without parent links.
      // Keep that local fallback unverified. A branched mapping needs an explicit leaf.
      check(
        !scoped && keys.every((k) => nodes[k] && !nodes[k].parent && !nodes[k].children?.length)
      );
      return {
        rows: Object.values(nodes),
        branch: false,
        startVerified: false,
        historyPartial: incomplete
      };
    }
    const parents = new Set();
    let roots = 0;
    for (const key of keys) {
      const parent = nodes[key]?.parent;
      if (parent === null) roots++;
      else if (typeof parent === "string") parents.add(parent);
    }
    const rows = [];
    const seen = new Set();
    let current = leaf;
    while (current !== null) {
      check(identifier(current) && !seen.has(current) && Object.hasOwn(nodes, current));
      const node = nodes[current];
      check(node && (!node.id || node.id === current));
      seen.add(current);
      rows.push(node);
      current = node.parent;
    }
    rows.reverse();
    const verified = Boolean(scoped && roots === 1 && !incomplete && !parents.has(leaf));
    return {
      rows,
      branch: verified,
      startVerified: verified,
      historyPartial: incomplete || roots !== 1 || parents.has(leaf),
      ...(verified ? { alternateBranches: Math.max(0, keys.length - parents.size - 1) } : {})
    };
  }

  // Citations are opaque private-use markers. Never substitute arbitrary text or
  // follow a link from provider metadata. Strip all query and fragment fields.
  function references(items) {
    const links = new Map();
    if (!Array.isArray(items)) return links;
    for (const ref of items.slice(0, 512)) {
      const key = text(ref?.matched_text);
      if (!/^\uE200[^\uE201]{1,512}\uE201$/.test(key)) continue;
      const sources = [];
      for (const item of Array.isArray(ref.items) ? ref.items.slice(0, 16) : []) {
        try {
          const url = new URL(item.url);
          if (
            !/^https?:$/.test(url.protocol) ||
            url.username ||
            url.password ||
            url.href.length > 2048
          )
            continue;
          const name = (display(item.title) || url.hostname).replace(/[[\]]/g, "");
          sources.push("[" + name + "](" + url.origin + url.pathname.replace(/\)/g, "%29") + ")");
        } catch {
          /* A reference can lack a usable web target. */
        }
      }
      const alt = text(ref.alt).slice(0, 2048);
      const label = sources.join(" ") || (/[:/?#]/.test(alt) ? "" : alt);
      if (label) links.set(key, label);
    }
    return links;
  }

  function render(message, role, strategy, parent) {
    const payload = message.content;
    const metadata = message.metadata || {};
    const omissions = new Set();
    const rich = [];
    const attachments = [];
    const edits = new Map();
    const citations = references(metadata.content_references);
    const chunks = [];
    let length = 0;
    function write(value, kind) {
      if (!value) return;
      const start = length;
      length += value.length;
      check(length <= maxMessage);
      chunks.push(value);
      if (kind) {
        check(rich.length < 1024);
        rich.push({ kind, start, end: length });
      }
    }
    function paragraph(value, kind) {
      if (!value) return;
      if (length) write("\n\n");
      write(value, kind);
    }
    function code(value, language) {
      let width = 3;
      for (const match of value.matchAll(/`+/g)) width = Math.max(width, match[0].length + 1);
      const ticks = "`".repeat(width);
      const lang = text(language).replace(/^code\//, "");
      return (
        ticks +
        (/^[\w#+.-]{1,32}$/.test(lang) ? lang : "") +
        "\n" +
        value +
        (value.endsWith("\n") ? "" : "\n") +
        ticks
      );
    }
    function file(ref, image = false) {
      const name = text(ref?.name || ref?.file_name || ref?.filename)
        .trim()
        .slice(0, 512);
      const type = text(ref?.mime_type || ref?.file_type);
      image ||= type.startsWith("image/");
      omissions.add(image ? "image" : "attachment");
      const caption = image ? text(ref?.alt || ref?.caption || ref?.description) : "";
      if (!name) {
        paragraph(
          caption
            ? "[Image: " + caption + "]"
            : image
              ? "[Image unavailable]"
              : "[File unavailable]"
        );
        return;
      }
      check(attachments.length < 512);
      const attachment = { name };
      if (/^[\w.+-]{1,64}\/[\w.+-]{1,96}$/.test(type)) attachment.mimeType = type;
      if (Number.isSafeInteger(ref.size) && ref.size >= 0) attachment.size = ref.size;
      attachments.push(attachment);
      paragraph(
        "[" + (image ? "Image" : "File") + ": " + name + "]" + (caption ? " " + caption : "")
      );
    }
    const blocks = metadata.writing_blocks || message.writing_blocks;
    if (blocks && typeof blocks === "object") {
      for (const [key, entry] of Object.entries(blocks)) {
        check(edits.size < 1024);
        if (!entry || entry.is_hidden || entry.is_visually_hidden_from_conversation) continue;
        edits.set(text(entry.id) || key, entry);
      }
    }
    function writing(id, inner, variant) {
      const edit = edits.get(id);
      edits.delete(id);
      const current =
        typeof edit === "string" ? edit : typeof edit?.content === "string" ? edit.content : inner;
      if (!current.trim()) {
        omissions.add("writing");
        write("[Writing block unavailable]");
        return;
      }
      const language = text(edit?.language || edit?.variant || variant);
      write(
        language.startsWith("code/") || language === "code" ? code(current, language) : current,
        "writing"
      );
    }
    function plain(value) {
      // Only process a bounded marker token. A malformed opener must not cause
      // repeated scans to the end of a multi-megabyte prompt.
      const tokens =
        /<WritingBlock\b[^>]{0,2048}>|^:::writing\b[^\r\n]{0,2048}|\uE200[^\uE201]{1,512}\uE201/gm;
      let consumed = 0;
      let match;
      while ((match = tokens.exec(value))) {
        const token = match[0];
        if (token.startsWith("\uE200")) {
          write(value.slice(consumed, match.index));
          const label = citations.get(token);
          if (!label) omissions.add("unsupported");
          write(label || token);
          consumed = tokens.lastIndex;
          continue;
        }
        const id = token.match(/\bid["']?\s*[:=]\s*["']?([\w-]{1,160})/)?.[1];
        const variant = token.match(/\bvariant["']?\s*[:=]\s*["']?([\w/-]{1,48})/)?.[1];
        const directive = token.startsWith(":::");
        const close = directive ? "\n:::" : "</WritingBlock>";
        const selfClosing = token.endsWith("/>");
        const end = selfClosing ? tokens.lastIndex : value.indexOf(close, tokens.lastIndex);
        if (end === -1) {
          omissions.add("writing");
          break;
        }
        write(value.slice(consumed, match.index));
        const start = tokens.lastIndex + (directive ? 1 : 0);
        writing(id, value.slice(start, end), variant);
        tokens.lastIndex = consumed = end + (selfClosing ? 0 : close.length);
      }
      write(value.slice(consumed));
    }
    function part(item) {
      if (typeof item === "string") {
        if (!item.length) return;
        if (length) write("\n\n");
        plain(item);
        return;
      }
      if (!item || typeof item !== "object") {
        omissions.add("unsupported");
        return;
      }
      const kind = item.content_type || item.type;
      if (hidden.has(kind) || item.is_hidden || item.is_visually_hidden_from_conversation) return;
      const value = text(item.text ?? item.content ?? item.body);
      if (kind === "writing_block" || kind === "writing" || kind === "WritingBlock") {
        const parts = Array.isArray(item.parts) ? item.parts : [];
        if (!value && parts.some((line) => typeof line !== "string")) omissions.add("writing");
        if (length) write("\n\n");
        writing(
          item.id || item.writing_block_id,
          value || parts.map(text).join("\n"),
          item.variant
        );
      } else if (kind === "code" && value) paragraph(code(value, item.language), "code");
      else if (kind === "image_asset_pointer" || kind === "image") file(item, true);
      else if (["file", "file_asset_pointer", "attachment"].includes(kind)) file(item);
      else if (
        ["canvas", "document", "artifact", "deep_research", "research_report", "summary"].includes(
          kind
        )
      ) {
        const type = ["deep_research", "research_report"].includes(kind) ? "document" : kind;
        if (value) paragraph(value, type);
        else omissions.add(type);
      } else if (
        !kind ||
        kind === "text" ||
        kind === "multimodal_text" ||
        kind === "execution_output"
      ) {
        if (value) part(value);
        else omissions.add("unsupported");
      } else {
        omissions.add("unsupported");
      }
    }
    const parts = payload?.parts || message.parts;
    if (["writing_block", "writing", "WritingBlock"].includes(payload?.content_type)) {
      part(payload);
    } else if (Array.isArray(parts)) {
      check(parts.length <= maxRows);
      for (const item of parts) part(item);
    } else if (payload) part(payload);
    for (const id of edits.keys()) {
      if (length) write("\n\n");
      writing(id, "");
    }
    if (Array.isArray(metadata.attachments)) for (const item of metadata.attachments) file(item);
    // Generated-file links are not portable. Keep a file reference without
    // opening the link or recording an expiring provider download address.
    if (role === "assistant" && chunks.some((chunk) => chunk.includes("](sandbox:/mnt/data/"))) {
      const content = chunks.join("");
      for (const match of content.matchAll(/\]\(sandbox:\/mnt\/data\/([^)\r\n]{1,512})\)/g)) {
        const name = match[1].split("/").at(-1).split(/[?#]/)[0];
        if (name && !attachments.some((item) => item.name === name)) file({ name });
      }
    }
    if (
      (message.status && message.status !== "finished_successfully") ||
      metadata.finish_details?.type === "length" ||
      message.truncated
    )
      omissions.add("truncated");
    if (!length || !chunks.some((part) => part.trim())) {
      omissions.add("unsupported");
      write("[Message content unavailable]");
    }
    const assistant = role === "assistant";
    return {
      author: role === "user" ? "You" : assistant ? "ChatGPT" : "tool",
      content: chunks.join(""),
      strategy,
      id: identifier(message.id),
      parentId: identifier(parent),
      timestamp: app.timestamp(message.create_time ?? message.created_at),
      ...(assistant
        ? {
            model: identifier(metadata.model_slug || message.model_slug || message.model),
            modelName: display(metadata.model_name || message.model_name)
          }
        : {}),
      ...(rich.length ? { rich } : {}),
      ...(attachments.length ? { attachments } : {}),
      ...(omissions.size ? { omissions: Array.from(omissions) } : {})
    };
  }

  app.parseChatGPT = function parseChatGPT(
    chat,
    chatId,
    strategy = "chatgpt-state",
    allowAnonymous = false
  ) {
    check(
      chat &&
        typeof chat === "object" &&
        /^[\w-]{1,160}$/.test(chatId) &&
        typeof chatId === "string"
    );
    const ids = [chat.conversation_id, chat.conversationId, chat.id].filter(
      (value) => value != null
    );
    check((ids.length || allowAnonymous) && ids.every((id) => id === chatId));
    const { rows, ...coverage } = selected(chat, ids.length > 0);
    const messages = [];
    const seen = new Set();
    let total = 0;
    let partial = coverage.historyPartial;
    let missingCanvas = false;
    for (const { message, parent, id } of rows) {
      if (
        !message ||
        message.is_hidden ||
        message.is_visually_hidden_from_conversation ||
        message.metadata?.is_hidden ||
        message.metadata?.is_visually_hidden_from_conversation
      )
        continue;
      const role = message.author?.role || message.role;
      const type = message.content?.content_type || message.content?.type;
      if (
        !["user", "assistant", "tool"].includes(role) ||
        hidden.has(type) ||
        ["analysis", "commentary"].includes(message.channel)
      )
        continue;
      let document;
      if (message.recipient && message.recipient !== "all") {
        if (
          role === "assistant" &&
          message.recipient === "canmore.create_textdoc" &&
          type === "code"
        ) {
          // A legacy Canvas creation has one explicit display document.
          // Never export arbitrary tool parameters or replay later patch expressions.
          try {
            const input = JSON.parse(text(message.content.text));
            if (typeof input?.content === "string" && input.content)
              document = { content_type: "canvas", text: input.content };
          } catch {
            /* Missing or non-JSON document. */
          }
        }
        if (!document) {
          if (["canmore.create_textdoc", "canmore.update_textdoc"].includes(message.recipient)) {
            partial = true;
            const last = messages.at(-1);
            if (!last) missingCanvas = true;
            else if (!last.omissions?.includes("canvas")) (last.omissions ??= []).push("canvas");
          }
          continue;
        }
      }
      if (
        role === "tool" &&
        !["execution_output", "image", "multimodal_text", "artifact", "document"].includes(type)
      )
        continue;
      const turn = render(
        document ? { ...message, content: document } : message,
        role,
        strategy,
        parent
      );
      turn.id ??= identifier(id);
      if (turn.id) {
        check(!seen.has(turn.id));
        seen.add(turn.id);
      }
      if (missingCanvas) {
        if (!turn.omissions?.includes("canvas")) (turn.omissions ??= []).push("canvas");
        missingCanvas = false;
      }
      total += turn.content.length;
      check(total <= maxTotal);
      if (turn.omissions?.length) partial = true;
      messages.push(turn);
    }
    return {
      strategyId: strategy,
      title: text(chat.title).trim().slice(0, 500),
      messages,
      createdAt: app.timestamp(chat.create_time ?? chat.created_at),
      modifiedAt: app.timestamp(chat.update_time ?? chat.updated_at),
      language: /^[a-z]{2,3}(?:-[a-z\d]{2,8}){0,3}$/i.test(text(chat.language))
        ? chat.language
        : undefined,
      model: identifier(chat.model_slug),
      modelName: display(chat.model_name),
      ...coverage,
      partial,
      ...(coverage.branch ? { expected: messages.length } : {}),
      score: messages.length * 18
    };
  };
})((globalThis.ChatArchive ??= {}));
