# AoE Balkan Ladder

Live rankings for the AoE Balkan community's custom lobby games (Age of Empires II: DE).
Static site: everything is computed in the browser.

## Run locally

```powershell
python -m http.server 8611 --bind 127.0.0.1
```

Then open http://127.0.0.1:8611/ (the page cannot load its data from `file://`).

## How it works

- `data/players.json`: the approved players, their AoE2 profile IDs and official elos (see docs/player-mapping.md).
- `data/config.json`: season start, K, strength split, start-rating weights, which games count.
- `data/games.json`: snapshot of Balkan lobby games since the season start, so the page opens fast.
- On load and every 2 minutes the page asks aoe2companion for newer games and replays everything.
- `js/ladder.js`: rating engine (also used by `tools/check.mjs`). `js/app.js`: page.
- `js/split.js` + `js/splitter.js`: Team Splitter. It reads lobby players from aoe2companion's live lobby feed.
  A link like `/#split=526491407` opens the splitter on that lobby.

## Maintenance

```powershell
python tools/stamp.py
```

Run before committing any change to the site: it gives the page's scripts and styles a new version, so visitors never mix new and old cached files.

```powershell
python tools/build_snapshot.py
```

Refreshes `data/games.json`. A GitHub Actions job (`.github/workflows/refresh-games.yml`) does this every hour
and commits the file when there are new games; it can also be started by hand from the repository's Actions tab.
The same job refreshes the current official elos once a day (`python tools/refresh_elos.py`). The season's
starting ratings use the frozen `start` values in `data/players.json`, so they never move.

```powershell
node tools/check.mjs
```

Prints the ladder from the saved data, for checking results.

Decisions and their history are kept in docs/ (local only, not published).
