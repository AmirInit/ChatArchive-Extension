// Static projection of model-written UI. Never mount markup, evaluate a
// component, follow links, or read the provider's compiled presentation.
const widget =
  /<(?:box|grid(?:-item)?|row|column|text|slider|chart|(?:line|bar|pie|scatter)-?chart|table|checklist|checkbox|card|script|iframe|style|svg|video|img|object|embed|escape|link|list|button|a|div|ol|ul|title)\b|DIL\.\w+\(/i;
const limit = 2 * 1024 * 1024;
const omitted = "> Interactive view · Dynamic behavior or unsupported content is unavailable.";
const literal = (s: string) => s.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const label = (v: unknown) =>
  typeof v === "number" || (typeof v === "string" && v.length <= 2048)
    ? literal(
        String(v)
          .replace(/[\r\n]/g, " ")
          .replace(/[\\|[\]`]/g, "\\$&")
      )
    : "";

function link(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 2048) return "";
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return "";
    return (url.origin + url.pathname).replaceAll("(", "%28").replaceAll(")", "%29");
  } catch {
    return "";
  }
}

// Skip quoted strings and balanced JSX values in one pass. Expressions are
// opaque, apart from strict JSON passed to recognized display attributes.
function endOf(value: string, start: number, tag: boolean) {
  let quote = "";
  let level = 0;
  const max = Math.min(value.length, start + 65536);
  for (let i = start; i < max; i++) {
    const c = value[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === "{") level++;
    else if (c === "}" && level && --level === 0 && !tag) return i + 1;
    else if (!level && c === ">" && tag) return i + 1;
  }
  return -1;
}

function attributes(tag: string) {
  const values = new Map<string, unknown>();
  const pairs = /\s([\w-]+)\s*=\s*(["'{])/g;
  let match;
  while ((match = pairs.exec(tag))) {
    const start = pairs.lastIndex - 1;
    const brace = match[2] === "{";
    const end = brace ? endOf(tag, start, false) : tag.indexOf(match[2]!, start + 1) + 1;
    if (end <= start) break;
    const raw = tag.slice(start + 1, end - 1);
    const key = match[1]!.toLowerCase();
    pairs.lastIndex = end;
    if (
      !/^(?:href|url|name|title|label|alt|checked|value|data|values|labels|series|categories|columns|rows|type)$/.test(
        key
      )
    )
      continue;
    try {
      values.set(key, brace ? JSON.parse(raw) : raw);
    } catch {
      // Flag dynamic checkbox states without guessing their value.
      if (key === "checked") values.set(key, null);
    }
  }
  return values;
}

function grid(header: string[], rows: string[][]) {
  const row = (cells: string[]) => "| " + cells.join(" | ") + " |";
  return [row(header), row(header.map(() => "---")), ...rows.map(row)].join("\n");
}

// Only project literal display data. Unknown keys may hold opaque state.
function chart(props: Map<string, unknown>) {
  const data = props.get("data") ?? props.get("rows");
  const source =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  const labels =
    props.get("labels") ?? props.get("categories") ?? source.labels ?? source.categories;
  const values = props.get("values") ?? source.values ?? (Array.isArray(data) ? data : null);
  const series = props.get("series") ?? source.series;
  const columns = props.get("columns");
  if (
    Array.isArray(columns) &&
    columns.length &&
    columns.length <= 32 &&
    Array.isArray(data) &&
    data.length <= 512 &&
    data.every((row) => Array.isArray(row) && row.length === columns.length)
  )
    return grid(
      columns.map(label),
      data.map((row) => row.map(label))
    );
  if (Array.isArray(labels) && labels.length && labels.length <= 512) {
    const lines = Array.isArray(series) ? series : [{ name: "Value", values }];
    if (!lines.length || lines.length > 32) return "";
    const points = lines.map((s) => s?.values ?? s?.data);
    if (points.every((row) => Array.isArray(row) && row.length === labels.length))
      return grid(
        ["Label", ...lines.map((s) => label(s.name ?? s.label) || "Value")],
        labels.map((x, i) => [label(x), ...points.map((row) => label(row[i]))])
      );
  }
  if (
    Array.isArray(values) &&
    values.length &&
    values.length <= 512 &&
    values.every(
      (point) =>
        point &&
        typeof point === "object" &&
        label(point.name ?? point.label ?? point.x) &&
        label(point.value ?? point.y)
    )
  )
    return grid(
      ["Label", "Value"],
      values.map((p) => [label(p.name ?? p.label ?? p.x), label(p.value ?? p.y)])
    );
  return "";
}

function project(text: string) {
  if (!widget.test(text)) return { text, incomplete: false };
  const chunks: string[] = [];
  let incomplete = false;
  const tokens =
    /^ {0,3}(?:`{3,}|~{3,})[^\r\n]*|`+|<\/?([a-zA-Z][\w-]{0,80})(?=[\s/>])|{|^ {0,3}(?:(?:const|let|var) [^<>\n\r]{0,120})?DIL\.\w+\([^\r\n<]*/gm;
  let pos = 0,
    count = 0,
    row = 0,
    columns = 0,
    depth = 0,
    linkTarget = "",
    fence = "";
  let blocked = "";
  const put = (value: string) => {
    if (!blocked && value) chunks.push(value);
  };
  const line = () => {
    if (chunks.length && !chunks.at(-1)?.endsWith("\n")) put("\n");
  };
  let m;
  while ((m = tokens.exec(text))) {
    if (++count > 50000) return { text: literal(text), incomplete: true };
    const token = m[0];
    const start = m.index;
    put(text.slice(pos, start));
    pos = tokens.lastIndex;
    if (blocked) {
      if (token.toLowerCase() === "</" + blocked) {
        const end = endOf(text, pos, true);
        if (end < 0) break;
        pos = tokens.lastIndex = end;
        blocked = "";
      }
      continue;
    }
    const marker = token.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (marker && (start === 0 || "\n\r".includes(text[start - 1]!))) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && token.trim() === marker) fence = "";
      put(token);
      continue;
    }
    if (fence) {
      put(token);
      continue;
    }
    if (token.startsWith("`")) {
      const end = text.slice(pos, pos + 8192).indexOf(token);
      put(token);
      if (end >= 0) {
        put(text.slice(pos, pos + end + token.length));
        pos = tokens.lastIndex = pos + end + token.length;
      }
      continue;
    }
    if (token === "{") {
      if (!depth) {
        put(token);
        continue;
      }
      const stop = endOf(text, start, false);
      if (stop < 0) {
        put(literal(text.slice(start)));
        incomplete = true;
        pos = text.length;
        break;
      }
      pos = tokens.lastIndex = stop;
      try {
        const value = label(JSON.parse(text.slice(start + 1, stop - 1)));
        if (value) {
          put(value);
          continue;
        }
      } catch {
        /* No runtime or access to component state. */
      }
      incomplete = true;
      put("[Computed value unavailable]");
      continue;
    }
    if (!m[1]) {
      incomplete = true;
      continue;
    }
    const tag = m[1].toLowerCase();
    const end = endOf(text, pos, true);
    if (end < 0) {
      put(literal(text.slice(start)));
      incomplete = true;
      pos = text.length;
      break;
    }
    pos = tokens.lastIndex = end;
    const raw = text.slice(start, end);
    const close = token.startsWith("</");
    const self = raw.endsWith("/>") || /^(br|img|input|hr|embed)$/.test(tag);
    if (!self) depth = Math.max(0, depth + (close ? -1 : 1));
    if (/^(script|style|iframe|object|svg|template)$/.test(tag)) {
      if (!self && !close) blocked = tag;
      incomplete = true;
      continue;
    }
    const props = close ? new Map<string, unknown>() : attributes(raw);
    const title = label(props.get("title") ?? props.get("label") ?? props.get("name"));
    if (tag === "tr") {
      if (!close) {
        line();
        columns = 0;
        put("|");
      } else {
        if (row++ === 0) {
          if (columns) put("\n|" + " --- |".repeat(columns));
        }
        columns = 0;
        line();
      }
    } else if (tag === "td" || tag === "th") {
      if (close) columns++;
      put(close ? " |" : " ");
    } else if (tag === "a" || tag === "link") {
      if (close) {
        if (linkTarget) put("](" + linkTarget + ")");
        linkTarget = "";
      } else {
        const target = link(props.get("href") ?? props.get("url"));
        if (!target) incomplete = true;
        if (self) put(target ? "[" + (title || target) + "](" + target + ")" : title);
        else {
          linkTarget = target;
          if (target) put("[");
        }
      }
    } else if (tag === "img" || tag === "image") {
      if (!close) put(label(props.get("alt")) || title || "[Image unavailable]");
      incomplete = true;
    } else if (tag === "li" || tag === "item" || tag === "checkbox" || tag === "input") {
      if (!close) {
        const check =
          tag === "checkbox" || props.has("checked") || props.get("type") === "checkbox";
        if (tag !== "input") line();
        const checked = props.get("checked");
        let state = "";
        if (check) {
          if (
            checked === true ||
            checked === "true" ||
            (checked === undefined && /\schecked(?=[\s/>])/.test(raw))
          )
            state = "[x] ";
          else if (checked === false || checked === "false" || checked === undefined)
            state = "[ ] ";
          else {
            state = "[State unavailable] ";
            incomplete = true;
          }
        }
        put((tag === "input" ? "" : "- ") + state + title);
        if (self && tag !== "input") line();
      }
    } else if (tag === "title" || /^h[1-6]$/.test(tag)) {
      line();
      if (!close) put("### " + title);
    } else if (/chart$|^table$/.test(tag)) {
      line();
      row = 0;
      if (!close) {
        if (title) {
          put("**" + title + "**");
          line();
        }
        const table = chart(props);
        if (table) {
          put(table);
          line();
        } else if (self) {
          put("[Data unavailable]\n");
          incomplete = true;
        }
      }
    } else if (tag === "strong" || tag === "b") put("**");
    else if (tag === "em" || tag === "i") put("*");
    else if (tag === "code") put("`");
    else if (tag === "escape" || tag === "span") continue;
    else if (tag === "br") put("\n");
    else {
      line();
      if (!close) {
        const value = label(props.get("value"));
        if (title || value) put([title, value].filter(Boolean).join(" · "));
        if ((title || value) && !self) line();
        if (
          !/^(?:row|column|grid|grid-item|box|text|card|ul|ol|list|checklist|thead|tbody|div|p|section|footer|header)$/.test(
            tag
          )
        )
          incomplete = true;
      }
    }
  }
  put(text.slice(pos));
  return { text: chunks.join(""), incomplete };
}

export function readableMarkdown(text: string, providerFallback?: string) {
  if (text.length > limit) return widget.test(text) ? literal(text) + "\n\n" + omitted : text;
  const projected = project(text);
  let body = projected.text;
  let warn = projected.incomplete;
  if (providerFallback && providerFallback.length <= 512 * 1024) {
    const fallback = project(providerFallback);
    warn = true;
    // Keep original static values when the provider's fallback omits them.
    // Keep code fences, lists and tables together. Never remove individual
    // lines from a multiline example just because the fallback repeats one.
    if (fallback.text.trim() && !fallback.text.includes(body.trim())) {
      const blocks = new Set(fallback.text.split(/\r?\n\r?\n/).map((part) => part.trim()));
      const missing = /(?:```|~~~)/.test(body)
        ? [body]
        : body.split(/\r?\n\r?\n/).filter((part) => part.trim() && !blocks.has(part.trim()));
      body =
        fallback.text +
        (missing.length ? "\n\n**Additional static content**\n\n" + missing.join("\n\n") : "");
    } else if (fallback.text.trim()) body = fallback.text;
  }
  return body + (warn ? "\n\n" + omitted : "");
}
