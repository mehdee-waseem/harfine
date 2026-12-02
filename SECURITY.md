# Security

## Can this extension harm my computer?

No. Harfine is a Chrome extension, so it runs inside Chrome's sandbox. It has no permission to:

- read or write files on your computer, or download or run programs,
- see your browsing history, bookmarks, passwords, cookies or downloads,
- talk to other programs on your computer (it has no "native messaging").

It contains no third-party libraries and loads no code from the internet. Every line it runs is in
this folder, and Chrome's security policy for the extension (`script-src 'self'`) forbids anything else.

## What it can access, and why

| Permission | Why it is needed |
|---|---|
| Runs on web pages (`http`/`https`) | To read the text box you are typing in and draw the underlines. It does not run on `file://`, `chrome://` or other browser pages. |
| `storage` | To save your settings, personal dictionary and (in Learning mode) the mistakes you fixed. |
| `activeTab` | So the popup can show the current site's name for the "check on this site" switch. |
| `api.languagetool.org` | The only server it contacts by default, to check your text. |
| `generativelanguage.googleapis.com` (optional) | Only asked for if you choose the Gemini AI engine. Your key is sent in a request header, never in the address. |
| Other servers (optional) | Only asked for, and only for that one address, if you set your own checking server. |

## Safety measures in the code

- **Only the text box you are editing is read.** Password fields, single-line inputs and code
  editors (`spellcheck="false"`) are skipped. Text is only sent after you pause typing.
- **Encrypted connections only.** Text is sent over HTTPS. Plain `http://` is refused, except for a
  checker running on your own computer (`localhost`). No cookies are sent with checks, redirects are
  refused, and requests time out after 15 seconds.
- **Server replies are never run as code.** Every reply is checked and trimmed in the background
  worker; all text is shown with `textContent` (never as HTML), and links are only shown if they
  are ordinary `https://` / `http://` addresses (so `javascript:` links can't sneak in).
- **Web pages can't control it.** The underlines and suggestion card live in a *closed* shadow DOM,
  so a page's scripts can't reach them, and buttons only respond to real clicks by you
  (`event.isTrusted`). The background worker only accepts messages from Harfine's own scripts
  and validates every field.
- **Secrets stay local.** An optional LanguageTool Premium key is stored on this computer only,
  never synced to your Google account.
- **Saved mistakes stay local.** Learning mode stores data in local extension storage and never
  uploads it. Delete it any time from the review page.
- **Turn it off per site.** Use the popup to switch it off on sensitive sites (for example banking
  or medical portals).

## Checking it yourself

1. `chrome://extensions` → Harfine → **Details** lists exactly the permissions above.
2. On the same page, click **service worker** under "Inspect views" and open the **Network** tab:
   you will only see requests to `api.languagetool.org` (or your own server).
3. All the code is in `src/` and is short enough to read.

## Sharing it with others safely

- Share the packaged zip made by `scripts/package.ps1` (it contains only the extension files),
  or better, publish it on the Chrome Web Store so Chrome verifies and auto-updates it.
- Never install a copy of this extension from a source you don't trust: anyone could change the code.
  Compare it with the original repository if in doubt.

## Reporting a problem

If you find a security problem, please report it privately to the maintainer rather than in a
public issue.
