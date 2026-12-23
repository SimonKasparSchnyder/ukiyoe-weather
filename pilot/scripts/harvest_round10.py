"""Round 10: prints picked by hand for onsen towns, winter and mountains.

Neither museum has a public-domain print of Yuzawa.  Onsen: the public-domain views of Hakone and Shiobara not yet in
the index.  Winter and mountains: Yoshida's Alps and Rockies, snow scenes, Kiso and Tokaido mountain stations.
Picked from contact sheets of about 135 candidates.  Very narrow strips (aspect below 0.43) are left out, as before, except
two onsen views and Hiroshige's winter gorge.  Rights are checked as in round 9.
Writes pilot/data/sample_r10.json.   Throwaway pilot tool:  python3 -I pilot/scripts/harvest_round10.py
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harvest as h  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "sample_r10.json"
OBJECT_NUMBER = "http://vocab.getty.edu/aat/300312355"
MIA = {
    "onsen": [22468, 18124],
    "alpine": [117487, 117459, 83004, 83093, 117461, 83106, 83030, 58681, 82993, 117529, 61655, 61658, 9175, 61666,
               63875, 22532, 61674, 61649, 61660, 61664, 61646, 124812, 60574, 34696, 60576, 34708, 61021, 61016,
               60523, 60536, 60535, 60537, 60532, 93483, 9151, 9150, 9155, 62768, 61339, 7983, 64020, 64051, 64026,
               65030, 136649, 42536, 81839, 22604],
    "winter": [80121, 76556, 9654, 61718, 62991, 9059, 66970, 9616, 62279,
               62273, 63086, 64427],
}
RIJKS = {
    "onsen": ["RP-P-1962-372", "RP-P-1956-714"],
    "alpine": ["RP-P-2022-107-824", "RP-P-1969-115", "RP-P-2008-165"],
    "winter": ["RP-P-1978-33", "RP-P-1979-24", "RP-P-2016-66-8", "RP-P-1980-156", "RP-P-1956-750",
               "RP-P-1999-514", "AK-MAK-1588"],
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
        rec = h.rijks_record(uri, "r10-" + group)
        rec["id"] = "rijks-" + num
        rec["object_url"] = f"https://www.rijksmuseum.nl/en/collection/{num}"
        return rec
    raise SystemExit(f"rijks {num} not found")


def mia_pick(mid, group):
    hits = [x for x in h.mia_search(f"id:{mid}", 5) if str(x["id"]) == str(mid)]
    assert hits, f"mia {mid} not found"
    assert hits[0].get("rights_type") == "Public Domain", (mid, hits[0].get("rights_type"))
    return h.mia_record(hits[0], "r10-" + group)


def pick(job):
    fn, ref, group = job
    rec = fn(ref, group)
    rec["lookup"] = f"round 10 hand pick: {group}"
    return rec


jobs = [(mia_pick, i, g) for g, ids in MIA.items() for i in ids] + [(rijks_pick, n, g) for g, ns in RIJKS.items() for n in ns]
with ThreadPoolExecutor(5) as ex:
    picks = list(ex.map(pick, jobs))
assert len({r["id"] for r in picks}) == len(picks)
OUT.write_text(json.dumps(picks, ensure_ascii=False, indent=1))
print(len(picks), "picks")
for r in picks:
    print(r["id"], "|", (r["title"] or "")[:60], "|", (r["artist"] or "")[:30], "|", r["date"])
