"""Round 11: views of places outside Japan, picked by hand.

Minneapolis holds a dozen (Yoshida Hiroshi, Bartlett); the Rijksmuseum has almost none.  Two sources are new:
the Cleveland Museum of Art (CC0, open API) and Wikimedia Commons (scans from the Metropolitan Museum, the Library of
Congress, the Swiss National Library and others, whose own services are closed to scripts).
Rights: public domain or CC0 only, and only artists who died by 1955 (Bartlett 1940, Yoshida 1950, Lum 1954).  Left out
for that reason: Elizabeth Keith and Urushibara's prints after Frank Brangwyn (both Keith and Brangwyn died in 1956).
Commons' own titles are uneven, so title, artist, date and series are given here by hand.
Writes pilot/data/sample_r11.json.   Throwaway pilot tool:  python3 -I pilot/scripts/harvest_round11.py
"""
import json
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harvest as h  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "data" / "sample_r11.json"
UA = {"User-Agent": "ukiyoe-weather-pilot/0.1 (personal non-commercial project)"}
MIA = [58679, 82893, 83104, 83091, 83097, 117512, 62371, 83111, 83098, 83120, 117513, 37797]
CMA = ["1940.828", "1940.829", "1940.830", "1940.831", "1940.832"]
B, Y, L = "Charles W. Bartlett", "Yoshida Hiroshi", "Bertha Lum"
MET, LOC, HMA = "Metropolitan Museum of Art", "Library of Congress", "Honolulu Museum of Art"
SNL, FUJI = "Swiss National Library", "Tokyo Fuji Art Museum"
EU, IN, US = "Europe", "India and Southeast Asia", "The United States"
NATIONS = "Famous Places from All Nations"
# id | Commons file | title | artist | date | series | holder (None: Commons names no museum) | width of the first image
COMMONS = [
    ("amritsar-entrance", '"The Entrance to Golden Temple. Amritsar", by Charles William Bartlett, published by Shozaburo Watanabe, Tokyo, ca.1919.jpg',
     "Entrance to the Golden Temple, Amritsar", B, "c. 1919", None, None, 960),
    ("amritsar-golden-temple", '"The Golden Temple, Amritsar", by Charles William Bartlett, published by Shozaburo Watanabe, Tokyo, 1925.jpg',
     "The Golden Temple, Amritsar", B, "1925", None, None, 960),
    ("benares", "'Benaras, Early Morning' by Charles Bartlett, woodblock, 1919.jpg", "Benares, Early Morning", B, "1919", None, None, 960),
    ("surf-rider", "'Hawaii, The Surf Rider', woodblock print by Charles W. Bartlett, 1921, Honolulu Academy of Arts.jpg",
     "Hawaii, the Surf Rider", B, "1921", None, HMA, 960),
    ("ming-tombs", "'Peking. Gateway to Ming Tombs' by Charles Bartlett, c.1919, woodblock.jpg",
     "Peking, Gateway to the Ming Tombs", B, "c. 1919", None, LOC, 960),
    ("udaipur-prayers", "'Prayers at Sunset, Udaipur, India', woodblock print by Charles W. Bartlett, 1919, Honolulu Academy of Arts.jpg",
     "Prayers at Sunset, Udaipur", B, "1919", None, HMA, 0),
    ("sanchi", 'A Gate to the Stupa of Sanchi, from the Series "India and Southeast Asia". Hiroshi Yoshida.jpg',
     "A Gate to the Stupa of Sanchi", Y, "1932", IN, FUJI, 0),
    ("california-port", "Amerika Karuhorunia Ko shuppan no zu-Sailing from a California Port MET DP147676.jpg",
     "Sailing from a California Port", "Utagawa Sadahide", "1862", None, MET, 1280),
    ("america-prosperity", "Amerika nigiwai no zu LCCN2002700152.jpg", "The Prosperity of America", "Utagawa Hiroshige II", "1861", None, LOC, 1280),
    ("point-lobos", "Bertha Boyntom Lum, Point Lobos, 1920.jpg", "Point Lobos", L, "1920", None, LOC, 960),
    ("wetterhorn", "CH-NB - Grafiken Orts- und Landschaftsansichten - GS-GRAF-ANSI-BE-343.tif", "The Wetterhorn", Y, "1925", EU, SNL, 960),
    ("lugano", "CH-NB - Grafiken Orts- und Landschaftsansichten - GS-GRAF-ANSI-TI-57.tif", "The Town of Lugano", Y, "1925", EU, SNL, 960),
    ("ceylon", "Ceylon (Catamarans in a Twilight Breeze) by Charles W. Bartlett, 1916, woodblock.JPG",
     "Ceylon, Catamarans in a Twilight Breeze", B, "1916", None, None, 960),
    ("rangoon", "Golden Pagoda in Rangoon, by Yoshida Hiroshi, 1932, from the Hood Museum of Art - 162.13.14759.tif",
     "The Golden Pagoda in Rangoon", Y, "1932", IN, "Hood Museum of Art", 960),
    ("amritsar-yoshida", "Golden Temple in Amritsar, by Yoshida Hiroshi, 1931.jpg", "The Golden Temple in Amritsar", Y, "1931", IN, None, 960),
    ("hawaiian-fisherman", "Hawaiian fisherman 11594u.jpg", "Hawaiian Fisherman", B, "1919", None, LOC, 960),
    ("port-of-london", "Igirisu Rondon no kaiko-The Port of London England MET DP148061.jpg",
     "The Port of London, England", "Utagawa Yoshitora", "1862", NATIONS, MET, 1280),
    ("weihaiwei-junks", "Junks, Wei-hai-wei, China - signature- Bertha Lum LCCN2002721198.jpg", "Junks, Weihaiwei", L, "1922", None, LOC, 0),
    ("paris", "Paris, France MET DP148066.jpg", "Paris, France", "Utagawa Yoshitora", "1862", NATIONS, MET, 1280),
    ("silk-merchants", "Silk merchants, India 3g02062u.jpg", "Silk Merchants, India", B, "1920", None, LOC, 960),
    ("surf-riders-honolulu", "Surf riders, Honolulu - CWB. LCCN92513811.jpg", "Surf Riders, Honolulu", B, "1920", None, LOC, 0),
    ("taj-mahal-sunset", "Taj Mahal, Sunset by Charles Bartlett, woodblock, 1920 (Alt.).jpg", "Taj Mahal, Sunset", B, "1920", None, HMA, 960),
    ("roman-forum", "Utagawa Toyoharu (18th century, attributed) Oranda Furansukano garan no zu.jpg",
     "The Roman Forum, titled “A Franciscan Monastery in Holland”", "Attributed to Utagawa Toyoharu", "18th century", None, "Museum of Fine Arts, Boston", 960),
    ("venice", "Utagawa Toyoharu - Perspective Picture - The Bell which Resounds for Ten Thousand Leagues in the Dutch Port of Furankai.jpg",
     "The Grand Canal in Venice, titled “The Bell of the Dutch Port of Frankai”", "Utagawa Toyoharu", "1770s", None, "Harvard Art Museums", 960),
    ("colossus-of-rhodes", "UtagawaColosse.jpg", "Dutch Ship Entering the Harbour of Rhodes", "Utagawa Kunitora", "c. 1813–35", None, None, 1280),
    ("grand-canyon", 'The Grand Canyon, from "The United States Series", Hiroshi Yoshida.jpg', "The Grand Canyon", Y, "1925", US, FUJI, 0),
    ("america-balloons", "「亜墨利加國」-“America”- Enjoying Hot Air Balloons MET DP148076.jpg",
     "America: Enjoying Hot Air Balloons", "Utagawa Yoshitora", "1867", None, MET, 1280),
    ("america-snow", "「亞墨利加」-America- A Woman on Horseback in the Snow MET DP147998.jpg",
     "America: A Woman on Horseback in the Snow", "Utagawa Hiroshige II", "1860", None, MET, 960),
    ("france-dusk", "仏蘭西国-France (furansukoku) MET DP148073.jpg", "France", "Utagawa Yoshitora", "1865", None, MET, 1280),
    ("london", "英吉利国倫敦図-Illustration of London in England (Igirisukoku rondon zu) MET DP147701.jpg",
     "London in England", "Utagawa Yoshitora", "1866", None, MET, 1280),
]
LICENCES = {"Public domain", "CC0"}


def mia_pick(mid):
    hits = [x for x in h.mia_search(f"id:{mid}", 5) if str(x["id"]) == str(mid)]
    assert hits and hits[0].get("rights_type") == "Public Domain", mid
    return h.mia_record(hits[0], "r11-foreign")


def cma_pick(acc):
    d = h.get_json(f"https://openaccess-api.clevelandart.org/api/artworks/{acc}", headers=UA)["data"]
    assert d["share_license_status"] == "CC0" and d["accession_number"] == acc, acc
    img = d["images"]["web"]
    return {"id": f"cma-{acc}", "source": "Cleveland Museum of Art", "group": "r11-foreign", "title": d["title"],
            "title_alt": None, "artist": B, "date": d["creation_date"], "series": None, "genre_hint": None,
            "dimensions": d.get("measurements"), "rights": "CC0", "image_url": img["url"], "object_url": d["url"],
            "pixel_size": [int(img["width"]), int(img["height"])]}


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
               "group": "r11-foreign", "title": title, "title_alt": None, "artist": artist, "date": date, "series": series,
               "genre_hint": None, "dimensions": None, "rights": lic, "image_url": (i["thumburl"] if width else i["url"]).split("?")[0],
               "object_url": i["descriptionurl"], "pixel_size": [i["width"], i["height"]]}


with ThreadPoolExecutor(5) as ex:
    picks = list(ex.map(mia_pick, MIA)) + list(ex.map(cma_pick, CMA)) + list(commons_picks())
for r in picks:
    r["lookup"] = "round 11 hand pick: outside Japan"
assert len({r["id"] for r in picks}) == len(picks)
OUT.write_text(json.dumps(picks, ensure_ascii=False, indent=1))
print(len(picks), "picks")
for r in picks:
    print(r["id"], "|", r["title"], "|", r["artist"], "|", r["date"], "|", r["series"], "|", r["pixel_size"], r["image_url"][-60:])
