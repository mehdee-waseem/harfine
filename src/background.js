// Service worker: talks to the LanguageTool server so pages' CSP/CORS never get in the way.
importScripts("settings.js");

const MAX_CHARS = 20000; // free public API limit per request
const cache = new Map(); // key -> matches (small LRU)
const CACHE_SIZE = 50;

async function check(text) {
  const s = await wrGetSettings();
  const key = [s.serverUrl, s.language, s.picky, s.motherTongue, text].join("\u0000");
  if (cache.has(key)) return cache.get(key);

  const body = new URLSearchParams({
    text: text.slice(0, MAX_CHARS),
    language: s.language || "auto"
  });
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
    body
  });
  if (res.status === 429) throw new Error("Rate limit reached - wait a minute or self-host the server.");
  if (!res.ok) throw new Error(`Server error ${res.status}`);
  const data = await res.json();

  const dict = new Set(s.dictionary.map((w) => w.toLowerCase()));
  const matches = data.matches
    .map((m) => ({
      offset: m.offset,
      length: m.length,
      message: m.message,
      shortMessage: m.shortMessage || m.rule.category.name,
      replacements: m.replacements.slice(0, 5).map((r) => r.value),
      ruleId: m.rule.id,
      issueType: m.rule.issueType,
      category: m.rule.category.name,
      categoryId: m.rule.category.id,
      url: m.rule.urls?.[0]?.value || ""
    }))
    .filter((m) => !(m.issueType === "misspelling" && dict.has(text.substr(m.offset, m.length).toLowerCase())));

  const result = { matches, language: data.language?.name || "", languageCode: data.language?.code || "" };
  cache.set(key, result);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  return result;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "check") {
    check(msg.text)
      .then((r) => sendResponse({ ok: true, ...r }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true; // async response
  }
  if (msg.type === "addWord") {
    wrGetSettings().then(async (s) => {
      if (!s.dictionary.includes(msg.word)) {
        s.dictionary.push(msg.word);
        await chrome.storage.sync.set({ dictionary: s.dictionary });
      }
      cache.clear();
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg.type === "learn") {
    recordMistake(msg.entry).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === "count" && sender.tab) {
    const n = msg.count;
    chrome.action.setBadgeText({ tabId: sender.tab.id, text: n > 0 ? String(n) : "" });
    chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: "#e5484d" });
  }
});

chrome.storage.onChanged.addListener((changes, area) => { if (area === "sync") cache.clear(); });

// Learning mode: every fix you accept is saved locally (never synced or sent anywhere)
// so the review page can show your weak points and quiz you on them.
const MAX_MISTAKES = 500;
async function recordMistake(e) {
  const { mistakes = {} } = await chrome.storage.local.get("mistakes");
  const key = e.ruleId + "|" + e.original.toLowerCase();
  const old = mistakes[key];
  mistakes[key] = {
    ...e,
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
