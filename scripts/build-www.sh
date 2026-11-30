#!/usr/bin/env bash
# Builds the www/ folder for the native app and bundles the full Quran text.
set -euo pipefail
rm -rf www && mkdir -p www
cp index.html manifest.json icon-180.png icon-512.png www/
python3 - <<'PY'
import json, urllib.request
url = "https://api.alquran.cloud/v1/quran/quran-uthmani"
data = json.load(urllib.request.urlopen(url, timeout=120))["data"]["surahs"]
out = []
for s in data:
    for a in s["ayahs"]:
        out.append([a["numberInSurah"], a["text"], a["page"], s["number"], s["name"]])
assert len(out) == 6236, len(out)
json.dump(out, open("www/quran.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("Quran bundled:", len(out), "ayahs")
PY
