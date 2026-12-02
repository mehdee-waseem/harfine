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
  $("review").onclick = (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL("src/review.html") }); };
  $("options").onclick =(e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
})();
