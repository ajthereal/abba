# Abba

A private place to talk to God. Write (or add a photo) like a diary, and get back one or two Bible verses. Prayers, answered prayers and wins are kept so you can look back and remember.

A prayer can have an optional "by when" date. When it passes, keep praying (with a new date or none) or lay it down; laid-down prayers rest in Remember, apart from the stones.

## Privacy

- Your journal lives in your private Google Sheet ("Abba Data") and a private Drive folder for photos. Nothing is public, and there is no other server or database.
- The web app on GitHub Pages is only static files. It holds no data and no keys.
- The Anthropic API key and the setup code are stored only in Apps Script Script Properties.
- Each device gets a long random token. Only its SHA-256 hash is stored on the backend.
- The token on your device is unlocked with Face ID (WebAuthn passkey). The app locks on every open and after 5 minutes in the background.
- Verse replies are picked by Claude and only ever Scripture, never spoken as God. Your entries and photos are sent to the Anthropic API to pick the verse.
- Reminders go through the browser's push service (Apple's on iPhone and iPad). It only sees an empty nudge, no content; the words are on the device. The signing key stays in Script Properties.
- To show the exact words, verse references (not your writing) are looked up at SABDA, bolls.life and bible-api.com.
- Fonts are self-hosted, so opening the app contacts no font service. Hanken Grotesk and Gentium Book Plus are under the SIL Open Font License.

## What is kept on the device

In the browser's IndexedDB, encrypted (AES-GCM, key derived from the device token, readable only while unlocked): the draft you are writing and entries not yet sent, including their photos. On devices where Face ID protects the token itself, also the last 50 messages and your prayer and win lists, so the app opens offline. Devices without that protection (no passkey PRF) keep only the draft and unsent entries, and the encryption there is only as strong as the token stored beside it. The service worker caches the app's own files, never your journal.

## Setup

1. Open the Apps Script project attached to the Abba Data sheet, paste `apps-script/Code.gs` into it (and `appsscript.json` if you like), and set the project time zone.
2. Project Settings > Script Properties: add `ANTHROPIC_API_KEY` and `SETUP_CODE` (a long secret you invent).
3. Run `setup()` once and allow the permissions. It creates missing headers, the reminder key and the 5 minute reminder trigger, and logs anything still missing.
4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Copy the `/exec` URL.
5. Open the site on your iPhone or iPad in Safari, enter the URL and the setup code, then set up Face ID. Add to Home Screen.

To update the server later: paste the new `apps-script/Code.gs`, run `setup()` once and allow what it asks (running it again is safe), then Deploy > Manage deployments > Edit > Version: New version (the URL stays the same).

Reminders: open Abba from the Home Screen, go to Remember > Reminders and turn them on for each device. Morning, noon and evening times can be changed there.

Try the interface without a backend: add `?demo=1` to the address (sample data, no lock, nothing saved).

## Files

- `index.html`, `styles.css`: the page and its look (no build step)
- `app.js`: start, lock and setup, views; `core.js`: shared state, dates, photos
- `talk.js`: journal, composer, draft and outbox; `remember.js`: Praying, Remember, stones and forms
- `pile.js`: lays out the stones; `sheets.js`: sheets; `more.js`: search and devices; `reminders.js`: the daily nudges
- `store.js`: encrypted storage on the device; `sw.js`: offline app shell (bump `VERSION` when files change)
- `auth.js`, `api.js`, `bible.js`, `config.js`, `demo.js`: Face ID and token, backend calls, Bible.com links, server address, demo backend
- `fonts/`, `icons/`, `manifest.webmanifest`
- `apps-script/Code.gs`: the whole backend
