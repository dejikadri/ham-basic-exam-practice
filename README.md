# Ham Radio Basic Exam Practice

Practice app for the Canadian **Amateur Radio Basic Qualification** exam, built from the
ISED question bank dated 15 July 2025 (984 questions, 8 sections, 100 sub-topics).

Plain HTML/CSS/JavaScript with no build step. Progress is saved in the browser (`localStorage`).

## Run it

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765. Opening `index.html` directly also works, but offline mode
(the service worker) only works when the app is served over http(s).

## Features

- **Practice** by section or mixed, with instant feedback. Questions you haven't mastered come first.
- **Mock exam**: 100 questions, one from each sub-topic like the real exam. 70% passes, 80% earns honours.
  Includes a question map, flagging, an optional countdown timer, a per-section breakdown and review of missed questions.
- **Weak questions**: anything you miss goes here until you get it right 3 times in a row.
- **Flashcards** for each section.
- **Browse/search** all questions by keyword or ID.
- **Dashboard**: % mastered, study streak, exam history.
- Dark mode, keyboard shortcuts (`1`–`4`/`A`–`D`, `Enter`, `←`/`→`, `F`), installable and works offline.
- Export/import progress as JSON.

## Files

| File | Purpose |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `questions.js` | Question bank (generated) |
| `sw.js`, `manifest.webmanifest`, `icon.svg` | Offline/installable app support |
| `tools/parse_pdf.py` | Regenerates `questions.js` from the ISED PDF |

## Updating the question bank

When ISED publishes a new PDF:

```bash
python3 -m venv .venv && .venv/bin/pip install pdfplumber
.venv/bin/python tools/parse_pdf.py path/to/amateur_basic_questions_en.pdf questions.js
```

Then bump `VERSION` in `sw.js` so installed copies update.

## Hosting

Upload the folder to any static host (GitHub Pages, Netlify, Cloudflare Pages). On a phone, open the site
and choose **Add to Home Screen** to install it.

*Unofficial study aid. Not affiliated with ISED.*
