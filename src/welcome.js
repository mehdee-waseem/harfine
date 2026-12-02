(async () => {
  const $ = (id) => document.getElementById(id);

  async function refresh() {
    const status = await wrDeviceStatus();
    $("aiStatus").textContent = WR_DEVICE_TEXT[status] || status;
    $("turnOn").hidden = !(status === "downloadable" || status === "downloading");
    $("geminiHint").hidden = !(status === "missing" || status === "unavailable");
  }

  $("turnOn").onclick = async () => {
    $("turnOn").disabled = true;
    $("bar").hidden = false;
    $("aiStatus").textContent = "Downloading… keep this tab open.";
    try {
      await wrDownloadDevice((pct) => {
        $("bar").value = pct;
        $("aiStatus").textContent = `Downloading… ${pct}% - keep this tab open.`;
      });
      await chrome.storage.sync.set({ aiEngine: "device" });
    } catch (e) {
      $("aiStatus").textContent = "Setup failed: " + e.message;
      $("turnOn").disabled = false;
      return;
    }
    $("bar").hidden = true;
    $("turnOn").disabled = false;
    refresh();
  };
  $("openSettings").onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
  refresh();
})();
