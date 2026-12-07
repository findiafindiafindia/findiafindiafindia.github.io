# Findia website

A static website for GitHub Pages: no server, no build step on GitHub. Upload these files to the root of the `findiafindiafindia.github.io` repository and it is live.

## What is where

| File / folder | What it is |
|---|---|
| `index.html` | Home page |
| `how-it-works.html` | The three stories (Simple, Detailed, Expert) plus a table of every field |
| `calculator-simple.html`, `calculator-detailed.html`, `calculator-expert.html` | The calculators (same engine, three levels). Answers carry over between them |
| `whatsapp.html` | The WhatsApp finance manager page |
| `videos.html` + `videos.json` | Weekly YouTube thumbnails |
| `whatsapp-bot/` | The bot and MF-tracker code, exactly as in the zip (users copy it into their own Google account) |
| `assets/` | Shared styles and scripts (`engine.js` is the simulation engine, `calc.js` the calculator page logic) |
| `.nojekyll` | Tells GitHub Pages to serve files as they are |

## Weekly YouTube videos: automatic

You do nothing. A small GitHub Action (`.github/workflows/update-videos.yml`) reads your channel's public feed every day at about 10 AM India time and updates `videos.json`. Within a day of publishing a video on YouTube it appears on the Home page and the YouTube page, with its real title and date.

**First time:** after uploading the site, open your repo's **Actions** tab, click **Update YouTube videos**, then **Run workflow**. (If GitHub asks, click "I understand my workflows, go ahead and enable them".) After that it runs by itself. Also check Settings → Actions → General → Workflow permissions is set to "Read and write".

**If the `.github` folder did not upload** (some computers hide folders starting with a dot): in GitHub choose Add file → Create new file, type `.github/workflows/update-videos.yml` as the name, paste the contents from this zip, and do the same for `.github/scripts/update_videos.py`.

**Adding one by hand** (optional): edit `videos.json` and put a line at the top of the list. A plain link is enough; `title` and `date` are optional. Manual entries are kept when the automatic update runs.

```json
{ "videos": [ { "url": "https://youtu.be/VIDEO_ID" } ] }
```

## Changing links

* The YouTube channel link is `https://www.youtube.com/@Findia-FinancialIndependence`; to change it, search and replace in the HTML files (and the channel ID in `.github/scripts/update_videos.py`).
* The WhatsApp page links to `https://github.com/findiafindiafindia/findiafindiafindia.github.io/tree/main/whatsapp-bot`. If your repo has another name, replace that URL.

## Privacy

Calculator inputs stay in the visitor's browser (nothing is sent anywhere). The only outside requests are the Chart.js library (cdnjs) and YouTube thumbnails.
