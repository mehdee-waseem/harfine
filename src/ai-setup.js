// Shared by the welcome and settings pages: check and download Chrome's on-device AI (Gemini Nano).
const WR_DEVICE_TEXT = {
  missing: "Not available in this browser. Update Chrome, or use the Gemini option in Harfine settings.",
  available: "✓ Ready. Refine and prediction run on this computer.",
  downloadable: "Not downloaded yet.",
  downloading: "Downloading…",
  unavailable: "This computer can't run on-device AI (not enough memory, disk or graphics). Use the Gemini option in Harfine settings instead."
};

async function wrDeviceStatus() {
  if (typeof LanguageModel === "undefined") return "missing";
  return LanguageModel.availability().catch(() => "unavailable");
}

// Must be called from a click: Chrome only starts the download after a user action.
async function wrDownloadDevice(onProgress) {
  const session = await LanguageModel.create({
    monitor(m) {
      m.addEventListener("downloadprogress", (e) => onProgress(Math.round(e.loaded * 100)));
    }
  });
  session.destroy();
}
