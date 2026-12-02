# WriteRight

A free, open-source grammar, spelling and style checker for Chrome and Edge. It works in text boxes
across the web, the same way paid writing assistants do: mistakes are underlined as you type, and
hovering over one shows a card with fixes you can apply in one click.

Checking is done by [LanguageTool](https://languagetool.org), an open-source grammar engine that
supports 20+ languages.

## Features

- Underlines mistakes as you type, in `<textarea>` fields and rich editors (`contenteditable`,
  such as Gmail, LinkedIn, Reddit and WordPress).
- Colour-coded issues: **red** for correctness (spelling, grammar, punctuation), **blue** for
  clarity (wordiness, style, regional spelling), **purple** for other suggestions.
- Hover over an underline to see the explanation and up to 5 fixes. Click a fix to apply it.
  Ctrl+Z still undoes it.
- **Ignore** a suggestion, or **add a word to your personal dictionary**.
- A small counter in the corner of the text box shows how many issues it found. The toolbar icon
  shows the same count.
- Turn it off everywhere or only on a single site, from the toolbar popup.
- Language picker (or auto-detect), a strict "picky" mode, and a native-language setting.
- Skips code editors and fields marked `spellcheck="false"` or `data-gramm="false"`.
- Optional self-hosted server, so your text never leaves your computer.

## Install (developer mode)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick this folder.
4. Pin WriteRight to the toolbar, then start typing in any text box.

## Privacy and limits

By default the text you type in a box you're editing is sent to the free public LanguageTool API
(`api.languagetool.org`). That API allows about 20 requests per minute and 20 KB of text per
request. Password fields and single-line inputs are never checked.

For full privacy and no limits, run LanguageTool locally with Docker:

```
docker run -d --name languagetool -p 8010:8010 erikvl87/languagetool
```

Then open the WriteRight settings and set the server to `http://localhost:8010`.

## Project layout

```
manifest.json        Extension manifest (Manifest V3)
src/background.js    Calls the LanguageTool API, caches results, applies the personal dictionary
src/content.js       Finds the text box, draws underlines, shows the suggestion card, applies fixes
src/popup.*          Toolbar popup (on/off, per-site toggle, language)
src/options.*        Settings page (dictionary, server, premium key)
test/demo.html       Page for trying the checker outside the extension
```

## Trying it without installing

`test/demo.html` loads the content script with a small stand-in for the extension APIs, so you can
open it straight in a browser and type.

## Licence

MIT
