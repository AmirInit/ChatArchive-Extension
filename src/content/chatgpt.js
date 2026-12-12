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

  function check(condition, code = "shape") {
    if (!condition) {
      const error = Error("Incomplete or unsupported ChatGPT conversation.");
      error.code = code;
      throw error;
    }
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
    if (
      !chat.mapping ||
      (Array.isArray(chat.messages) &&
        typeof chat.mapping === "object" &&
        !Object.keys(chat.mapping).length)
    ) {
      check(Array.isArray(chat.messages) && scoped);
      check(chat.messages.length <= maxRows, "size");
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
    check(keys.length <= maxRows, "size");
    if (!leaf) {
      // Some old Next.js payloads are flat dictionaries without parent links.
      // Keep that local fallback unverified. A branched mapping needs an explicit leaf.
      check(
        !scoped && keys.every((k) => nodes[k] && !nodes[k].parent && !nodes[k].children?.length),
        "ancestry"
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
      check(identifier(current) && !seen.has(current) && Object.hasOwn(nodes, current), "ancestry");
      const node = nodes[current];
      check(node && (!node.id || node.id === current), "ancestry");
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

  function visible(value) {
    return (
      value &&
      !value.is_hidden &&
      !value.is_visually_hidden_from_conversation &&
      !hidden.has(value.content_type || value.type)
    );
  }

  function publicReference(item) {
    return (
      visible(item) &&
      !item.invalid &&
      !/hidden|memory|connector|private/i.test(text(item.type)) &&
      !item.connector &&
      !item.plugin &&
      !/my_files|connector/i.test(text(item.source))
    );
  }
  // Never transfer credentials, signed queries or fragments from citation metadata.
  function sourceLink(item) {
    if (!publicReference(item) || typeof item.url !== "string" || item.url.length > 2048) return;
    try {
      const url = new URL(item.url);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password) return;
      const title = (display(item.title) || display(item.name) || url.hostname).replace(
        /[\\[\]<>]/g,
        ""
      );
      const path = url.pathname.replaceAll("(", "%28").replaceAll(")", "%29");
      return "[" + title + "](" + url.origin + path + ")";
    } catch {
      return;
    }
  }

  // Each lookup table is local to the current answer. Citation offsets may
  // refer to the displayed, already substituted text. Match whole tokens only.
  function references(metadata, omissions) {
    const markers = new Map(),
      sources = new Map(),
      writingRefs = new Map();
    const add = (id, link) => {
      if (!id || !link) return;
      if (sources.has(id) && sources.get(id) !== link) sources.set(id, null);
      else sources.set(id, link);
    };
    // Metadata can attach an ID to a public source, a parent group, or
    // both. Ignore opaque IDs and never resolve a conflicting short alias.
    function index(ref, link) {
      if (typeof ref === "string") {
        const match = ref.match(/^turn\d{1,12}([a-z_]{1,32}\d{1,9})$/);
        if (match) {
          add(ref, link);
          add(match[1], link);
        }
      } else if (
        /^[a-z_]{1,32}$/.test(text(ref?.ref_type)) &&
        Number.isSafeInteger(ref.ref_index)
      ) {
        const key = ref.ref_type + ref.ref_index;
        if (Number.isSafeInteger(ref.turn_index)) add("turn" + ref.turn_index + key, link);
        add(key, link);
      }
    }
    const partialMarkers = new Set();
    let budget = 4096;
    function collect(item, depth, group) {
      if (--budget < 0 || depth > 5 || !publicReference(item) || group.links.size >= 16) {
        group.limited = true;
        return;
      }
      const link = sourceLink(item);
      if (link) {
        group.links.add(link);
        index(item.ref_id ?? item.source_id ?? item.id, link);
      }
      for (const field of ["items", "sources", "refs", "references"]) {
        const children = item[field];
        if (!Array.isArray(children)) continue;
        for (const child of children) {
          if (budget <= 0 || group.links.size >= 16) {
            group.limited = true;
            break;
          }
          if (typeof child === "object" && child) collect(child, depth + 1, group);
          else budget--;
        }
      }
    }
    for (const group of Array.isArray(metadata.search_result_groups)
      ? metadata.search_result_groups.slice(0, 512)
      : []) {
      if (!publicReference(group) || !Array.isArray(group.entries)) continue;
      for (const entry of group.entries) {
        if (budget < 2048) break;
        collect(entry, 0, { links: new Set(), limited: false });
      }
    }
    for (const items of [metadata.content_references, metadata.citations]) {
      if (!Array.isArray(items)) continue;
      for (const ref of items.slice(0, 512)) {
        const key = text(ref?.matched_text);
        if (!publicReference(ref) || /memcite|filecite/i.test(key)) continue;
        if (writingType(ref.type) && /^\uE200writing[^\uE201]{1,512}\uE201$/.test(key)) {
          writingRefs.set(key, ref);
          continue;
        }
        // Some providers supply IDs without glyphs for JSX-style Cite tags.
        const group = { links: new Set(), limited: false };
        collect(ref, 0, group);
        const labels = group.links;
        if (labels.size === 1 && !group.limited)
          index(ref.ref_id ?? ref.source_id ?? ref.id, labels.values().next().value);
        if (!/^\uE200cite\uE202[^\uE201]{1,512}\uE201$/.test(key)) continue;
        const alt = text(ref.alt).slice(0, 2048);
        if (!labels.size && !group.limited) {
          for (const match of alt.matchAll(/\[([^\]\n]{1,160})\]\((https?:\/\/[^\s)]+)\)/g)) {
            const label = sourceLink({ title: match[1], url: match[2] });
            if (label) labels.add(label);
          }
        }
        if (
          !labels.size &&
          !group.limited &&
          !ref.url &&
          /^(?:web|webpage|web_citation)$/.test(ref.type) &&
          display(ref.title)
        ) {
          const title = ref.title.replace(/[\\[\]<>]/g, "");
          if (title) labels.add(title + " [Citation URL unavailable]");
          group.limited = true;
        }
        if (group.limited) partialMarkers.add(key);
        if (labels.size) {
          const label = [...labels].join(" ");
          if (markers.has(key) && markers.get(key) !== label) {
            markers.set(key, null);
            partialMarkers.add(key);
          } else markers.set(key, label);
        }
      }
    }
    function cite(refs) {
      const labels = new Set();
      for (const ref of refs) {
        const suffix =
          typeof ref === "string" && ref.match(/^turn\d{1,12}([a-z_]{1,32}\d{1,9})$/)?.[1];
        const label = suffix && (sources.has(ref) ? sources.get(ref) : sources.get(suffix));
        if (label) labels.add(label);
        else omissions.add("citation");
      }
      if (!labels.size) omissions.add("citation");
      return [...labels].join(" ") || "[Citation unavailable]";
    }
    return { markers, cite, writingRefs, partialMarkers };
  }

  const writingType = (kind) =>
    [
      "writing_block",
      "writing_block_reference",
      "writing",
      "WritingBlock",
      "writing_block_ref"
    ].includes(kind);
  const blockId = (value) =>
    typeof value === "string" && /^[\w-]{1,160}$/.test(value)
      ? value
      : Number.isSafeInteger(value) && value >= 0
        ? String(value)
        : undefined;
  const labelOnly = (value) => /^\s*Writing\s*$/i.test(value);

  // Only accept direct, visible text. Do not stringify document objects,
  // infer version order, or interpret editor operations from the provider.
  function documentText(item) {
    if (typeof item === "string") return item;
    if (!visible(item)) return;
    for (const value of [item.content, item.text, item.markdown, item.body]) {
      if (typeof value === "string") return value;
      if (visible(value) && typeof value.text === "string") return value.text;
    }
    if (!Array.isArray(item.parts)) return;
    check(item.parts.length <= maxRows, "size");
    const fragments = [];
    for (const part of item.parts) {
      if (typeof part === "string") fragments.push(part);
      else if (
        visible(part) &&
        ["text", "markdown"].includes(part.type || part.content_type) &&
        typeof part.text === "string"
      )
        fragments.push(part.text);
      else return;
    }
    return fragments.join("\n");
  }
  function revisionOf(item) {
    if (!visible(item)) return;
    const id = blockId(item.current_revision_id);
    if (!id) return item.current_revision ?? item;
    const versions = item.revisions;
    if (Array.isArray(versions)) {
      check(versions.length <= 1024, "size");
      const matches = versions.filter((v) => blockId(v?.id) === id);
      return matches.length === 1 ? matches[0] : undefined;
    }
    const selected = versions && Object.hasOwn(versions, id) ? versions[id] : undefined;
    return selected?.id != null && blockId(selected.id) !== id ? undefined : selected;
  }

  function fenceState(open, line) {
    const ticks = line.trimStart().match(/^(`+|~+)/)?.[0];
    if (!open) return ticks;
    if (ticks?.[0] === open[0] && ticks.length >= open.length && !line.trim().slice(ticks.length))
      return;
    return open;
  }
  // A directive or XML closing tag inside a fenced code sample belongs to
  // the prompt. Only remove the newline introducing the actual closing fence.
  function blockEnd(value, start, directive) {
    const re = /^ {0,3}(?:`{3,}|~{3,})[^\r\n<]*|^:::[ \t]*$|<\/WritingBlock>/gm;
    const rest = value.slice(start);
    let fence;
    for (let match; (match = re.exec(rest));) {
      if (match[0].startsWith("<") || match[0].startsWith(":")) {
        if (!fence && directive === match[0].startsWith(":")) {
          let end = start + match.index;
          if (directive && end > start && value[end - 1] === "\n") {
            end--;
            if (value[end - 1] === "\r") end--;
          }
          return { end, next: start + re.lastIndex };
        }
      } else fence = fenceState(fence, match[0]);
    }
  }

  function render(message, role, strategy, parent) {
    const payload = message.content;
    const metadata = message.metadata || {};
    const omissions = new Set();
    const rich = [];
    const attachments = [];
    let unmatchedWriting = false;
    function unresolvedWriting() {
      unmatchedWriting = true;
      omissions.add("writing");
    }
    const edits = new Map(),
      writingSlots = [];
    let cachedReferences;
    const citations = () => (cachedReferences ??= references(metadata, omissions));
    const chunks = [];
    let length = 0;
    function write(value, kind) {
      if (!value) return;
      const start = length;
      length += value.length;
      check(length <= maxMessage, "size");
      chunks.push(value);
      if (kind) {
        check(rich.length < 1024, "size");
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
      check(attachments.length < 512, "size");
      const attachment = { name };
      if (/^[\w.+-]{1,64}\/[\w.+-]{1,96}$/.test(type)) attachment.mimeType = type;
      const size = ref.size ?? ref.size_bytes;
      if (Number.isSafeInteger(size) && size >= 0) attachment.size = size;
      attachments.push(attachment);
      paragraph(
        "[" + (image ? "Image" : "File") + ": " + name + "]" + (caption ? " " + caption : "")
      );
    }
    const blocks = metadata.writing_blocks ?? message.writing_blocks ?? payload?.writing_blocks;
    if (blocks && typeof blocks === "object") {
      let count = 0;
      for (const key in blocks) {
        if (!Object.hasOwn(blocks, key)) continue;
        check(++count <= 1024, "size");
        const entry = blocks[key];
        if (!visible(entry)) continue;
        const id = blockId(
          entry.id ?? entry.writing_block_id ?? (Array.isArray(blocks) ? undefined : key)
        );
        const owner = entry.message_id;
        if (!id || (owner != null && owner !== message.id) || edits.has(id)) {
          unresolvedWriting();
          if (id) edits.set(id, null);
        } else edits.set(id, entry);
      }
    }
    function writing(rawId, inner, variant, label = false) {
      check(writingSlots.length < 1024, "size");
      const id = blockId(rawId);
      const edit = edits.get(id);
      edits.delete(id);
      const revision = revisionOf(edit);
      const saved =
        revision?.message_id != null && revision.message_id !== message.id
          ? undefined
          : documentText(revision);
      const current = saved ?? inner;
      const start = length;
      const available = !!current?.trim() && !labelOnly(current);
      if (!available) {
        omissions.add("writing");
        write(label ? inner : "[Writing block unavailable]");
      } else {
        const mode = text(edit?.variant || variant);
        const language = text(edit?.language || mode);
        if ((edit?.current_revision_id != null || edit?.edited) && saved == null)
          unresolvedWriting();
        write(
          mode.startsWith("code/") || mode === "code" || (!!edit?.language && !mode)
            ? code(current, language)
            : current,
          "writing"
        );
      }
      writingSlots.push({ id, start, end: length, available });
    }
    function plain(value, emit = write) {
      if (role !== "assistant") {
        write(value);
        return;
      }
      if (labelOnly(value) && edits.size <= 1) {
        const id = edits.keys().next().value;
        writing(id, value, undefined, true);
        return;
      }
      // A single placeholder in plain prose with a single saved body gives
      // us an insertion point. Multiple unordered entries are ambiguous.
      if (
        edits.size === 1 &&
        !value.includes("```") &&
        !value.includes("~~~") &&
        !/WritingBlock|:::writing|\uE200/.test(value)
      ) {
        const labels = /^[ \t]*Writing[ \t]*$/gim;
        const label = labels.exec(value);
        if (label && !labels.exec(value)) {
          write(value.slice(0, label.index));
          writing(edits.keys().next().value, label[0], undefined, true);
          write(value.slice(label.index + label[0].length));
          return;
        }
      }
      // Never substitute metadata inside Markdown code samples. Upper bounds
      // keep unmatched or malicious display tokens from forcing repeated scans.
      const tokens =
        /^ {0,3}(?:`{3,}|~{3,})[^\r\n]*|<WritingBlock\b[^>]{0,2048}>|^:::writing\b[^\r\n]{0,2048}|\uE200[^\uE201]{1,512}\uE201|<(?:Cite|FileCite)\b[^>]{0,2048}\/>|`{1,2}[^`\r\n]{1,2048}`{1,2}/gm;
      let consumed = 0,
        fence;
      let match;
      while ((match = tokens.exec(value))) {
        const token = match[0];
        if (/^ {0,3}(?:`{3,}|~{3,})/.test(token)) {
          fence = fenceState(fence, token);
          continue;
        }
        if (fence || token.startsWith("`")) continue;
        emit(value.slice(consumed, match.index));
        if (token.startsWith("\uE200")) {
          const { writingRefs, markers, cite, partialMarkers } = citations();
          if (partialMarkers.has(token)) omissions.add("citation");
          const ref = writingRefs.get(token);
          if (ref) {
            const conflict = ref.message_id != null && ref.message_id !== message.id;
            if (conflict) unresolvedWriting();
            writing(
              ref.writing_block_id ?? ref.id,
              conflict ? undefined : documentText(ref),
              ref.variant
            );
          } else if (token.startsWith("\uE200cite\uE202")) {
            emit(markers.get(token) || cite(token.slice(1, -1).split("\uE202").slice(1)));
          } else if (token.startsWith("\uE200memcite") || token.startsWith("\uE200filecite")) {
            omissions.add("citation");
            emit("[Citation unavailable]");
          } else if (token.startsWith("\uE200writing")) {
            writing(token.slice(1, -1).split("\uE202")[1], "");
          } else {
            omissions.add("unsupported");
            emit(token);
          }
          consumed = tokens.lastIndex;
          continue;
        }
        if (token.startsWith("<Cite")) {
          let refs;
          const array = token.match(/\brefs\s*=\s*\{\s*(\[[^\]]*\])\s*\}/)?.[1];
          if (array) {
            try {
              refs = JSON.parse(array);
            } catch {
              /* Treat malformed references as unavailable. */
            }
          }
          emit(citations().cite(Array.isArray(refs) ? refs : []));
          consumed = tokens.lastIndex;
          continue;
        }
        if (token.startsWith("<FileCite")) {
          omissions.add("citation");
          emit("[File citation unavailable]");
          consumed = tokens.lastIndex;
          continue;
        }
        const id = token.match(/\bid["']?\s*[:=]\s*["']?([\w-]{1,160})/)?.[1];
        const variant = token.match(/\bvariant["']?\s*[:=]\s*["']?([\w/-]{1,48})/)?.[1];
        const directive = token.startsWith(":::");
        const start =
          tokens.lastIndex + (directive ? (value[tokens.lastIndex] === "\r" ? 2 : 1) : 0);
        const close = token.endsWith("/>")
          ? { end: start, next: start }
          : blockEnd(value, start, directive);
        if (!close) {
          unresolvedWriting();
          consumed = match.index;
          break;
        }
        writing(id, value.slice(start, close.end), variant);
        tokens.lastIndex = consumed = close.next;
      }
      emit(value.slice(consumed));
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
      if (!visible(item)) return;
      const value = documentText(item);
      if (writingType(kind)) {
        if (length) write("\n\n");
        const ownerMismatch = item.message_id != null && item.message_id !== message.id;
        if (ownerMismatch) unresolvedWriting();
        writing(
          item.writing_block_id ?? item.block_id ?? item.id,
          ownerMismatch ? undefined : value,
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
        // A displayed document may point at a specific saved revision. Never
        // select by array position or fall back to stale text if that ID fails.
        const current = type === "summary" ? item : revisionOf(item);
        const owned = (entry) => entry?.message_id == null || entry.message_id === message.id;
        const body = owned(item) && owned(current) ? documentText(current) : undefined;
        if (body) paragraph(body, type);
        else omissions.add(type);
      } else if (
        !kind ||
        kind === "text" ||
        kind === "markdown" ||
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
    const kind = payload?.content_type || payload?.type;
    if (
      writingType(kind) ||
      ["code", "document", "artifact", "canvas", "research_report", "deep_research"].includes(kind)
    ) {
      part(payload);
    } else if (Array.isArray(parts)) {
      check(parts.length <= maxRows, "size");
      for (const item of parts) part(item);
    } else if (payload) part(payload);
    // Never append an unrelated revision alongside already resolved blocks.
    if ((writingSlots.length || unmatchedWriting) && edits.size) unresolvedWriting();
    else
      for (const id of edits.keys()) {
        if (length) write("\n\n");
        writing(id, "");
      }
    if (Array.isArray(metadata.attachments)) {
      check(metadata.attachments.length <= 512, "size");
      for (const item of metadata.attachments) if (visible(item)) file(item);
    }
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
    // The provider may offer a static Markdown companion to a DIL reply.
    // Preserve the original body. Only accept the companion for this exact
    // plain-text assistant, without edits or extra content attached to it.
    const dil = metadata.model_dil_v2;
    let interactiveMarkdown;
    if (
      assistant &&
      kind === "text" &&
      Array.isArray(parts) &&
      parts.length === 1 &&
      typeof parts[0] === "string" &&
      /<(?:box|grid|row|slider|chart|bar-chart|line-chart|table)\b|DIL\.\w+\(/i.test(parts[0]) &&
      visible(dil)
    ) {
      omissions.add("interactive");
      const fallback = text(dil.fallbackMarkdown);
      if (
        !rich.length &&
        !attachments.length &&
        !unmatchedWriting &&
        !writingSlots.length &&
        !edits.size &&
        fallback.length <= 512 * 1024 &&
        fallback.trim() &&
        !labelOnly(fallback) &&
        !/WritingBlock|:::writing|\uE200writing/.test(fallback)
      ) {
        const projection = [];
        let size = 0;
        plain(fallback, (chunk) => {
          size += chunk.length;
          if (size <= 512 * 1024) projection.push(chunk);
        });
        if (size && size <= 512 * 1024) interactiveMarkdown = projection.join("");
      }
    }
    const turn = {
      ...(interactiveMarkdown ? { interactiveMarkdown } : {}),
      author: role === "user" ? "You" : assistant ? "ChatGPT" : "tool",
      content: chunks.join(""),
      strategy,
      id: identifier(message.id),
      parentId: identifier(parent),
      timestamp: app.timestamp(
        message.create_time ?? message.created_at ?? message.createdAt ?? message.createTime
      ),
      ...(assistant
        ? {
            model: identifier(
              metadata.model_slug || message.model_slug || message.model?.id || message.model
            ),
            modelName: display(metadata.model_name || message.model_name || message.model?.name)
          }
        : {}),
      ...(rich.length ? { rich } : {}),
      ...(attachments.length ? { attachments } : {}),
      ...(omissions.size ? { omissions: Array.from(omissions) } : {})
    };
    // These local offsets allow the adapter to reconcile one mounted document
    // with an exact owner. Internal document IDs must never enter an archive.
    if (unmatchedWriting) Object.defineProperty(turn, "unmatchedWriting", { value: true });
    if (writingSlots.length) Object.defineProperty(turn, "writingSlots", { value: writingSlots });
    return turn;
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
    check((ids.length || allowAnonymous) && ids.every((id) => id === chatId), "identity");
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
        message.content?.is_hidden ||
        message.content?.is_visually_hidden_from_conversation ||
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
        check(!seen.has(turn.id), "duplicate");
        seen.add(turn.id);
      }
      if (missingCanvas) {
        if (!turn.omissions?.includes("canvas")) (turn.omissions ??= []).push("canvas");
        missingCanvas = false;
      }
      total += turn.content.length + (turn.interactiveMarkdown?.length ?? 0);
      check(total <= maxTotal, "size");
      if (turn.omissions?.length) partial = true;
      messages.push(turn);
    }
    return {
      strategyId: strategy,
      title: text(chat.title).trim().slice(0, 500),
      messages,
      projectName: display(
        chat.project_name ||
          chat.project?.name ||
          (/^g-p-[a-f0-9]{32}$/i.test(chat.gizmo_id) &&
            chat.gizmo?.id === chat.gizmo_id &&
            chat.gizmo?.display?.name)
      ),
      createdAt: app.timestamp(
        chat.create_time ?? chat.created_at ?? chat.createdAt ?? chat.createTime
      ),
      modifiedAt: app.timestamp(
        chat.update_time ?? chat.updated_at ?? chat.updatedAt ?? chat.updateTime
      ),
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
