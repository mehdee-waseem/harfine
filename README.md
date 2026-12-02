<p align="center"><img src="icons/logo.png" alt="Harfine logo: the Urdu letter ح above the word harfine" width="200"></p>

# Harfine ح

**Refine every word.** The name joins *harf* (حرف), Urdu for "letter", with *refine*, and the
logo is the Urdu letter ح written in Nastaliq, in green, black and white.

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
- **✦ Refine:** a button in the text box rewrites the sentence at your cursor (or the text you
  selected). Choose a style: *Improve*, *Shorter*, *Longer*, *Formal*, *Friendly* or *Simpler*,
  then *Replace* or *Try again*.
- **Word prediction:** after you type a word and a space, a grey suggestion of the next few words
  appears. Press **Tab** to accept it, or just keep typing.
- Skips code editors and fields marked `data-gramm="false"` or `data-harfine="false"`.
- Optional self-hosted server, so your text never leaves your computer.

## Learning mode (great for learning French)

Turn on **Learning mode** in the toolbar popup and choose the language you want explanations in
(English, Urdu, Arabic and more).

- The suggestion card adds the rule explanation in your language. This uses Chrome's built-in,
  on-device translator (Chrome 138+), so nothing extra leaves your computer. The first time, Chrome
  may need a one-time download; if the translator isn't available, the card offers a Google
  Translate link for the explanation instead.
- Every fix you accept is saved on this computer only (never synced or uploaded).
- **Review & practise my mistakes** (in the popup) opens a page with:
  - your weak points (which kinds of mistakes you make most),
  - a practice quiz that shows your own sentences with the mistake crossed out - type the correct
    version; mistakes you make often come up more often, and 3 correct answers in a row marks one
    as learned,
  - the full list of saved mistakes, with the rule and a "Learn more" link where available.

## Install (developer mode)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick this folder.
4. Pin Harfine to the toolbar, then start typing in any text box.

## AI setup (Refine and prediction)

A welcome page opens when you install Harfine, with a one-click **Turn on AI writing help** button.
You can also click **Turn on AI** in the Refine card, or open Harfine settings and pick an AI engine:

- **On this computer** (free, private): Chrome 138+ with Gemini Nano. Click *Set up on-device AI*
  for the one-time ~2 GB download. Needs 22 GB free disk and 16 GB RAM or a GPU with 4 GB+.
- **Google Gemini** (works on any PC): get a free key at https://aistudio.google.com/apikey and
  paste it in. The text you refine or predict from is sent to Google.

## Privacy and limits

By default the text you type in a box you're editing is sent to the free public LanguageTool API
(`api.languagetool.org`). That API allows about 20 requests per minute and 20 KB of text per
request. Password fields and single-line inputs are never checked.

For full privacy and no limits, run LanguageTool locally with Docker:

```
docker run -d --name languagetool -p 8010:8010 erikvl87/languagetool
```

Then open the Harfine settings and set the server to `http://localhost:8010`.

## Project layout

```
manifest.json        Extension manifest (Manifest V3)
src/background.js    Calls the LanguageTool API, caches results, applies the personal dictionary
src/content.js       Finds the text box, draws underlines, shows the suggestion card, applies fixes
src/popup.*          Toolbar popup (on/off, per-site toggle, language)
src/options.*        Settings page (dictionary, server, premium key)
src/review.*         Learning mode: weak points, practice quiz, saved mistakes
test/demo.html       Page for trying the checker outside the extension
test/review-demo.html  The review page with test data storage
```

## Trying it without installing

`test/demo.html` loads the content script with a small stand-in for the extension APIs
(`test/shim.js`), so you can serve the folder (for example `npx http-server`) and open
`/test/demo.html` in a browser.

## Security and privacy

See [SECURITY.md](SECURITY.md) for what the extension can and cannot do and how it is protected,
and [PRIVACY.md](PRIVACY.md) for exactly what text is sent where. To share it, run
`scripts/package.ps1` to build a clean zip in `dist/`.

## Licence

MIT - see [LICENSE](LICENSE).
