# Gemini Bookmarklet

A floating Gemini chat you can open on **any** web page from a single bookmark. It can read the page you're on, look at your screen, render Markdown and math, and — if you let it — click and type on the page for you. Nothing goes anywhere except Google's Gemini API.

The bookmark is a tiny loader that pulls the latest `gemini-chat.js` from this repo each time, so you change behavior by editing one file.

---

## Features

- **Chat on any page** — a draggable, resizable panel (light/dark), toggled with the bookmark or `Alt`+`G`.
- **Sees what you see** — reads the page text, your highlighted selection, or a screenshot of the tab, on request.
- **Acts on the page (optional)** — can click, type, choose dropdowns and scroll, with **every action asking for your approval first**. Off until you turn it on.
- **Math + Markdown** — renders LaTeX as real fractions, roots and powers, plus tables, code blocks with syntax highlighting, and task lists.
- **Multiple API keys** — supply several and it automatically falls back to the next one when Google rate-limits the current key.
- **Stays out of the repo** — your key lives only inside your bookmark; it's never committed here and never saved to the browser's storage.
- **Hover help** — every button shows a short description on hover.

---

## Setup

1. **Get a key** at [Google AI Studio](https://aistudio.google.com/apikey). For real rate-limit headroom, make 2–3 keys in **different** Google Cloud projects (keys in the same project share one quota).
2. **Host the files.** Put `gemini-chat.js`, `install.html`, `relay.html` and `chat.html` in this repo and turn on **GitHub Pages** (Settings → Pages → Deploy from a branch → `main` → `/root`).
3. **Make the bookmark.** Open:
   ```
   https://totally-a-real-scripter.github.io/gemini-bookmarklet-whaaaaa/install.html
   ```
   Paste your key(s), one per line, press **Make bookmark**, and drag it to your bookmarks bar (or **Copy** and paste it as a new bookmark's URL).

That's it. To update the chat later, edit `gemini-chat.js` and push — the bookmark picks it up automatically, no rebuild needed.

---

## Usage

- **Open/close:** click the bookmark, or press `Alt`+`G`.
- **Ask about the page:** say "this page", "what I selected", or "my screen" and it calls the matching tool instead of guessing.
- **Settings** (sliders icon): custom instructions, light/dark theme, "let it act on the page", and "stay open when the page changes".
- **Attach images:** paste, drag, the paperclip, or the camera button (screenshots the tab).

**Keyboard:** `Enter` send · `Shift`+`Enter` newline · `Esc` hide · `↑` recall last message · `Alt`+`G` toggle.

---

## Multiple keys & rate limits

- In the builder, put one key per line; or set them comma-separated if you edit the bookmark by hand (`window.GQ_KEY='key1,key2,key3'`).
- They're tried in order. On a `429` (rate limit) the chat shows "Key 2/3…" and moves to the next one. If all are limited, it says so instead of looping.
- Separate keys only add quota if they're in **different** Google Cloud projects.

---

## Letting it act on the page

When "let it act on the page" is on:

- Every action except scrolling **asks for your approval** first, highlighting the target. You can allow once, deny, or allow-all for the chat.
- It **won't** type into password, payment or security-code fields, and won't submit purchases, posts or messages unless you clearly ask.
- Canvas editors (like Google Docs) aren't normal text boxes; it clicks into the document via a screenshot, then inserts text at the cursor.

---

## Files

| File | What it is |
|------|------------|
| `gemini-chat.js` | The whole chat app. **The only file you edit to change behavior.** |
| `install.html` | Builds your loader bookmark with your key(s) baked in. |
| `relay.html` | Helper window (see below). |
| `chat.html` | Stand-alone chat window, used as a fallback on sites that won't run the panel. |

---

## The relay (`relay.html`)

A few sites block the page itself from calling the Gemini API. If that happens, the chat opens a small helper window from your GitHub Pages site and makes the call from there. The window only talks to the chat that opened it, only forwards requests to the Gemini API, and stores nothing — your key rides along with each request, not saved.

---

## Privacy & keys

- Your key is placed on the page by the bookmark, copied into the script's private scope, and **deleted from the page immediately**.
- It is never written to `localStorage` and never committed to this repo.
- Chat history (if you leave "remember chat on this site" on) is stored per-site in your own browser's `localStorage`, and the key is never part of it.

---

## A note on using it

This is a study and productivity aid — it's at its best explaining a page, checking your reasoning, drafting, and answering questions. Wiring it up to complete graded assignments for you isn't what it's built for, and most platforms can tell. Use it to understand the work, not to skip it.

---

## Requirements

- A Chromium browser (Chrome, Edge, Brave…). "Look at your screen" uses screen sharing, which needs a one-time permission.
- A Gemini API key.
