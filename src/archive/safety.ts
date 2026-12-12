// Only return categories and locations. Matched values never enter diagnostics.
const rules: [string, RegExp][] = [
  [
    "Private key",
    /-----BEGIN (?:[A-Z0-9 ]{1,32} )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]{1,32} )?PRIVATE KEY-----|$)/g
  ],
  ["Token", /\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|xox[baprs]-|AIza|AKIA)[a-zA-Z0-9_.-]{10,}/g],
  [
    "Session",
    /\b(?:bearer[ \t]+[\w.+/=-]{6,}|eyJ[\w-]{6,}\.[\w-]+\.[\w-]+|(?:set-)?cookie\s*:[^\r\n]+)/gi
  ],
  [
    "Credential",
    /\b(?:[a-z0-9]{0,20}[_-])?(?:pass(?:word|wd)?|secret|session(?:id)?|api[_-]?key|authorization|access[_-]?token|refresh[_-]?token|token)["']?\s*[:=]\s*(?:"[^"\r\n]+"|'[^'\r\n]+'|[^\s&,;]+?)(?=[\s&,;]|$)/gi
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
export function redact(text: string) {
  return rules.reduce((s, [, re]) => s.replace(re, "[REDACTED]"), text);
}

// Drop URL credentials and sensitive query fields even for an unredacted export.
export function cleanLinks(text: string) {
  return text.replace(/https?:\/\/[^\s<>"'`)\]]+/gi, (raw) => {
    if (!/[?@#]/.test(raw)) return raw;
    try {
      const url = new URL(raw);
      const sensitive =
        /token|sig(?:nature)?|credential|auth|secret|session|key|password|code|cookie|x-amz-|x-goog-/i;
      let changed = !!(url.username || url.password);
      url.username = url.password = "";
      if ([...url.searchParams.keys()].some((key) => sensitive.test(key))) {
        url.search = "";
        changed = true;
      }
      if (sensitive.test(url.hash) && url.hash.includes("=")) {
        url.hash = "";
        changed = true;
      }
      return changed ? url.href : raw;
    } catch {
      return "[invalid URL]";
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
