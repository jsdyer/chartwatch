# Chart Watch

[Explore Chart Watch](https://coolcode.ca/chartwatch/) · [CoolCode](https://coolcode.ca/)

<!-- coolcode:guide -->
Choose Music to compare Canada’s Apple Music Top 100 songs or albums with another storefront. Enter a rank to jump down the list. Choose Music archive to explore the worldwide ListenBrainz community’s favourite artists, recordings and releases. Try the 2025 chart, then pick a credit to see where it appears in other saved periods. Canada reads shows a Wikipedia article’s daily ranks and links to its strongest day in Canada Pulse.
Select a song or artist and choose Find albums in Setlist Atlas to carry over the artist and store. Chart Time Machine can also open a saved artist chart at the matching credit.
In Books, choose Seattle checkouts to compare a handpicked shelf by month. Open a title to see other months on the chart and compare with the same month last year in Borrowed Pages.
<!-- /coolcode:guide -->

## How rankings work

- [Canada Pulse](https://coolcode.ca/canadapulse/) archives Wikimedia's daily country lists. Chart Watch uses the first ten eligible distinct articles per day from Canada, across language editions. First earns 10 points down to 1 for tenth. The weekly maximum is 70. This measures sustained prominence in a daily list. It cannot recover exact views. An absent article can still have readers. Utility pages are filtered. Separate language editions remain separate. Ties go to more days listed, then the best daily position, then the article identifier. We show up to 20 entries and skip incomplete Monday–Sunday UTC weeks. Back history starts in 2021.
- [Music](https://coolcode.ca/chartwatch/?chart=songs&country=ca&compare=us) reads Apple Music’s current Top 100 songs or albums for the selected storefront. If the provider has a temporary failure, the gateway tries its separate Top 50 feed. The two lists can have different orders. Each column follows one complete feed and preserves Apple’s IDs. A dash means that edition was absent from the comparison list. TMDB trends and Open Library trending books are global views. These current lists stay out of the permanent archive.
- [Music archive](https://coolcode.ca/chartwatch/?chart=artists) ranks [ListenBrainz sitewide statistics](https://listenbrainz.readthedocs.io/en/latest/users/api/statistics.html) by reported listens. This describes a worldwide community. It cannot measure total music consumption or national sales. The three charts preserve the service’s order for artist credits, recordings and releases. Releases can include singles and EPs. Different editions of a recording can occupy separate positions.
- Choose a completed week, month, quarter, half-year or year. Try [artists in 2025](https://coolcode.ca/chartwatch/?chart=artists&period=year&week=2025-01-01) and [recordings in November 2026](https://coolcode.ca/chartwatch/?chart=recordings&period=month&week=2026-11-01). All boundaries use UTC. Each period is its own published ranking. The first weekly capture covers December 7–13, 2026. Earlier calendar summaries cannot recover individual weekly charts. Source links reopen the provider’s latest edition for that range.
- Only adjacent saved periods of the same length support rank movements. Runs break at missing periods. Peaks and appearances cover the saved series through the selected date. Linked and unlinked artist credits stay separate. ListenBrainz can distinguish otherwise identical recording and release credits by cover artwork. We keep those rows separate, show the source ranks and withhold ambiguous comparisons. Cross-period links help find a credit elsewhere without treating a monthly rank as a change from a weekly rank.

## [Seattle checkouts](https://coolcode.ca/chartwatch/?chart=borrowed&month=2006-11&format=BOOK&book=gatsby)

Chart Watch reads Book Graveyard’s [monthly archive](https://coolcode.ca/bookgraveyard/sources/borrowed-pages.json) only on this chart. [Borrowed Pages](https://coolcode.ca/bookgraveyard/borrow-waves/monthly/) maintains the public Seattle Public Library data, title review and year-over-year differences. Both tools use the same book IDs, months, four formats and tie order. This chart covers the selected books alone.

- We rank matching titles by monthly checkouts, breaking ties alphabetically and then by ID. Coverage varies by month and format. Empty cells are unknown and omitted. A first record or return can reflect coverage changes.
- Rank changes require adjacent calendar months. Shared URLs use the book ID, format and month so a revised position still finds the right title. The two history links open its month comparison and its detailed catalogue labels.
- A missing or invalid capture leaves this chart unavailable. Tests use a small fixture. The live shelf needs no API key and has no separate Chart Watch refresh.

## Canadian number-one singles

[Search the RPM years](https://coolcode.ca/chartwatch/?chart=artists#rpm) by title, year or artist. Dates link to that exact listing in Chart Time Machine. The artist shortcut matches the complete printed credit, ignoring case. It does not infer identities from partial names, split collaborations or use RPM dates to calculate changes in ListenBrainz or Apple positions.

Chart Time Machine maintains the [1964–2000 index and source history](https://github.com/jsdyer/charttimemachine#sources-and-interpretation). Dates and credits from Wikipedia contributors, adapted by Chart Time Machine and grouped here by song and artist, are [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The browser loads this fixed file once from CoolCode on music views. Search text stays local. The other rankings remain available if the file fails validation.

Incoming artist links use the requested period and start date with the full credit in the URL fragment. The browser looks up that name again on the saved chart and declines missing or ambiguous matches. A name match does not identify a recording. Album links start an editable artist search using the selected Apple storefront or Canada for global charts. Only choosing Find artists in Setlist Atlas sends a search to Apple.

## Privacy and credits

Saved charts load from CoolCode. Opening a current list sends the chart and country to the [CoolCode gateway](https://github.com/jsdyer/jsdyer.github.io/tree/main/services/cloudflare-visitor), which caches normalized responses temporarily. Searches stay in the tab. Following a link opens the selected record or a related tool. No account or browser API key is needed. CoolCode counts aggregate visits.

[Wikimedia Analytics](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/) and [ListenBrainz](https://listenbrainz.org/) provide the source statistics. [Apple Marketing Tools](https://rss.applemarketingtools.com/) © Apple Inc. All rights reserved. This product uses the [TMDB](https://www.themoviedb.org/) API but is not endorsed or certified by TMDB. [Open Library](https://openlibrary.org/trending/weekly) supplies its own trending order. No Billboard, Spotify or Netflix charts are copied.

## Expand or customize

When changing the closed RPM index, verify its listing count and first and last dates against Chart Time Machine, then update the checks in web/rpm.mjs and the matching tests. Edit the sections and markets in web/model.mjs alongside the gateway allowlist. Verify a new provider's display and history terms separately. Set the saved chart size in `scripts/music.py` with `LIMIT` (1–100). The gateway’s music feed sizes are in `services/cloudflare-visitor/chart-gateway.js` in the hub. Run its gateway tests and regenerate and deploy the Worker after changing them. Update documentation and tests if changing the scoring rules in scripts/canada.py. Earlier periods keep their captured depth. A smaller refresh cannot truncate the same edition. Current-only lists require the production gateway, which keeps TMDB credentials server-side.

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

The first command is optional for an offline build. It verifies cached Canada Pulse checksums and stages all four archive files and status together. Each run fetches the weekly music charts. Empty or interrupted ListenBrainz downloads get at most two retries, after two and four seconds. Rate limits, explicit waiting periods, unexpected HTML and invalid chart data stop the refresh. Longer periods are checked when a new complete period is due. A stale weekly feed, a mismatched period, a missing row or a repeated full source identity stops publication. Preserve all files under `web/data/` when refreshing. Scheduled checks run Tuesday, Thursday and Saturday at 21:35 UTC, with a manual run available from Actions. A failed validation stops deployment. Push reviewed source changes to main to run checks and publish GitHub Pages. Register changes to the tool, schedule or gateway in the [hub lifecycle](https://github.com/jsdyer/jsdyer.github.io/blob/main/docs/tool-lifecycle.md).
