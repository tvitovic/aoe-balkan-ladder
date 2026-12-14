"""End-of-match cards as images: data/cards/<game id>.webp (or .png without Pillow).

For every game of the last few days that has replay stats (data/replays/<id>.json) and no card yet:
tools/match_card.mjs writes the card's HTML, headless Chrome takes a screenshot of it, and Pillow
saves it as WebP (about a third of the PNG size). Cards older than KEEP_DAYS are deleted, so the
site keeps only recent ones. The Discord bot shows the card with the game result.

Run from the repository root:  python tools/match_cards.py [game id ...]
Needs Node and Chrome/Chromium/Edge (CHROME=<path> to choose one); Pillow is optional.
"""
import json, os, re, shutil, subprocess, sys, tempfile, time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CARDS = ROOT / "data" / "cards"
RECENT_DAYS = 3      # make cards only for games started in the last few days (no backfill of old games)
KEEP_DAYS = 60       # delete older cards
WIDTH = 1100


def chrome():
    for c in [os.environ.get("CHROME"), "google-chrome", "chromium", "chromium-browser",
              r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
              r"C:\Program Files\Google\Chrome\Application\chrome.exe"]:
        if c and (shutil.which(c) or Path(c).exists()):
            return shutil.which(c) or c
    sys.exit("No Chrome/Chromium/Edge found (set CHROME=<path>)")


def run_chrome(exe, args, url):
    base = [exe, "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
            "--allow-file-access-from-files", "--virtual-time-budget=10000", "--force-device-scale-factor=1"]
    return subprocess.run(base + args + [url], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)


def render(exe, game_id, tmp):
    html = Path(tmp) / f"{game_id}.html"
    subprocess.run(["node", str(ROOT / "tools" / "match_card.mjs"), str(game_id), str(html)], check=True, cwd=ROOT)
    url = html.as_uri()
    # 1st pass: the card's height (the page puts it in its title once loaded), 2nd pass: the screenshot.
    dom = run_chrome(exe, ["--dump-dom", f"--window-size={WIDTH},1400"], url).stdout
    m = re.search(r"<title>h=(\d+)</title>", dom)
    height = int(m.group(1)) if m else 1200
    png = Path(tmp) / f"{game_id}.png"
    run_chrome(exe, [f"--screenshot={png}", f"--window-size={WIDTH},{height}"], url)
    if not png.exists():
        raise RuntimeError("no screenshot")
    CARDS.mkdir(parents=True, exist_ok=True)
    try:
        from PIL import Image
        out = CARDS / f"{game_id}.webp"
        Image.open(png).convert("RGB").save(out, "WEBP", quality=86, method=6)
    except ImportError:
        out = CARDS / f"{game_id}.png"
        shutil.copyfile(png, out)
    return out, height


def main():
    games = json.loads((ROOT / "data" / "games.json").read_text(encoding="utf-8"))["games"]
    started = {g["id"]: g["started"] for g in games}
    if len(sys.argv) > 1:
        ids = [int(a) for a in sys.argv[1:]]
    else:
        now = datetime.now(timezone.utc)
        ids = [gid for gid, s in started.items()
               if (now - datetime.fromisoformat(s.replace("Z", "+00:00"))).days < RECENT_DAYS
               and (ROOT / "data" / "replays" / f"{gid}.json").exists()
               and not any((CARDS / f"{gid}.{ext}").exists() for ext in ("webp", "png"))]
    exe = chrome() if ids else None
    with tempfile.TemporaryDirectory() as tmp:
        for gid in ids:
            t = time.time()
            try:
                out, h = render(exe, gid, tmp)
                print(f"card {gid}: {out.relative_to(ROOT)} ({WIDTH}x{h}, {out.stat().st_size // 1024} KB, {time.time() - t:.1f} s)")
            except Exception as e:  # one bad game must not stop the others
                print(f"card {gid}: failed: {e}")

    # Old cards go away (the bot only needs them right after the game).
    if CARDS.exists():
        cutoff = time.time() - KEEP_DAYS * 86400
        for f in CARDS.iterdir():
            gid = int(f.stem) if f.stem.isdigit() else None
            s = started.get(gid)
            when = datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() if s else f.stat().st_mtime
            if when < cutoff:
                f.unlink()
                print(f"removed old card {f.name}")
    # ...and their "ko je kriv" lines (the list of recently used lines stays).
    roasts = ROOT / "data" / "roasts.json"
    if roasts.exists():
        db = json.loads(roasts.read_text(encoding="utf-8"))
        cutoff = time.time() - KEEP_DAYS * 86400
        old = [k for k in db.get("games", {}) if not started.get(int(k)) or
               datetime.fromisoformat(started[int(k)].replace("Z", "+00:00")).timestamp() < cutoff]
        if old:
            for k in old:
                del db["games"][k]
            roasts.write_text(json.dumps(db, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
