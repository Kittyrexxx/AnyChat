const ext = typeof browser !== "undefined" ? browser : chrome;
const API_BASE = "https://kittyrex.is-my.app";
const RULES_URL = "https://kittyrex.is-my.app/anychat/rules";
const PRIVACY_URL = "https://kittyrex.is-my.app/anychat/privacy";
const TERMS_STORAGE_KEY = "anychat_terms_accepted";
const TAG = "[AnyChat Panel]";

const domainEl = document.getElementById("domain");
const subMetaEl = document.getElementById("sub-meta");
const onlineEl = document.getElementById("online");
const onlineTextEl = document.getElementById("online-text");
const logoutBtn = document.getElementById("logout-btn");
const tabChatBtn = document.getElementById("tab-chat");
const tabBlocklistBtn = document.getElementById("tab-blocklist");
const suspendBannerEl = document.getElementById("suspend-banner");
const suspendTextEl = document.getElementById("suspend-text");
const bootLoaderEl = document.getElementById("boot-loader");
const authGateEl = document.getElementById("auth-gate");
const authStatusEl = document.getElementById("auth-status");
const loginBtn = document.getElementById("discord-login-btn");
const loginSpinnerEl = document.getElementById("login-spinner");
const loginLabelEl = document.getElementById("login-label");
const messagesEl = document.getElementById("messages");
const blocklistViewEl = document.getElementById("blocklist-view");
const blocklistCountEl = document.getElementById("blocklist-count");
const blocklistItemsEl = document.getElementById("blocklist-items");
const refreshBlocksBtn = document.getElementById("refresh-blocks-btn");
const termsPromptEl = document.getElementById("terms-prompt");
const rulesLinkEl = document.getElementById("rules-link");
const privacyLinkEl = document.getElementById("privacy-link");
const agreeSendBtn = document.getElementById("agree-send-btn");
const actionStatusEl = document.getElementById("action-status");
const form = document.getElementById("chat-form");
const input = document.getElementById("msg-input");
const sendBtn = document.getElementById("send-btn");
const sendSpinnerEl = document.getElementById("send-spinner");
const sendLabelEl = document.getElementById("send-label");

let currentHost = null;
let authToken = null;
let currentUser = null;
let blockedIds = new Set();
let seenIds = new Set();
let isSuspended = false;
let isAuthenticated = false;
let activeTab = "chat";
let hasAcceptedTerms = false;

function logInfo(...args) { console.log(TAG, ...args); }
function logWarn(...args) { console.warn(TAG, ...args); }
function logErr(...args) { console.error(TAG, ...args); }

function setStatusPill(mode, text) {
  onlineTextEl.textContent = text;
  onlineEl.classList.remove("warn", "err");
  if (mode === "warn") onlineEl.classList.add("warn");
  if (mode === "err") onlineEl.classList.add("err");
}

function setAuthStatus(msg) {
  authStatusEl.textContent = msg || "";
}

function setActionStatus(msg) {
  if (!msg) {
    actionStatusEl.textContent = "";
    actionStatusEl.style.display = "none";
    return;
  }
  actionStatusEl.textContent = msg;
  actionStatusEl.style.display = "block";
}

function setLoginBusy(busy, label = "Sign in with Discord") {
  loginBtn.disabled = busy;
  loginSpinnerEl.style.display = busy ? "inline-block" : "none";
  loginLabelEl.textContent = label;
}

function setSendBusy(busy) {
  sendBtn.disabled = busy || isSuspended;
  input.disabled = busy || isSuspended;
  sendSpinnerEl.style.display = busy ? "inline-block" : "none";
  sendLabelEl.textContent = busy ? "Sending" : "Send";
}

function formatExpiry(raw) {
  if (!raw) return "Never (Permanent)";
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return String(raw);
  return dt.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function applySuspensionUI(user) {
  const banned = Boolean(user && user.banned);
  isSuspended = banned;
  if (!banned) {
    suspendBannerEl.style.display = "none";
    suspendTextEl.textContent = "";
    input.disabled = false;
    sendBtn.disabled = false;
    return;
  }
  const reason = (user.ban_reason && String(user.ban_reason).trim()) || "Policy violation";
  const expires = formatExpiry(user.banned_until);
  suspendTextEl.textContent = "! Account suspended for " + reason + ", Expires: " + expires + " !";
  suspendBannerEl.style.display = "flex";
  termsPromptEl.style.display = "none";
  input.disabled = true;
  sendBtn.disabled = true;
}

function updateSubMeta() {
  if (!currentUser) {
    subMetaEl.textContent = currentHost ? "Room: " + currentHost + "  Guest" : "Sign in to chat";
    return;
  }
  subMetaEl.textContent = "Signed in as " + currentUser.username + "  6h retention";
}

function normalizeHost(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol)) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!host || host === "localhost" || host === "127.0.0.1") return null;
    return host;
  } catch (err) {
    logWarn("normalizeHost failed:", url, err);
    return null;
  }
}

async function getToken() {
  const data = await ext.storage.local.get(["anychat_token"]);
  return data.anychat_token || null;
}

async function setToken(token) {
  authToken = token || null;
  if (token) {
    await ext.storage.local.set({ anychat_token: token });
  } else {
    currentUser = null;
    blockedIds.clear();
    renderBlocklist();
    applySuspensionUI(null);
    await ext.storage.local.remove(["anychat_token"]);
  }
  updateSubMeta();
}

async function loadTermsAccepted() {
  const data = await ext.storage.local.get([TERMS_STORAGE_KEY]);
  hasAcceptedTerms = Boolean(data[TERMS_STORAGE_KEY]);
}

async function acceptTerms() {
  hasAcceptedTerms = true;
  termsPromptEl.style.display = "none";
  await ext.storage.local.set({ [TERMS_STORAGE_KEY]: true });
}

function openExternalLink(e, url) {
  e.preventDefault();
  if (ext.tabs && typeof ext.tabs.create === "function") {
    ext.tabs.create({ url }).catch(() => window.open(url, "_blank", "noopener,noreferrer"));
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

function renderViewVisibility() {
  bootLoaderEl.style.display = "none";
  if (!isAuthenticated) {
    authGateEl.style.display = "flex";
    messagesEl.style.display = "none";
    blocklistViewEl.style.display = "none";
    termsPromptEl.style.display = "none";
    form.style.display = "none";
    logoutBtn.style.display = "none";
    return;
  }

  authGateEl.style.display = "none";
  logoutBtn.style.display = "inline-block";

  if (activeTab === "blocklist") {
    tabChatBtn.classList.remove("active");
    tabChatBtn.setAttribute("aria-selected", "false");
    tabBlocklistBtn.classList.add("active");
    tabBlocklistBtn.setAttribute("aria-selected", "true");
    messagesEl.style.display = "none";
    blocklistViewEl.style.display = "flex";
    termsPromptEl.style.display = "none";
    form.style.display = "none";
  } else {
    tabChatBtn.classList.add("active");
    tabChatBtn.setAttribute("aria-selected", "true");
    tabBlocklistBtn.classList.remove("active");
    tabBlocklistBtn.setAttribute("aria-selected", "false");
    messagesEl.style.display = "flex";
    blocklistViewEl.style.display = "none";
    form.style.display = "flex";
  }
}

function showAuthGate(show) {
  isAuthenticated = !show;
  renderViewVisibility();
}

function renderBlocklist() {
  const ids = [...blockedIds];
  blocklistCountEl.textContent = "Blocked users (" + ids.length + ")";
  blocklistItemsEl.innerHTML = "";

  if (ids.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "You haven't blocked any users.";
    blocklistItemsEl.appendChild(empty);
    return;
  }

  ids.forEach((discordId) => {
    const row = document.createElement("div");
    row.className = "blocked-item";

    const idSpan = document.createElement("span");
    idSpan.className = "blocked-id";
    idSpan.textContent = "Discord ID: " + discordId;

    const unblockBtn = document.createElement("button");
    unblockBtn.type = "button";
    unblockBtn.className = "unblock-btn";
    unblockBtn.textContent = "Unblock";
    unblockBtn.addEventListener("click", () => unblockUser(discordId, unblockBtn));

    row.appendChild(idSpan);
    row.appendChild(unblockBtn);
    blocklistItemsEl.appendChild(row);
  });
}

async function loadBlockedUsers() {
  blockedIds.clear();
  if (!authToken) {
    renderBlocklist();
    return;
  }
  try {
    const res = await fetch(API_BASE + "/api/anychat/blocks", {
      headers: { "Authorization": "Bearer " + authToken },
    });
    if (res.ok) {
      const data = await res.json();
      (data.blocked_discord_ids || []).forEach((id) => blockedIds.add(String(id)));
      logInfo("Loaded blocked users:", [...blockedIds]);
    }
  } catch (err) {
    logWarn("Failed loading blocks:", err);
  }
  renderBlocklist();
}

async function unblockUser(targetDiscordId, btn) {
  if (!authToken) {
    setActionStatus("Sign in with Discord to unblock users.");
    return;
  }
  btn.disabled = true;
  btn.textContent = "Unblocking...";
  setActionStatus("");

  try {
    const res = await fetch(API_BASE + "/api/anychat/unblock", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + authToken,
      },
      body: JSON.stringify({ target_discord_id: targetDiscordId }),
    });
    const text = await res.text();
    if (!res.ok) {
      btn.disabled = false;
      btn.textContent = "Unblock";
      setActionStatus("Unblock failed (" + res.status + "): " + text);
      return;
    }
    blockedIds.delete(String(targetDiscordId));
    renderBlocklist();
    await loadMessages(false);
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "Unblock";
    setActionStatus("Unblock error: " + err.message);
  }
}

async function verifySessionWithServer() {
  if (!authToken) {
    currentUser = null;
    applySuspensionUI(null);
    updateSubMeta();
    return false;
  }
  try {
    const res = await fetch(API_BASE + "/api/anychat/me", {
      headers: { "Authorization": "Bearer " + authToken },
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data.authenticated || !data.user) return false;
    currentUser = data.user;
    applySuspensionUI(currentUser);
    updateSubMeta();
    await loadBlockedUsers();
    return true;
  } catch (err) {
    logErr("/api/anychat/me error:", err);
    return false;
  }
}

function appendMessage(msg) {
  if (!msg || !msg.id) return;
  if (seenIds.has(msg.id)) return;
  if (blockedIds.has(String(msg.discord_id || ""))) return;
  seenIds.add(msg.id);

  const div = document.createElement("div");
  div.className = "msg";
  div.dataset.senderId = String(msg.discord_id || "");

  const time = msg.created_at
    ? new Date(msg.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "";

  const meta = document.createElement("div");
  meta.className = "meta";

  const left = document.createElement("span");
  const userSpan = document.createElement("span");
  userSpan.className = "user";
  userSpan.textContent = msg.username || "User";
  left.appendChild(userSpan);
  if (time) left.append("  " + time);

  const actions = document.createElement("span");
  actions.className = "msg-actions";

  const senderId = String(msg.discord_id || "");
  if (senderId && (!currentUser || senderId !== String(currentUser.discord_id))) {
    const blockBtn = document.createElement("button");
    blockBtn.type = "button";
    blockBtn.className = "action-link block-btn";
    blockBtn.textContent = "Block";
    blockBtn.addEventListener("click", () => blockUser(senderId, blockBtn));
    actions.appendChild(blockBtn);
  }

  const reportBtn = document.createElement("button");
  reportBtn.type = "button";
  reportBtn.className = "action-link";
  reportBtn.textContent = "Report";
  reportBtn.addEventListener("click", () => reportMessage(msg.id, reportBtn));
  actions.appendChild(reportBtn);

  meta.appendChild(left);
  meta.appendChild(actions);

  const body = document.createElement("div");
  body.textContent = msg.body || "";

  div.appendChild(meta);
  div.appendChild(body);
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function blockUser(targetDiscordId, btn) {
  if (!authToken) {
    setActionStatus("Sign in with Discord to block users.");
    return;
  }
  btn.disabled = true;
  btn.textContent = "Blocking...";
  setActionStatus("");
  try {
    const res = await fetch(API_BASE + "/api/anychat/block", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + authToken,
      },
      body: JSON.stringify({ target_discord_id: targetDiscordId }),
    });
    const text = await res.text();
    if (!res.ok) {
      btn.disabled = false;
      btn.textContent = "Block";
      setActionStatus("Block failed (" + res.status + "): " + text);
      return;
    }
    blockedIds.add(String(targetDiscordId));
    renderBlocklist();
    messagesEl.querySelectorAll('.msg[data-sender-id="' + CSS.escape(String(targetDiscordId)) + '"]')
      .forEach((el) => el.remove());
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "Block";
    setActionStatus("Block error: " + err.message);
  }
}

async function reportMessage(messageId, btn) {
  if (!currentHost || !authToken) {
    setActionStatus("Sign in with Discord to report messages.");
    return;
  }
  btn.disabled = true;
  btn.textContent = "Saving...";
  setActionStatus("");
  try {
    const res = await fetch(API_BASE + "/api/anychat/report", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + authToken,
      },
      body: JSON.stringify({ room: currentHost, message_id: messageId }),
    });
    const text = await res.text();
    if (res.ok) {
      btn.textContent = "Preserved";
    } else {
      btn.disabled = false;
      btn.textContent = "Report";
      setActionStatus("Report failed (" + res.status + "): " + text);
    }
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "Report";
    setActionStatus("Report error: " + err.message);
  }
}

async function loadMessages(showSpinner = false) {
  if (!currentHost) return;
  if (showSpinner && messagesEl.children.length === 0) {
    setStatusPill("warn", "Loading");
  }
  const headers = {};
  if (authToken) headers["Authorization"] = "Bearer " + authToken;

  try {
    const res = await fetch(API_BASE + "/api/anychat/messages?room=" + encodeURIComponent(currentHost), { headers });
    const text = await res.text();
    if (!res.ok) {
      setStatusPill("err", "Err " + res.status);
      return;
    }
    const data = JSON.parse(text);
    (data.messages || []).forEach(appendMessage);
    setStatusPill("ok", "Live");
  } catch (err) {
    logErr("loadMessages error:", err);
    setStatusPill("err", "Offline");
  }
}

async function applyTabUrl(url) {
  const host = normalizeHost(url);
  if (!host) {
    currentHost = null;
    domainEl.textContent = "Unsupported page";
    updateSubMeta();
    setStatusPill("warn", "Idle");
    messagesEl.innerHTML = "";
    seenIds.clear();
    return;
  }
  if (host === currentHost) return;
  currentHost = host;
  domainEl.textContent = host;
  input.placeholder = "Message everyone on " + host + "...";
  updateSubMeta();
  messagesEl.innerHTML = "";
  seenIds.clear();
  setActionStatus("");
  await loadMessages(true);
}

async function queryActiveTabUrl() {
  if (ext.tabs && typeof ext.tabs.query === "function") {
    try {
      const tabs = await ext.tabs.query({ active: true, currentWindow: true });
      if (tabs && tabs[0] && tabs[0].url) return tabs[0].url;
    } catch {}
  }
  try {
    const resp = await ext.runtime.sendMessage({ type: "ANYCHAT_GET_ACTIVE_TAB" });
    return resp ? resp.url : null;
  } catch {
    return null;
  }
}

async function syncActiveTab() {
  await applyTabUrl(await queryActiveTabUrl());
}

function launchOAuthFlow(authUrl) {
  if (typeof browser !== "undefined" && browser.identity && browser.identity.launchWebAuthFlow) {
    return browser.identity.launchWebAuthFlow({ url: authUrl, interactive: true });
  }
  return new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow({ url: authUrl, interactive: true }, (responseUrl) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(responseUrl);
      }
    });
  });
}

async function submitChatMessage() {
  if (isSuspended) return;
  const text = input.value.trim();
  if (!text || !currentHost) return;
  if (!authToken) {
    showAuthGate(true);
    setAuthStatus("Please sign in with Discord first.");
    return;
  }

  setActionStatus("");
  setSendBusy(true);

  try {
    const res = await fetch(API_BASE + "/api/anychat/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + authToken,
      },
      body: JSON.stringify({ room: currentHost, text }),
    });
    const respText = await res.text();

    if (res.status === 401) {
      await setToken(null);
      showAuthGate(true);
      setAuthStatus("Session expired. Please sign in again.");
      return;
    }

    if (res.status === 403) {
      await verifySessionWithServer();
      setActionStatus("Your account is currently suspended.");
      return;
    }

    if (!res.ok) {
      setActionStatus("Send failed (" + res.status + "): " + respText);
      return;
    }

    input.value = "";
    const data = JSON.parse(respText);
    if (data.message) appendMessage(data.message);
  } catch (err) {
    setActionStatus("Network error: " + err.message);
  } finally {
    setSendBusy(false);
  }
}

tabChatBtn.addEventListener("click", () => {
  activeTab = "chat";
  renderViewVisibility();
});

tabBlocklistBtn.addEventListener("click", async () => {
  activeTab = "blocklist";
  renderViewVisibility();
  await loadBlockedUsers();
});

refreshBlocksBtn.addEventListener("click", async () => {
  refreshBlocksBtn.disabled = true;
  await loadBlockedUsers();
  refreshBlocksBtn.disabled = false;
});

rulesLinkEl.addEventListener("click", (e) => openExternalLink(e, RULES_URL));
privacyLinkEl.addEventListener("click", (e) => openExternalLink(e, PRIVACY_URL));

agreeSendBtn.addEventListener("click", async () => {
  await acceptTerms();
  await submitChatMessage();
});

loginBtn.addEventListener("click", async () => {
  setAuthStatus("");
  setLoginBusy(true, "Authorizing...");
  const redirectUrl = ext.identity.getRedirectURL("discord");
  logInfo("OAuth Redirect URL:", redirectUrl);
  const authUrl = API_BASE + "/api/anychat/auth/discord/login?redirect_uri=" + encodeURIComponent(redirectUrl);

  try {
    const responseUrl = await launchOAuthFlow(authUrl);
    if (!responseUrl) {
      setAuthStatus("No redirect URL returned from Discord OAuth.");
      return;
    }
    const parsed = new URL(responseUrl);
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ""));
    const token = hashParams.get("token") || parsed.searchParams.get("token");
    const oauthErr = hashParams.get("error") || parsed.searchParams.get("error");
    if (oauthErr) {
      setAuthStatus("Discord error: " + oauthErr);
      return;
    }
    if (!token) {
      setAuthStatus("Callback URL contained no token.");
      return;
    }
    await setToken(token);
    const ok = await verifySessionWithServer();
    if (!ok) {
      setAuthStatus("Token saved, but session check failed.");
      return;
    }
    showAuthGate(false);
    await loadMessages(true);
  } catch (err) {
    setAuthStatus("Auth error: " + err.message);
  } finally {
    setLoginBusy(false, "Sign in with Discord");
  }
});

logoutBtn.addEventListener("click", async () => {
  await setToken(null);
  showAuthGate(true);
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (isSuspended) return;
  const text = input.value.trim();
  if (!text || !currentHost) return;

  if (!hasAcceptedTerms) {
    termsPromptEl.style.display = "block";
    return;
  }

  await submitChatMessage();
});

ext.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "ANYCHAT_TAB_UPDATED") {
    applyTabUrl(msg.url);
  }
});

(async function init() {
  setStatusPill("warn", "Booting");
  await loadTermsAccepted();
  authToken = await getToken();
  const valid = await verifySessionWithServer();
  if (!valid && authToken) {
    await setToken(null);
  }
  showAuthGate(!valid);
  await syncActiveTab();
  setInterval(() => loadMessages(false), 3000);
})();