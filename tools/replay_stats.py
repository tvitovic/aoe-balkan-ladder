"""Download replays of counted Balkan games and save per-player stats from them.

For every 4v4 Balkan game in data/games.json that has no stats yet, the replay is downloaded
from Microsoft's replay service (aoe.ms, any player's copy), read with the `mgz` library
(pip install mgz) and summarised into:

  data/replays/<matchId>.json  full stats of one game (timeline every 5 min, units, buildings)
  data/replays.json            short per-player stats of every game (for season facts)

A DE replay holds the commands players gave (build, train, research, market, tribute, flare,
resign...), not the game state, so kills, score and gathered resources are not available.
Times are in-game time (as on the in-game clock). Unit counts are units put in a queue, so
cancelled units are counted too.

Usage:  python tools/replay_stats.py [--limit N]
"""
import argparse
import collections
import datetime
import io
import json
import pathlib
import struct
import sys
import time
import urllib.error
import urllib.request
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
GAMES = ROOT / "data" / "games.json"
RUN_FOR = 12 * 60  # seconds one run may take: after a VERSION bump the old games are read again over several runs
RETRY_FOR = 24 * 3600  # seconds after a game ends to keep looking for its replay
OUT_DIR = ROOT / "data" / "replays"
INDEX = ROOT / "data" / "replays.json"
CONFIG = json.loads((ROOT / "data" / "config.json").read_text(encoding="utf-8"))
VERSION = 13  # bump to re-parse all replays after changing the stats (13: tcUsed, nomad base = the TC that was really built)

BUCKET_MS = 5 * 60 * 1000
NEAR = 30             # tiles: "near an enemy base" for attacks and forward buildings
ARMY = 3              # units in one command to count it as an army move (a lone scout is not an attack)
VILL_MS = 25_000      # villager train time
LOOM_MS = 25_000      # Loom research time
TECHS = {             # technology id -> key
    101: "feudal", 102: "castle", 103: "imperial", 22: "loom", 213: "wheelbarrow", 249: "handCart",
    202: "doubleBit", 203: "bowSaw", 14: "horseCollar", 13: "heavyPlow", 55: "goldMining", 278: "stoneMining",
}
# "Advanced" techs: Hand Cart, last economy upgrades, monastery and university technologies.
ADV_TECHS = {249, 221, 12, 182, 279,                                   # Hand Cart, Two-Man Saw, Crop Rotation, Gold/Stone Shaft
             316, 319, 441, 439, 231, 252, 45, 233, 230, 438,          # monastery
             50, 51, 47, 93, 377, 380, 608, 322, 54, 194, 64}          # university
VILLAGER = {83, 293}
FISHING = {13}       # fishing ships: economy, counted with the villagers ("villagers" = villagers + fishing ships)
NOT_MILITARY = VILLAGER | {128, 13, 2356, 17, 545, 125}  # trade cart, fishing ships, trade cog, transport, monk
CASTLES = {82, 1251, 1665}
TOWERS = {79, 566, 234, 235, 236}
OUTPOST = 598
FISH_TRAP = 199
# Chart markers. Unique techs: researched by one civ only in this season's replays
# (tools/unique_techs.json, made by scanning the replays; id -> name, null = name unknown in mgz data).
UNIQUE_TECHS = {int(k): v for k, v in json.loads((pathlib.Path(__file__).parent / "unique_techs.json").read_text(encoding="utf-8")).items()}
MARK_TECHS = {101: "Feudal Age", 102: "Castle Age", 103: "Imperial Age", 213: "Wheelbarrow", 249: "Hand Cart",
              377: "Siege Engineers", 316: "Redemption", 319: "Atonement", 252: "Fervor", 231: "Sanctity",
              233: "Illumination", 230: "Block Printing", 45: "Faith", 439: "Heresy", 438: "Theocracy"}
MARK_BUILDINGS = {82: "Castle", 1251: "Krepost", 1665: "Donjon", 1021: "Feitoria", 276: "Wonder"}
# In-game icons: "unit:4" -> ["Unit/17", "Archer"] (img/aoe/Unit/17.png), from the aoe2techtree civ trees.
ICONS = json.loads((pathlib.Path(__file__).parent / "aoe2_icons.json").read_text(encoding="utf-8"))


def icon(kind, oid, fallback=None):
    hit = ICONS.get(f"{kind}:{oid}") or (ICONS.get(fallback) if fallback else None)
    return hit[0] if hit else None


MAIN_UNIT = 10        # a unit queued 10+ times is a "main unit": mark when the player first made it
TRADE = {128, 204, 17}             # trade cart, trade cog
RAMS = {35, 1258, 422, 548}         # battering, capped, siege ram
# Siege workshop units: rams, mangonels, scorpions, bombard cannons, siege towers, siege elephants,
# rocket carts, organ guns, plus trebuchets (castle).
SIEGE = RAMS | {280, 550, 588, 279, 542, 36, 42, 331, 1690, 885, 1105, 1744, 1746, 1709, 1904, 1907, 1942, 1001, 1003}
TOWN_CENTERS = {71, 109, 141, 142, 481, 482, 483, 484, 597, 611, 612, 613, 614, 615, 616, 617, 618, 619, 620, 621}


def names():
    """Unit / building / technology names from the reference data that comes with mgz."""
    import aocref
    path = pathlib.Path(aocref.__file__).parent / "data" / "datasets" / "100.json"
    d = json.loads(path.read_text(encoding="utf-8"))
    return {int(k): v for k, v in d["objects"].items()}, {int(k): v for k, v in d["technologies"].items()}


def download(match_id, profile_ids):
    """(replay file bytes, profile id of the player whose copy it is), or (None, None) if no copy is available."""
    for pid in profile_ids:
        url = f"https://aoe.ms/replay/?gameId={match_id}&profileId={pid}"
        req = urllib.request.Request(url, headers={"User-Agent": "aoe-balkan-ladder"})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    data = r.read()
                break
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    data = None
                    break
                if e.code in (429, 500, 502, 503) and attempt < 2:
                    time.sleep(10 * (attempt + 1))
                    continue
                data = None
                break
            except (urllib.error.URLError, TimeoutError):
                data = None
                time.sleep(5)
        if data and data[:2] == b"PK":
            z = zipfile.ZipFile(io.BytesIO(data))
            return z.read(z.namelist()[0]), pid
        time.sleep(0.5)
    return None, None


def read_actions(record):
    """(game ms, action name, payload) for every player command, player chat messages (ms, player, text), and the game length."""
    from mgz import fast
    f = io.BytesIO(record)
    header_len = struct.unpack("<I", f.read(4))[0]
    f.seek(header_len)
    fast.meta(f)
    t = 0
    actions = []
    chats = []
    while True:
        try:
            op, payload = fast.operation(f)
        except EOFError:
            break
        except Exception:  # a newer patch can add unknown data at the end; keep what was read
            break
        if op == fast.Operation.SYNC:
            t += payload[0]
        elif op == fast.Operation.ACTION:
            actions.append((t, payload[0].name, payload[1]))
        elif op == fast.Operation.CHAT:
            try:
                m = json.loads(payload)
                chats.append((t, m.get("player"), m.get("message") or ""))
            except (ValueError, AttributeError):
                pass
    return actions, chats, t


def write(path, text):
    """Write a file; retry briefly when Windows has it locked (antivirus, a local web server reading it)."""
    for attempt in range(5):
        try:
            path.write_text(text, encoding="utf-8")
            return
        except OSError:
            if attempt == 4:
                raise
            time.sleep(1 + attempt)


def events_of(s, objects):
    """Chart markers [ms, kind, label]: kind b = key building, tc = Town Center, t = key tech,
    ut = unique tech, m = first military unit or a new main unit (queued MAIN_UNIT+ times)."""
    ev = list(s["events"])
    first = sorted(s["unitFirst"].items(), key=lambda kv: kv[1])
    for i, (uid, ms) in enumerate(first):
        name = objects.get(uid, str(uid))
        if i == 0:
            ev.append([ms, "m", f"First unit: {name}", icon("unit", uid)])
        elif s["units"][name] >= MAIN_UNIT:
            ev.append([ms, "m", f"Switch to {name}", icon("unit", uid)])
    return sorted(ev, key=lambda e: e[0])


def nomad_game(starts):
    """Is this a nomad start (nobody has a Town Center)? Decided for the whole game, because one player
    alone can mislead: Chinese queue their first villager late, so their extra Castle Age TC looked like
    a nomad TC. starts: per player (first TC placed, first use of a TC: villager, Loom or Feudal), ms or None.
    Nomad when more players placed a TC in the first 5 minutes than used one they had not placed."""
    had = sum(1 for tc, use in starts if use is not None and (tc is None or use < tc))
    placed = sum(1 for tc, use in starts if tc is not None and tc < 5 * 60000 and (use is None or use >= tc))
    return placed > had


def summarise(game, record, objects, technologies, recorder=None):
    actions, chats, length = read_actions(record)
    players = {}
    for team_no, team in enumerate(game["teams"]):
        for p in team:
            if p.get("slot") is None:
                return None
            players[p["slot"] + 1] = {"id": p["id"], "name": p["name"], "civ": p["civ"], "team": team_no, "won": p["won"]}
    buckets = int(length // BUCKET_MS) + 1
    st = {pid: {
        "actions": 0, "tech": {}, "units": collections.Counter(), "buildings": collections.Counter(),
        "villagers": 0, "fishingShips": 0, "military": 0, "firstMilitary": None, "firstMilitaryUnit": None,
        "firstCastle": None, "castles": 0, "towers": 0, "townCenters": 0, "walls": 0, "farms": 0,
        "techs": 0, "techSet": set(), "sold": 0, "bought": 0, "tributeSent": 0, "tributeTo": collections.Counter(),
        "flares": 0, "deletes": 0, "resign": None, "firstTc": None, "firstVillager": None,
        "outposts": 0, "fishTraps": 0, "events": [], "unitFirst": {}, "marked": set(), "firstTower": None, "firstFarm": None, "tradeUnits": 0, "firstTrade": None, "rams": 0, "siege": 0,
        "builders": set(), "deleted": [], "early": [], "tcSpots": [], "tcPos": None, "palisade": 0, "stone": 0,
        "moves": [], "placed": [], "spots": set(),
        "tcQueue": [],
        "timeline": {"villagers": [0] * buckets, "military": [0] * buckets, "buildings": [0] * buckets,
                     "techs": [0] * buckets, "apm": [0] * buckets},
    } for pid in players}

    for ms, name, a in actions:
        pid = a.get("player_id")
        if pid not in st:
            continue
        s = st[pid]
        b = int(ms // BUCKET_MS)
        if name != "GAME":
            s["actions"] += 1
            s["timeline"]["apm"][b] += 1
        if name in ("MOVE", "ORDER", "PATROL", "DE_ATTACK_MOVE") and a.get("x") is not None and a["x"] >= 0:
            s["moves"].append((ms, a["x"], a["y"], a.get("object_ids") or []))
        if name == "DE_QUEUE":
            uid, n = a["unit_id"], max(1, a.get("amount") or 1)
            s["units"][objects.get(uid, str(uid))] += n
            if uid in TRADE:
                s["tradeUnits"] += n
                s["firstTrade"] = s["firstTrade"] if s["firstTrade"] is not None else ms
            if uid in RAMS:
                s["rams"] += n
            if uid in SIEGE:
                s["siege"] += n
            if uid in VILLAGER:
                s["villagers"] += n
                s["timeline"]["villagers"][b] += n
                s["firstVillager"] = s["firstVillager"] if s["firstVillager"] is not None else ms
                if "feudal" not in s["tech"]:
                    s["tcQueue"].append((ms, n * VILL_MS))
            elif uid in FISHING:
                s["villagers"] += n
                s["fishingShips"] += n
                s["timeline"]["villagers"][b] += n
            elif uid not in NOT_MILITARY:
                s["unitFirst"].setdefault(uid, ms)
                s["military"] += n
                s["timeline"]["military"][b] += n
                if s["firstMilitary"] is None:
                    s["firstMilitary"], s["firstMilitaryUnit"] = ms, objects.get(uid, str(uid))
        elif name == "BUILD":
            bid = a["building_id"]
            s["builders"].update(a.get("object_ids") or [])
            # A second placement of the same building on the same tile (a re-placed or re-ordered
            # foundation) counts once. Farms and fish traps are rebuilt on the same spot for real.
            if bid != 50 and bid != FISH_TRAP:
                spot = (bid, int(a["x"]), int(a["y"]))
                if spot in s["spots"]:
                    continue
                s["spots"].add(spot)
            s["placed"].append((ms, a["x"], a["y"], bid))
            if ms < 8 * 60000:
                s["early"].append((a["x"], a["y"]))
            if bid in TOWN_CENTERS:
                s["tcSpots"].append((ms, a["x"], a["y"]))
            s["buildings"][objects.get(bid, str(bid))] += 1
            if bid in MARK_BUILDINGS:
                s["events"].append([ms, "b", MARK_BUILDINGS[bid], icon("building", bid)])
            elif bid in TOWN_CENTERS:
                s["events"].append([ms, "tc", "Town Center", icon("building", bid, "building:109")])
            s["timeline"]["buildings"][b] += 1
            if bid in CASTLES:
                s["castles"] += 1
                s["firstCastle"] = s["firstCastle"] if s["firstCastle"] is not None else ms
            elif bid in TOWERS:
                s["towers"] += 1
                s["firstTower"] = s["firstTower"] if s["firstTower"] is not None else ms
            elif bid == OUTPOST:
                s["outposts"] += 1
            elif bid == FISH_TRAP:
                s["fishTraps"] += 1
            elif bid in TOWN_CENTERS:
                s["townCenters"] += 1
                s["firstTc"] = s["firstTc"] if s["firstTc"] is not None else ms
            elif bid == 50:
                s["farms"] += 1
                s["firstFarm"] = s["firstFarm"] if s["firstFarm"] is not None else ms
        elif name == "RESEARCH":
            tid = a["technology_id"]
            s["techs"] += 1
            s["techSet"].add(tid)
            if tid not in s["marked"]:
                if tid in MARK_TECHS:
                    s["events"].append([ms, "t", MARK_TECHS[tid], icon("tech", tid)])
                elif tid in UNIQUE_TECHS:
                    name = UNIQUE_TECHS[tid] or (ICONS.get(f"tech:{tid}") or [None, "Unique tech"])[1]
                    s["events"].append([ms, "ut", name, icon("tech", tid)])
                s["marked"].add(tid)
            s["timeline"]["techs"][b] += 1
            key = TECHS.get(tid)
            if key == "loom" and "feudal" not in s["tech"] and "loom" not in s["tech"]:
                s["tcQueue"].append((ms, LOOM_MS))
            if key and key not in s["tech"]:
                s["tech"][key] = ms
        elif name == "WALL":
            s["walls"] += 1
            s["builders"].update(a.get("object_ids") or [])
            tiles = max(abs(a["x_end"] - a["x"]), abs(a["y_end"] - a["y"])) + 1
            if a.get("building_id") == 117:
                s["stone"] += tiles
            else:
                s["palisade"] += tiles
        elif name == "SELL":
            s["sold"] += a.get("amount", 1)
        elif name == "BUY":
            s["bought"] += a.get("amount", 1)
        elif name == "DE_TRIBUTE":
            total = sum(a.get(k, 0) for k in ("food", "wood", "stone", "gold"))
            target = a.get("target_player_id")
            target = target[0] if isinstance(target, (bytes, bytearray)) else target
            if total > 0:
                s["tributeSent"] += total
                s["tributeTo"][target] += total
        elif name == "FLARE":
            s["flares"] += 1
        elif name == "DELETE":
            s["deletes"] += 1
            s["deleted"].extend(a.get("object_ids") or [])
        elif name == "RESIGN":
            s["resign"] = s["resign"] if s["resign"] is not None else ms

    # First use of a Town Center (villager or Loom queued): on nomad maps the moment the first TC stood, because
    # neither can be queued before. A replay holds only commands, so the end of a construction is not in it.
    # The TC in use is the last one placed before that: a foundation given up for another spot does not count.
    for s in st.values():
        s["tcUse"] = min((x for x in (s["firstVillager"], s["tech"].get("loom")) if x is not None), default=None)
        spots = [p for p in s["tcSpots"] if s["tcUse"] is None or p[0] <= s["tcUse"]] or s["tcSpots"][:1]
        s["tcPos"] = spots[-1 if s["tcUse"] is not None else 0][1:] if spots else None

    # Base of each player: first Town Center built (nomad), else the middle of buildings placed
    # in the first 8 minutes. Used for attacks, forward buildings and nomad TC spots.
    def median(xs):
        xs = sorted(xs)
        return xs[len(xs) // 2] if xs else None
    base = {}
    for pid in players:
        s = st[pid]
        if s["tcPos"] and s["firstTc"] is not None and s["firstTc"] < 5 * 60000:
            base[pid] = s["tcPos"]
        elif s["early"]:
            base[pid] = (median([p[0] for p in s["early"]]), median([p[1] for p in s["early"]]))
    dist = lambda a, b: ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5
    enemies = {pid: [q for q in players if players[q]["team"] != players[pid]["team"] and q in base] for pid in players}
    allies = {pid: [q for q in players if players[q]["team"] == players[pid]["team"] and q != pid and q in base] for pid in players}

    def near_enemy(pid, x, y):
        own = base.get(pid)
        for q in enemies[pid]:
            d = dist((x, y), base[q])
            if d <= NEAR and (own is None or d < dist((x, y), own)):
                return True
        return False

    # Army moves (3+ units that never built anything) near an enemy base, with the enemy whose base it was.
    def army_moves(pid):
        s = st[pid]
        return [(ms, x, y) for ms, x, y, ids in s["moves"] if len([i for i in ids if i not in s["builders"]]) >= ARMY and near_enemy(pid, x, y)]
    hits = {pid: [] for pid in players}   # pid -> times enemy armies came into his base
    for pid in players:
        for ms, x, y in army_moves(pid):
            q = min(enemies[pid], key=lambda q: dist((x, y), base[q]))
            hits[q].append(ms)
    # First victim: per team, the player whose base the enemy's first army move went to.
    victims = set()
    for team in {i["team"] for i in players.values()}:
        firsts = [(min(hits[q]), q) for q in players if players[q]["team"] == team and hits[q]]
        if firsts:
            victims.add(min(firsts)[1])

    # Player chat seen in this copy of the replay (messages to everyone, and team messages of the recorder's team:
    # the other team's team chat is not in the file). Left out: lobby chat (before the game), system lines,
    # taunts and messages of numbers only, and plain "gg" / "wp" (everyone says it at the end).
    chat = collections.Counter()
    for ms, who, text in chats:
        words = text.lower().replace(",", " ").replace("!", " ").split()
        if ms <= 1000 or who not in players or "<player_id" in text or not words or "".join(words).isdigit():
            continue
        if all(w in ("gg", "wp", "ggwp", "ggs", "gl", "hf", "glhf") for w in words):
            continue
        chat[who] += 1

    is_nomad = nomad_game([(s["firstTc"], min((x for x in (s["firstVillager"], s["tech"].get("loom"), s["tech"].get("feudal")) if x is not None), default=None))
                           for s in st.values()])
    out_players = []
    for pid, info in sorted(players.items()):
        s = st[pid]
        feudal = s["tech"].get("feudal")
        # Dark Age idle TC time, only when the TC was there from the start (villager queued in the
        # first 30 s, before any TC was placed). The TC queue is replayed: each villager takes 25 s,
        # Loom 25 s; whenever the queue is empty before the next click, the TC stands idle.
        # Ends at the Feudal click. Cancelled villagers are not in the replay, so idle can be a bit low.
        idle = None
        started_with_tc = s["firstVillager"] is not None and s["firstVillager"] < 30_000 and (s["firstTc"] is None or s["firstTc"] > s["firstVillager"])
        if feudal and started_with_tc:
            idle, busy_until = 0, 0
            for ms, dur in sorted(s["tcQueue"]):
                if ms >= feudal:
                    break
                idle += max(0, ms - busy_until)
                busy_until = max(busy_until, ms) + dur
            idle += max(0, feudal - busy_until)
        # Army moves near an enemy base: 3+ units that never built anything (so not villagers).
        attacks = [ms for ms, x, y, ids in s["moves"] if len([i for i in ids if i not in s["builders"]]) >= ARMY and near_enemy(pid, x, y)]
        forward = [p for p in s["placed"] if p[3] not in (50,) and near_enemy(pid, p[1], p[2])]
        # Base size: median distance of own buildings (not farms or fish traps) from the player's base.
        own = [dist((p[1], p[2]), base[pid]) for p in s["placed"] if pid in base and p[3] not in (50, FISH_TRAP)]
        spread = round(sorted(own)[len(own) // 2], 1) if len(own) >= 5 else None
        # Nomad start: no starting TC, the player placed one. How close was it to enemies?
        nomad = is_nomad and s["firstTc"] is not None
        tc_used = s["tcUse"] if nomad and s["tcUse"] is not None and s["tcUse"] >= s["firstTc"] else None
        tc_enemy = tc_ally = None
        if nomad and s["tcPos"]:
            de = [dist(s["tcPos"], st[q]["tcPos"]) for q in players if players[q]["team"] != info["team"] and st[q]["tcPos"]]
            da = [dist(s["tcPos"], st[q]["tcPos"]) for q in players if players[q]["team"] == info["team"] and q != pid and st[q]["tcPos"]]
            tc_enemy = round(min(de)) if de else None
            tc_ally = round(min(da)) if da else None
        tl = s["timeline"]
        cum = lambda xs: [sum(xs[: i + 1]) for i in range(len(xs))]
        out_players.append({
            **info, "pid": pid,
            "apm": round(s["actions"] / (length / 60000)) if length else 0,
            **{k: s["tech"].get(k) for k in TECHS.values()},
            "darkIdle": idle,
            "villagers": s["villagers"], "fishingShips": s["fishingShips"], "military": s["military"],
            "firstMilitary": s["firstMilitary"], "firstMilitaryUnit": s["firstMilitaryUnit"],
            "firstCastle": s["firstCastle"], "castles": s["castles"], "towers": s["towers"],
            "townCenters": s["townCenters"], "walls": s["walls"], "farms": s["farms"], "techs": s["techs"],
            "sold": s["sold"], "bought": s["bought"], "tributeSent": round(s["tributeSent"]),
            "tributeTo": {players[k]["name"]: round(v) for k, v in s["tributeTo"].items() if k in players},
            "flares": s["flares"], "deletes": s["deletes"], "resign": s["resign"],
            "deletedVillagers": len(set(s["deleted"]) & s["builders"]),
            "events": events_of(s, objects),
            "outposts": s["outposts"], "fishTraps": s["fishTraps"], "firstTower": s["firstTower"], "firstFarm": s["firstFarm"],
            "tradeUnits": s["tradeUnits"], "firstTrade": s["firstTrade"], "rams": s["rams"], "siege": s["siege"],
            "palisade": s["palisade"], "stone": s["stone"],
            "attacks": len(attacks), "firstAttack": attacks[0] if attacks else None, "forward": len(forward),
            "forwardCastles": len([p for p in forward if p[3] in CASTLES]),
            "uniqueTechs": len(s["techSet"] & UNIQUE_TECHS.keys()), "advTechs": len(s["techSet"] & ADV_TECHS),
            "spread": spread, "hits": len(hits[pid]), "firstVictim": (pid in victims) if any(players[v]["team"] == info["team"] for v in victims) else None,
            "chat": chat[pid], "recorder": info["id"] == recorder,
            "nomad": nomad, "firstTc": s["firstTc"] if nomad else None,
            "tcUsed": tc_used,
            "tcEnemy": tc_enemy, "tcAlly": tc_ally,
            # Maps with a starting TC: when the second one was placed (None = never).
            "secondTc": None if is_nomad else s["firstTc"],
            "units": dict(s["units"].most_common(12)),
            "buildings": dict(s["buildings"].most_common(12)),
            "timeline": {
                "villagers": cum(tl["villagers"]), "military": cum(tl["military"]),
                "buildings": cum(tl["buildings"]), "techs": cum(tl["techs"]),
                "apm": [round(x / 5) for x in tl["apm"]],
            },
        })
    return {"id": game["id"], "version": VERSION, "length": length, "bucketMs": BUCKET_MS, "players": out_players}


SHORT = ["pid", "id", "team", "won", "apm", "feudal", "castle", "imperial", "loom", "wheelbarrow", "handCart",
         "doubleBit", "horseCollar", "darkIdle", "villagers", "fishingShips", "military", "firstMilitary", "firstMilitaryUnit",
         "firstCastle", "castles", "towers", "walls", "techs", "sold", "bought", "tributeSent", "flares", "deletes", "resign",
         "deletedVillagers", "palisade", "stone", "attacks", "firstAttack", "forward", "nomad", "firstTc", "tcUsed", "tcEnemy", "tcAlly", "secondTc",
         "townCenters", "farms", "fishTraps", "outposts", "firstTower", "firstFarm", "tradeUnits", "firstTrade", "rams", "siege",
         "forwardCastles", "uniqueTechs", "advTechs", "spread", "hits", "firstVictim", "chat", "recorder"]


# Not army: left out of the top unit ("main army").
NOT_ARMY = {"Villager", "Fishing Ship", "Trade Cart", "Trade Cog", "Transport Ship"}


def top_unit(units):
    return max(((u, n) for u, n in units.items() if u not in NOT_ARMY), key=lambda kv: kv[1], default=(None, 0))


def short(summary):
    """Compact version for data/replays.json: the fields season facts need, plus the top army unit."""
    return {"id": summary["id"], "length": summary["length"], "players": [
        {**{k: p.get(k) for k in SHORT}, "topUnit": top_unit(p["units"])}
        for p in summary["players"]]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0, help="parse at most N new games")
    ap.add_argument("--cache", help="folder to keep downloaded replays in (not in the repository)")
    args = ap.parse_args()
    objects, technologies = names()
    games = json.loads(GAMES.read_text(encoding="utf-8"))["games"]
    size = CONFIG.get("teamSize", 4)
    OUT_DIR.mkdir(exist_ok=True)
    index = json.loads(INDEX.read_text(encoding="utf-8")) if INDEX.exists() else {"games": {}, "missing": {}}
    done, began = 0, time.time()
    for g in sorted(games, key=lambda g: g["started"], reverse=True):
        if len(g["teams"]) != 2 or any(len(t) != size for t in g["teams"]):
            continue
        if g["started"] < CONFIG["seasonStart"]:
            continue  # games.json goes back to January for Komunjara Elo; stats are for the season
        if any(p.get("slot") is None for t in g["teams"] for p in t):
            continue  # entered by hand (data/manual-games.json): no slots, so players cannot be matched to a replay
        key = str(g["id"])
        path = OUT_DIR / f"{key}.json"
        if path.exists() and key in index["games"]:
            old = json.loads(path.read_text(encoding="utf-8"))
            if old.get("version") == VERSION:
                continue
        # aoe.ms often has the replay only an hour or more after the game: keep trying every run
        # for a day after the game ends, then stop after three failed tries.
        age = time.time() - datetime.datetime.fromisoformat(g["finished"].replace("Z", "+00:00")).timestamp() if g.get("finished") else RETRY_FOR
        if index["missing"].get(key, 0) >= 3 and age >= RETRY_FOR:
            continue
        if time.time() - began > RUN_FOR:
            print("time is up, the rest in the next run")
            break
        cached = pathlib.Path(args.cache) / f"{key}.aoe2record" if args.cache else None
        downloaded = False
        if cached and cached.exists():
            record = cached.read_bytes()
            recorder = json.loads(cached.with_suffix(".json").read_text()).get("recorder") if cached.with_suffix(".json").exists() else None
        else:
            downloaded = True
            record, recorder = download(g["id"], [p["id"] for t in g["teams"] for p in t])
            if record and cached:
                cached.parent.mkdir(parents=True, exist_ok=True)
                cached.write_bytes(record)
                cached.with_suffix(".json").write_text(json.dumps({"recorder": recorder}))
        if record is None:
            index["missing"][key] = index["missing"].get(key, 0) + 1
            if key in index["games"]:
                print(f"{key}: replay not available now, keeping old stats")
                continue
            print(f"{key}: no replay")
            continue
        summary = summarise(g, record, objects, technologies, recorder)
        if summary is None:
            print(f"{key}: no slot data")
            continue
        write(path, json.dumps(summary, ensure_ascii=False, separators=(",", ":")))
        index["games"][key] = short(summary)
        index["missing"].pop(key, None)
        done += 1
        print(f"{key}: ok ({round(summary['length'] / 60000)} min)", flush=True)
        if args.limit and done >= args.limit:
            break
        if downloaded:
            time.sleep(3)  # be gentle with the replay server
    mark_games(index)
    before = INDEX.read_text(encoding="utf-8") if INDEX.exists() else ""
    after = json.dumps({**index, "built": None}, ensure_ascii=False, separators=(",", ":"))
    if before and json.dumps({**json.loads(before), "built": None}, ensure_ascii=False, separators=(",", ":")) == after:
        print("nothing new")
        return
    index["built"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    write(INDEX, json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    print(f"parsed {done} new games, {len(index['games'])} in total")


def mark_games(index):
    """Marks early drops (nobody reached Feudal) in games.json right away, with the stats of this run."""
    sys.path.insert(0, str(ROOT / "tools"))
    from build_snapshot import mark_no_feudal
    data = json.loads(GAMES.read_text(encoding="utf-8"))
    if mark_no_feudal(data["games"], index["games"]):
        GAMES.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print("games.json: early drops (no Feudal) marked")


if __name__ == "__main__":
    sys.exit(main())
