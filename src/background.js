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
  if (msg.type === "ai" && (msg.kind === "refine" || msg.kind === "predict") && typeof msg.text === "string") {
    const style = Object.hasOwn(REFINE_STYLES, msg.style) ? msg.style : "improve";
    runAI(msg.kind, msg.text, style)
      .then((text) => sendResponse({ ok: true, text }))
      .catch((e) => sendResponse({
        ok: false,
        setup: !!e.setup,
        error: e.name === "TimeoutError" ? "The AI took too long to answer." : str(e.message, 300)
      }));
    return true;
  }
  if (msg.type === "openOptions") {
    chrome.runtime.openOptionsPage();
    return;
  }
  if (msg.type === "openSetup") {
    openSetup();
    return;
  }
  if (msg.type === "count" && sender.tab) {
    const n = int(msg.count);
    chrome.action.setBadgeText({ tabId: sender.tab.id, text: n > 0 ? String(Math.min(n, 999)) : "" });
    chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: "#e5484d" });
  }
});

chrome.storage.onChanged.addListener(() => cache.clear());

// ---------- AI: refine sentences and predict next words ----------
// "device": Chrome's built-in Gemini Nano (Chrome 138+), runs on this computer, nothing is sent.
// "gemini": Google's Gemini API with the user's own (free) key, for PCs that can't run Nano.
const AI_PROMPTS = {
  refine:
    "You are a careful writing assistant. The user sends an instruction and then a text. Rewrite " +
    "the text as instructed, keeping its meaning and its language - never translate. " +
    "Reply with only the rewritten text: no quotes, notes or explanations.",
  predict:
    "You are an autocomplete engine. The user sends the beginning of a text that ends after a " +
    "complete word. Reply with only the next few words that most likely follow (at most 6 words), " +
    "in the same language. No quotes, no explanations, no line breaks."
};

// Rewrite styles offered in the Refine card (like Merlin's "shorter / longer / tone" options).
const REFINE_STYLES = {
  improve: "Make it clear, natural and grammatically correct. Keep the tone.",
  shorter: "Make it shorter and more concise. Keep the key points and the tone.",
  longer: "Expand it a little with more detail, keeping the same point and tone.",
  formal: "Make it formal and professional.",
  friendly: "Make it friendly and warm, casual but polite.",
  simple: "Make it simpler, with short sentences and easy everyday words."
};

function setupError(message) {
  const e = new Error(message);
  e.setup = true;
  return e;
}

const deviceSessions = {};
async function deviceAI(kind, text) {
  if (typeof LanguageModel === "undefined") {
    throw setupError("This Chrome can't run on-device AI. Choose the Gemini option in Harfine settings.");
  }
  const avail = await LanguageModel.availability();
  if (avail !== "available") {
    throw setupError("On-device AI isn't set up yet. Open Harfine settings and click \"Set up on-device AI\".");
  }
  deviceSessions[kind] ??= LanguageModel.create({ initialPrompts: [{ role: "system", content: AI_PROMPTS[kind] }] });
  let base;
  try {
    base = await deviceSessions[kind];
  } catch (e) {
    delete deviceSessions[kind];
    throw e;
  }
  const session = await base.clone(); // fresh conversation each time, system prompt kept
  try {
    return await session.prompt(text);
  } finally {
    session.destroy();
  }
}

let lastCloudPredict = 0;
async function geminiAI(kind, text, s) {
  if (!s.geminiKey) throw setupError("Add your free Gemini API key in Harfine settings.");
  if (!(await chrome.permissions.contains({ origins: [WR_GEMINI_ORIGIN] }))) {
    throw setupError("Harfine needs permission to reach Gemini. Save your key again in Harfine settings.");
  }
  // Keep predictions inside the free tier's per-minute limit.
  if (kind === "predict") {
    if (Date.now() - lastCloudPredict < 2500) return "";
    lastCloudPredict = Date.now();
  }
  const model = (s.geminiModel || WR_DEFAULTS.geminiModel).replace(/[^A-Za-z0-9.\-]/g, "");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": s.geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: AI_PROMPTS[kind] }] },
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: { temperature: kind === "predict" ? 0.2 : 0.4, maxOutputTokens: kind === "predict" ? 64 : 1024 }
    }),
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(20000)
  });
  if (res.status === 400 || res.status === 403 || res.status === 404) {
    throw setupError("Gemini rejected the API key or model name. Check them in Harfine settings.");
  }
  if (res.status === 429) throw new Error("Gemini's free limit was reached - wait a minute and try again.");
  if (!res.ok) throw new Error(`Gemini error ${res.status}`);
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts;
  return (Array.isArray(parts) ? parts : []).map((p) => (typeof p?.text === "string" ? p.text : "")).join("");
}

async function runAI(kind, text, style = "improve") {
  const s = await wrGetSettings();
  if (s.aiEngine === "off") throw setupError("AI features are turned off in Harfine settings.");
  if (kind === "refine" && !s.refineEnabled) throw setupError("Refine is turned off.");
  if (kind === "predict" && !s.predictEnabled) return "";
  text = kind === "predict" ? text.slice(-1500) : text.slice(0, 4000);
  const input = kind === "refine" ? `Instruction: ${REFINE_STYLES[style]}\n\nText:\n${text}` : text;
  const raw = s.aiEngine === "gemini" ? await geminiAI(kind, input, s) : await deviceAI(kind, input);
  return cleanAI(kind, text, str(raw, 6000));
}

// Model output is plain text that only gets inserted if the user accepts it.
function cleanAI(kind, input, out) {
  let t = out.trim();
  if (/^["“'«]/.test(t) && /["”'»]$/.test(t) && !/^["“'«]/.test(input.trim())) t = t.slice(1, -1).trim();
  if (kind === "refine") return t.replace(/^(rewritten )?text:\s*/i, "").slice(0, 4000);
  t = t.split("\n")[0].trim();
  return t.split(/\s+/).slice(0, 6).join(" ").slice(0, 80);
}

// The welcome page turns on on-device AI with one click; Gemini is set up in the settings.
async function openSetup() {
  const s = await wrGetSettings();
  if (s.aiEngine === "gemini") chrome.runtime.openOptionsPage();
  else chrome.tabs.create({ url: chrome.runtime.getURL("src/welcome.html") });
}

// Older versions kept the Premium key in synced storage; move it to this computer only.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("src/welcome.html") });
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
