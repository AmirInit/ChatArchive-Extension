const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");
const output = path.join(root, "artifacts");
const { version } = require("../package.json");

const required = new Set([
  "manifest.json",
  "popup.html",
  "workspace.html",
  "service-worker.js",
  "import-reader.js",
  "popup.js",
  "workspace.js",
  "content.js",
  "assets/icon-16.png",
  "assets/icon-32.png",
  "assets/icon-48.png",
  "assets/icon-128.png",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md"
]);
const extra = /^(?:chunks\/[\w.-]+\.js|assets\/[\w.-]+\.css)$/;

function inventory(directory, prefix = "") {
  if (!fs.lstatSync(directory).isDirectory()) throw new Error("Expected a regular directory");
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const name = prefix + entry.name;
    if (entry.isDirectory() && (name === "assets" || name === "chunks")) {
      return inventory(path.join(directory, entry.name), name + "/");
    }
    if (!entry.isFile() || !(required.has(name) || extra.test(name))) {
      throw new Error("Unexpected build entry. Review dist before packaging.");
    }
    return [name];
  });
}

// Fixed Unix mode, timestamp and name order. ZIP_STORED also avoids zlib version differences.
// Feed the scanned bytes directly to zipfile, never re-read an unchecked file or add directory trees.
const pack = String.raw`
from base64 import b64decode
from io import BytesIO
import json, sys, zipfile

data = json.load(sys.stdin)
buffer = BytesIO()
with zipfile.ZipFile(buffer, "w") as archive:
    for name in sorted(data):
        info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        archive.writestr(info, b64decode(data[name], validate=True))

with zipfile.ZipFile(buffer) as archive:
    if archive.namelist() != sorted(data) or archive.testzip() is not None:
        raise ValueError("ZIP inventory or checksum mismatch")

sys.stdout.buffer.write(buffer.getvalue())
`;

async function buildPackage() {
  const { checkFile } = await import("./check-secrets.mjs");
  const files = new Map();
  for (const name of inventory(dist)) {
    const bytes = fs.readFileSync(path.join(dist, name));
    if (!bytes.length) throw new Error("Empty " + name);
    checkFile(name, bytes);
    files.set(name, bytes);
  }
  for (const name of required) {
    if (!files.has(name)) throw new Error("Missing " + name);
  }

  const manifest = JSON.parse(files.get("manifest.json").toString("utf8"));
  if (
    !/^\d+\.\d+\.\d+$/.test(version) ||
    manifest.version !== version ||
    manifest.manifest_version !== 3 ||
    manifest.background?.service_worker !== "service-worker.js" ||
    manifest.action?.default_popup !== "popup.html"
  ) {
    throw new Error("Invalid package version or extension entry points.");
  }
  for (const page of ["popup", "workspace"]) {
    const html = files.get(page + ".html").toString("utf8");
    const refs = [
      ...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/gi)
    ].map((match) => match[1].replace(/^\.?\//, ""));
    if (!refs.includes(page + ".js") || refs.some((ref) => !files.has(ref))) {
      throw new Error("Missing or nonlocal resource in " + page);
    }
  }

  const data = Object.fromEntries(
    [...files].map(([name, bytes]) => [name, bytes.toString("base64")])
  );
  const result = spawnSync("python3", ["-I", "-c", pack], {
    input: JSON.stringify(data),
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["pipe", "pipe", "inherit"]
  });
  if (result.error) throw result.error;
  if (result.status !== 0 || !result.stdout.length) throw new Error("ZIP creation failed");

  const name = "chatarchive-" + version + ".zip";
  const digest = createHash("sha256").update(result.stdout).digest("hex");
  const checksum = digest + "  " + name + "\n";
  fs.mkdirSync(output, { recursive: true });
  if (!fs.lstatSync(output).isDirectory()) throw new Error("Unsafe artifacts directory");
  for (const [file, contents] of [
    [name, result.stdout],
    [name + ".sha256", checksum]
  ]) {
    const target = path.join(output, file);
    const previous = fs.lstatSync(target, { throwIfNoEntry: false });
    if (previous && (!previous.isFile() || previous.nlink !== 1))
      throw new Error("Unsafe artifact path");
    fs.writeFileSync(target, contents);
  }
  console.log("Validated " + files.size + " files in " + result.stdout.length + " bytes.");
  process.stdout.write(checksum);
}

buildPackage().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
