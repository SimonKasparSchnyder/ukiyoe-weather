"""Round 12: prints for holidays and festivals, picked by hand.

New Year, Setsubun, Valentine's Day, Lunar New Year, Hina Matsuri, Children's Day, Tanabata, summer festivals, Obon,
moon viewing, Halloween, Tori no Ichi, the year's end and Christmas.  Which print belongs to which day is in
pilot/data/holidays.json; the dates are in web/config/holidays.json.
Rights: public domain or CC0 only, and only artists who died by 1955 (Helen Hyde 1919, Bertha Lum 1954).  Left out for
that reason: Kawase Hasui's Santa cards of about 1950.  The Santa Claus kept here is a magazine illustration of 1914, not a woodblock
print; its artist isn't named.
Writes pilot/data/sample_r12.json.   Throwaway pilot tool:  python3 -I pilot/scripts/harvest_round12.py
"""
import json
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harvest as h  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "data" / "sample_r12.json"
UA = {"User-Agent": "ukiyoe-weather-pilot/0.1 (personal non-commercial project)"}
MIA = [61371, 7504, 62350, 81829, 22552, 60489, 62728, 8180, 89821, 82929, 124831, 62719, 80734, 136604, 136609, 68319, 65734, 65736,
       127968, 135883, 22753, 127900, 62179, 63114]
CMA = ["1940.989", "2016.546"]
RIJKS = ["RP-P-1968-272", "RP-P-1999-561", "RP-P-1956-760", "RP-P-2008-203", "RP-P-1988-385"]
OBJECT_NUMBER = "http://vocab.getty.edu/aat/300312355"
H, L, HI = "Helen Hyde", "Bertha Lum", "Utagawa Hiroshige"
MET, LOC, SAAM = "Metropolitan Museum of Art", "Library of Congress", "Smithsonian American Art Museum"
VIEWS = "One Hundred Famous Views of Edo"
# id | Commons file | title | artist | date | series | holder (None: Commons names no museum) | width of the first image
COMMONS = [
    ("santa-1914", "1914 Santa Claus.jpg", "Santa Claus", "Kodomo no Tomo magazine", "December 1914", None, None, 0),
    ("sanno-festival", "100 views edo 065.jpg", "The Sannō Festival Procession at Kōjimachi", HI, "1856", VIEWS, "Brooklyn Museum", 0),
    ("fox-women", "Bertha Boynton Lum, Fox women, 1908.jpg", "Fox Women", L, "1908", None, LOC, 960),
    ("kites", "Bertha Boynton Lum, Kites, 1913.jpg", "Kites", L, "1913", None, LOC, 960),
    ("snowballs", "Bertha Boynton Lum, Snow balls, ca. 1913.jpg", "Snowballs", L, "c. 1913", None, LOC, 960),
    ("tanabata-fuji", "Tanabata Festival in Edo (Hiroshige, 1852).jpg", "The Tanabata Festival in Edo", HI, "1852", "Thirty-six Views of Mount Fuji", None, 0),
    ("lantern-ghost", "Katsushika Hokusai - The Lantern Ghost, Iwa - Google Art Project.jpg", "The Lantern Ghost, Oiwa", "Katsushika Hokusai",
     "c. 1831–32", "One Hundred Ghost Stories", None, 960),
    ("tanabata-city", "名所江戸百景 市中繁栄七夕祭-The Tanabata Festival, from the series One Hundred Famous Views of Edo MET DP121512.jpg",
     "The City Flourishing, Tanabata Festival", HI, "1857", VIEWS, MET, 960),
    ("winter-lum", "Winter - Bertha Lum. LCCN90707177.jpg", "Winter", L, "1909", None, LOC, 960),
    ("procession", "The procession) - Bertha Lum LCCN90712796.jpg", "The Procession", L, "1918", None, LOC, 960),
    ("tanabata-lum", "Tanabata) - Bertha Lum LCCN90712841.jpg", "Tanabata", L, "1913", None, LOC, 0),
    ("snowy-day", "A Snowy Day SAAM-1992.13.25 1.jpg", "A Snowy Day", H, "1901", None, SAAM, 960),
    ("casting-out-bad-luck", "Casting Out Bad Luck SAAM-1992.13.33 1.jpg", "Casting Out Bad Luck", H, "1904", None, SAAM, 1280),
    ("three-friends-of-winter", "Three Friends of Winter SAAM-1992.13.87 1.jpg", "Three Friends of Winter", H, "1913", None, SAAM, 960),
    ("furious-dragon", "The Furious Dragon SAAM-1992.13.93 1.jpg", "The Furious Dragon", H, "1914", None, SAAM, 960),
    ("holiday-clothes", "In Their Holiday Clothes SAAM-1992.13.94 1.jpg", "In Their Holiday Clothes", H, "1914", None, SAAM, 960),
    ("new-years-day-tokyo", "New Year's Day in Tokyo SAAM-1992.13.96 1.jpg", "New Year's Day in Tokyo", H, "1914", None, SAAM, 960),
]
LICENCES = {"Public domain", "CC0"}


def mia_pick(mid):
    hits = [x for x in h.mia_search(f"id:{mid}", 5) if str(x["id"]) == str(mid)]
    assert hits and hits[0].get("rights_type") == "Public Domain", mid
    return h.mia_record(hits[0], "r12-holiday")


def cma_pick(acc):
    d = h.get_json(f"https://openaccess-api.clevelandart.org/api/artworks/{acc}", headers=UA)["data"]
    assert d["share_license_status"] == "CC0" and d["accession_number"] == acc, acc
    img = d["images"]["web"]
    return {"id": f"cma-{acc}", "source": "Cleveland Museum of Art", "group": "r12-holiday", "title": d["title"],
            "title_alt": None, "artist": d["creators"][0]["description"].split(" (")[0], "date": d["creation_date"], "series": None, "genre_hint": None,
            "dimensions": d.get("measurements"), "rights": "CC0", "image_url": img["url"], "object_url": d["url"],
            "pixel_size": [int(img["width"]), int(img["height"])]}


def rijks_pick(num):
    for uri in h.rijks_ids({"objectNumber": num}, 5):
        raw = h.get_json(uri.replace("id.rijksmuseum.nl", "data.rijksmuseum.nl") + "?_profile=la-framed",
                         headers={"Accept": "application/ld+json"})
        nums = [i.get("content") for i in raw.get("identified_by", []) if i.get("type") == "Identifier"
                and any(c.get("id") == OBJECT_NUMBER for c in i.get("classified_as", []))]
        if num not in nums:
            continue
        s = json.dumps(raw)
        assert "publicdomain/mark" in s and "rightsstatements.org/vocab/InC" not in s, f"{num}: not public domain"
        return h.rijks_record(uri, "r12-holiday") | {"id": "rijks-" + num,
                                                     "object_url": f"https://www.rijksmuseum.nl/en/collection/{num}"}
    raise SystemExit(f"rijks {num} not found")


def commons_info(files, width):
    q = {"action": "query", "format": "json", "formatversion": 2, "prop": "imageinfo", "titles": "|".join("File:" + f for f in files),
         "iiprop": "size|url|extmetadata", "iiextmetadatafilter": "LicenseShortName"}
    if width:
        q["iiurlwidth"] = width
    r = h.get_json("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(q), headers=UA)
    return {p["title"][5:]: p["imageinfo"][0] for p in r["query"]["pages"]}


def commons_picks():
    info = {}
    for width in sorted({c[7] for c in COMMONS}):
        info |= commons_info([c[1] for c in COMMONS if c[7] == width], width)
        time.sleep(1)
    for pid, f, title, artist, date, series, holder, width in COMMONS:
        i = info[f]
        lic = i["extmetadata"]["LicenseShortName"]["value"]
        assert lic in LICENCES, (pid, lic)
        assert i["width"] > width, (pid, i["width"])
        yield {"id": "wmc-" + pid, "source": f"{holder}, via Wikimedia Commons" if holder else "Wikimedia Commons",
               "group": "r12-holiday", "title": title, "title_alt": None, "artist": artist, "date": date, "series": series,
               "genre_hint": None, "dimensions": None, "rights": lic, "image_url": (i["thumburl"] if width else i["url"]).split("?")[0],
               "object_url": i["descriptionurl"], "pixel_size": [i["width"], i["height"]]}


with ThreadPoolExecutor(5) as ex:
    picks = list(ex.map(mia_pick, MIA)) + list(ex.map(cma_pick, CMA)) + list(ex.map(rijks_pick, RIJKS)) + list(commons_picks())
for r in picks:
    r["lookup"] = "round 12 hand pick: holidays"
assert len({r["id"] for r in picks}) == len(picks)
OUT.write_text(json.dumps(picks, ensure_ascii=False, indent=1))
print(len(picks), "picks")
for r in picks:
    print(r["id"], "|", r["title"], "|", r["artist"], "|", r["date"], "|", r["series"], "|", r["pixel_size"], r["image_url"][-60:])
