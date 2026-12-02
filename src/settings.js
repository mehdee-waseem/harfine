// Shared defaults. Loaded by background, popup and options pages.
// (The content script keeps its own copy because content scripts can't import modules.)
const WR_DEFAULTS = {
  enabled: true,
  disabledSites: [],
  language: "auto",
  motherTongue: "",
  picky: false,
  serverUrl: "https://api.languagetool.org",
  dictionary: [],
  learningMode: false,
  explainLang: "en",
  aiEngine: "device",          // "device" (Chrome's on-device AI), "gemini" (your API key) or "off"
  refineEnabled: true,
  predictEnabled: true,
  geminiModel: "gemini-flash-lite-latest"
};

// Secrets stay in local storage on this computer: never synced to your Google account.
const WR_SECRET_DEFAULTS = { username: "", apiKey: "", geminiKey: "" };
const WR_GEMINI_ORIGIN = "https://generativelanguage.googleapis.com/*";

async function wrGetSettings() {
  const [s, secrets] = await Promise.all([
    chrome.storage.sync.get(WR_DEFAULTS),
    chrome.storage.local.get(WR_SECRET_DEFAULTS)
  ]);
  return { ...s, ...secrets };
}

// Text is only ever sent over HTTPS, except to a checker running on this computer.
function wrIsAllowedServer(value) {
  let u;
  try { u = new URL(value); } catch { return false; }
  if (u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname);
}
