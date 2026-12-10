"""Refresh each player's current official elos (RM 1v1 and RM Team) and Steam profile picture
(`avatar`) in data/players.json.

The season's starting ratings use the frozen `start` values in the same file, so this only
changes what the site shows as the player's current official elo.

Usage:  python tools/refresh_elos.py
"""
import json
import re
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


def steam_avatar(steam_id):
    """Medium (64 px) picture from the public Steam profile; None if private or not on Steam."""
    url = f"https://steamcommunity.com/profiles/{steam_id}?xml=1"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (aoe-balkan-ladder)"})
    if not str(steam_id).startswith("7656"):
        return None  # Xbox account: no public picture
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                text = r.read().decode("utf-8", "replace")
            break
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 3:
                time.sleep(30 * (attempt + 1))  # Steam limits bursts of profile requests
                continue
            print(f"steam {steam_id}: {e}")
            return None
        except (urllib.error.URLError, TimeoutError) as e:
            print(f"steam {steam_id}: {e}")
            return None
    time.sleep(2)
    m = re.search(r"<avatarMedium><!\[CDATA\[(https://[^\]]+)\]\]>", text)
    return m.group(1) if m else None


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
            "rm1v1Max": lb.get("rm_1v1", {}).get("maxRating"),
        }
        # Highest 1v1 ever: also look at the player's other accounts (e.g. Tomo, Sale).
        for other in p["profileIds"]:
            if other == p["mainProfileId"]:
                continue
            time.sleep(0.7)
            olb = {l["leaderboardId"]: l for l in fetch_profile(other).get("leaderboards") or []}
            m = olb.get("rm_1v1", {}).get("maxRating")
            if m and (new["rm1v1Max"] or 0) < m:
                new["rm1v1Max"] = m
        # Keep the old value when a ladder is missing from the answer (e.g. a temporary API gap).
        for k, v in new.items():
            if v is not None and p.get(k) != v:
                p[k] = v
                changed += 1
        # Profile picture: Steam account of the main profile, else of another listed profile.
        steam_ids = [d.get("steamId")]
        for other in p["profileIds"]:
            if other != p["mainProfileId"] and not any(steam_ids):
                time.sleep(0.7)
                steam_ids.append(fetch_profile(other).get("steamId"))
        avatar = next((a for a in (steam_avatar(i) for i in steam_ids if i) if a), None)
        if avatar and p.get("avatar") != avatar:
            p["avatar"] = avatar
            changed += 1
        time.sleep(0.7)
    data["elosUpdated"] = time.strftime("%Y-%m-%d", time.gmtime())
    PATH.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"updated {changed} values")


if __name__ == "__main__":
    main()
