// Only return categories and locations. Matched values never enter diagnostics.
const rules: [string, RegExp][] = [
  [
    "Private key",
    /-----BEGIN (?:[A-Z0-9 ]{1,32} )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]{1,32} )?PRIVATE KEY-----|$)/g
  ],
  ["Token", /\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|xox[baprs]-|AIza|AKIA)[a-zA-Z0-9_.-]{10,}/g],
  [
    "Session",
    /\b(?:authorization[ \t]*[:=][ \t]*(?:basic|bearer|token)[ \t]+[\w.+/=-]+|bearer[ \t]+[\w.+/=-]{6,}|eyJ[\w-]{6,512}\.[\w-]+\.[\w-]+|(?:set-)?cookie\s*:[^\r\n]+)/gi
  ],
  [
    "Credential",
    // Escapes and ordinary characters are disjoint. An unfinished quoted secret
    // consumes the rest of its line, including embedded separators.
    /["']?\b(?:[a-z0-9]{0,20}[_-])?(?:pass(?:word|wd)?|secret|session(?:[_-]?id)?|api[_-]?key|authorization|access[_-]?token|refresh[_-]?token|token)["']?\s*[:=]\s*(?:"(?:[^"\\\r\n]|\\[^\r\n])*"?|'(?:[^'\\\r\n]|\\[^\r\n])*'?|[^\s&,;"'][^\s&,;]*)/gi
  ],
  ["URL credentials", /https?:\/\/[^\s/@]{1,256}:[^\s/@]{1,256}@/gi]
];

export function scan(text: string): string[] {
  return rules
    .filter(([, re]) => {
      re.lastIndex = 0;
      return re.test(text);
    })
    .map(([name]) => name);
}
// Walk the normalized, acyclic archive before serialization. JSON escapes can
// hide token boundaries (for example a token on the next line).
export function hasSensitive(value: unknown): boolean {
  if (typeof value === "string") {
    return rules.some(([, re]) => {
      re.lastIndex = 0;
      return re.test(value);
    });
  }
  if (Array.isArray(value)) return value.some(hasSensitive);
  return value !== null && typeof value === "object" && Object.values(value).some(hasSensitive);
}

export function redact(text: string) {
  return rules.reduce((s, [, re]) => s.replace(re, "[REDACTED]"), text);
}

// Drop URL credentials and sensitive query fields even for an unredacted export.
export function cleanLinks(text: string) {
  return text.replace(/https?:\/\/[^\s<>"'\x60]+/gi, (raw) => {
    if (!/[?@#]/.test(raw)) return raw;
    // Keep parentheses inside URLs, including paths such as /Example_(topic).
    // Preserve trailing Markdown punctuation when a query or fragment is removed.
    let end = raw.length;
    while (end && ")].,;:}*".includes(raw[end - 1]!)) end--;
    const suffix = raw.slice(end);
    try {
      const url = new URL(raw.slice(0, end));
      const sensitive =
        /token|sig(?:nature)?|credential|auth|secret|session|key|password|code|cookie|x-amz-|x-goog-/i;
      let changed = !!(url.username || url.password);
      url.username = url.password = "";
      for (const [key, value] of url.searchParams) {
        if (sensitive.test(key) || hasSensitive(value)) {
          url.search = "";
          changed = true;
          break;
        }
      }
      const fragment = decodeURIComponent(url.hash);
      if ((sensitive.test(fragment) && /[=:]/.test(fragment)) || hasSensitive(fragment)) {
        url.hash = "";
        changed = true;
      }
      return changed ? url.href + suffix : raw;
    } catch {
      return "[invalid URL]" + suffix;
    }
  });
}

export function filename(input: string) {
  const safe = input
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\p{M} _().+\p{Join_Control}-]/gu, "-")
    .trim()
    .replace(/^\.+/, "");
  let base = "";
  const enc = new TextEncoder();
  let size = 0;
  for (const c of safe) {
    size += enc.encode(c).length;
    if (size > 160) break;
    base += c;
  }
  return (
    base.replace(/[. ]+$/, "").replace(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i, "_$&") ||
    "conversation"
  );
}
