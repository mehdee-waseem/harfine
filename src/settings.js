// Shared defaults. Loaded by background, popup and options pages.
// (The content script keeps its own copy because content scripts can't import modules.)
const WR_DEFAULTS = {
  enabled: true,
  disabledSites: [],
  language: "auto",
  motherTongue: "",
  picky: false,
  serverUrl: "https://api.languagetool.org",
  username: "",
  apiKey: "",
  dictionary: []
};

function wrGetSettings() {
  return chrome.storage.sync.get(WR_DEFAULTS);
}
