(async () => {
  const $ = (id) => document.getElementById(id);
  const s = await wrGetSettings();
  wrFillLanguages($("motherTongue"), true);
  $("dictionary").value = s.dictionary.join("\n");
  $("motherTongue").value = s.motherTongue;
  $("serverUrl").value = s.serverUrl;
  $("username").value = s.username;
  $("apiKey").value = s.apiKey;
  $("aiEngine").value = s.aiEngine;
  $("geminiKey").value = s.geminiKey;
  $("geminiModel").value = s.geminiModel;

  const showEngine = () => {
    $("deviceBox").hidden = $("aiEngine").value !== "device";
    $("geminiBox").hidden = $("aiEngine").value !== "gemini";
  };
  $("aiEngine").onchange = showEngine;
  showEngine();

  // ----- On-device AI status and one-time download -----
  async function refreshDevice() {
    if (typeof LanguageModel === "undefined") {
      $("deviceStatus").textContent = "Not available in this browser. Update Chrome, or choose the Gemini option.";
      $("deviceSetup").hidden = true;
      return;
    }
    const avail = await LanguageModel.availability().catch(() => "unavailable");
    const text = {
      available: "✓ Ready. Refine and prediction run on this computer.",
      downloadable: "Not downloaded yet.",
      downloading: "Downloading…",
      unavailable: "This computer can't run on-device AI (not enough memory, disk or graphics). Choose the Gemini option instead."
    };
    $("deviceStatus").textContent = text[avail] || avail;
    $("deviceSetup").hidden = !(avail === "downloadable" || avail === "downloading");
  }
  $("deviceSetup").onclick = async () => {
    $("deviceSetup").disabled = true;
    try {
      const session = await LanguageModel.create({
        monitor(m) {
          m.addEventListener("downloadprogress", (e) => {
            $("deviceStatus").textContent = `Downloading… ${Math.round(e.loaded * 100)}%`;
          });
        }
      });
      session.destroy();
    } catch (e) {
      $("deviceStatus").textContent = "Setup failed: " + e.message;
    }
    $("deviceSetup").disabled = false;
    refreshDevice();
  };
  refreshDevice();

  // ----- Save -----
  $("save").onclick = async () => {
    const serverUrl = ($("serverUrl").value.trim() || WR_DEFAULTS.serverUrl).replace(/\/+$/, "");
    if (!wrIsAllowedServer(serverUrl)) {
      return flash("The server must start with https:// (http:// is only allowed for localhost)");
    }
    const url = new URL(serverUrl);

    // Permissions must be requested here, while handling the click.
    const origins = [];
    if (serverUrl !== WR_DEFAULTS.serverUrl) origins.push(url.origin + "/*");
    const aiEngine = $("aiEngine").value;
    const geminiKey = $("geminiKey").value.trim();
    if (aiEngine === "gemini" && geminiKey) origins.push(WR_GEMINI_ORIGIN);
    if (origins.length && !(await chrome.permissions.request({ origins }))) {
      return flash("Permission was not granted, so settings were not saved");
    }
    if (aiEngine === "gemini" && !geminiKey) return flash("Add your Gemini API key, or choose another AI engine");

    const dictionary = [...new Set($("dictionary").value.split("\n").map((w) => w.trim()).filter(Boolean))];
    await chrome.storage.sync.set({
      dictionary,
      motherTongue: $("motherTongue").value,
      serverUrl,
      aiEngine,
      geminiModel: $("geminiModel").value.trim().replace(/[^A-Za-z0-9.\-]/g, "") || WR_DEFAULTS.geminiModel
    });
    // Keys stay on this computer only.
    await chrome.storage.local.set({
      username: $("username").value.trim(),
      apiKey: $("apiKey").value.trim(),
      geminiKey
    });
    $("serverUrl").value = serverUrl;
    flash("Saved");
  };

  function flash(text) {
    $("saved").textContent = text;
    setTimeout(() => ($("saved").textContent = ""), 3500);
  }
})();
