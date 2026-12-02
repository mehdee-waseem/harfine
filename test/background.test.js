// Run with: node test/background.test.js
// Loads src/background.js with a fake chrome API and a fake malicious server, then checks the guards.
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = path.join(__dirname, "..", "src");
const store = { sync: {}, local: {} };
const area = (n) => ({
  get: async (d) => (typeof d === "object" && !Array.isArray(d) ? { ...d, ...store[n] } : { ...store[n] }),
  set: async (v) => Object.assign(store[n], v),
  remove: async () => {}
});
let listener;
global.chrome = {
  runtime: { id: "me", onMessage: { addListener: (f) => (listener = f) }, onInstalled: { addListener() {} } },
  storage: { sync: area("sync"), local: area("local"), onChanged: { addListener() {} } },
  action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
  permissions: { contains: async () => granted }
};
let granted = false, lastGemini = null;
const vm = require("vm"); // run like Chrome does: one shared global scope
global.importScripts = (f) => vm.runInThisContext(fs.readFileSync(path.join(src, f), "utf8"));
const ltReply = () => ({
  ok: true, status: 200,
  json: async () => ({
    language: { name: "x", code: "fr<script>" },
    matches: [
      { offset: 0, length: 3, message: "<img src=x onerror=alert(1)>", replacements: [{ value: "ok" }],
        rule: { id: "R1", issueType: "grammar", category: { id: "G", name: "G" }, urls: [{ value: "javascript:alert(1)" }] } },
      { offset: 999, length: 5, message: "out of range", replacements: [], rule: { id: "R2", category: {} } },
      { offset: "0", length: 1, message: "bad type", rule: {} }
    ]
  })
});
global.fetch = async (url, opts) => {
  if (String(url).includes("generativelanguage")) {
    lastGemini = { url: String(url), opts };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "  goes to the market every\nsecond line" }] } }] }) };
  }
  return ltReply();
};
vm.runInThisContext(fs.readFileSync(path.join(src, "background.js"), "utf8"));
const send = (msg, sender = { id: "me" }) =>
  new Promise((res) => { if (listener(msg, sender, res) !== true) res("no-response"); });

(async () => {
  assert.equal(wrIsAllowedServer("https://lt.example.com"), true);
  assert.equal(wrIsAllowedServer("http://localhost:8010"), true);
  assert.equal(wrIsAllowedServer("http://evil.example.com"), false);
  assert.equal(wrIsAllowedServer("https://user:pw@x.com"), false);
  assert.equal(wrIsAllowedServer("javascript:alert(1)"), false);

  const r = await send({ type: "check", text: "abc def" });
  assert.equal(r.ok, true);
  assert.equal(r.matches.length, 1, "out-of-range and malformed matches dropped");
  assert.equal(r.matches[0].url, "", "javascript: link removed");
  assert.equal(r.languageCode, "frscript", "language code sanitised");

  assert.equal(await send({ type: "check", text: "abc" }, { id: "other-extension" }), "no-response");
  assert.equal(await send({ type: "addWord", word: "two words" }), "no-response");

  store.sync.serverUrl = "http://evil.example.com";
  const bad = await send({ type: "check", text: "hello there" });
  assert.equal(bad.ok, false, "plain-http server refused");

  await send({ type: "learn", entry: { ruleId: "R", original: "a", fix: "à", url: "javascript:x", extra: "dropped" } });
  const saved = Object.values(store.local.mistakes)[0];
  assert.equal(saved.url, "");
  assert.equal("extra" in saved, false);
  // ----- AI -----
  const ai = (kind, text) => send({ type: "ai", kind, text });
  assert.equal(await send({ type: "ai", kind: "evil", text: "x" }), "no-response", "unknown AI kind ignored");

  let a = await ai("refine", "she go home");
  assert.equal(a.ok, false);
  assert.equal(a.setup, true, "no on-device AI -> setup hint");

  global.LanguageModel = {
    availability: async () => "available",
    create: async ({ initialPrompts }) => ({
      system: initialPrompts[0].content,
      clone: async () => ({ prompt: async (x) => { lastPrompt = x; return '"She goes home."'; }, destroy() {} })
    })
  };
  let lastPrompt = "";
  a = await ai("refine", "she go home");
  assert.deepEqual([a.ok, a.text], [true, "She goes home."], "wrapping quotes removed");
  assert.ok(lastPrompt.includes("grammatically correct") && lastPrompt.endsWith("she go home"), "default style is improve");
  await send({ type: "ai", kind: "refine", text: "she go home", style: "shorter" });
  assert.ok(lastPrompt.includes("shorter"), "style instruction sent");
  await send({ type: "ai", kind: "refine", text: "she go home", style: "toString" });
  assert.ok(lastPrompt.includes("grammatically correct"), "unknown style falls back to improve");

  store.sync.aiEngine = "gemini";
  a = await ai("refine", "x y z");
  assert.equal(a.setup, true, "gemini without key -> setup hint");
  store.local.geminiKey = "test-key";
  a = await ai("refine", "x y z");
  assert.equal(a.setup, true, "gemini without host permission -> setup hint");
  granted = true;
  store.sync.geminiModel = "../../evil?x=1";
  a = await ai("predict", "Every morning she ");
  assert.equal(a.ok, true);
  assert.equal(a.text, "goes to the market every", "one line, trimmed");
  assert.ok(!lastGemini.url.includes("?") && !lastGemini.url.includes("/../"), "model name sanitised");
  assert.equal(lastGemini.opts.headers["x-goog-api-key"], "test-key", "key sent in header, not URL");
  assert.equal(lastGemini.opts.credentials, "omit");

  store.sync.aiEngine = "off";
  a = await ai("refine", "x y z");
  assert.equal(a.ok, false, "AI off");

  console.log("all background security checks passed");
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
