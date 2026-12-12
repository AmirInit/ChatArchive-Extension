// An offline preflight check for common accidents. Review diffs and artifacts manually too.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

const patterns = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  /\b(?:github_pat_[A-Za-z0-9_]{40,}|gh[pousr]_[A-Za-z0-9]{30,})\b/,
  /\b(?:sk-[A-Za-z0-9_-]{24,}|AIza[A-Za-z0-9_-]{35}|(?:AKIA|ASIA)[A-Z0-9]{16})\b/,
  /\bBearer\s+[A-Za-z0-9_+/=.-]{20,}/i,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{12,}/,
  /\b(?:sessionid|access_token|refresh_token|client_secret|api[_-]?key)\b(?:["']?\s*[:=]\s*["']|=)[A-Za-z0-9_+/=.-]{20,}(?![a-z0-9.+/=_(-])/i,
  /https?:\/\/[^\s/:@]+:[^\s/@]{8,}@/i
];

export function checkFile(name, bytes) {
  const confidential =
    /(^|\/)(?:\.env(?:\..*)?|\.npmrc|id_rsa|id_ed25519|.*\.(?:pem|p12|pfx|key))$/i;
  const text = bytes.toString("utf8");
  if (confidential.test(name) || patterns.some((pattern) => pattern.test(text))) {
    // Never echo a match or source line in CI.
    throw new Error("Potential credential in " + JSON.stringify(name) + ". Review privately.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  const names = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd, encoding: "utf8" }
  )
    .split("\0")
    .filter(Boolean);
  for (const name of names) {
    const file = resolve(cwd, name);
    if (!existsSync(file)) continue; // deleted in the current worktree
    if (!lstatSync(file).isFile()) throw new Error("Only regular source files can be scanned.");
    checkFile(name, readFileSync(file));
  }
  console.log("Source credential pattern scan passed.");
}
