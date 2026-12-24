"""Download Balkan lobby games for all listed players from aoe2companion and save
them as data/games.json. The website loads this snapshot first and then fetches only
newer games live, so it opens fast and does not hit the API rate limit.

Keeps games from config `ratingStart` (Komunjara Elo uses the whole year). After the first full
download only the last RECHECK_DAYS are downloaded again; older games are kept from the file.

Games added by hand: config `extraGames` lists match ids of games with our players whose lobby name has
no "balkan". They are downloaded by id and marked "manual" (they count like Balkan lobby games).
Games the service never got at all: data/manual-games.json holds them whole (teams and winner, marked "byHand");
the real data replaces them if it arrives later.

Early drops: a game whose replay shows nobody reached Feudal (and that took under NO_FEUDAL_MINUTES) is marked
"noFeudal" and does not count (it was dropped and remade). tools/replay_stats.py marks new games too.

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


def fetch_one(match_id):
    req = urllib.request.Request(f"{API}/{match_id}", headers={"User-Agent": "aoe-balkan-ladder"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError:
        return None


def add_by_hand(games, start):
    """Games from data/manual-games.json that the download did not bring. games: id -> game, changed in place."""
    path = ROOT / "data" / "manual-games.json"
    for g in json.loads(path.read_text(encoding="utf-8"))["games"] if path.exists() else []:
        have = games.get(g["id"])
        if g["started"] >= start and (have is None or have.get("byHand")):
            games[g["id"]] = g
            print(f"entered by hand: {g['id']} {g['map']} {g['started'][:16]}")


RECHECK_DAYS = 7
NO_FEUDAL_MINUTES = 15


def mark_no_feudal(games, stats=None):
    """Sets g["noFeudal"] on games whose replay stats show no player in Feudal. Returns True if anything changed.
    stats: the "games" part of data/replays.json (read from the file when not given)."""
    if stats is None:
        path = ROOT / "data" / "replays.json"
        stats = json.loads(path.read_text(encoding="utf-8")).get("games", {}) if path.exists() else {}
    changed = False
    for g in games:
        r = stats.get(str(g["id"]))
        minutes = None
        if g.get("finished"):
            t = lambda x: calendar.timegm(time.strptime(x[:19], "%Y-%m-%dT%H:%M:%S"))
            minutes = (t(g["finished"]) - t(g["started"])) / 60
        flag = bool(r and r.get("players") and minutes is not None and minutes < NO_FEUDAL_MINUTES
                    and all(p.get("feudal") is None for p in r["players"]))
        if flag != bool(g.get("noFeudal")):
            changed = True
            if flag:
                g["noFeudal"] = True
            else:
                g.pop("noFeudal", None)
    return changed


def save(path, start, out):
    path.write_text(
        json.dumps({"built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "from": start, "games": out},
                   ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")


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
    extra = set(CONFIG.get("extraGames") or [])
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
            elif m["started"] >= since and m["matchId"] in extra:
                games[m["matchId"]] = {**slim(m), "manual": True}
        print(f"page {page}: {len(ms)} matches, oldest {ms[-1]['started'] if ms else '-'}, balkan so far {len(games)}")
        if not ms or ms[-1]["started"] < since:
            break
        page += 1
        time.sleep(0.8)
    for gid in sorted(extra - set(games)):
        m = fetch_one(gid)
        if m and m["started"] >= start:
            games[gid] = {**slim(m), "manual": True}
            print(f"added by hand: {gid} {m.get('name')!r} {m['started'][:16]}")
        else:
            print(f"extraGames: {gid} not found or before {start}")
    add_by_hand(games, start)
    for gid, g in games.items():
        if gid in extra and "balkan" not in (g.get("name") or "").lower():
            g["manual"] = True
        else:
            g.pop("manual", None)
    out = sorted(games.values(), key=lambda g: g["started"])
    mark_no_feudal(out)
    save(path, start, out)
    print(f"saved {len(out)} games ({sum(1 for g in out if g.get('manual'))} added by hand, "
          f"{sum(1 for g in out if g.get('noFeudal'))} early drops without Feudal)")


if __name__ == "__main__":
    main()
