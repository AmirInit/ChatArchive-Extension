import { lstatSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);

function source(name) {
  const file = new URL(name, root);
  if (!lstatSync(file).isFile()) throw new Error("Expected a regular release file: " + name);
  return readFileSync(file, "utf8");
}

export function verifyVersions({ manifest, pkg, lock, namespace }, tag) {
  const version = manifest.version;
  const components = typeof version === "string" ? version.split(".") : [];
  if (
    components.length !== 3 ||
    components.some((part) => !/^(?:0|[1-9]\d{0,4})$/.test(part) || Number(part) > 65535) ||
    version === "0.0.0"
  )
    throw new Error("Use a three-part Chromium release version.");

  const fallback = /getManifest\?\.\(\)\.version\s*\|\|\s*["']([^"']+)["']/.exec(namespace)?.[1];
  if (
    [pkg.version, lock.version, lock.packages?.[""]?.version, fallback].some(
      (item) => item !== version
    )
  ) {
    throw new Error("Synchronize manifest.json, package.json, package-lock.json and namespace.js.");
  }
  if (tag !== undefined && tag !== "v" + version) {
    throw new Error("The release tag must be exactly v" + version + ".");
  }
  return version;
}

export function checkVersion(tag) {
  const version = verifyVersions(
    {
      manifest: JSON.parse(source("manifest.json")),
      pkg: JSON.parse(source("package.json")),
      lock: JSON.parse(source("package-lock.json")),
      namespace: source("src/content/namespace.js")
    },
    tag
  );
  const changelog = source("CHANGELOG.md").match(/^## (\d+\.\d+\.\d+)\b/m)?.[1];
  const readme = source("README.md");
  if (
    changelog !== version ||
    !readme.includes("Version " + version + " ") ||
    !readme.includes("chatarchive-" + version + ".zip.sha256")
  ) {
    throw new Error("Update the changelog and installation instructions for this version.");
  }
  if (
    tag !== undefined &&
    !source("docs/releases/" + version + ".md").includes("ChatArchive " + version + " ")
  ) {
    throw new Error("Write release notes before tagging.");
  }
  return version;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(checkVersion(process.argv[2]));
}
