// Service worker: screenshot fallback and the keyboard command.
//
// Most Instagram videos can be drawn straight onto a canvas by the content
// script. When a video is served cross-origin without CORS headers the canvas
// is "tainted" and can't be exported, so the content script asks us to
// capture the visible tab instead and crops the video area out of it.

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "rc-capture-tab") {
    const windowId = sender.tab ? sender.tab.windowId : chrome.windows.WINDOW_ID_CURRENT;
    chrome.tabs.captureVisibleTab(windowId, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError || !dataUrl) {
        sendResponse({ ok: false, error: chrome.runtime.lastError?.message || "capture failed" });
      } else {
        sendResponse({ ok: true, dataUrl });
      }
    });
    return true; // async response
  }
  return false;
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "take-screenshot" && tab && tab.id != null) {
    chrome.tabs.sendMessage(tab.id, { type: "rc-screenshot" }).catch(() => {});
  }
});
