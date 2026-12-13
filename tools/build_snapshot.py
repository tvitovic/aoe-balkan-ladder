"""Download Balkan lobby games for all listed players from aoe2companion and save
them as data/games.json. The website loads this snapshot first and then fetches only
newer games live, so it opens fast and does not hit the API rate limit.

Keeps games from config `ratingStart` (Komunjara Elo uses the whole year). After the first full
download only the last RECHECK_DAYS are downloaded again; older games are kept from the file.

Usage:  python tools/build_snapshot.py
"""
import calendar
import json
import pathlib
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
API = "https://data.aoe2companion.com/api/matches"
CONFIG = json.loads((ROOT / "data" / "config.json").read_text(encoding="utf-8"))
PLAYERS = json.loads((ROOT / "data" / "players.json").read_text(encoding="utf-8"))["players"]


def fetch(params):
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "aoe-balkan-ladder"})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(10)
                continue
            raise
    raise RuntimeError("rate limited too many times")


def slim(m):
    """Keep only the fields the site needs."""
    return {
        "id": m["matchId"],
        "started": m["started"],
        "finished": m.get("finished"),
        "name": m.get("name"),
        "map": m.get("mapName"),
        "teams": [
            [
                {
                    "id": p["profileId"],
                    "name": p.get("name"),
                    "civ": p.get("civName"),
                    "civKey": p.get("civ"),
                    "won": p.get("won"),
                    "slot": p.get("slot"),
                    "color": p.get("colorHex"),
                }
                for p in t["players"]
            ]
            for t in m["teams"]
        ],
    }


RECHECK_DAYS = 7


def main():
    ids = sorted({i for p in PLAYERS for i in p["profileIds"]})
    start = CONFIG["ratingStart"]
    path = ROOT / "data" / "games.json"
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    since = start
    games = {}
    if old.get("from", "9999") <= start and old.get("games"):
        newest = max(g["started"] for g in old["games"])
        cut = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(
            calendar.timegm(time.strptime(newest[:19], "%Y-%m-%dT%H:%M:%S")) - RECHECK_DAYS * 86400))
        since = max(start, cut)
        games = {g["id"]: g for g in old["games"] if start <= g["started"] < since}
    page = 1
    while True:
        d = fetch({
            "profile_ids": ",".join(map(str, ids)),
            "leaderboard_ids": "unranked",
            "per_page": 100,
            "page": page,
        })
        ms = d.get("matches") or []
        for m in ms:
            if m["started"] >= since and "balkan" in (m.get("name") or "").lower():
                games[m["matchId"]] = slim(m)
        print(f"page {page}: {len(ms)} matches, oldest {ms[-1]['started'] if ms else '-'}, balkan so far {len(games)}")
        if not ms or ms[-1]["started"] < since:
            break
        page += 1
        time.sleep(0.8)
    out = sorted(games.values(), key=lambda g: g["started"])
    path.write_text(
        json.dumps({"built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "from": start, "games": out},
                   ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")
    print(f"saved {len(out)} games")


if __name__ == "__main__":
    main()
