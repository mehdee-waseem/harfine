# Privacy policy

Harfine has no servers of its own and collects no data about you. There are no accounts,
analytics, tracking or ads.

## What is sent, and where

To check your writing, the text of the text box you are currently editing is sent over an
encrypted (HTTPS) connection to the LanguageTool API (`api.languagetool.org`), run by
LanguageTooler GmbH in Germany. Their privacy policy: https://languagetool.org/legal/privacy

Nothing else is sent: not the page address, not other parts of the page, not cookies.

If you set your own checking server in the settings, text goes only to that server instead. Running
it on your own computer (see the README) means your text never leaves your machine.

In Learning mode, explanations are translated by Chrome's built-in translator on your computer.
If that isn't available and you click "Translate this explanation", the explanation (the rule text,
which may quote a word you wrote) opens in Google Translate in a new tab.

## AI features (Refine and word prediction)

These are optional and you choose the engine in the settings:

- **On this computer (default):** Chrome's built-in AI (Gemini Nano). Your text never leaves your
  computer.
- **Google Gemini (free API key):** the sentence you ask to refine, or the last few lines before
  your cursor when predicting, is sent to Google (`generativelanguage.googleapis.com`). On the free
  tier Google may use that text to improve its products, so don't use it for private writing.
- **Off:** nothing is sent.

## What is stored

- **Synced with your Chrome profile:** your settings and personal dictionary.
- **This computer only:** an optional LanguageTool Premium key, an optional Gemini API key, and the mistakes you fixed in
  Learning mode (with a short piece of the surrounding sentence, used for practice).

Remove everything by deleting the saved mistakes on the review page, or by uninstalling the
extension.

## What is never checked

Password fields, single-line inputs, code editors, fields that opt out with `data-gramm="false"` or
`data-harfine="false"`, and any site you turn Harfine off for.
