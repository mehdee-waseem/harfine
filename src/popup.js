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
  $("options").onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
})();
