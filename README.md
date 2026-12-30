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
- `js/split.js` + `js/splitter.js`: Team Splitter. The two strongest known players are never on the same team; the rest is split closest to 50/50. It reads lobby players from aoe2companion's live lobby feed.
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
The file keeps every Balkan game from `ratingStart` in `data/config.json`; after the first run only the
last 7 days are downloaded again. Replay stats are made only for games from `seasonStart`.

Seasons are the list `seasons` in `data/config.json` (name, start, end, startRating, minGames). The site, the bot and
the match cards take the season from the game's start time, so a new season begins by itself. To end the last one,
give it an `end` and add the next. To see a change of seasons early, on localhost only: `?season2=2026-12-26` or
`?season2=in:20` (seconds) moves the start of the newest season. A past season has its own address: `#season-1`.

Which games count (`skipReason` and `restoredGames` in `js/ladder.js`):
- a 4v4 lobby with "balkan" in its name, at least 75% listed players, one winning team, at least 5 minutes
- a game the match service never got: enter it whole (teams, winner) in `data/manual-games.json`
- a game added by hand: put its match id in `extraGames` in `data/config.json` (for a game with our players
  whose lobby name has no "balkan"); the next data refresh downloads it
- not an early drop: a game under 15 minutes in which nobody reached Feudal (from the replay) is marked
  `noFeudal` in `games.json` and does not count
- not a dropped game that was restored: when the same teams with the same civs on the same map start again
  within 15 minutes, only the last game that counts is the result
The same job refreshes the current official elos once a day (`python tools/refresh_elos.py`), including each
player's 1v1 over all their accounts (current, highest, games, games in the last 6 months).

Komunjara Elo (the Team Splitter's rating, `js/ladder.js`, settings in `komunjaraElo` in `data/config.json`):
- start: halfway between the current official 1v1 Elo and the highest ever, at least 50 below the highest;
  recalculated every day
- every Balkan 4v4 since `ratingStart`, K 32 (an even game is ±16)
- a change that takes a player further from their start shrinks the further away they are, never below half;
  when climbing, the first 150 points are free, and the pull is only as strong as the official 1v1 Elo is
  settled (100 to 300 ranked 1v1 games on all accounts, and 20 in the last 6 months)
- picture for players: `img/komunjara-elo-explained.png` (source: the `.html` next to it)

```powershell
node tools/check.mjs
```

Prints the ladder from the saved data, for checking results.

Decisions and their history are kept in docs/ (local only, not published).
