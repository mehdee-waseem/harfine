// Minimal stand-in for the extension APIs so the pages can be tried in a normal browser tab.
// Settings and saved mistakes live in localStorage.
(() => {
  const read = (k) => JSON.parse(localStorage.getItem(k) || "{}");
  const write = (k, v) => localStorage.setItem(k, JSON.stringify({ ...read(k), ...v }));
  const area = (name) => ({
    get: async (d) => {
      const all = read(name);
      if (typeof d === "string") return d in all ? { [d]: all[d] } : {};
      return { ...d, ...all };
    },
    set: async (v) => write(name, v)
  });

  window.chrome = {
    storage: { sync: area("wr-sync"), local: area("wr-local"), onChanged: { addListener() {} } },
    runtime: {
      getURL: (p) => "../" + p,
      async sendMessage(msg) {
        if (msg.type === "learn") {
          const mistakes = (await chrome.storage.local.get("mistakes")).mistakes || {};
          const key = msg.entry.ruleId + "|" + msg.entry.original.toLowerCase();
          mistakes[key] = { ...msg.entry, count: (mistakes[key]?.count || 0) + 1, streak: 0, lastSeen: Date.now() };
          await chrome.storage.local.set({ mistakes });
          return { ok: true };
        }
        // Stand-in AI so the Refine and prediction UI can be tried without a model.
        if (msg.type === "ai") {
          await new Promise((r) => setTimeout(r, 300));
          if (msg.kind === "refine") {
            if (msg.style === "shorter") return { ok: true, text: "She bought an apple at school." };
            if (msg.style === "formal") return { ok: true, text: "Yesterday, she attended school and purchased an apple." };
            return { ok: true, text: "She went to school yesterday and bought an apple." };
          }
          return { ok: true, text: "and it was a lovely day" };
        }
        if (msg.type !== "check") return { ok: true };
        const res = await fetch("https://api.languagetool.org/v2/check", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ text: msg.text, language: "auto" })
        });
        const data = await res.json();
        return {
          ok: true,
          languageCode: data.language.code,
          matches: data.matches.map((m) => ({
            offset: m.offset, length: m.length, message: m.message,
            shortMessage: m.shortMessage || m.rule.category.name,
            replacements: m.replacements.slice(0, 5).map((r) => r.value),
            ruleId: m.rule.id, issueType: m.rule.issueType, category: m.rule.category.name, categoryId: m.rule.category.id,
            url: m.rule.urls?.[0]?.value || ""
          }))
        };
      }
    }
  };
})();
