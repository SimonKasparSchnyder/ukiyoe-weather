"""Round 8: about 50 prints picked by hand for autumn, winter, rarer weather and less-covered places.

Picked from unseen public-domain Minneapolis landscapes after looking at contact sheets of 80 candidates,
favouring strong designs (Hiroshige's Edo hyakkei and Sixty-odd Provinces, Kisokaidō, Hasui, Yoshida,
Shinsui's Ōmi set, Kiyochika's light pictures).  Writes pilot/data/sample_r8.json.
Throwaway pilot tool:  python3 -I pilot/scripts/harvest_round8.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harvest as h  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "sample_r8.json"
PICKS = {
    "winter": [61163, 62724, 63420, 93470, 61737, 9171, 22467, 9170, 63178, 117474, 83101, 117463, 37476,
               66646, 67239, 8741, 62384, 62466, 9181, 61546],
    "autumn": [9158, 117484, 82991, 63294, 79699, 63437, 60570, 60569, 22625, 64055, 62037],
    "weather": [9174, 9058, 62664, 62376, 62378, 62572, 79821, 62483, 62573, 62550, 136597, 136612, 64232,
                79832, 117496],
    "region": [62034, 132715, 64191, 64199, 64024, 63038, 62177, 115215],
}

picks = []
for group, ids in PICKS.items():
    for mid in ids:
        hits = [x for x in h.mia_search(f"id:{mid}", 5) if str(x["id"]) == str(mid)]
        assert hits, f"mia {mid} not found"
        s = hits[0]
        assert s.get("rights_type") == "Public Domain", (mid, s.get("rights_type"))
        rec = h.mia_record(s, "r8-" + group)
        rec["lookup"] = f"round 8 hand pick: {group}"
        picks.append(rec)
assert len({r["id"] for r in picks}) == len(picks)
OUT.write_text(json.dumps(picks, ensure_ascii=False, indent=1))
print(len(picks), "picks")
for r in picks:
    print(r["id"], "|", r["title"][:60], "|", (r["artist"] or "")[:30], "|", r["date"])
