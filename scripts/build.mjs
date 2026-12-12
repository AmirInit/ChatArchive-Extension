import { build } from "vite";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync } from "node:fs";
import { resolve } from "node:path";
process.chdir(resolve(import.meta.dirname, ".."));
mkdirSync("artifacts", { recursive: true });
const staging = mkdtempSync("artifacts/build-");
for (const configFile of ["vite.config.ts", "vite.content.config.ts"]) {
  await build({ configFile, build: { outDir: staging, emptyOutDir: false } });
}
mkdirSync(staging + "/assets", { recursive: true });
for (const file of [
  "manifest.json",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  ...[16, 32, 48, 128].map((size) => "assets/icon-" + size + ".png")
]) {
  copyFileSync(file, staging + "/" + file);
}
// Keep the previous unpacked directory intact if compilation fails.
if (existsSync("dist")) renameSync("dist", staging + "-previous");
renameSync(staging, "dist");
console.log("Unpacked extension ready in dist/");
