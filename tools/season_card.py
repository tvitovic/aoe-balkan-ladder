"""The winner's card of a season for the Discord bot: data/seasons/season-1.png and season-1.json.

Made from 3 hours before a season's end, so it is on the site when the season ends, and made again
after every new result until a day later. The bot posts it once the season's last game is in it
(discord-bot/src/season.js). Outside that time this does nothing.

Run from the repository root:  python tools/season_card.py ["Season 1" <output folder>]   (with arguments: at any time)
Needs Node and Chrome/Chromium/Edge, see tools/match_cards.py.
"""
import json
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from match_cards import ROOT, chrome, run_chrome

BEFORE, AFTER = timedelta(hours=3), timedelta(days=1)


def make(name, folder):
    slug = name.lower().replace(" ", "-")
    png, facts = folder / f"{slug}.png", folder / f"{slug}.json"
    with tempfile.TemporaryDirectory() as tmp:
        html, new, shot = Path(tmp) / "card.html", Path(tmp) / "card.json", Path(tmp) / "card.png"
        subprocess.run(["node", str(ROOT / "tools" / "season_card.mjs"), name, str(html), str(new)], check=True, cwd=ROOT)
        if png.exists() and facts.exists() and json.loads(facts.read_text(encoding="utf-8")) == json.loads(new.read_text(encoding="utf-8")):
            print(f"{name}: card is up to date")
            return
        run_chrome(chrome(), [f"--screenshot={shot}", "--window-size=1200,800"], html.as_uri())
        if not shot.exists():
            raise RuntimeError("no screenshot")
        folder.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(shot, png)
        shutil.copyfile(new, facts)
        print(f"{name}: card made ({png.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    if len(sys.argv) > 2:
        make(sys.argv[1], Path(sys.argv[2]))
    else:
        now = datetime.now(timezone.utc)
        for s in json.loads((ROOT / "data" / "config.json").read_text(encoding="utf-8"))["seasons"]:
            end = s.get("end") and datetime.fromisoformat(s["end"].replace("Z", "+00:00"))
            if end and end - BEFORE <= now <= end + AFTER:
                make(s["name"], ROOT / "data" / "seasons")
