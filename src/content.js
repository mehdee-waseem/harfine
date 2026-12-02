// Harfine content script: finds the text box you're typing in, sends its text to the
// background worker for checking, draws underlines over mistakes and shows a suggestion card.
(() => {
  if (window.__harfineLoaded) return;
  window.__harfineLoaded = true;

  const CHECK_DELAY_MS = 800;
  const MIN_CHARS = 3;
  const COLORS = { correctness: "#e5484d", clarity: "#e09b00", style: "#8e4ec6" };
  const GROUP_LABEL = { correctness: "Correctness", clarity: "Clarity", style: "Style" };

  let settings = {
    enabled: true, disabledSites: [], learningMode: false, explainLang: "en",
    aiEngine: "device", refineEnabled: true, predictEnabled: true
  };
  const isActive = () => settings.enabled && !settings.disabledSites.includes(location.hostname);
  const aiOn = () => settings.aiEngine !== "off";
  const wordCount = (t) => (t.match(/\S+/g) || []).length;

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
  // Built with DOM calls, not innerHTML: sites with strict security policies (Gmail's
  // Trusted Types) refuse innerHTML, which used to stop Harfine from starting there.
  const css = `
      :host { all: initial; }
      .ul { position: absolute; height: 2px; border-radius: 1px; pointer-events: none; }
      .hl { position: absolute; pointer-events: none; border-radius: 2px; opacity: .18; }
      .mirror { position: absolute; visibility: hidden; white-space: pre-wrap; overflow-wrap: break-word;
                overflow: hidden; top: 0; left: 0; border-color: transparent; }
      .badge { position: absolute; width: 22px; height: 22px; border-radius: 50%; display: none;
               align-items: center; justify-content: center; font: 600 11px/1 system-ui, sans-serif;
               color: #fff; cursor: pointer; box-shadow: 0 1px 4px rgba(0,0,0,.3); user-select: none; }
      .badge.ok { background: #0b0d0c; color: #22a04b; font: 700 17px/1 "Urdu Typesetting", "Noto Nastaliq Urdu", serif;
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
      .explain { background: #ecf7ef; border-left: 3px solid #22a04b; border-radius: 4px; padding: 6px 8px;
                 font-size: 13px; color: #1c2024; margin: -4px 0 10px; }
      .explain .link { font-size: 12px; }
      .explain-label { font-size: 11px; font-weight: 600; color: #17803a; text-transform: uppercase;
                       letter-spacing: .04em; display: block; margin-bottom: 2px; }
      @media (prefers-color-scheme: dark) {
        .card { background: #212225; color: #edeef0; }
        .msg { color: #b0b4ba; } .head, .link { color: #9ba0a8; } .link:hover { color: #edeef0; }
        .foot { border-color: #363a3f; } .rep.empty { background: #363a3f !important; color: #edeef0; }
        .explain { background: #13261a; color: #edeef0; } .explain-label { color: #22a04b; }
      }
      .refine { position: absolute; height: 22px; padding: 0 9px 0 8px; border-radius: 11px; display: none;
                align-items: center; gap: 4px; background: #fff; color: #17803a; border: 1px solid #cfe6d6;
                font: 600 12px/1 system-ui, sans-serif; cursor: pointer; box-shadow: 0 1px 4px rgba(0,0,0,.18);
                user-select: none; box-sizing: border-box; white-space: nowrap; }
      .refine:hover { background: #ecf7ef; }
      .ref-old { color: #60646c; font-size: 13px; text-decoration: line-through; margin: 6px 0; }
      .ref-new { color: #1c2024; font-size: 14px; margin: 6px 0 12px; font-weight: 500; }
      .busy-text { color: #60646c; font-size: 13px; margin: 8px 0 12px; }
      .rep.ghost-btn { background: transparent !important; color: inherit; border: 1px solid #c9ccd1; }
      .styles { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0 4px; }
      .chip { border: 1px solid #cfe6d6; background: transparent; color: #17803a; border-radius: 11px;
              padding: 2px 9px; font: 600 12px system-ui, sans-serif; cursor: pointer; }
      .chip:hover { background: #ecf7ef; }
      .chip.on { background: #17803a; border-color: #17803a; color: #fff; }
      .ghost { position: absolute; pointer-events: none; color: #9aa0a6; white-space: pre; overflow: hidden; }
      .ghost .tab { display: inline-block; margin-left: 6px; padding: 0 4px; border: 1px solid #c9ccd1;
                    border-radius: 3px; font: 600 10px/14px system-ui, sans-serif; color: #8b8d98;
                    vertical-align: middle; }
      @media (prefers-color-scheme: dark) {
        .ref-old { color: #9ba0a8; } .ref-new { color: #edeef0; }
        .refine { background: #0b0d0c; border-color: #2a302c; color: #22a04b; } .refine:hover { background: #13261a; }
        .chip { border-color: #2a302c; color: #22a04b; } .chip:hover { background: #13261a; }
        .chip.on { background: #22a04b; border-color: #22a04b; color: #0b0d0c; }
      }`;
  const mk = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };
  const styleEl = mk("style");
  styleEl.textContent = css;
  const layer = mk("div", "layer");
  const mirror = mk("div", "mirror");
  const badge = mk("div", "badge");
  badge.title = "Harfine";
  const refineBtn = mk("div", "refine");
  refineBtn.textContent = "✦ Refine";
  refineBtn.title = "Harfine: rewrite this sentence (or your selection) with AI";
  const ghost = mk("div", "ghost");
  const card = mk("div", "card");
  card.hidden = true;
  shadow.append(styleEl, layer, mirror, ghost, badge, refineBtn, card);

  // ---------- State ----------
  let field = null;       // the textarea / contenteditable being checked
  let matches = [];       // issues, offsets valid for `curText`
  let curText = "";
  let textLang = "";      // language LanguageTool detected, e.g. "fr"
  let drawn = [];         // [{m, rects}] in viewport coords, for hover hit-testing
  let checkTimer = 0, seq = 0, renderQueued = false, hideTimer = 0, cardMatch = null, refineSeq = 0;
  const ignored = new Set();
  let observer = null, resizeObs = null;

  // ---------- Field detection ----------
  // Code editors and fields that opt out. (Not spellcheck="false": many sites, Gmail included,
  // set it on ordinary message boxes because they run their own spell checker.)
  const SKIP = '.CodeMirror, .cm-editor, .monaco-editor, .ace_editor, [data-gramm="false"], [data-harfine="false"]';
  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest(SKIP)) return false;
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

  // A hidden copy of the textarea, laid out identically, used to measure where text sits.
  function setupMirror() {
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
  }

  // Rects (viewport coords) for every match, computed in one layout pass.
  function rectsForMatches() {
    if (isTA()) {
      setupMirror();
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
    if (!field || !field.isConnected) {
      badge.style.display = refineBtn.style.display = ghost.style.display = "none";
      return;
    }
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

    const showRefine = aiOn() && settings.refineEnabled && badge.style.display !== "none" && wordCount(curText) >= 4;
    refineBtn.style.display = showRefine ? "flex" : "none";
    if (showRefine) {
      refineBtn.style.left = box.right - 36 - refineBtn.offsetWidth + scrollX + "px";
      refineBtn.style.top = box.bottom - 30 + scrollY + "px";
    }
    positionGhost();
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
    schedulePredict();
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
    clearTimeout(predictTimer);
    seq++;
    clearGhost();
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
    // The UI lives in a closed shadow root, so from out here the card shows up as hostEl.
    if (e.composedPath().includes(hostEl)) { clearTimeout(hideTimer); return; }
    const d = hit(e.clientX, e.clientY);
    if (d) {
      clearTimeout(hideTimer);
      if (cardMatch !== d.m) showCard(d.m, d.rects[0]);
    } else if (cardMatch) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hideCard, 350);
    }
  }, { passive: true });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { hideCard(); clearGhost(); return; }
    if (!ghostState) return;
    // Tab accepts the predicted words; any other key dismisses them.
    if (e.key === "Tab" && e.isTrusted && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const t = ghostState.text;
      clearGhost();
      insertAtCaret(t);
    } else if (!["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key)) {
      clearGhost();
    }
  }, true);
  document.addEventListener("mousedown", (e) => { if (!e.composedPath().includes(hostEl)) clearGhost(); }, true);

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
    if (card.hidden) return;
    cardMatch = null;
    refineSeq++; // drop any refine answer still on its way
    card.hidden = true;
    card.textContent = "";
    scheduleRender();
  }

  function removeMatch(m) {
    matches = matches.filter((x) => x !== m);
    hideCard();
    updateBadge();
  }

  // Keep focus (and the selection) in the text box when our UI is clicked.
  for (const n of [card, badge, refineBtn]) n.addEventListener("mousedown", (e) => e.preventDefault());
  onTrustedClick(badge, () => runCheck());
  onTrustedClick(refineBtn, () => startRefine());

  function applyFix(m, value) {
    const start = m.offset, end = m.offset + m.length;
    if (!field || !matches.includes(m)) return; // stale card
    if (getText().substr(start, m.length) !== curText.substr(start, m.length)) { removeMatch(m); return; }
    recordMistake(m, value);
    removeMatch(m);
    replaceRange(start, end, value);
  }

  // ---------- AI: refine a sentence, predict the next words ----------
  // The model runs in the background worker (Chrome's on-device AI, or Gemini if you chose it).
  async function askAI(kind, text, style) {
    try { return await chrome.runtime.sendMessage({ type: "ai", kind, text, style }); }
    catch { return { ok: false, error: "Harfine was updated - reload this page." }; }
  }

  // Caret/selection as offsets into getText().
  function pointOffset(model, node, off) {
    if (node.nodeType === 3) {
      const s = model.segs.find((x) => x.node === node);
      if (s) return s.start + off;
    }
    const p = document.createRange();
    p.setStart(node, off);
    for (const s of model.segs) if (p.comparePoint(s.node, 0) >= 0) return s.start;
    return model.text.length;
  }
  function selectionOffsets() {
    if (isTA()) return [field.selectionStart, field.selectionEnd];
    const sel = getSelection();
    if (!sel.rangeCount || !field.contains(sel.anchorNode)) return null;
    const model = ceModel(field), r = sel.getRangeAt(0);
    return [pointOffset(model, r.startContainer, r.startOffset), pointOffset(model, r.endContainer, r.endOffset)];
  }

  // The sentence around offset p (or the one just finished, if p is right after it).
  function sentenceAt(text, p) {
    const stop = /[.!?\n]/;
    let q = p;
    while (q > 0 && /[ \t]/.test(text[q - 1])) q--;
    if (q > 0 && /[.!?]/.test(text[q - 1])) q--; // caret just after a finished sentence
    let s = q, e = q;
    while (s > 0 && !stop.test(text[s - 1])) s--;
    while (e < text.length && !stop.test(text[e])) e++;
    if (e < text.length && text[e] !== "\n") e++;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    return [s, e];
  }

  function placeCardNear(rect) {
    card.hidden = false;
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let top = rect.top - ch - 8;
    if (top < 8) top = rect.bottom + 8;
    const left = Math.min(Math.max(8, rect.right - cw), innerWidth - cw - 8);
    card.style.left = left + scrollX + "px";
    card.style.top = top + scrollY + "px";
  }

  const REFINE_STYLES = [["improve", "Improve"], ["shorter", "Shorter"], ["longer", "Longer"],
    ["formal", "Formal"], ["friendly", "Friendly"], ["simple", "Simpler"]];
  let refineSpan = null; // the text being refined stays fixed while you switch styles

  async function startRefine(style = "improve", keep = false) {
    if (!field) return;
    const text = getText();
    let s, e;
    if (keep && refineSpan && text.slice(refineSpan[0], refineSpan[1]) === refineSpan[2]) {
      [s, e] = refineSpan;
    } else {
      const sel = selectionOffsets();
      [s, e] = sel && sel[1] > sel[0] ? sel : sentenceAt(text, sel ? sel[1] : text.length);
    }
    const original = text.slice(s, e);
    refineSpan = [s, e, original];
    hideCard();
    const my = ++refineSeq;
    const anchor = refineBtn.getBoundingClientRect();
    const show = (...nodes) => {
      card.textContent = "";
      const head = el("div", "head");
      const dot = el("span", "dot");
      dot.style.background = "#22a04b";
      head.append(dot, "✦ Refine");
      card.append(head);
      if (wordCount(original) >= 3) {
        const row = el("div", "styles");
        for (const [key, label] of REFINE_STYLES) {
          const chip = el("button", "chip" + (key === style ? " on" : ""), label);
          onTrustedClick(chip, () => startRefine(key, true));
          row.append(chip);
        }
        card.append(row);
      }
      card.append(...nodes);
      placeCardNear(anchor);
    };
    const closeBtn = () => {
      const b = el("button", "link", "Close");
      onTrustedClick(b, hideCard);
      return b;
    };
    if (wordCount(original) < 3) {
      const foot = el("div", "foot");
      foot.append(closeBtn());
      show(el("div", "busy-text", "Write a longer sentence first, or select the text you want to refine."), foot);
      return;
    }
    show(el("div", "ref-old", original), el("div", "busy-text", "Refining…"));
    const res = await askAI("refine", original, style);
    if (my !== refineSeq) return;
    if (!res || !res.ok) {
      const foot = el("div", "foot");
      if (res && res.setup) {
        const reps = el("div", "reps");
        const b = el("button", "rep", "Turn on AI");
        b.style.background = "#17803a";
        onTrustedClick(b, () => { chrome.runtime.sendMessage({ type: "openSetup" }); hideCard(); });
        reps.append(b);
        foot.append(closeBtn());
        show(el("div", "busy-text", res.error), reps, foot);
        return;
      }
      foot.append(closeBtn());
      show(el("div", "busy-text", res ? res.error : "No answer from the AI."), foot);
      return;
    }
    if (res.text.trim() === original.trim()) {
      const foot = el("div", "foot");
      foot.append(closeBtn());
      show(el("div", "ref-new", original), el("div", "busy-text", "This already reads well - nothing to change."), foot);
      return;
    }
    const reps = el("div", "reps");
    const use = el("button", "rep", "Replace");
    use.style.background = "#17803a";
    onTrustedClick(use, () => {
      if (!field || getText().slice(s, e) !== original) {
        show(el("div", "busy-text", "The text changed - press Refine again."), (() => { const f = el("div", "foot"); f.append(closeBtn()); return f; })());
        return;
      }
      hideCard();
      replaceRange(s, e, res.text);
    });
    const again = el("button", "rep ghost-btn", "Try again");
    onTrustedClick(again, () => startRefine(style, true));
    reps.append(use, again);
    const foot = el("div", "foot");
    foot.append(closeBtn());
    show(el("div", "ref-old", original), el("div", "ref-new", res.text), reps, foot);
  }

  // Prediction: after a short pause at the end of a line, show the likely next words in grey.
  let predictTimer = 0, predictSeq = 0, ghostState = null;
  function schedulePredict() {
    clearGhost();
    clearTimeout(predictTimer);
    if (!aiOn() || !settings.predictEnabled) return;
    predictTimer = setTimeout(runPredict, 500);
  }
  const isFocused = () => field && field.matches(":focus, :focus-within");

  async function runPredict() {
    if (!field || !isFocused()) return;
    const text = getText();
    const sel = selectionOffsets();
    if (!sel || sel[0] !== sel[1]) return;
    const p = sel[1];
    if (text.slice(p).split("\n")[0].trim()) return; // only when nothing follows on this line
    const before = text.slice(Math.max(0, p - 500), p);
    // Predict after each finished word: the text must end in "word + space".
    if (before.trim().length < 12 || !/[^\s] $/.test(before)) return;
    const my = ++predictSeq;
    const res = await askAI("predict", before);
    if (my !== predictSeq || !field || getText() !== text || !isFocused()) return;
    const now = selectionOffsets();
    if (!now || now[0] !== p || now[1] !== p || !res || !res.ok) return;
    let c = res.text;
    if (/\s$/.test(before)) c = c.replace(/^\s+/, "");
    if (!c.trim()) return;
    ghostState = { text: c, offset: p };
    positionGhost();
  }

  function clearGhost() {
    predictSeq++;
    if (!ghostState) return;
    ghostState = null;
    ghost.style.display = "none";
  }

  function caretRect(p) {
    if (isTA()) {
      setupMirror();
      mirror.textContent = field.value.slice(0, p);
      const mark = mk("span");
      mark.textContent = "​";
      mirror.append(mark);
      const q = mark.getBoundingClientRect();
      return new DOMRect(q.left - field.scrollLeft, q.top - field.scrollTop, 0, q.height);
    }
    const sel = getSelection();
    if (sel.rangeCount) {
      const r = sel.getRangeAt(0).cloneRange();
      r.collapse(false);
      const rs = r.getClientRects();
      if (rs.length) { const q = rs[rs.length - 1]; return new DOMRect(q.left, q.top, 0, q.height); }
    }
    const rr = p > 0 && ceRange(ceModel(field), p - 1, p);
    const qs = rr ? rr.getClientRects() : [];
    if (!qs.length) return null;
    const q = qs[qs.length - 1];
    return new DOMRect(q.right, q.top, 0, q.height);
  }

  function positionGhost() {
    if (!ghostState || !field) { ghost.style.display = "none"; return; }
    const rect = caretRect(ghostState.offset);
    if (!rect || !rect.height) { ghost.style.display = "none"; return; }
    const box = field.getBoundingClientRect();
    const src = isTA() ? field : (getSelection().focusNode?.parentElement || field);
    const cs = getComputedStyle(src);
    for (const k of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing"]) ghost.style[k] = cs[k];
    ghost.style.lineHeight = rect.height + "px";
    ghost.style.left = rect.left + scrollX + "px";
    ghost.style.top = rect.top + scrollY + "px";
    ghost.style.maxWidth = Math.max(0, box.right - rect.left - 6) + "px";
    ghost.textContent = ghostState.text;
    const tab = mk("span", "tab");
    tab.textContent = "Tab";
    ghost.append(tab);
    ghost.style.display = "block";
  }

  function insertAtCaret(t) {
    if (!field) return;
    field.focus();
    if (document.execCommand("insertText", false, t)) return;
    if (isTA()) {
      const p = field.selectionEnd;
      field.setRangeText(t, p, p, "end");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      const sel = getSelection();
      if (!sel.rangeCount) return;
      const r = sel.getRangeAt(0);
      r.insertNode(document.createTextNode(t));
      r.collapse(false);
      field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    }
  }

  // Replace the text through the browser's editing commands so undo (Ctrl+Z) still works
  // and rich editors (Gmail, Docs-like editors, React inputs) notice the change.
  function replaceRange(start, end, value) {
    if (!field) return;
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
