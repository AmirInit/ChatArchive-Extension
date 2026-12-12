import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    emptyOutDir: false,
    target: "chrome116",
    modulePreload: false,
    rollupOptions: {
      input: {
        "service-worker": resolve(import.meta.dirname, "src/background/service-worker.ts"),
        popup: resolve(import.meta.dirname, "popup.html"),
        workspace: resolve(import.meta.dirname, "workspace.html")
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]"
      }
    }
  }
});
