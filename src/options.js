(async () => {
  const $ = (id) => document.getElementById(id);
  const s = await wrGetSettings();
  wrFillLanguages($("motherTongue"), true);
  $("dictionary").value = s.dictionary.join("\n");
  $("motherTongue").value = s.motherTongue;
  $("serverUrl").value = s.serverUrl;
  $("username").value = s.username;
  $("apiKey").value = s.apiKey;

  $("save").onclick = async () => {
    const serverUrl = ($("serverUrl").value.trim() || WR_DEFAULTS.serverUrl).replace(/\/+$/, "");
    if (!wrIsAllowedServer(serverUrl)) {
      return flash("The server must start with https:// (http:// is only allowed for localhost)");
    }
    const url = new URL(serverUrl);

    // A custom server needs permission to be contacted by the extension.
    if (serverUrl !== WR_DEFAULTS.serverUrl) {
      const ok = await chrome.permissions.request({ origins: [url.origin + "/*"] });
      if (!ok) return flash("Permission for that server was not granted");
    }

    const dictionary = [...new Set($("dictionary").value.split("\n").map((w) => w.trim()).filter(Boolean))];
    await chrome.storage.sync.set({ dictionary, motherTongue: $("motherTongue").value, serverUrl });
    // Account details stay on this computer only.
    await chrome.storage.local.set({ username: $("username").value.trim(), apiKey: $("apiKey").value.trim() });
    $("serverUrl").value = serverUrl;
    flash("Saved");
  };

  function flash(text) {
    $("saved").textContent = text;
    setTimeout(() => ($("saved").textContent = ""), 3500);
  }
})();
