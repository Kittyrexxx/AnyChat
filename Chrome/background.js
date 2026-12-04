console.log("[AnyChat SW] Service worker starting, extension id:", chrome.runtime.id);

if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .then(() => console.log("[AnyChat SW] Side panel open-on-action enabled"))
    .catch((err) => console.error("[AnyChat SW] Failed setPanelBehavior:", err));
}

function notifyActiveTabChanged(reason, extra = {}) {
  if (!chrome.tabs || !chrome.tabs.query) return;
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (chrome.runtime.lastError) {
      console.warn("[AnyChat SW] tabs.query error:", chrome.runtime.lastError.message);
      return;
    }
    const tab = tabs && tabs[0];
    const url = tab ? tab.url : null;
    console.log("[AnyChat SW] Active tab check:", { reason, tabId: tab?.id, url, ...extra });
    chrome.runtime.sendMessage({ type: "ANYCHAT_TAB_UPDATED", url }).catch(() => {});
  });
}

if (chrome.tabs && chrome.tabs.onActivated) {
  chrome.tabs.onActivated.addListener((info) => {
    notifyActiveTabChanged("onActivated", info);
  });
}

if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (tab && tab.active && (changeInfo.url || changeInfo.status === "complete")) {
      notifyActiveTabChanged("onUpdated", { tabId, status: changeInfo.status, url: changeInfo.url || tab.url });
    }
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "ANYCHAT_GET_ACTIVE_TAB") {
    if (!chrome.tabs || !chrome.tabs.query) {
      sendResponse({ url: null, error: "chrome.tabs unavailable in SW" });
      return false;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (chrome.runtime.lastError) {
        sendResponse({ url: null, error: chrome.runtime.lastError.message });
        return;
      }
      const tab = tabs && tabs[0];
      sendResponse({ url: tab ? tab.url : null });
    });
    return true;
  }
  return false;
});
