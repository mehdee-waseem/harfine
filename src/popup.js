(async () => {
  const $ = (id) => document.getElementById(id);
  const s = await wrGetSettings();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = "";
  try { host = new URL(tab.url).hostname; } catch {}

  wrFillLanguages($("language"));
  $("enabled").checked = s.enabled;
  $("picky").checked = s.picky;
  $("language").value = s.language;
  if (host) $("site").textContent = host;
  $("siteEnabled").checked = !s.disabledSites.includes(host);
  $("siteEnabled").disabled = !host;

  $("enabled").onchange = (e) => chrome.storage.sync.set({ enabled: e.target.checked });
  $("picky").onchange = (e) => chrome.storage.sync.set({ picky: e.target.checked });
  $("language").onchange = (e) => chrome.storage.sync.set({ language: e.target.value });
  $("siteEnabled").onchange = async (e) => {
    const { disabledSites } = await wrGetSettings();
    const set = new Set(disabledSites);
    e.target.checked ? set.delete(host) : set.add(host);
    chrome.storage.sync.set({ disabledSites: [...set] });
  };
  $("learningMode").checked = s.learningMode;
  $("explainLang").value = s.explainLang;
  $("explainRow").hidden = !s.learningMode;
  $("learningMode").onchange = (e) => {
    chrome.storage.sync.set({ learningMode: e.target.checked });
    $("explainRow").hidden = !e.target.checked;
  };
  $("explainLang").onchange = (e) => chrome.storage.sync.set({ explainLang: e.target.value });
  for (const k of ["refineEnabled", "predictEnabled"]) {
    $(k).checked = s[k];
    $(k).onchange = (e) => chrome.storage.sync.set({ [k]: e.target.checked });
  }
  // Tell the user when the AI features can't work yet.
  let aiProblem = "";
  if (s.aiEngine === "off") aiProblem = "AI features are off.";
  else if (s.aiEngine === "gemini" && !s.geminiKey) aiProblem = "Add your Gemini key to use AI features.";
  else if (s.aiEngine === "device") {
    const avail = typeof LanguageModel === "undefined" ? "unavailable" : await LanguageModel.availability().catch(() => "unavailable");
    if (avail !== "available") aiProblem = "On-device AI isn't set up yet.";
  }
  if (aiProblem) {
    $("aiHint").hidden = false;
    $("aiHint").textContent = aiProblem + " ";
    const a = document.createElement("a");
    a.href = "#";
    a.textContent = "Set up AI";
    a.onclick = (e) => { e.preventDefault(); chrome.runtime.sendMessage({ type: "openSetup" }); };
    $("aiHint").append(a);
  }
  $("review").onclick = (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL("src/review.html") }); };
  $("options").onclick =(e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
})();
