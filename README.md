# Chart Watch

[Explore Chart Watch](https://coolcode.ca/chartwatch/) · [CoolCode](https://coolcode.ca/)

<!-- coolcode:guide -->
Pick a week to see which Wikipedia articles climbed in Canada. Open a title to see its daily ranks and jump to its strongest day in Canada Pulse. Switch to global ListenBrainz artists or compare the current Canadian and US Apple charts. Only the Wikipedia and artist charts have saved weeks.
<!-- /coolcode:guide -->

## How rankings work

- [Canada Pulse](https://coolcode.ca/canadapulse/) archives Wikimedia's daily country lists. Chart Watch uses the first ten eligible distinct articles per day from Canada, across language editions. First earns 10 points down to 1 for tenth. The weekly maximum is 70. This measures sustained prominence in a daily list. It cannot recover exact views. An absent article can still have readers. Utility pages are filtered. Separate language editions remain separate. Ties go to more days listed, then the best daily position, then the article identifier. We show up to 20 entries and skip incomplete Monday–Sunday UTC weeks. Back history starts in 2021.
- [ListenBrainz](https://api.listenbrainz.org/1/stats/sitewide/artists?range=week&count=100) supplies global community listens for artist credits in its last completed week. One play is one reported listen. The same name can occur with different IDs or as a separate unlinked credit. We preserve that distinction. The archive starts with our first successful capture and grows weekly.
- Changes require adjacent saved weeks. Peaks, appearances and runs at number one refer only to saved charts through the selected week. A missing week breaks a run.
- Apple storefronts are current lists. The country describes the store. TMDB trending movies and TV and Open Library trending books are global weekly views, read on demand. No current-only chart is committed to the archive. These sources have different audiences and cannot be combined into an industry ranking.

## Privacy and credits

Weekly data loads from CoolCode. Opening a current list sends the chart and country to the [CoolCode gateway](https://github.com/jsdyer/jsdyer.github.io/tree/main/services/cloudflare-visitor), which caches normalized responses temporarily. Searches stay in the tab. Following a link opens the selected record or a related tool. No account or browser API key is needed. CoolCode counts aggregate visits.

[Wikimedia Analytics](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/) and [ListenBrainz](https://listenbrainz.org/) provide the source statistics. [Apple Marketing Tools](https://rss.applemarketingtools.com/) © Apple Inc. All rights reserved. This product uses the [TMDB](https://www.themoviedb.org/) API but is not endorsed or certified by TMDB. [Open Library](https://openlibrary.org/trending/weekly) supplies its own trending order. No Billboard, Spotify or Netflix charts are copied.

## Expand or customize

Edit the sections and markets in web/model.mjs alongside the gateway allowlist. Verify a new provider's display and history terms separately. Set the weekly credit limit in scripts/music.py. Update documentation and tests if changing the scoring rules in scripts/canada.py. Saved weeks can have different lengths. Current-only lists require the production gateway, which keeps TMDB credentials server-side.

Use Python 3.12 and Node 24. Run these commands from the repository root.

```sh
python3 scripts/refresh.py
node --test tests/*.test.mjs
python3 -m unittest discover -s tests -v
python3 scripts/build.py
python3 -m pip install -r tests/browser-requirements.txt
python3 -m playwright install chromium
python3 tests/browser_smoke.py
python3 -m http.server --directory dist 8080
```

The first command is optional for an offline build. It verifies cached monthly checksums and updates the two archives and status together. Scheduled checks run Tuesday, Thursday and Saturday at 21:35 UTC, with a manual run available from Actions. A failed validation stops deployment. Push reviewed source changes to main to run checks and publish GitHub Pages. Register changes to the tool, schedule or gateway in the [hub lifecycle](https://github.com/jsdyer/jsdyer.github.io/blob/main/docs/tool-lifecycle.md).
