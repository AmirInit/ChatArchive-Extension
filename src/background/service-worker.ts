import { detectPlatform } from "../core/platforms.ts";
import { openWorkspace } from "../ui/launch.ts";

chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
chrome.commands.onCommand.addListener(async (command, tab) => {
  try {
    if (!tab?.id || !detectPlatform(tab.url)) return;
    const tabId = tab.id;
    if (command === "quick-archive") await openWorkspace(tabId);
    else if (command === "stop-and-save-export") {
      await chrome.tabs.sendMessage(tabId, { type: "CHAT_ARCHIVE_STOP_AND_SAVE" }, { frameId: 0 });
    } else if (command === "copy-chat-to-clipboard") {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      const response = await chrome.tabs.sendMessage(
        tabId,
        { type: "CHAT_ARCHIVE_COPY_TO_CLIPBOARD" },
        { frameId: 0 }
      );
      if (!response?.ok) throw Error();
    }
    await chrome.action.setBadgeText({ tabId, text: "" });
  } catch {
    if (tab?.id) await chrome.action.setBadgeText({ tabId: tab.id, text: "!" }).catch(() => {});
  }
});
