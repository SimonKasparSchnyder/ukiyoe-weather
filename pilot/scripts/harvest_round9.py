"""Round 9: about 100 prints picked by hand, weighted to shin hanga and winter.

Minneapolis: unseen public-domain shin hanga (Hasui, Goyō, Shinsui, Kōitsu, Yoshida, Shōson) and a few Edo and
Meiji snow and night scenes, picked from contact sheets of about 70 candidates.
Rijksmuseum: Koizumi Kishio's woodcuts of Fuji and of Shōwa Tokyo, Kobayashi Kiyochika's light pictures, and
Ohara Koson's birds in snow and rain.
Each Rijksmuseum record is checked for the Public Domain Mark and for no "In Copyright" statement, because
harvest.rijks_record writes the PD Mark without looking.  rijks_record also takes the first Identifier as the
object number, which for some Kiyochika prints is an inventory count ("3"), so the id is set here from the
identifier classified as the object number.
Writes pilot/data/sample_r9.json.   Throwaway pilot tool:  python3 -I pilot/scripts/harvest_round9.py
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harvest as h  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "sample_r9.json"
OBJECT_NUMBER = "http://vocab.getty.edu/aat/300312355"
MIA = {
    "winter": [135995, 62482, 80119, 62574, 83116, 117483, 62036, 64228, 61636, 63551, 22790, 61056, 93464,
               22758, 91654, 91650],
    "weather": [62353, 62360, 136744, 32486, 117502, 83092, 63283, 117493, 25580, 117520, 59041, 63341, 61638,
                117485, 117508, 117481, 117522, 117486, 117466, 83099, 58314, 83119, 117509, 82371,
                117480, 117495, 62370, 61739, 64344, 91660, 91657, 81091, 91664],
}
RIJKS = {
    "koizumi-fuji": ["RP-P-2022-107-" + n for n in
                     "823 818 832 837 834 820 839 825 835 819 817 828 829 826 838".split()],
    "koizumi-tokyo": ["RP-P-2022-107-" + n for n in
                      "305 287 303 306 298 294 315 249 252 259 232 231 271 272 274".split()],
    "kiyochika": ["RP-P-1988-279", "RP-P-1988-280", "RP-P-1988-282", "RP-P-1988-283", "RP-P-1988-284",
                  "RP-P-1988-286", "RP-P-1983-102", "RP-P-1968-273", "RP-P-1989-217", "RP-P-1989-308"],
    "koson": ["RP-P-" + n for n in ("1980-13 1999-370 1999-403 1999-407 1999-428 1999-433 1999-450 1999-458 1999-548 "
                                    "1999-550 1999-552 1999-562 2000-348 2005-477 2001-731 2001-734 1999-378").split()],
}


def rijks_pick(num, group):
    uris = h.rijks_ids({"objectNumber": num}, 5)
    for uri in uris:
        raw = h.get_json(uri.replace("id.rijksmuseum.nl", "data.rijksmuseum.nl") + "?_profile=la-framed",
                         headers={"Accept": "application/ld+json"})
        nums = [i.get("content") for i in raw.get("identified_by", []) if i.get("type") == "Identifier"
                and any(c.get("id") == OBJECT_NUMBER for c in i.get("classified_as", []))]
        if num not in nums:
            continue
        s = json.dumps(raw)
        assert "publicdomain/mark" in s and "rightsstatements.org/vocab/InC" not in s, f"{num}: not public domain"
        rec = h.rijks_record(uri, "r9-" + group)
        rec["id"] = "rijks-" + num
        rec["object_url"] = f"https://www.rijksmuseum.nl/en/collection/{num}"
        return rec
    raise SystemExit(f"rijks {num} not found")


picks = []
for group, ids in MIA.items():
    for mid in ids:
        hits = [x for x in h.mia_search(f"id:{mid}", 5) if str(x["id"]) == str(mid)]
        assert hits, f"mia {mid} not found"
        s = hits[0]
        assert s.get("rights_type") == "Public Domain", (mid, s.get("rights_type"))
        rec = h.mia_record(s, "r9-" + group)
        rec["lookup"] = f"round 9 hand pick: {group}"
        picks.append(rec)
for group, nums in RIJKS.items():
    for num in nums:
        rec = rijks_pick(num, group)
        rec["lookup"] = f"round 9 hand pick: {group}"
        picks.append(rec)
        time.sleep(0.2)
assert len({r["id"] for r in picks}) == len(picks)
OUT.write_text(json.dumps(picks, ensure_ascii=False, indent=1))
print(len(picks), "picks")
for r in picks:
    print(r["id"], "|", (r["title"] or "")[:60], "|", (r["artist"] or "")[:30], "|", r["date"])
