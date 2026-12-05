"""Round 7: four prints of Nezu and Itabashi added on request.

Hiroshige II, Nezu (Mia 62103); Eisen, Itabashi Station (Mia 22662); Koizumi Kishio, Nerima and Shakujii in the
old Itabashi Ward (Rijksmuseum RP-P-2022-107-302, -270).
Writes pilot/data/sample_r7.json.  Throwaway pilot tool:  python3 -I pilot/scripts/harvest_round7.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harvest as h  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "sample_r7.json"
MIA = [62103, 22662]
RIJKS = {"RP-P-2022-107-302": "1935, 11th month", "RP-P-2022-107-270": "1933, 7th month"}
SERIES_KOIZUMI = "One Hundred Views of Great Tokyo in the Shōwa Era (Shōwa dai Tōkyō hyakuzue)"

picks = []
for mid in MIA:
    hits = [x for x in h.mia_search(f"id:{mid}", 5) if str(x["id"]) == str(mid)]
    assert hits, f"mia {mid} not found"
    s = hits[0]
    assert s.get("rights_type") == "Public Domain", s.get("rights_type")
    rec = h.mia_record(s, "request")
    rec["lookup"] = "requested: prints of Nezu and Itabashi"
    picks.append(rec)
for num, date in RIJKS.items():
    ids = h.rijks_ids({"objectNumber": num}, 2)
    assert ids, f"rijks {num} not found"
    rec = h.rijks_record(ids[0], "request")
    assert rec, f"rijks {num}: no image"
    rec.update(date=date, series=SERIES_KOIZUMI, artist="Koizumi Kishio", lookup="requested: prints of Nezu and Itabashi")
    picks.append(rec)
OUT.write_text(json.dumps(picks, ensure_ascii=False, indent=1))
for r in picks:
    print(r["id"], "|", r["title"], "|", r["artist"], "|", r["date"], "|", r["pixel_size"])
