"""Give every script and stylesheet link a new ?v= stamp, so browsers never mix a new page
with old cached files after a release. Run before each commit that changes the site:

    python tools/stamp.py

It also rebuilds css/embed.css (the styles of the ladder embedded in aoebalkan.com) from
css/style.css and css/balkan.css, see tools/embed_css.py.
"""
import pathlib
import re
import time

import embed_css

ROOT = pathlib.Path(__file__).resolve().parent.parent
STAMP = time.strftime("%Y%m%d%H%M%S")

# index.html: css/*.css and js/*.js links. js/*.js: relative imports of other modules.
PATTERN = re.compile(r"""((?:css|js)/[\w-]+\.(?:css|js)|\./[\w-]+\.js)(\?v=\w+)?(?=["'])""")

for path in [ROOT / "index.html", *sorted((ROOT / "js").glob("*.js"))]:
    text = path.read_text(encoding="utf-8")
    new = PATTERN.sub(lambda m: f"{m.group(1)}?v={STAMP}", text)
    if new != text:
        path.write_text(new, encoding="utf-8")
        print(f"stamped {path.relative_to(ROOT)}")
print(f"version {STAMP}")
embed_css.build()
