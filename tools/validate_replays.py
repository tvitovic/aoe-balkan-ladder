"""Checks the replay stats (data/replays) against the match data from aoe2companion (data/games.json).

Run:  python tools/validate_replays.py
Writes docs/replay-validation.md and prints the same report. Exit code 1 if a check fails.

What it checks:
  1. Coverage: how many counted 4v4 games have replay stats.
  2. Player mapping (replay player = lobby slot + 1):
     - only players of the losing team resign,
     - tribute goes to teammates,
     - civ-specific units (seen with one civ in 95%+ of cases) are made by a player of that civ.
  3. Times: Feudal < Castle < Imperial with research time between, no Feudal click before 5:00.
  4. Length: replay game time vs real time of the match (game runs 1.7x real time; more is impossible).
  5. Ranges: every player has commands and villagers, APM and counts in sane ranges.
  6. Sample size per player (games with a replay).
"""
import collections
import json
import pathlib
import sys
sys.stdout.reconfigure(encoding="utf-8")
from datetime import datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
SPEED = 1.7          # game seconds per real second at normal speed
MIN_AWARD_GAMES = json.loads((ROOT / "data/config.json").read_text(encoding="utf-8")).get("awardMinGames", 25)


def mmss(ms):
    s = round(ms / 1000)
    return f"{s // 60}:{s % 60:02d}"


def main():
    games = {g["id"]: g for g in json.loads((ROOT / "data/games.json").read_text(encoding="utf-8"))["games"]}
    index = json.loads((ROOT / "data/replays.json").read_text(encoding="utf-8"))
    players = json.loads((ROOT / "data/players.json").read_text(encoding="utf-8"))["players"]
    nick = {i: p["nickname"] for p in players for i in p["profileIds"]}

    cfg = json.loads((ROOT / "data/config.json").read_text(encoding="utf-8"))
    size = cfg.get("teamSize", 4)

    def counted(g):
        """Same rules as js/ladder.js skipReason."""
        if cfg["lobbyMatch"] not in (g.get("name") or "").lower() or g["started"] < cfg["seasonStart"]:
            return False
        if len(g["teams"]) != 2 or any(len(t) != size for t in g["teams"]):
            return False
        everyone = [p for t in g["teams"] for p in t]
        if sum(1 for p in everyone if p["id"] in nick) < cfg["minListedShare"] * len(everyone):
            return False
        if sum(1 for t in g["teams"] if any(p.get("won") is True for p in t)) != 1:
            return False
        if g.get("finished"):
            real = (datetime.fromisoformat(g["finished"].replace("Z", "+00:00")) - datetime.fromisoformat(g["started"].replace("Z", "+00:00"))).total_seconds()
            if real < 5 * 60:
                return False
        return True

    four = [g for g in games.values() if counted(g)]
    details = {}
    for g in four:
        f = ROOT / "data/replays" / f"{g['id']}.json"
        if f.exists():
            details[g["id"]] = json.loads(f.read_text(encoding="utf-8"))

    lines, failed = [], False

    def check(name, ok, total, detail="", limit=0.02):
        """ok/total must be at least 1 - limit to pass."""
        nonlocal failed
        bad = total - ok
        good = total == 0 or bad / total <= limit
        failed |= not good
        lines.append(f"| {'✅' if good else '❌'} | {name} | {ok}/{total} ({100 * ok / total if total else 100:.1f}%) | {detail} |")

    # 1. Coverage
    missing = [g["id"] for g in four if g["id"] not in details]
    lines += ["## 1. Coverage", "",
              f"- Games that count for the ladder: **{len(four)}** (same rules as the ladder: Balkan lobby, 4v4, this season, result, 5+ minutes)",
              f"- With replay stats: **{len(details)}** ({100 * len(details) / len(four):.0f}%)",
              f"- Without a replay (Microsoft has no copy, or not processed yet): {len(missing)}",
              f"- Old format (version < 3, missing the newest stats): {sum(1 for d in details.values() if d.get('version', 0) < 3)}",
              "", "## 2.–5. Checks", "", "| | Check | Passed | Note |", "|---|---|---|---|"]

    # 2a. The losing team resigns. Winners may also leave at the end, so compare counts per game.
    res_ok = res_all = 0
    bad_resign = []
    for gid, d in details.items():
        lost = sum(1 for p in d["players"] if p.get("resign") is not None and not p["won"])
        won = sum(1 for p in d["players"] if p.get("resign") is not None and p["won"])
        if lost + won:
            res_all += 1
            if lost >= won:
                res_ok += 1
            else:
                bad_resign.append(str(gid))
    check("The losing team resigns (more resigns than the winners)", res_ok, res_all,
          "winners leaving after GG is normal; more winner resigns = teams swapped" + (f"; e.g. {', '.join(bad_resign[:3])}" if bad_resign else ""))

    # 2b. Tribute to teammates
    tr_ok = tr_all = 0
    for d in details.values():
        team_of = {p["name"]: p["team"] for p in d["players"]}
        for p in d["players"]:
            for to in (p.get("tributeTo") or {}):
                if to in team_of:
                    tr_all += 1
                    tr_ok += team_of[to] == p["team"]
    check("Tribute goes to a teammate", tr_ok, tr_all, "nobody sends resources to the enemy")

    # 2c. Civ-specific units
    by_unit = collections.defaultdict(collections.Counter)
    for d in details.values():
        for p in d["players"]:
            for u in (p.get("units") or {}):
                by_unit[u][p["civ"]] += 1
    civ_unit = {}
    for u, c in by_unit.items():
        civ, n = c.most_common(1)[0]
        total = sum(c.values())
        if total >= 5 and n / total >= 0.95 and len(c) <= 3:
            civ_unit[u] = civ
    cu_ok = cu_all = 0
    for d in details.values():
        for p in d["players"]:
            for u in (p.get("units") or {}):
                if u in civ_unit:
                    cu_all += 1
                    cu_ok += civ_unit[u] == p["civ"]
    check("Civ-specific units made by that civ", cu_ok, cu_all, f"{len(civ_unit)} units seen with one civ only (e.g. {', '.join(list(civ_unit)[:4])})")

    # 3. Age times
    order_ok = order_all = 0
    early = []
    for gid, d in details.items():
        for p in d["players"]:
            f, c, i = p.get("feudal"), p.get("castle"), p.get("imperial")
            if f is not None:
                order_all += 1
                good = f >= 5 * 60000 and (c is None or c >= f + 130000) and (i is None or (c is not None and i >= c + 160000))
                order_ok += good
                if not good:
                    early.append(f"{gid} {p['name']} F{mmss(f)}" + (f" C{mmss(c)}" if c else "") + (f" I{mmss(i)}" if i else ""))
    check("Feudal ≥ 5:00, Castle after Feudal research, Imperial after Castle research", order_ok, order_all,
          "a click before 5:00 is a misclick that was cancelled; left out of averages. " + "; ".join(early[:3]))

    # 4. Length vs real time
    len_ok = len_all = 0
    pauses = []
    for gid, d in details.items():
        g = games[gid]
        real = (datetime.fromisoformat(g["finished"].replace("Z", "+00:00")) - datetime.fromisoformat(g["started"].replace("Z", "+00:00"))).total_seconds()
        if real <= 0:
            continue
        len_all += 1
        game_s = d["length"] / 1000
        ratio = game_s / real
        len_ok += ratio <= SPEED * 1.03
        pauses.append(max(0, real - game_s / SPEED))
    pauses.sort()
    check("Replay length fits the real match time", len_ok, len_all,
          f"game time ≤ 1.7× real time; real time left over (pauses, loading): median {mmss(pauses[len(pauses) // 2] * 1000) if pauses else '–'}")

    # 5. Ranges
    rng_ok = rng_all = 0
    odd = []
    for gid, d in details.items():
        for p in d["players"]:
            rng_all += 1
            good = 0 < p["apm"] <= 400 and 0 < p["villagers"] <= 600 and p["military"] >= 0
            rng_ok += good
            if not good:
                odd.append(f"{gid} {p['name']} apm {p['apm']} vils {p['villagers']}")
    check("Every player has commands, villagers and sane APM", rng_ok, rng_all, "; ".join(odd[:3]) or "a player who dropped at the start fails this")

    # 6. Sample size
    count = collections.Counter(nick.get(p["id"], p["name"]) for d in details.values() for p in d["players"])
    lines += ["", f"## 6. Games with a replay per player (season awards need {MIN_AWARD_GAMES}+)", "",
              "| Player | Games | In awards |", "|---|---|---|"]
    for n, c in count.most_common():
        lines.append(f"| {n} | {c} | {'yes' if c >= MIN_AWARD_GAMES else 'no'} |")

    report = "# Replay stats validation\n\n" + f"Generated {datetime.now():%Y-%m-%d %H:%M} by tools/validate_replays.py\n\n" + "\n".join(lines) + "\n"
    (ROOT / "docs/replay-validation.md").write_text(report, encoding="utf-8")
    print(report)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
