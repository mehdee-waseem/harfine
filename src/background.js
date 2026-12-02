// Service worker: talks to the LanguageTool server so pages' CSP/CORS never get in the way.
// It is also the trust boundary: everything arriving from content scripts or the server is
// validated here before it is used or stored.
importScripts("settings.js");

const MAX_CHARS = 20000; // free public API limit per request
const REQUEST_TIMEOUT_MS = 15000;
const cache = new Map(); // key -> matches (small LRU)
const CACHE_SIZE = 50;

// ---------- Validation helpers ----------
const str = (v, max = 1000) => (typeof v === "string" ? v.slice(0, max) : "");
const int = (v) => (Number.isInteger(v) && v >= 0 ? v : -1);
// Only plain web links may be shown as clickable links (blocks javascript:, data:, etc.).
function safeUrl(v) {
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch {
    return "";
  }
}

async function check(text) {
  const s = await wrGetSettings();
  if (!wrIsAllowedServer(s.serverUrl)) throw new Error("Checking server must use HTTPS (or run on this computer).");
  text = text.slice(0, MAX_CHARS);
  const key = [s.serverUrl, s.language, s.picky, s.motherTongue, text].join("\u0000");
  if (cache.has(key)) return cache.get(key);

  const body = new URLSearchParams({ text, language: s.language || "auto" });
  if (s.picky) body.set("level", "picky");
  if (s.motherTongue) body.set("motherTongue", s.motherTongue);
  if (s.username && s.apiKey) {
    body.set("username", s.username);
    body.set("apiKey", s.apiKey);
  }

  const base = s.serverUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/v2/check`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    credentials: "omit", // never send cookies to the checking server
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (res.status === 429) throw new Error("Rate limit reached - wait a minute or self-host the server.");
  if (!res.ok) throw new Error(`Server error ${res.status}`);
  const data = await res.json();

  const dict = new Set(s.dictionary.map((w) => w.toLowerCase()));
  const matches = (Array.isArray(data?.matches) ? data.matches : [])
    .map((m) => ({
      offset: int(m?.offset),
      length: int(m?.length),
      message: str(m?.message),
      shortMessage: str(m?.shortMessage || m?.rule?.category?.name, 200),
      replacements: (Array.isArray(m?.replacements) ? m.replacements : []).slice(0, 5).map((r) => str(r?.value, 200)),
      ruleId: str(m?.rule?.id, 200),
      issueType: str(m?.rule?.issueType, 50),
      category: str(m?.rule?.category?.name, 200),
      categoryId: str(m?.rule?.category?.id, 100),
      url: safeUrl(m?.rule?.urls?.[0]?.value)
    }))
    .filter((m) => m.offset >= 0 && m.length >= 0 && m.offset + m.length <= text.length)
    .filter((m) => !(m.issueType === "misspelling" && dict.has(text.substr(m.offset, m.length).toLowerCase())));

  const result = {
    matches,
    language: str(data?.language?.name, 100),
    languageCode: str(data?.language?.code, 20).replace(/[^A-Za-z-]/g, "")
  };
  cache.set(key, result);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  return result;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only accept messages from this extension's own scripts.
  if (sender.id !== chrome.runtime.id || !msg || typeof msg !== "object") return;

  if (msg.type === "check" && typeof msg.text === "string") {
    check(msg.text)
      .then((r) => sendResponse({ ok: true, ...r }))
      .catch((e) => sendResponse({ ok: false, error: e.name === "TimeoutError" ? "Server took too long to answer" : e.message }));
    return true; // async response
  }
  if (msg.type === "addWord") {
    const word = str(msg.word, 100).trim();
    if (!word || /\s/.test(word)) return;
    wrGetSettings().then(async (s) => {
      if (!s.dictionary.includes(word) && s.dictionary.length < 2000) {
        s.dictionary.push(word);
        await chrome.storage.sync.set({ dictionary: s.dictionary });
      }
      cache.clear();
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg.type === "learn" && msg.entry && typeof msg.entry === "object") {
    recordMistake(msg.entry).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === "count" && sender.tab) {
    const n = int(msg.count);
    chrome.action.setBadgeText({ tabId: sender.tab.id, text: n > 0 ? String(Math.min(n, 999)) : "" });
    chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: "#e5484d" });
  }
});

chrome.storage.onChanged.addListener(() => cache.clear());

// Older versions kept the Premium key in synced storage; move it to this computer only.
chrome.runtime.onInstalled.addListener(async () => {
  const old = await chrome.storage.sync.get(["username", "apiKey"]);
  if (old.apiKey || old.username) {
    await chrome.storage.local.set({ username: old.username || "", apiKey: old.apiKey || "" });
  }
  await chrome.storage.sync.remove(["username", "apiKey"]);
});

// Learning mode: every fix you accept is saved locally (never synced or sent anywhere)
// so the review page can show your weak points and quiz you on them.
const MAX_MISTAKES = 500;
async function recordMistake(e) {
  const entry = {
    ruleId: str(e.ruleId, 200),
    category: str(e.category, 200),
    issueType: str(e.issueType, 50),
    message: str(e.message),
    url: safeUrl(e.url),
    lang: str(e.lang, 10).replace(/[^A-Za-z-]/g, ""),
    original: str(e.original, 200),
    fix: str(e.fix, 200),
    before: str(e.before, 200),
    after: str(e.after, 200)
  };
  if (!entry.ruleId || !entry.original) return;
  const { mistakes = {} } = await chrome.storage.local.get("mistakes");
  const key = entry.ruleId + "|" + entry.original.toLowerCase();
  const old = mistakes[key];
  mistakes[key] = {
    ...entry,
    count: (old?.count || 0) + 1,
    streak: 0, // a new slip resets practice progress
    lastSeen: Date.now()
  };
  const keys = Object.keys(mistakes);
  if (keys.length > MAX_MISTAKES) {
    keys.sort((a, b) => mistakes[a].lastSeen - mistakes[b].lastSeen);
    for (const k of keys.slice(0, keys.length - MAX_MISTAKES)) delete mistakes[k];
  }
  await chrome.storage.local.set({ mistakes });
}
