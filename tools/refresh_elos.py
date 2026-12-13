"""Refresh each player's current official elos (RM 1v1 and RM Team) and Steam profile picture
(`avatar`) in data/players.json.

Also stores, over all of a player's accounts, what Komunjara Elo needs for its starting point
and for how settled the official 1v1 Elo is:
  rm1v1All      current 1v1 Elo, accounts weighted by their 1v1 games in the last 6 months
  rm1v1Max      highest 1v1 Elo ever on any account
  rm1v1AllGames ranked 1v1 games on all accounts (the API's counter is sometimes reset, so the
                rating history's game number is used when it is higher)
  rm1v1Recent   ranked 1v1 games on all accounts in the last 6 months
  rm1v1Last     date of the last ranked 1v1 game

Usage:  python tools/refresh_elos.py
"""
import json
import re
import pathlib
import time
import datetime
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


RECENT_DAYS = 182


def one_v_one(d):
    """[rating, max, games, games in the last 6 months, last game] of one account's RM 1v1."""
    lb = next((l for l in d.get("leaderboards") or [] if l["leaderboardId"] == "rm_1v1"), {})
    hist = next((r["ratings"] for r in d.get("ratings") or [] if r["leaderboardId"] == "rm_1v1"), [])
    cut = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=RECENT_DAYS)).isoformat()
    counted = max([h["games"] for h in hist if isinstance(h.get("games"), int) and h["games"] < 100000] or [0])
    return [lb.get("rating"), lb.get("maxRating"), max(lb.get("games") or 0, counted),
            sum(1 for h in hist if h.get("date", "") >= cut), (lb.get("lastMatchTime") or "")[:10] or None]


def combine(accounts):
    """One player's 1v1 numbers over all their accounts."""
    rated = [a for a in accounts if a[0] is not None]
    weight = (lambda a: a[3]) if any(a[3] for a in rated) else (lambda a: a[2])
    total = sum(weight(a) for a in rated)
    return {
        "rm1v1All": round(sum(a[0] * weight(a) for a in rated) / total) if total else (rated[0][0] if rated else None),
        "rm1v1AllGames": sum(a[2] for a in accounts),
        "rm1v1Recent": sum(a[3] for a in accounts),
        "rm1v1Last": max((a[4] for a in accounts if a[4]), default=None),
    }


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
        # 1v1 over all the player's accounts (e.g. Tomo, Sale): highest ever, games, recent games.
        accounts = [one_v_one(d)]
        for other in p["profileIds"]:
            if other == p["mainProfileId"]:
                continue
            time.sleep(0.7)
            od = fetch_profile(other)
            if "leaderboards" in od:
                accounts.append(one_v_one(od))
        new["rm1v1Max"] = max([a[1] for a in accounts if a[1]] or [None], key=lambda m: m or 0)
        new.update(combine(accounts))
        # Keep the old value when a ladder is missing from the answer (e.g. a temporary API gap).
        for k, v in new.items():
            if (v is not None or k == "rm1v1Last") and p.get(k) != v:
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
