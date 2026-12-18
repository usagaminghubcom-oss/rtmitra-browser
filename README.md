# rtmitra-browser

Free browser worker on GitHub Actions: opens a URL in headless Chromium on GitHub's server, saves the page's visible text and a screenshot.

## From the Telegram bot (RTMitraBot)

Message the bot in Marathi with a link:

    हे पान उघड: https://example.com

The bot puts the request in its queue. This workflow checks the queue every 10 minutes, opens the page, and the result (page text plus a screenshot) comes back to the bot's chat.

## Run it by hand

1. Open this repo on GitHub and tap the **Actions** tab.
2. Tap **Browser worker** in the left list.
3. Tap **Run workflow**, paste a URL in the box (optional), then tap the green **Run workflow** button.
4. After a minute or two, open the finished run and download **browser-output** under **Artifacts**. It holds `task.txt` (visible text) and `task.png` (screenshot).

If you leave the URL box empty it runs the list in `tasks.json` (up to 10 tasks).

## tasks.json

Each task is `{ "name": "...", "url": "https://...", "waitFor": "css selector (optional)", "fill": { "css selector": "text to type" } }`.

Password fields are skipped on purpose. Never put passwords, codes or phone numbers in this file.

Public repos get unlimited GitHub Actions minutes.
