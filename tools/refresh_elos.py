"""Refresh each player's current official elos (RM 1v1 and RM Team) in data/players.json.

The season's starting ratings use the frozen `start` values in the same file, so this only
changes what the site shows as the player's current official elo.

Usage:  python tools/refresh_elos.py
"""
import json
import pathlib
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
PATH = ROOT / "data" / "players.json"


def fetch_profile(pid):
    url = f"https://data.aoe2companion.com/api/profiles/{pid}"
    req = urllib.request.Request(url, headers={"User-Agent": "aoe-balkan-ladder"})
    for _ in range(6):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(10)
                continue
            raise
    raise RuntimeError(f"rate limited too many times for {pid}")


def main():
    data = json.loads(PATH.read_text(encoding="utf-8"))
    changed = 0
    for p in data["players"]:
        d = fetch_profile(p["mainProfileId"])
        if "leaderboards" not in d:
            print(f"skip {p['nickname']}: {d.get('error', 'no data')}")
            continue
        lb = {l["leaderboardId"]: l for l in d.get("leaderboards") or []}
        new = {
            "rm1v1": lb.get("rm_1v1", {}).get("rating"),
            "rm1v1Games": lb.get("rm_1v1", {}).get("games"),
            "rmTeam": lb.get("rm_team", {}).get("rating"),
            "rmTeamGames": lb.get("rm_team", {}).get("games"),
        }
        # Keep the old value when a ladder is missing from the answer (e.g. a temporary API gap).
        for k, v in new.items():
            if v is not None and p.get(k) != v:
                p[k] = v
                changed += 1
        time.sleep(0.7)
    data["elosUpdated"] = time.strftime("%Y-%m-%d", time.gmtime())
    PATH.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"updated {changed} values")


if __name__ == "__main__":
    main()
