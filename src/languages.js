const WR_LANGUAGES = [
  ["auto", "Auto-detect"],
  ["en-US", "English (US)"],
  ["en-GB", "English (UK)"],
  ["en-AU", "English (Australia)"],
  ["en-CA", "English (Canada)"],
  ["de-DE", "German"],
  ["fr", "French"],
  ["es", "Spanish"],
  ["pt-BR", "Portuguese (Brazil)"],
  ["pt-PT", "Portuguese (Portugal)"],
  ["it", "Italian"],
  ["nl", "Dutch"],
  ["pl-PL", "Polish"],
  ["ru-RU", "Russian"],
  ["uk-UA", "Ukrainian"],
  ["sv", "Swedish"],
  ["da-DK", "Danish"],
  ["ca-ES", "Catalan"],
  ["ar", "Arabic"],
  ["fa", "Persian"],
  ["ja-JP", "Japanese"],
  ["zh-CN", "Chinese"]
];

function wrFillLanguages(select, includeNone) {
  const list = includeNone ? [["", "Not set"], ...WR_LANGUAGES.slice(1)] : WR_LANGUAGES;
  for (const [code, name] of list) select.add(new Option(name, code));
}
