# SY0-701 Security+ Practice

Offline-first PWA with 606 practice questions for the CompTIA Security+
(SY0-701) exam, extracted from the uploaded question bank (answers +
explanations included). Runs entirely client-side — no backend, no
tracking. All progress is stored in `localStorage` on your device.

## Deploy to GitHub Pages

1. Create a new repo, e.g. `iltebir/SecurityPlus-Quiz`.
2. Push these files to the `main` branch (root, not a subfolder):
   ```
   git init
   git add .
   git commit -m "Security+ practice PWA"
   git branch -M main
   git remote add origin https://github.com/iltebir/SecurityPlus-Quiz.git
   git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Source → Deploy from branch → main / (root)**.
4. Wait ~1 minute, then open `https://iltebir.github.io/SecurityPlus-Quiz/`.

## Install on iPhone

1. Open the URL above in **Safari** (must be Safari, not Chrome, for
   install to work on iOS).
2. Tap the **Share** icon → **Add to Home Screen**.
3. Open it from the home screen icon — it now runs full-screen and
   works offline after the first load.

## Updating the question bank later

Replace `questions.json` and push again. The service worker caches by
a version name (`sy0701-cache-v1` in `sw.js`) — bump that string when
you change any file so installed devices pick up the update on next
launch.

## Data format

`questions.json` is an array of:
```json
{
  "id": 10,
  "question": "…",
  "options": { "A": "…", "B": "…", "C": "…", "D": "…" },
  "correct": ["C", "E"],
  "explanation": ""
}
```
606 of the original 611 questions are included. 5 were excluded
because they are HOTSPOT/SIMULATION-type items whose answer is a
diagram or drag-and-drop interaction, not text.
