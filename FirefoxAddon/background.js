const ext = typeof browser !== "undefined" ? browser : chrome;
console.log("[AnyChat SW] Background script starting, extension id:", ext.runtime.id);

if (ext.sidePanel && ext.sidePanel.setPanelBehavior) {
  ext.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .then(() => console.log("[AnyChat SW] Side panel open-on-action enabled"))
    .catch((err) => console.error("[AnyChat SW] Failed setPanelBehavior:", err));
} else if (ext.sidebarAction && ext.action) {
  ext.action.onClicked.addListener(() => {
    if (ext.sidebarAction.toggle) {
      ext.sidebarAction.toggle();
    } else if (ext.sidebarAction.open) {
      ext.sidebarAction.open();
    }
  });
}

function notifyActiveTabChanged(reason, extra = {}) {
  if (!ext.tabs || !ext.tabs.query) return;
  ext.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (ext.runtime.lastError) {
      console.warn("[AnyChat SW] tabs.query error:", ext.runtime.lastError.message);
      return;
    }
    const tab = tabs && tabs[0];
    const url = tab ? tab.url : null;
    console.log("[AnyChat SW] Active tab check:", { reason, tabId: tab?.id, url, ...extra });
    ext.runtime.sendMessage({ type: "ANYCHAT_TAB_UPDATED", url }).catch(() => {});
  });
}

if (ext.tabs && ext.tabs.onActivated) {
  ext.tabs.onActivated.addListener((info) => {
    notifyActiveTabChanged("onActivated", info);
  });
}

if (ext.tabs && ext.tabs.onUpdated) {
  ext.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (tab && tab.active && (changeInfo.url || changeInfo.status === "complete")) {
      notifyActiveTabChanged("onUpdated", { tabId, status: changeInfo.status, url: changeInfo.url || tab.url });
    }
  });
}

ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "ANYCHAT_GET_ACTIVE_TAB") {
    if (!ext.tabs || !ext.tabs.query) {
      sendResponse({ url: null, error: "ext.tabs unavailable in SW" });
      return false;
    }
    ext.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (ext.runtime.lastError) {
        sendResponse({ url: null, error: ext.runtime.lastError.message });
        return;
      }
      const tab = tabs && tabs[0];
      sendResponse({ url: tab ? tab.url : null });
    });
    return true;
  }
  return false;
});
