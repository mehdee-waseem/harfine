(async () => {
  const MASTERED = 3; // correct answers in a row before a mistake counts as learned
  const $ = (id) => document.getElementById(id);
  const langName = (code) => (WR_LANGUAGES.find(([c]) => c.split("-")[0] === code) || [code, code || "Unknown"])[1];
  let mistakes = (await chrome.storage.local.get("mistakes")).mistakes || {};
  let current = null;

  const langs = [...new Set(Object.values(mistakes).map((m) => m.lang))];
  for (const l of langs) $("lang").add(new Option(langName(l), l));
  if (langs.includes("fr")) $("lang").value = "fr";
  $("lang").onchange = () => { current = null; render(); };

  const save = () => chrome.storage.local.set({ mistakes });
  const visible = () => Object.entries(mistakes).filter(([, m]) => !$("lang").value || m.lang === $("lang").value);

  function h(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) k.startsWith("on") ? (n[k] = v) : n.setAttribute(k, v);
    n.append(...kids.filter((k) => k != null));
    return n;
  }

  function render() {
    const list = visible();
    const root = $("content");
    root.textContent = "";
    if (!list.length) {
      root.append(h("p", { class: "empty" },
        "No mistakes saved yet. Turn on Learning mode in the WriteRight popup, write something, and accept a few fixes."));
      return;
    }

    const total = list.reduce((s, [, m]) => s + m.count, 0);
    const learned = list.filter(([, m]) => m.streak >= MASTERED).length;
    root.append(h("div", { class: "stats" },
      h("div", { class: "stat" }, h("b", {}, String(total)), h("span", {}, "fixes accepted")),
      h("div", { class: "stat" }, h("b", {}, String(list.length)), h("span", {}, "different mistakes")),
      h("div", { class: "stat" }, h("b", {}, `${learned} / ${list.length}`), h("span", {}, "learned through practice"))));

    // Weak points: which kinds of mistakes come up most.
    const byCat = {};
    for (const [, m] of list) byCat[m.category] = (byCat[m.category] || 0) + m.count;
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 6);
    root.append(h("h2", {}, "Your weak points"));
    for (const [name, n] of cats) {
      root.append(h("div", { class: "bar" },
        h("span", { class: "name", title: name }, name),
        h("span", { class: "track" }, h("span", { class: "fill", style: `display:block;width:${(n / cats[0][1]) * 100}%` })),
        h("span", { class: "n" }, String(n))));
    }

    root.append(h("h2", {}, "Practice"), practiceBox(list));

    root.append(h("h2", {}, "All saved mistakes"));
    const rows = list.sort((a, b) => b[1].count - a[1].count).map(([key, m]) =>
      h("tr", {},
        h("td", {}, h("span", { class: "wrong" }, m.original || "∅"), " → ", h("span", { class: "fix" }, m.fix || "(remove)"),
          m.streak >= MASTERED ? h("div", { class: "mastered" }, "LEARNED") : null),
        h("td", {}, m.message, /^https?:\/\//.test(m.url) ? h("div", {}, h("a", { href: m.url, target: "_blank", rel: "noopener" }, "Learn more")) : null),
        h("td", {}, String(m.count) + "×"),
        h("td", {}, h("button", { class: "secondary", onclick: () => { delete mistakes[key]; save(); render(); } }, "Delete"))));
    root.append(h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Mistake"), h("th", {}, "Rule"), h("th", {}, "Times"), h("th", {}))),
      h("tbody", {}, ...rows)));
    root.append(h("p", {}, h("button", { class: "secondary", onclick: clearAll }, "Clear all saved mistakes")));
  }

  function pick(list) {
    const pool = list.filter(([, m]) => m.fix && m.streak < MASTERED);
    if (!pool.length) return null;
    // Mistakes you make more often come up more often.
    let r = Math.random() * pool.reduce((s, [, m]) => s + m.count, 0);
    for (const e of pool) if ((r -= e[1].count) <= 0) return e;
    return pool[0];
  }

  function practiceBox(list) {
    if (!current || !mistakes[current[0]]) current = pick(list);
    const box = h("div", { class: "practice" });
    if (!current) {
      box.append(h("p", {}, "Nothing left to practise - every saved mistake is learned. Well done!"));
      return box;
    }
    const [key, m] = current;
    const input = h("input", { type: "text", placeholder: "Type the correct version", autocomplete: "off", spellcheck: "false", lang: m.lang });
    const result = h("div", { class: "result" });
    const next = h("button", { class: "secondary", onclick: () => { current = pick(visible()); render(); } }, "Next");
    const check = h("button", {
      onclick: () => {
        const ok = input.value.trim().toLowerCase() === m.fix.trim().toLowerCase();
        m.streak = ok ? (m.streak || 0) + 1 : 0;
        save();
        result.className = "result " + (ok ? "good" : "bad");
        result.textContent = ok
          ? `Correct! (${Math.min(m.streak, MASTERED)}/${MASTERED} towards learned)`
          : `Not quite. The answer is “${m.fix}”.`;
        result.append(h("div", { class: "rule" }, m.message));
        check.disabled = true;
        next.focus();
      }
    }, "Check");
    input.onkeydown = (e) => { if (e.key === "Enter" && !check.disabled) check.click(); };

    box.append(
      h("div", { class: "hint" }, "Fix the crossed-out part:"),
      h("div", { class: "sentence", lang: m.lang }, "…" + m.before, h("span", { class: "wrong" }, m.original), m.after + "…"),
      h("div", { class: "answer-row" }, input, check, next),
      result);
    setTimeout(() => input.focus());
    return box;
  }

  function clearAll() {
    if (!confirm("Delete every saved mistake? This can't be undone.")) return;
    const l = $("lang").value;
    for (const [k, m] of Object.entries(mistakes)) if (!l || m.lang === l) delete mistakes[k];
    save();
    render();
  }

  render();
})();
