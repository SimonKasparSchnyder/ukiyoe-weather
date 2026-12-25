# Tagging Pilot — Findings

*2026-11-15. 100 prints, tagged in this Claude Code session against TAXONOMY.md draft 1.*

## What ran

| Step | Result |
|---|---|
| Sample | 45 Minneapolis Institute of Art, 30 Rijksmuseum, 25 Art Institute of Chicago. 30 from famous series, 55 "random" landscapes, 15 bird-and-flower. |
| Images | 100 × ~800 px, 17 MB, all downloaded without errors (`pilot/images/`). |
| Tagging | 5 parallel agents × 20 prints, each looking at every image plus its metadata. Output validated (category names, 0.1 steps, vectors sum to 1). |
| Review | `pilot/contact_sheet.html` — every print with its tags, crop box, evidence and friction notes, plus a "Disagree" box per print. |
| Spot-check | I checked several tags against the images myself (e.g. Hodogaya snow scene, Hamamatsu with geese, both Kanagawa impressions): tags were sound. |

To open the contact sheet: start the local server (`python3 -m http.server 8765 --directory pilot` in the project folder, or the "pilot-contact-sheet" launch configuration) and open `http://localhost:8765/contact_sheet.html`.

## Headline results

### 1. Source quality differs a lot

| Source | Included | Excluded | Why excluded |
|---|---|---|---|
| Minneapolis | 45 / 45 | 0 | Its genre field (`object_name`) is reliable. |
| Art Institute of Chicago | 17 / 25 | 8 | Keyword search pulled in actor, beauty and figure prints. |
| Rijksmuseum | 13 / 30 | 17 | Searching by artist pulls in book covers, sketchbooks, surimono, warrior and poetry prints. |

- **4 of the Rijksmuseum "Hiroshige" prints are 20th-century postcard reproductions** (English captions printed on them). Nothing in the schema could mark them.
- **Minneapolis labels 20th-century shin-hanga as "Public Domain"**, including Yoshida Hiroshi (1926–41), Ohara Shōson (c. 1930) and even Yoshida Tōshi (1954). 7 of the 25 non-famous Minneapolis picks were shin-hanga. That label reflects US law; in Japan, Yoshida Tōshi's work is still in copyright. → decision needed (see below).
- **Metadata errors** exist: a wrong location in a Rijksmuseum note (Kōnodai, not Suruga Bay), a misspelt title (Namazu → Numazu), book covers catalogued as "Hokusai manga" that are really *One Hundred Views of Fuji*.

### 2. Crops: the vision estimate works

The estimated sheet-edge crop correctly excluded a colour checker, a window mount and museum borders. But **crop must run before the format filter**: an envelope-strip print passed the shape filter only because its scan included a large colour-checker backdrop.

### 3. The pool is dominated by clear daytime scenes

Of the 75 included prints (dominant category):

| Dimension | Distribution | No tag |
|---|---|---|
| Weather | clear 51 · rain/storm 6 · snow 5 · mist 3 · cloudy 2 | 8 |
| Time of day | day 48 · night 10 · dusk 7 · dawn 2 | 8 |
| Season | summer 16 · autumn 16 · spring 11 · winter 8 | **24** |

This sample was already weighted towards weather (AIC keyword search for snow, rain, moon …). At full scale (a few thousand designs) that still means a few hundred rain, snow and night prints each, but **dawn and mist pools will be small** — repeats on misty mornings are likely.

Average tagger confidence: environment 0.76 · weather 0.69 · time of day 0.59 · season 0.52.

### 4. Time of day is the noisiest signal

- **Impressions of the same design disagreed on time of day.** Two impressions of Hiroshige's Kanagawa: one `day 0.8`, the other `day 0.5 / dusk 0.5`. The difference is just a deeper orange horizon in one impression. Three impressions of Totsuka varied similarly.
- The cause is **red/pink/orange horizon bands**, which Hiroshige uses in plain daytime scenes. The tagging notes only warned about the dark blue band at the top.
- Good news: where the title or scene gives a cue (Shinagawa *Sunrise*, *Departure of a Daimyō*, *Night View of Saruwaka-machi*, *Evening Snow*), the tags were confident and right.

### 5. Season is often genuinely unknown

A third of the included landscapes have no seasonal cue at all. The taggers couldn't express "unknown" — they used `null` (meant for "not applicable") or an even spread (which would wrongly score well all year).

## Proposed changes for TAXONOMY.md (draft 2)

**Missing values**
1. `null` means "no answer" and scores neutral, with a `null_reason`: `not_applicable` (no sky, no setting) or `no_cue` (has a season, but nothing shows it). Never use an even spread for "unknown". Allow `null` for wind and confidence too.

**Weather**
2. Move lying snow out of the weather vector into a **snow-on-ground modifier** (0–1, like wind), so "snow falling on snow-covered ground" is expressible. Only snow at the scene's own level counts; a snow-capped Fuji or summer snowfields on distant peaks don't.
3. `storm` also covers **wind-only gales** without rain. Wind measures air movement only; waves and surf alone don't raise it.

**Seasonal markers**
4. A fixed list of **marker IDs** (snake_case), so taggers don't invent their own spellings.
5. New markers the pilot needed: `peach_blossom` (early April), `azalea` (May), `hazakura` (cherry in fresh leaf, late April–May), `lotus` (late July), `rice_harvest` (early October), `rapeseed` (March–April), `willow_green` (spring–summer), `lingering_snow` (summer snowfields; summer, not winter).
6. Fix `wild_geese`: flying geese = autumn to early spring; descending geese = autumn. Widen `new_year` (Edo prints show the lunar New Year, late January–February).

**Conventions (tagging notes)**
7. Add: **red/pink/orange horizon bands** are a convention by default — read them as dawn/dusk only with a title or scene cue, or when the glow dominates the sky. Also add: solid black skies in rain scenes (gloom, not night); flat coloured backgrounds and decorative gradients in bird-and-flower prints (no time of day); pale unprinted sky = clear by default; place names containing "sunset" (e.g. Yūhi-no-oka, "Sunset Hill") are not time cues; a moon reflection counts as moon; a fan print's handle notch is not a moon. Faded blues and reds (age, light damage) are not dusk — tag what the printer intended where the fading is evident, and note it.

**Environment and place**
8. Flags: add `castle`; `temple_shrine` covers any religious site (the pilot hit a Confucian temple). Water: add `wetland` (flooded paddies, marsh).
9. **Terrain describes the scene in view; place is the viewpoint.** If there's no usable viewpoint, use the subject with coarse precision. Province-only places get no coordinates.

**Genre and new fields**
10. Exclude still lifes and indoor animal portraits (fish, pug), unless there's an outdoor setting; exclude prints where every scored dimension is `null`.
11. New fields: `edition` (original / later edition / reproduction), `fragment` (single sheet of a triptych, album page), `crop_shape` (rectangle / fan), `time_source` (title / image / both / guess).

## Pipeline changes

- **Rijksmuseum:** filter by object type (print) and technique (colour woodcut); exclude books, sketchbooks and surimono at harvest; detect reproductions.
- **AIC:** use the bulk dump and genre classification instead of keyword search.
- **Minneapolis:** keep relying on its genre field.
- **Order:** crop detection → format filter → tagging.
- **Date filter** for shin-hanga (pending your decision).

## Decisions for you

1. ~~Shin-hanga that museums label public domain~~ — **decided: include them**, with an `era` field so they can be filtered later (see PLAN.md).
2. **Taxonomy draft 2:** apply the changes above, then re-tag the same 100 prints to see whether consistency (especially time of day across impressions) improves?
3. **Your own review:** mark disagreements in the contact sheet and export them; that's the real test of accuracy, which the agents can't judge for themselves.

---

# Round 2 — Taxonomy draft 2

*Same 100 prints, re-tagged independently (the agents did not see round 1) against TAXONOMY.md draft 2. Review page: `contact_sheet_v2.html` (round 1 stays at `contact_sheet.html`). Comparison script: `scripts/compare_rounds.py`.*

## Results

| Check | Round 1 (draft 1) | Round 2 (draft 2) |
|---|---|---|
| Schema problems (invented categories, marker spellings) | many invented marker names | **none** |
| Included prints | 75 | **66** — exactly the 9 intended removals: 4 postcard reproductions, 3 fish still lifes, the indoor dog, an empty book page. No new false inclusions. |
| Time-of-day vectors split (top < 0.6) | 6 | **1** |
| Kanagawa impressions, time-of-day distance (0 = identical) | 0.40 | **0.20** |
| Totsuka impressions (3), time-of-day distance | 0.13 | 0.13 (both rounds now lean "day") |
| Season: even spreads used for "unknown" | 3 | **0** |
| Season: `null` | 24 (reason unknown) | 32 (all `no_cue`) |

**Agreement between the two independent rounds** (66 prints included in both; dominant category):
- weather 56 / 62 same — most changes are draft-2 rule changes working as intended (lying snow moved to `snow_ground`; Eisen's wind-only gale now `storm`);
- time of day 58 / 62 same — changes follow the new red-horizon rule (e.g. Hamamatsu and Totsuka from dusk to day);
- season 33 / 34 same.

So the tagging is **reproducible**: two independent runs agree on ~90–95% of dominant categories. That's consistency, not accuracy — your review remains the accuracy check.

**Impressions differ for real:** the Minneapolis impression of Hokusai's *Reflection in Lake Misaka* has no inverted Fuji in the lake — apparently an impression where the reflection wasn't printed. A good example of why every impression is tagged on its own.

## Still open → candidates for draft 3

Season `null` rose to 32 of 66 included prints (48%) — honest, but it means half the pool is neutral on season. Most draft-3 candidates aim at that:

1. **Series season sections count as a season cue** (e.g. the spring/summer/autumn/winter sections of *One Hundred Famous Views of Edo*); explicit image cues win if they conflict.
2. **Cultural conventions as weak season cues:** a moon alone → autumn (weak); New Year surimono → `new_year`; flooded paddies with young rice → new marker `rice_planting` (early June).
3. **Merge the two wild-geese markers** into one `wild_geese` (autumn–winter): taggers can't reliably tell flying from descending. Geese count as a season marker, not as a dusk cue.
4. **Lotus marker** covers leaves as well as blooms.
5. **Dark skies in snow scenes** mean gloom, not night (extend the rain rule).
6. **Implied snowfall** (title says snow, snow on umbrellas, no flakes drawn) may get a snowfall share.
7. **Split-level weather** (storm below, clear summit): tag the weather event that defines the scene.
8. **Outdoor scenes without visible sky:** tag the evident weather with low confidence instead of `null`.
9. **Fields:** `fragment` gains `book_cover`; `era` describes the object (reproductions are handled by `edition`); `shin_hanga` covers the movement incl. the post-war Yoshida school, `modern` means post-1960 creative prints; `time_source` is `null` when time is `null`; environment groups may be `null` individually.
10. **Genre boundary:** `figures_in_landscape` when the setting fills roughly half the picture or more.

---

# Round 3 — 100 new prints, all 166 tagged with taxonomy draft 3

*Sample: 40 gap-fillers (titles hinting at mist, dawn, night, moon, rain, snow, evening, wind), 30 shin-hanga (Kawase Hasui, Yoshida Hiroshi), 30 random landscapes; 90 from Minneapolis, 10 from the Rijksmuseum (the Art Institute refused scripted requests during this round). The 66 prints already in the app were re-tagged independently. Review page: `contact_sheet_v3.html`.*

## Results

- **Included: 156** (all 66 earlier prints + 90 of the 100 new). Excluded: a harimaze sheet, a reproduction, a drypoint etching, two book plates from Yoshida's printing manual, a preparatory study, a zoo cockatoo, two actor/figure prints, a crowd scene.
- **Season "no cue" for the 66: down from 32 to 20** (draft 3's series sections and weak conventions). New prints: 30 of 90. Overall 50 of 156 (32 %).
- **Consistency with round 2** (dominant category, the 66): weather 57/62, time 58/62, season 33/34.
- **The thin categories filled up** (dominant category, 156 prints vs. the 66 before): rain 11 (was ~5), snowfall 9 plus 17 prints with snow on the ground, mist 6 (3), dawn 11 (3), dusk 22 (5), night 23 (8), moon shown 15.
- **Eras:** Edo 105, shin-hanga 45, Meiji 5, modern 1. **Places outside Japan:** Agra, Giza, Jaipur, Guangzhou, Granada (Yoshida's travel prints) — useful when the location is abroad.
- **Data problems found:** one Rijksmuseum scan is upside down (now turned via the index's `rotation` field); several metadata errors (Izumi → Izumo, Iwado → Imado, a missing series, a lake that is Naha harbour).

## Scoring fix found while testing

A print tagged only broadly ("spring") scored the full season match in cherry-blossom week — as much as a print whose cherry blossoms pin it to that week. Broad seasons are now capped at 80 % (`broad_season_peak` in `web/config/season.json`), so specific markers win: Gotenyama's cherry blossoms now beat Yoshida's peony garden on 1 April, and New Year's Eve Foxfires leads on 31 December.

## Candidates for draft 4

1. `season_source` gains **`title`** (nearly every batch asked for it).
2. **Moon convention:** say where the remaining share goes (e.g. to the neighbouring seasons) and that a thin crescent counts less.
3. **New markers:** `late_snow` (spring snow, ~March), `peony`, `paulownia`, `tea_picking`, `cranes` (winter / New Year), `bare_trees` (late autumn–winter, weak).
4. **Implied snowfall** also from a heavy snow sky with straw rain-capes, not only from the title.
5. **Harimaze** (several unrelated vignettes on one sheet): exclude, genre `other`.
6. **Rain gloom vs. lit windows:** lit windows decide dusk/night; the dark sky alone doesn't.
7. Fields: `edition` gains `derivative` (contemporary copies), `place_null_reason`; a `rotation` note when a scan is turned.

# Round 4 — 105 new prints (famous designs and edge cases), tagged with taxonomy draft 3

*Sample (`scripts/harvest_round4.py`): 41 famous designs looked up by title (Hokusai's Fuji views, waterfalls and bridges; Hiroshige's Edo, Tōkaidō, Ōmi and Kisokaidō views; Hasui; Yoshida), 26 edge cases from title keywords (wind and storm, showers and light rain, night rain and snow, waterfalls, hot springs, castles, maples, Ohara Shōson's birds in rain, snow and moonlight, Kiyochika's Meiji night views), 38 random landscapes; 100 from Minneapolis, 5 from the Rijksmuseum. Designs already in the collection were skipped, also under other titles or states. Only the new prints were tagged (brief: `TAGGING_BRIEF_r4.md`, same rules as round 3), so the 166 earlier tags are unchanged; merged into `data/tags_v4.json`.*

## Results

- **Included: 103 of 105** → **259 prints** in the app. Excluded: Kiyochika's *Moon Seen Beyond Shinagawa* (the museum image is a skewed phone photo of a framed print) and the second state of *Kanbara: Night Snow* (the first state is already in).
- **Thin categories** (share ≥ 0.3, 259 prints vs. 156 before): rain 24 (13), snowfall 24 (10), mist 28 (16), storm 13 (8), drizzle 4 (1), night 49 (32), moon shown 22 (15), night with rain or snow 9 (3), spring rain 6 (2); flags waterfall 12 (1), onsen 6 (1), castle 15 (9); flora_fauna 11 (5); Meiji 15 (5).
- **Season "no cue":** 88 of 259 (34 %) — Hokusai's Fuji, waterfall and bridge views mostly have no seasonal cue.
- **Spot checks with the scoring:** a summer day by a mountain waterfall now picks Hiroshige's *Fudō Falls in Ōji*; an autumn day in an onsen town picks Hasui's *Arayu Hot Spring*; spring rain picks Hasui's *Spring Rain at Benkei Bridge*.

## More candidates for draft 4

8. **Markers:** cormorant fishing (`ukai`, summer), Boys' Festival carp streamers (May), burnet and other autumn plants beyond `autumn_grasses`, non-maple autumn foliage, egrets.
9. **Weather:** a state or modifier for "just after rain" (wet streets, rain stopped); the Great Wave shows a storm only in the sea under a calm sky.
10. **Era:** `sosaku_hanga` (creative prints, same years as shin-hanga); prints from 1912–c. 1915 fall between `meiji` and `shin_hanga`.
11. **Crop:** a `round` crop shape for pictures set in a circle (surimono).
12. **Moon matching:** "rain and moonlight" prints rarely match, because the current-side moon needs a mostly clear sky.

# Round 5 — 104 new prints (famous series, regions, flowers), tagged with taxonomy draft 3

*Sample (`scripts/harvest_round5.py`): 41 random picks from famous series and artists (Hiroshige's Kisokaidō, Famous Places in the Sixty-odd Provinces, One Hundred Famous Views of Edo; Hokusai's Fuji views; Hasui; Yoshida incl. the Alps and China), 27 edge cases (places outside Kantō and the Tōkaidō, wisteria, plum, iris, peony, kachō-e in snow and moonlight, dawn), 36 random landscapes; 103 from Minneapolis, 1 from the Rijksmuseum. Mia returns search hits in varying order, so pools are now sorted before the seeded draw — the selection repeats exactly. 19 candidates dropped after looking (actor and figure prints, keyblock and progressive proofs, a book cover, a photo of a framed print, and four designs already in under other titles). Brief: `TAGGING_BRIEF_r5.md`.*

## Results

- **Included: 103 of 104** → **362 prints**. Excluded: a second impression of Hiroshige's *Kannon Temple at Abumon* (Bingo), found by a title check after export.
- **Regions** (viewpoint coordinates): west of Kansai 19 (8), north of 38° 5 (2), abroad 8 (5); Kantō/Tōkai 228, Kansai/Chūbu 59, no place 44.
- **Markers** now present for wisteria (3; none before), plum 8 (4), autumn maples 8 (5), rice planting 6 (3); still thin: chrysanthemum, peach, rapeseed, azalea, iris.
- **Weather/time** (share ≥ 0.3): snowfall 31, rain 27, mist 34, drizzle 7, dawn 28, night 63; flora_fauna 20.
- **Scoring observation:** regional prints rarely win away from Tokyo, because proximity decays within ~15 km (`proximity.json`) and is weighted 0.4; flower prints without a place or environment (kachō-e) also rank below views that match the setting. **Changed:** proximity weight 0.4 → 0.2, plus a new `region` term (weight 0.3, ~150 km, scaled by min(1, 15 / prints within 150 km)). Simulated over 304 weather/time/month conditions: share of shows that are local — Hiroshima 8 → 21 %, Kōchi 5 → 10 %, Matsue 4 → 8 %; nearby prints ever shown — Hiroshima 9 → 10 of 14, Kōchi 4 → 8 of 12, Kagoshima 0 → 2 of 3; Tokyo 91 → 83 % local (less Edo-heavy). A plain region bonus without the scaling would push Tokyo to 96 % local.

## More candidates for draft 4

13. **Markers:** peony, water lily, bonito season, fish weirs (yana), seaweed (nori) farming, reed cutting, kanpyō drying, frozen lake, cranes, bats; plum between the winter and spring bumps.
14. **Environment:** one `environment_null_reason` per group (settlement, water, terrain), not one for all three.
15. **Crop:** `fan` vs `uchiwa` (folding vs round fan); the app does not use `crop_shape` yet.
16. **Genre:** interiors with a small view outside (Yoshida's *Farmhouse*) fit no genre well.

## Rotation and a duplicate sweep (after round 5)

The app now moves on to another good match every 10 minutes (`rotate_minutes` in `selection.json`; candidates: the top 8 within 0.35 of the best, avoiding the last 8 designs). Within that score window there are usually 6–8 designs (median over 96 test conditions; 1 in only 1–2 of them), often 10 or more.

Testing the rotation showed the same design twice in a row (AIC's and Mia's *Night View of Saruwaka-machi*), so the whole index was checked for designs held twice: titles normalised (AIC's "…, from the series …" and romanised titles, Dutch titles), the same artist, and a perceptual image hash to rank the candidates, then checked by eye. A plain image hash alone does not separate them — different impressions differ in colour. **10 prints left out** at export (`DUPLICATE_OF` in `scripts/export_index.py`): two museum copies, two Hokumyō copies of Hokusai designs, and the Rainstorm beneath the Summit held three times → **352 prints**. Kept: the copy that came in first, originals over copies. Yoshida's *Sailing Boats* (one composition in several colourings for different times of day) are kept as separate prints on purpose.

## Round 6: a single requested print

Asked for Kiyochika's "Snow at Sumida River": no print of that title turned up in Mia, the Rijksmuseum or museum catalogues online. Added the closest public-domain match instead, Kiyochika's triptych *The Second Month, Matsuchiyama in Snow at Dusk* (1896, Mia 9657; the Rijksmuseum's copy RP-P-1968-273 is not in the index) — a ferry crossing the Sumida in falling snow below Matsuchiyama. Tagged by hand under the round-5 rules (`harvest_round6.py`, `tags_r6_batch0.json`, `merge_round6.py` → `tags_v6.json`; export with `v6`). Its cropped aspect (1.93) is the widest in the index; the orientation term handles it. For snowfall at dusk in Tokyo it ranks 4th, inside the rotation pool → **353 prints**.

## Round 7: Nezu and Itabashi, on request

Searched Mia, the Rijksmuseum, AIC, Cleveland and the Met for prints of Nezu and Itabashi. AIC, Cleveland and the Met had none; Mia's Kunisada actor print set at Itabashi is a figure print, and its second copy of Hiroshige II's *Nezu* has no image. Added four (`harvest_round7.py`, `tags_r7_batch0.json`, `merge_round7.py` → `tags_v7.json`; export with `v7`):

- Hiroshige II, *Nezu*, from *Views of Famous Places in Edo* (1862, Mia 62103): Nezu Shrine in falling snow under a black sky. The black sky is partly a convention for snowfall, so the time is shared (night 0.5, dusk 0.3, day 0.2).
- Eisen, *No. 2, Itabashi Station*, Kisokaidō (c. 1835–38, Mia 22662): travellers at the first Nakasendō station under a low-sun sky; dawn and dusk shared, no seasonal cue.
- Koizumi Kishio, *Landscape of Nerima in Itabashi Ward* (1935) and *The Pond of Sanpōji Temple in Shakujii* (1933), from *One Hundred Views of Great Tokyo in the Shōwa Era* (Rijksmuseum RP-P-2022-107-302, -270; Public Domain Mark, Koizumi died 1945). Both places were in Itabashi Ward then and have been in Nerima Ward since 1947; the place tags give today's location. Era `modern`, like Koizumi's two Fuji prints already in.

In the tuner (Ueno as location) each ranks at or near the top for its own conditions: *Nezu* 2nd for a snowy night in the city, Eisen 3rd for a clear dawn in a town, the Nerima daikon harvest 1st for a clear late autumn afternoon in the country, Sanpōji 1st for a summer day by a park lake → **357 prints**.

## Round 8: autumn, winter, rarer weather and places

Asked for about 50 more prints, favouring artistic merit, under-represented weather and places, and autumn and winter. Round 7 left autumn and winter at about 70 prints each, with few autumn rain or mist scenes, few night rain scenes, little wind, and few places north of Kantō or west of Kansai.

Collected 668 unseen public-domain Minneapolis landscapes and 122 kachō-e, then filtered them by title words (snow, maple, rain, moon, province names and so on) and by artist. Downloaded 80 strong candidates, looked at them on contact sheets, and kept 54 (`harvest_round8.py` → `sample_r8.json`, `tags_r8_batch0.json`, `merge_round8.py` → `tags_v8.json`; export with `v8`). The Rijksmuseum search by season and weather words ran too but was not needed.

- **Winter (20):** Hiroshige's *Clear Sky after a Snowfall at Nihonbashi*, *Bikuni Bridge in the Snow*, *Fukagawa Lumberyards* and the cranes at Minowa (Edo hyakkei winter section); *Snowy Morning on the Sumida* and *Mount Haruna in Snow* (Sixty-odd Provinces); *Twilight Snow at Uchikawa*, *Gion Shrine in Snow*, *Evening Snow at Hira*, *Clear Weather after Snow at Masaki*, *Zōjōji in Snow*. Also Hokusai's snowy pontoon bridge at Sano, Eisen's blue-printed Sumida snow, Sadanobu's Hirota Shrine, Shōtei's Sakurada, Shinsui's Katada in falling snow, Oda Kazuma's Matsue bridge, and Yoshida's Kashiwabara and Taguchi.
- **Autumn (11):** Hokusai's Ryūkyū *Clear Autumn Weather*; Yoshida's Hakkōda marsh and *Autumn* (rice harvest under Fuji); Hasui's Lake Chūzenji maple and Kawanishi; Hiroshige's Ōtsuki plain grasses, Inume Pass, the Nihon Embankment geese and moon, and both Sarashina "moon in every paddy" designs; and Hiroshige II's moon-awaiting night at Kudanzaka.
- **Weather (15):** rain at Suhara (Kisokaidō), Seta and Yabakei (Goyō, autumn rain), Futatsudō at Nikkō, Hasui's early summer rain on the Arakawa, Hiroshige II's night rain at Makura-bashi, and Yoshida's *Night in Kyoto*. Also wind on the Hira shore (Shinsui); Karuizawa's night bonfire; moons at Nagakubo, Ishiyama, Lake Kamo on Sado and Kōbe; and Kiyochika's hazy moonlit train at Takanawa and his moonlit sea.
- **Places (8):** Matsushima, Noda Jewel River (Tagajō), Niigata, Tōjinbō, Noto, Shimonoseki, Sakurajima and Tomonoura.

Tagging notes:
- Yoshida's Harinoki snow valley is a summer snowfield: `snow_ground` 1.0 but the season is summer (`lingering_snow`).
- Cranes (Minowa) and plovers (Noda) are winter cues with no marker in draft 3. The season vector carries them.
- A hazy moon (Kiyochika) is taken as a weak spring convention.
- Tōjinbō was photographed on a table, so its crop was set by hand; the other crops were detected automatically and checked by eye.
- Perceptual hashes found no near-duplicates against the existing prints.

Coverage after the round (share ≥ 0.3, 411 prints):

| | Before | After |
|---|---|---|
| Autumn | 70 | 90 |
| Winter | 71 | 92 |
| Snowfall | 33 | 43 |
| Snow on the ground | 42 | 61 |
| Night | 61 | 73 |
| Autumn maples | 8 | 14 |
| Autumn rain | 3 | 5 |
| Night rain | 5 | 7 |
| Moon | 29 | 38 |

Ranking checks:
- Clear January morning with snow lying (Tokyo): three new prints in the top eight.
- Autumn rain in Tokyo: Seta and Yabakei 3rd and 7th.
- Clear October day in Aomori: Hokusai's Ryūkyū autumn ranks 1st, with Hakkōda and *Autumn* 7th and 8th.
- Clear April day in Kagoshima: Sakurajima 4th.
- Snowy January day in Tokyo: still led by the older snow prints.
- Tokyo drizzle in December: Hasui's *Early Summer Rain* ranks 1st. Drizzle prints are rare, so the weather match outweighs the season.

→ **411 prints**.

## Off-season penalty (after round 8)

A cherry-blossom print came up in December. Out of season a print's season score is 0, against the neutral 0.4 for a print with no season, so with season weight 0.5 it lost only 0.2, and a good weather match (weight 1.5) easily made up for it. Simulated top-8 lists for Tokyo (7 weather types × 4 times of day, several dates per season) found about a fifth of the places going to out-of-season prints.

Added a small penalty: when the print's season curve today is below 0.15, it loses up to 0.15 (`weights.off_season`, `season.off_season_below`). Share of out-of-season prints in the top 8, and the mean weather match:

| Season | Before | After | Weather match |
|---|---|---|---|
| Winter | 22% | 13% | 0.819 → 0.818 |
| Autumn | 24% | 15% | 0.805 → 0.801 |
| Spring | 19% | 14% | 0.790 → 0.784 |
| Summer | 18% | 12% | 0.797 → 0.780 |

A penalty of 0.4, or doubling the season weight, cut the share to 4–9% but cost more weather match (summer 0.734). It was left mild on purpose, so a close weather match can still win out of season. More autumn and winter prints should shrink the problem further. On a rainy December day *Spring Rain at Benkei Bridge* only moves from 6th to 7th, so it can still be picked when rain prints are scarce.

## Round 9: shin hanga and winter

The request was for about 100 more prints, with a focus on public-domain shin hanga and a bias towards winter and typical winter weather. After round 8, winter had 92 prints, but only 19 showed a grey winter sky and 9 a winter night. Kachō-e (20) and twentieth-century prints were few.

The Minneapolis public-domain shin hanga pool is small: Yoshida 69, Shōson 24, Goyō 15, Shinsui 14, Hasui 3. Most of the 527 unseen landscapes are Edo prints. The Rijksmuseum was searched by creator and each record checked for the Public Domain Mark and for no "In Copyright" statement. That left 70 prints by Koizumi Kishio, 19 by Kiyochika and 188 by Ohara Koson; the Hasui prints there are in copyright. About 180 candidates were looked at on contact sheets and 106 kept (`harvest_round9.py` → `sample_r9.json`, `tags_r9_batch0..2.json`, `merge_round9.py` → `tags_v9.json`; export with `v9`).

- **Minneapolis (49):**
  - Winter: Koizumi's *Saruhashi Bridge in Winter*, Hasui's night snow at Shiobara, Kōitsu's Nikkō pagoda in snow, Goyō's Sanjō Bridge in snow and Yoshida's *Musashino*, plus Hiroshige and Hiroshige II snow scenes (Hira, Hashiba, Nihonbashi, the Sumida).
  - Weather and light: Shinsui's *Rainy Season* and *Before a Thunderstorm*, and Yoshida's dusk, mist and night prints (Itoigawa, Kōnoshima, Nigatsudō, *Night in the Harbor*).
  - Shōson's moonlit birds.
- **Koizumi Kishio (30):**
  - From the Fuji series: ice-fishing on a frozen lake at dusk, wind tearing snow off the summit, skiing, *Red Fuji* and Enzan in snow.
  - From *One Hundred Views of Great Tokyo in the Shōwa Era*: Meguro Fudō and the Fukagawa lumber yards in falling snow, rain at Yanagibashi and Shinobazu, the hagoita fair in December, and the central weather station under a grey sky.
- **Kiyochika (10):** snow at Ochanomizu, Hikifune and Hakone Shrine, twilight snow at Matsuchiyama, fireflies on the Komoro River, the moon at Shinagawa, and the plum valley at Tsukigase.
- **Ohara Koson (17):** egrets in snow, an egret in rain and one in a storm, a kingfisher, waxwing, flycatchers, night heron, geese, ducks and pheasants in snow, a winter peony at night, and two women in rain.

Tagging notes:
- Koizumi (a sōsaku-hanga artist) is tagged `modern`, as in round 8.
- Winter birds (crows, ducks, waxwings) and the winter peony have no marker in draft 3; the season vector carries them, as with round 8's cranes.
- Seaweed drying (Ōmori) and Kunōzan stone-wall strawberries are winter by convention.
- The hagoita fair shows no sky, so its weather is null. On a stormy day it can still score as neutral.
- Small Yoshida prints on wide sheets are cropped to the image, measured from row and column profiles. The same fix was applied to round 8's *Suiren Marsh at Hakkōdasan*, whose crop had taken the whole sheet.
- `rijks_record` takes the first Identifier as the object number. For some Kiyochika prints that is an inventory count ("3"), so `harvest_round9.py` reads the identifier classified as the object number instead.

Checks:
- Perceptual hashes caught one second impression: Hiroshige's Hakone night river (Vertical Tōkaidō), which was dropped.
- Minneapolis's *Rain at Sanmai Bridge* (Kiyochika) was left out because the Rijksmuseum copy is already in the index.
- Dutch-only Rijksmuseum titles have English titles in `title_fixes.json`. That file can now also correct dates; two museum typos ("Feburary") were fixed.

Rights audit: of the 23 Rijksmuseum prints in the index, one, Hasui's *Mount Fuji from Narusawa* (`rijks-RP-P-1968-276`), is marked In Copyright with no PD Mark. `export_index.py` now leaves it out (`IN_COPYRIGHT`), and its scan was removed from `pilot/images`.

Coverage (share ≥ 0.3):

| | Before | After |
|---|---|---|
| Winter | 92 | 149 |
| Snowfall | 43 | 67 |
| Snow on the ground | 63 | 94 |
| Clear winter day | 42 | 70 |
| Grey winter sky | 19 | 49 |
| Winter night | 9 | 14 |
| Night | 73 | 94 |
| Rain, drizzle or storm | 41 | 51 |
| Moon | 38 | 47 |
| Birds and flowers | 20 | 43 |
| Shin hanga and 20th century | 118 | 201 |

Ranking checks (Tokyo, top 8 over 7 weather types × 4 times of day, 3 dates per season):
- The new prints take 28% of the winter places; they are 21% of the index.
- Out-of-season prints in the winter top 8 fell from 21% to 17%, and the mean weather match rose in every season: winter 0.818 → 0.834, summer 0.808 → 0.825.
- Snowy January day: Koizumi's Fukagawa lumber yards rank 1st. Snowy night: Hiroshige II's Hashiba 2nd and Koson's winter peony 4th.
- Cloudy January day: Koizumi's weather station and Eitai Bridge rank 1st and 2nd. Rain at night: Koizumi's Yanagibashi ranks 2nd.

→ **516 prints**.

## Coast from elevation (after round 9)

The OpenStreetMap lookup stays paused. A retest gave the same result as before: of five Overpass queries, three timed out after 40 s and two were refused (502). Since the pause, only terrain has been matched.

The elevation request now also tells whether the sea is near. The elevation data gives the sea exactly 0 m: Tokyo, Sagami and Osaka bays all read 0, Lake Biwa 84 m, and a Dutch polder −2 m. The request adds a second ring of 8 points at 5 km to the centre and the 2 km ring, so it is still a single call. Points at 0 m within 2 km give water `{sea: 1}`; points only at 5 km give `{sea: 0.5, none: 0.5}`. Otherwise water stays unknown, since rivers and lakes can't be seen this way. Results:
- Coastal: Kamakura, Kiba, Hakodate and Lisbon (the Tagus estuary counts as sea).
- Half sea: Nihonbashi (the bay is about 4 km away).
- Unknown: Shinjuku, Kyoto, Matsumoto and Zurich.

Simulated shows (7 weather types × 4 times of day × 12 months; share of sea prints among the candidates the rotation cycles through, and the mean weather match):

| | Coast (Kamakura, Kiba, Hakodate, Lisbon) | Inland (Shinjuku, Kyoto) | Weather match, coast |
|---|---|---|---|
| Terrain only (before) | 9–12% | 9–10% | 0.867–0.882 |
| Sea, environment weight 0.5 | 22–27% | 9–10% | 0.869–0.877 |
| Sea, environment weight 0.35 | 17–22% | 9% | 0.876–0.880 |
| Sea, 0.35, at most 4 sea prints in 8 | 16–20% | 9% | 0.876–0.880 |

The environment weight went down from 0.5 to 0.35. Near the sea, about one show in five is now a sea view, against one in ten inland. The weather match rose a little everywhere. A cap on sea prints made almost no difference at 0.35, so there is none. The cache key moved to v4, so places already looked up are looked up again with the sea check.

## Round 10: onsen, mountains and winter

Hand-picked from Minneapolis and the Rijksmuseum with hot-spring towns first, then winter and alpine scenes (`harvest_round10.py`, tags in `tags_r10_batch0.json`).

- **No public-domain print of Yuzawa** turned up in either collection (searched "Yuzawa", 湯沢, "onsen", "hot spring"). Shinsui's hot-spring prints are marked In Copyright. Four other onsen views were added: Miyanoshita, Yumoto, Tōnosawa and Shiobara.
- 74 tagged, 68 added. Four were repeats of designs already in the index. The greyscale image comparison missed them where the colours differ, so titles by the same artist now need a side-by-side look as well. Two small Yoshida prints (Reflection Lake, Isola Bella) were dropped: the picture is so small on the sheet that the 800 px image is blurry once cropped.
- Formats are a little looser than before: narrow and wide sheets, and one complete triptych (Hiroshige's Kiso mountains in snow).

| | Before | After |
|---|---|---|
| Prints | 516 | 584 |
| Winter | 149 | 168 |
| Snow falling | 67 | 74 |
| Mountains | 117 | 170 |
| Mountains in winter | 31 | 39 |
| Onsen | 8 | 12 |
| Shin hanga and 20th century | 201 | 217 |

Ranking checks (top 8 over 5 weather types × 4 times of day × 3 winter dates): near Yuzawa the new prints take 17% of the places and the mean weather match rises from 0.895 to 0.902; in Tokyo they take 3% (0.887 → 0.889), as most show mountains.

→ **584 prints**.

## Round 11: places outside Japan

Hand-picked views of other countries (`harvest_round11.py`, tags in `tags_r11_batch0.json`): 47 tagged, all added. Mostly shin hanga (Yoshida Hiroshi, Charles W. Bartlett, Bertha Lum), plus eleven Edo and early Meiji views of the West, several of them imagined.

- **Sources.** Minneapolis gave 12, the Rijksmuseum none worth adding. Two sources are new: the Cleveland Museum of Art (5 Bartletts, CC0) and Wikimedia Commons (30), which holds scans from the Metropolitan Museum, the Library of Congress, the Swiss National Library and others. The Met's own API was switched off (410) and the Library of Congress refuses scripts (403).
- **Commons images** come only in fixed widths (960, 1280, 1920 px …) and only below the scan's own width. Its API answers 429 to parallel requests: ask one at a time.
- **Rights:** artists who died by 1955 only. Elizabeth Keith and Urushibara's prints after Frank Brangwyn (Bruges, the Loire) are left out: Keith and Brangwyn died in 1956. Bartlett's "Hour of Prayer" is left out because its scan has no named source.
- Yoshida's "New York" is left out: the picture is so small on the sheet that the 800 px image is blurry once cropped.

| Top 8 over 5 weather types × 4 times of day × 2 dates | New prints | Views of the place | Weather match |
|---|---|---|---|
| Agra | 25% | 26% | 0.834 → 0.824 |
| Honolulu | 23% | 15% | 0.838 → 0.833 |
| Amritsar | 22% | 13% | 0.839 → 0.836 |
| London, Paris, Venice | 16–17% | 6–8% | 0.838 → 0.837–0.841 |
| Singapore, Rome, Athens, Yangon, San Francisco | 13–14% | 3–5% | 0.838–0.839 → 0.836–0.840 |
| Tokyo | 4% | – | 0.825 → 0.827 |

→ **631 prints**.

## Round 12: holidays and festivals

Hand-picked (`harvest_round12.py`, tags in `tags_r12_batch0.json`): 48 tagged, all added. Minneapolis gave 24, Wikimedia Commons 17, the Rijksmuseum 5, Cleveland 2. New artists include Helen Hyde (Smithsonian scans, CC0). Many are figure prints without readable weather, looser than the usual selection.

- **Christmas** is nearly absent from public-domain prints. The one real Christmas picture is a Santa Claus from the children's magazine *Kodomo no Tomo*, 1914: an unsigned illustration, not a woodblock print. The other six Christmas prints are plain snow scenes. Hasui's Santa cards (about 1950) are still protected.
- **Nothing suitable found** for Easter; one print each for Valentine's Day and Hina Matsuri.
- 27 prints already in the index were given a holiday too (carp streamers, moon viewing, fireworks, New Year).
- Eisen's carp (Cleveland) was left out: its web image is only 318 px wide. Cleveland's 3400 px copies now load in the background on big screens.
- **Picking rule:** see "Holidays" in TAXONOMY.md. In a simulated day (1440 picks) holiday prints took 34–37% on most holidays, 17% where there are two prints, 9% where there is one, and up to 66% where they also match the weather (New Year in sunshine).

→ **679 prints**.
