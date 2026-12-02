// Harfine content script: finds the text box you're typing in, sends its text to the
// background worker for checking, draws underlines over mistakes and shows a suggestion card.
(() => {
  if (window.__harfineLoaded) return;
  window.__harfineLoaded = true;

  const CHECK_DELAY_MS = 800;
  const MIN_CHARS = 3;
  const COLORS = { correctness: "#e5484d", clarity: "#3e63dd", style: "#8e4ec6" };
  const GROUP_LABEL = { correctness: "Correctness", clarity: "Clarity", style: "Style" };

  let settings = { enabled: true, disabledSites: [], learningMode: false, explainLang: "en" };
  const isActive = () => settings.enabled && !settings.disabledSites.includes(location.hostname);

  chrome.storage.sync.get(settings).then((s) => {
    settings = s;
    if (isActive() && isEditable(document.activeElement)) attach(document.activeElement);
  });
  chrome.storage.onChanged.addListener((changes) => {
    for (const k in changes) if (k in settings) settings[k] = changes[k].newValue;
    if (!isActive()) detach();
    else if (field) runCheck();
  });

  // ---------- UI (inside a shadow root so page CSS can't break it) ----------
  const hostEl = document.createElement("harfine-ui");
  hostEl.style.cssText = "all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;";
  // "closed" so the web page's own scripts can't reach into the card or press its buttons.
  const shadow = hostEl.attachShadow({ mode: "closed" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .ul { position: absolute; height: 2px; border-radius: 1px; pointer-events: none; }
      .hl { position: absolute; pointer-events: none; border-radius: 2px; opacity: .18; }
      .mirror { position: absolute; visibility: hidden; white-space: pre-wrap; overflow-wrap: break-word;
                overflow: hidden; top: 0; left: 0; border-color: transparent; }
      .badge { position: absolute; width: 22px; height: 22px; border-radius: 50%; display: none;
               align-items: center; justify-content: center; font: 600 11px/1 system-ui, sans-serif;
               color: #fff; cursor: pointer; box-shadow: 0 1px 4px rgba(0,0,0,.3); user-select: none; }
      .badge.ok { background: #1b2550; color: #e8b64c; font: 700 17px/1 "Urdu Typesetting", "Noto Nastaliq Urdu", serif;
                  padding-bottom: 6px; box-sizing: border-box; } .badge.bad { background: #e5484d; }
      .badge.busy { background: #8b8d98; } .badge.err { background: #f76b15; }
      .card { position: absolute; width: 300px; background: #fff; color: #1c2024; border-radius: 10px;
              box-shadow: 0 8px 28px rgba(0,0,0,.22); font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
              padding: 12px 14px; box-sizing: border-box; }
      .card[hidden] { display: none; }
      .head { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600;
              text-transform: uppercase; letter-spacing: .04em; color: #60646c; }
      .dot { width: 8px; height: 8px; border-radius: 50%; }
      .title { font-weight: 600; margin: 6px 0 2px; }
      .msg { color: #3c4048; font-size: 13px; margin-bottom: 10px; }
      .reps { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
      .rep { border: 0; border-radius: 6px; padding: 5px 10px; font: 600 14px system-ui, sans-serif;
             color: #fff; cursor: pointer; }
      .rep:hover { filter: brightness(1.1); }
      .rep.empty { background: #e0e1e6 !important; color: #1c2024; }
      .foot { display: flex; gap: 14px; border-top: 1px solid #e8e8ec; padding-top: 8px; }
      .link { background: none; border: 0; padding: 0; color: #60646c; font: 13px system-ui, sans-serif; cursor: pointer; }
      .link:hover { color: #1c2024; text-decoration: underline; }
      .explain { background: #fbf4e2; border-left: 3px solid #e8b64c; border-radius: 4px; padding: 6px 8px;
                 font-size: 13px; color: #1c2024; margin: -4px 0 10px; }
      .explain .link { font-size: 12px; }
      .explain-label { font-size: 11px; font-weight: 600; color: #9a6a00; text-transform: uppercase;
                       letter-spacing: .04em; display: block; margin-bottom: 2px; }
      @media (prefers-color-scheme: dark) {
        .card { background: #212225; color: #edeef0; }
        .msg { color: #b0b4ba; } .head, .link { color: #9ba0a8; } .link:hover { color: #edeef0; }
        .foot { border-color: #363a3f; } .rep.empty { background: #363a3f !important; color: #edeef0; }
        .explain { background: #262b45; color: #edeef0; } .explain-label { color: #e8b64c; }
      }
    </style>
    <div class="layer"></div>
    <div class="mirror"></div>
    <div class="badge" title="Harfine"></div>
    <div class="card" hidden></div>`;
  const layer = shadow.querySelector(".layer");
  const mirror = shadow.querySelector(".mirror");
  const badge = shadow.querySelector(".badge");
  const card = shadow.querySelector(".card");

  // ---------- State ----------
  let field = null;       // the textarea / contenteditable being checked
  let matches = [];       // issues, offsets valid for `curText`
  let curText = "";
  let textLang = "";      // language LanguageTool detected, e.g. "fr"
  let drawn = [];         // [{m, rects}] in viewport coords, for hover hit-testing
  let checkTimer = 0, seq = 0, renderQueued = false, hideTimer = 0, cardMatch = null;
  const ignored = new Set();
  let observer = null, resizeObs = null;

  // ---------- Field detection ----------
  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.getAttribute("spellcheck") === "false") return false; // code editors etc.
    if (el.getAttribute("data-gramm") === "false" || el.getAttribute("data-harfine") === "false") return false;
    if (el.tagName === "TEXTAREA") return !el.readOnly && !el.disabled;
    return el.isContentEditable;
  }
  function editingRoot(el) {
    if (el.tagName !== "TEXTAREA") while (el.parentElement && el.parentElement.isContentEditable) el = el.parentElement;
    return el;
  }
  const isTA = () => field && field.tagName === "TEXTAREA";

  // ---------- Text model ----------
  const BLOCK = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|TR|UL|OL|TABLE|SECTION|ARTICLE|HEADER|FOOTER)$/;
  function ceModel(root) {
    let text = "";
    const segs = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 3) { segs.push({ node: n, start: text.length }); text += n.data; }
      else if (n.tagName === "BR") text += "\n";
      else if (BLOCK.test(n.tagName) && text && !text.endsWith("\n")) text += "\n";
    }
    return { text, segs };
  }
  const getText = () => (isTA() ? field.value : ceModel(field).text);

  function locate(segs, off, isEnd) {
    for (const s of segs) {
      const len = s.node.data.length;
      if (off >= s.start && (off < s.start + len || (isEnd && off === s.start + len))) return [s.node, off - s.start];
    }
    return null;
  }
  function ceRange(model, start, end) {
    const a = locate(model.segs, start, false), b = locate(model.segs, end, true);
    if (!a || !b) return null;
    const r = document.createRange();
    r.setStart(a[0], a[1]);
    r.setEnd(b[0], b[1]);
    return r;
  }

  // Rects (viewport coords) for every match, computed in one layout pass.
  function rectsForMatches() {
    if (isTA()) {
      const cs = getComputedStyle(field);
      for (const p of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight",
        "textTransform", "wordSpacing", "textIndent", "tabSize", "direction", "textAlign",
        "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
        "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderStyle"]) {
        mirror.style[p] = cs[p];
      }
      const r = field.getBoundingClientRect();
      mirror.style.boxSizing = "content-box";
      mirror.style.width = field.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + "px";
      mirror.style.left = r.left + scrollX + "px";
      mirror.style.top = r.top + scrollY + "px";
      mirror.textContent = field.value + "​";
      const node = mirror.firstChild;
      const dx = -field.scrollLeft, dy = -field.scrollTop;
      return matches.map((m) => {
        const range = document.createRange();
        range.setStart(node, Math.min(m.offset, node.length));
        range.setEnd(node, Math.min(m.offset + m.length, node.length));
        return [...range.getClientRects()].map((q) => new DOMRect(q.left + dx, q.top + dy, q.width, q.height));
      });
    }
    const model = ceModel(field);
    return matches.map((m) => {
      const range = ceRange(model, m.offset, m.offset + m.length);
      return range ? [...range.getClientRects()] : [];
    });
  }

  // Many non-English rules are "uncategorized", so fall back to the rule category to tell
  // real errors (red) from style advice (blue) and formatting tips (purple).
  const CLARITY_CATS = ["STYLE", "REDUNDANCY", "PLAIN_ENGLISH", "REPETITIONS_STYLE", "CREATIVE_WRITING", "COLLOQUIALISMS", "REGIONALISMS"];
  const groupOf = (m) =>
    ["style", "register", "locale-violation"].includes(m.issueType) || CLARITY_CATS.includes(m.categoryId)
      ? "clarity"
      : m.categoryId === "TYPOGRAPHY" ? "style" : "correctness";

  // ---------- Rendering ----------
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; render(); });
  }

  function render() {
    layer.textContent = "";
    drawn = [];
    if (!field || !field.isConnected) { badge.style.display = "none"; return; }
    const box = field.getBoundingClientRect();
    const all = rectsForMatches();
    matches.forEach((m, i) => {
      const color = COLORS[groupOf(m)];
      const visible = [];
      for (const q of all[i]) {
        // clip to the field's box so underlines don't spill outside a scrolled text area
        const left = Math.max(q.left, box.left), right = Math.min(q.right, box.right);
        const top = Math.max(q.top, box.top), bottom = Math.min(q.bottom, box.bottom);
        if (right <= left || bottom <= top || q.width === 0) continue;
        visible.push(q);
        const u = document.createElement("div");
        u.className = "ul";
        u.style.cssText = `left:${left + scrollX}px;top:${q.bottom - 2 + scrollY}px;width:${right - left}px;background:${color}`;
        layer.appendChild(u);
        if (cardMatch === m) {
          const h = document.createElement("div");
          h.className = "hl";
          h.style.cssText = `left:${left + scrollX}px;top:${top + scrollY}px;width:${right - left}px;height:${bottom - top}px;background:${color}`;
          layer.appendChild(h);
        }
      }
      drawn.push({ m, rects: visible });
    });
    badge.style.display = box.width > 60 && box.height > 20 ? "flex" : "none";
    badge.style.left = box.right - 30 + scrollX + "px";
    badge.style.top = box.bottom - 30 + scrollY + "px";
  }

  function setBadge(state, text, title) {
    badge.className = "badge " + state;
    badge.textContent = text;
    badge.title = title;
  }
  function updateBadge() {
    const n = matches.length;
    if (n) setBadge("bad", n > 99 ? "99+" : String(n), `Harfine: ${n} issue${n > 1 ? "s" : ""}`);
    else setBadge("ok", "ح", "Harfine: no issues found"); // the ح logo letter
    try { chrome.runtime.sendMessage({ type: "count", count: n }); } catch {}
  }

  // ---------- Checking ----------
  // Keep underlines aligned while typing: shift matches after the edit, drop ones it touched.
  function onChange() {
    if (!field) return;
    const next = getText();
    if (next === curText) return;
    let p = 0;
    const max = Math.min(next.length, curText.length);
    while (p < max && next[p] === curText[p]) p++;
    let s = 0;
    while (s < max - p && next[next.length - 1 - s] === curText[curText.length - 1 - s]) s++;
    const oldEnd = curText.length - s, delta = next.length - curText.length;
    matches = matches.filter((m) => m.offset + m.length <= p || m.offset >= oldEnd);
    for (const m of matches) if (m.offset >= oldEnd) m.offset += delta;
    curText = next;
    hideCard();
    scheduleRender();
    clearTimeout(checkTimer);
    checkTimer = setTimeout(runCheck, CHECK_DELAY_MS);
  }

  const ignoreKey = (m, text) => m.ruleId + "|" + text.substr(m.offset, m.length);

  async function runCheck() {
    if (!field || !isActive()) return;
    const text = getText();
    curText = text;
    if (text.trim().length < MIN_CHARS) { matches = []; updateBadge(); scheduleRender(); return; }
    const my = ++seq;
    setBadge("busy", "…", "Harfine: checking…");
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: "check", text });
    } catch {
      setBadge("err", "!", "Harfine was updated - reload this page.");
      return;
    }
    if (my !== seq || !field || getText() !== text) return; // stale result
    if (!res || !res.ok) { setBadge("err", "!", "Harfine: " + (res ? res.error : "no response")); return; }
    matches = res.matches.filter((m) => !ignored.has(ignoreKey(m, text)));
    textLang = (res.languageCode || "").split("-")[0];
    updateBadge();
    scheduleRender();
  }

  // ---------- Attach / detach ----------
  function attach(el) {
    el = editingRoot(el);
    if (field === el) return;
    detach();
    field = el;
    if (!hostEl.isConnected) document.documentElement.appendChild(hostEl);
    curText = getText();
    matches = [];
    field.addEventListener("input", onChange);
    field.addEventListener("scroll", scheduleRender);
    if (!isTA()) {
      observer = new MutationObserver(onChange);
      observer.observe(field, { childList: true, subtree: true, characterData: true });
    }
    resizeObs = new ResizeObserver(scheduleRender);
    resizeObs.observe(field);
    runCheck();
  }

  function detach() {
    if (!field) return;
    field.removeEventListener("input", onChange);
    field.removeEventListener("scroll", scheduleRender);
    observer?.disconnect();
    resizeObs?.disconnect();
    observer = resizeObs = null;
    field = null;
    matches = [];
    clearTimeout(checkTimer);
    seq++;
    hideCard();
    render();
    try { chrome.runtime.sendMessage({ type: "count", count: 0 }); } catch {}
  }

  document.addEventListener("focusin", (e) => {
    const el = e.composedPath()[0];
    if (isActive() && isEditable(el) && !hostEl.contains(el)) attach(el);
  }, true);
  addEventListener("scroll", scheduleRender, { capture: true, passive: true });
  addEventListener("resize", scheduleRender, { passive: true });

  // ---------- Suggestion card ----------
  function hit(x, y) {
    for (const d of drawn)
      for (const q of d.rects) if (x >= q.left && x <= q.right && y >= q.top - 2 && y <= q.bottom + 2) return d;
    return null;
  }

  document.addEventListener("mousemove", (e) => {
    if (!field || !drawn.length) return;
    if (e.composedPath().includes(card)) { clearTimeout(hideTimer); return; }
    const d = hit(e.clientX, e.clientY);
    if (d) {
      clearTimeout(hideTimer);
      if (cardMatch !== d.m) showCard(d.m, d.rects[0]);
    } else if (cardMatch) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hideCard, 350);
    }
  }, { passive: true });

  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideCard(); }, true);

  // Only real clicks by the user count; clicks faked by page scripts are ignored.
  function onTrustedClick(node, fn) {
    node.addEventListener("click", (e) => { if (e.isTrusted) fn(e); });
  }

  // Links must be ordinary web addresses (never javascript: or data:).
  function safeLink(text, href) {
    const a = el("a", "link", text);
    try {
      const u = new URL(href);
      if (u.protocol !== "https:" && u.protocol !== "http:") return null;
      a.href = u.href;
    } catch {
      return null;
    }
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function showCard(m, anchor) {
    cardMatch = m;
    const group = groupOf(m), color = COLORS[group];
    const original = curText.substr(m.offset, m.length);
    card.textContent = "";

    const head = el("div", "head");
    const dot = el("span", "dot");
    dot.style.background = color;
    head.append(dot, GROUP_LABEL[group]);
    card.append(head, el("div", "title", m.shortMessage || m.category), el("div", "msg", m.message));
    if (settings.learningMode && textLang && textLang !== settings.explainLang) card.append(explainBlock(m));

    if (m.replacements.length) {
      const reps = el("div", "reps");
      for (const r of m.replacements) {
        const b = el("button", "rep" + (r ? "" : " empty"), r || "Remove “" + original + "”");
        b.style.background = color;
        onTrustedClick(b, () => applyFix(m, r));
        reps.append(b);
      }
      card.append(reps);
    }

    const foot = el("div", "foot");
    const ign = el("button", "link", "Ignore");
    onTrustedClick(ign, () => {
      ignored.add(ignoreKey(m, curText));
      removeMatch(m);
    });
    foot.append(ign);
    const more = m.url && safeLink("Learn more", m.url);
    if (more) foot.append(more);
    if (m.issueType === "misspelling") {
      const add = el("button", "link", "Add “" + original + "” to dictionary");
      onTrustedClick(add, () => {
        chrome.runtime.sendMessage({ type: "addWord", word: original });
        matches = matches.filter((x) => !(x.issueType === "misspelling" && curText.substr(x.offset, x.length) === original));
        hideCard();
        updateBadge();
      });
      foot.append(add);
    }
    card.append(foot);

    card.hidden = false;
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let left = Math.min(anchor.left, innerWidth - cw - 8);
    let top = anchor.bottom + 6;
    if (top + ch > innerHeight - 8) top = anchor.top - ch - 6;
    card.style.left = Math.max(8, left) + scrollX + "px";
    card.style.top = Math.max(8, top) + scrollY + "px";
    scheduleRender();
  }

  // ---------- Learning mode: explanation in your own language ----------
  // Uses the browser's built-in, on-device Translator (Chrome 138+), so nothing extra leaves your computer.
  const LANG_NAMES = { en: "English", ur: "Urdu", ar: "Arabic", fr: "French", es: "Spanish", de: "German" };
  const translations = new Map();
  const translators = new Map();

  async function translate(text, from, to, userClicked) {
    const key = from + ">" + to + ":" + text;
    if (translations.has(key)) return translations.get(key);
    let t = translators.get(from + ">" + to);
    if (!t) {
      const avail = await Promise.race([
        self.Translator.availability({ sourceLanguage: from, targetLanguage: to }),
        new Promise((r) => setTimeout(() => r("unavailable"), 4000))
      ]);
      if (avail === "unavailable") throw new Error("unavailable");
      if (avail !== "available" && !userClicked) throw new Error("needs-download");
      t = await self.Translator.create({ sourceLanguage: from, targetLanguage: to });
      translators.set(from + ">" + to, t);
    }
    const out = await t.translate(text);
    translations.set(key, out);
    return out;
  }

  function explainBlock(m) {
    const to = settings.explainLang, langName = LANG_NAMES[to] || to;
    const box = el("div", "explain");
    box.append(el("span", "explain-label", "In " + langName));
    const body = el("div", null, "…");
    box.append(body);
    if (to === "ur" || to === "ar") body.dir = "rtl";
    // Fallback: open the explanation (the rule text, not what you wrote) in Google Translate.
    const fallback = () => {
      body.textContent = "";
      const q = new URLSearchParams({ op: "translate", sl: textLang, tl: to, text: m.message });
      body.append(safeLink("Translate this explanation ↗", "https://translate.google.com/?" + q));
    };
    if (!("Translator" in self)) { fallback(); return box; }
    const run = (clicked) =>
      translate(m.message, textLang, to, clicked)
        .then((txt) => { if (cardMatch === m) body.textContent = txt; })
        .catch((e) => {
          if (cardMatch !== m) return;
          if (e.message === "needs-download") {
            body.textContent = "";
            const b = el("button", "link", "Show in " + langName + " (one-time download)");
            onTrustedClick(b, () => { body.textContent = "Downloading…"; run(true); });
            body.append(b);
          } else {
            fallback();
          }
        });
    run(false);
    return box;
  }

  function recordMistake(m, fix) {
    if (!settings.learningMode) return;
    const a = Math.max(0, m.offset - 60), b = Math.min(curText.length, m.offset + m.length + 60);
    try {
      chrome.runtime.sendMessage({
        type: "learn",
        entry: {
          ruleId: m.ruleId,
          category: m.category,
          issueType: m.issueType,
          message: m.message,
          url: m.url,
          lang: textLang,
          original: curText.substr(m.offset, m.length),
          fix,
          // context around the mistake, trimmed to whole words
          before: curText.slice(a, m.offset).replace(/\s+/g, " ").replace(a > 0 ? /^\S*\s/ : /^/, ""),
          after: curText.slice(m.offset + m.length, b).replace(/\s+/g, " ").replace(b < curText.length ? /\s\S*$/ : /$/, "")
        }
      });
    } catch {}
  }

  function hideCard() {
    if (!cardMatch) return;
    cardMatch = null;
    card.hidden = true;
    card.textContent = "";
    scheduleRender();
  }

  function removeMatch(m) {
    matches = matches.filter((x) => x !== m);
    hideCard();
    updateBadge();
  }

  // Keep focus in the text box when the card is clicked.
  card.addEventListener("mousedown", (e) => e.preventDefault());
  badge.addEventListener("mousedown", (e) => e.preventDefault());
  onTrustedClick(badge, () => runCheck());

  // Replace the text through the browser's editing commands so undo (Ctrl+Z) still works
  // and rich editors (Gmail, Docs-like editors, React inputs) notice the change.
  function applyFix(m, value) {
    const start = m.offset, end = m.offset + m.length;
    if (!field || !matches.includes(m)) return; // stale card
    if (getText().substr(start, m.length) !== curText.substr(start, m.length)) { removeMatch(m); return; }
    recordMistake(m, value);
    removeMatch(m);
    field.focus();
    const cmd = () => (value ? document.execCommand("insertText", false, value) : document.execCommand("delete"));
    if (isTA()) {
      field.setSelectionRange(start, end);
      if (!cmd()) {
        field.setRangeText(value, start, end, "end");
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
    } else {
      const range = ceRange(ceModel(field), start, end);
      if (!range) return;
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      if (!cmd()) {
        range.deleteContents();
        if (value) range.insertNode(document.createTextNode(value));
        field.dispatchEvent(new InputEvent("input", { bubbles: true }));
      }
    }
    onChange();
  }
})();
