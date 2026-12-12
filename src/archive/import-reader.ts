import { importConversation } from "./import.ts";

// Single-use module worker. Return only the selected transcript or a safe code.
globalThis.onmessage = async ({ data }: MessageEvent<{ file: File; url: string }>) => {
  try {
    globalThis.postMessage({ capture: await importConversation(data.file, data.url) });
  } catch (error) {
    globalThis.postMessage({
      error:
        error instanceof Error && error.message === "No matching conversation."
          ? "absent"
          : "invalidFile"
    });
  }
};
