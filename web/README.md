# web/

The local web app (work in progress).

| Path | What |
|---|---|
| `index.html`, `app.js`, `app.css` | **The app**: live weather for your location (or a set place), the best-matching print, forecast panel, location picker. |
| `colors.html` | Developer page: each print's measured paper colour and accents on light and dark panels. |
| `tuning.html`, `tuning.js` | **Matching Tuner**: scenarios, condition controls, weight sliders, ranked results with score breakdown. |
| `config/layout.json` | Layout numbers: margins, mode thresholds, panel sizes, animation timings. |
| `config/*.json` (others) | All matching numbers: weights, closeness tables, season bumps and markers, weather-code mapping, selection. Defined in [../TAXONOMY.md](../TAXONOMY.md). |
| `lib/scoring.js` | Matching engine: similarity per dimension, season curves, ranking, weighted random pick. |
| `lib/weather.js` | Weather from Open-Meteo, with MET Norway as automatic fallback; mapping to the taxonomy. |
| `lib/sky.js` | Sun elevation, morning/evening, moon altitude and phase. |
| `lib/environment.js` | Relief and the coast from elevation data, and (paused, `osm_features`) surroundings from OpenStreetMap (Overpass); cached per ~1 km; place search and names. |
| `lib/storage.js` | Browser storage that falls back to memory when blocked. |
| `data/index.json` | Print index. Currently the 66 included pilot prints, exported by `pilot/scripts/export_index.py`. |
| `fonts/` | Source Serif 4 (SIL Open Font License, see `fonts/OFL.txt`). |

## Run

From the project folder:

```bash
python3 serve.py
```

(`serve.py` is Python's built-in web server with caching switched off, so code changes appear on a normal reload. `python3 -m http.server 8766` also works, but the browser may keep old copies of the scripts.)

Then open:
- the app: <http://localhost:8766/web/>
- the tuner: <http://localhost:8766/web/tuning.html>

**Developer mode** is off by default, so the app looks exactly as it will for friends. Add `?dev` to the address once to switch it on (this browser remembers), `?dev=0` to switch it off. It shows "Why this print", the "Another print" button, technical status notes and links to the tuner and icon page in the location dialog. `?debug` additionally shows sun, moon and cloud values, for one visit.

## How the app works

1. **Location:** the browser's location (it asks once), or a place picked from the place name in the weather box. Falls back to Tokyo if neither is available.
2. **Weather:** Open-Meteo (current, hourly, 7 days). If it doesn't answer within 10 s, MET Norway is used instead (no snow depth there).
3. **Sky:** sun elevation decides dawn/day/dusk/night; the moon counts as visible when it is up, more than a thin crescent, the sky is at most half cloudy and it is dark.
4. **Surroundings:** one elevation request with 17 points: the centre and a ring at 2 km give the relief (hilly, flat, mountain); points at exactly 0 m (the sea) within 2 km, or only at 5 km, mark the coast. **The OpenStreetMap part is paused** (`"osm_features": false` in `config/environment.json`): the public Overpass servers were often too slow (40 s and more), and near the coast it risked showing almost nothing but sea views. The code stays; set it to `true` to bring it back. When on: one OpenStreetMap query per place (river, coast, buildings, farmland, onsen, temples, castle, park, forest, waterfall, bridge) plus the same elevation request. The first lookup can take a while when the Overpass servers are busy; the app shows the weather and a print meanwhile and re-ranks when the surroundings arrive.
5. **Choice:** all prints are scored; candidates are the top 8 that score within 0.35 of the best (`config/selection.json`). A weighted random pick among them, avoiding the last 8 designs shown. Every 10 minutes the app moves on to another candidate; if none is close enough, the current print stays. When the weather is updated (every 15 minutes) the current print stays while it is still a candidate. "Another print" forces a new pick. **On holidays** (`config/holidays.json`) about one pick in three comes from that day's prints; see [../TAXONOMY.md](../TAXONOMY.md).
6. **Refresh:** every 15 minutes while the page is visible (Open-Meteo's current values change every 15 minutes), and straight away when you come back to the page after longer. Each refresh, and every return to the page, also looks again where the device is (low accuracy, a fix up to 2 minutes old): a move of more than 1.5 km brings the new place's name and weather at once; smaller shifts, or a location that can't be read, keep the last place.

## Privacy

Coordinates go only to the weather services (Open-Meteo, MET Norway), OpenStreetMap (Nominatim for the city name; Overpass for surroundings while that is switched on) and Open-Meteo's elevation and place-search services. The device position is rounded to 2 decimals (about 1 km) as soon as it arrives, so no request carries anything finer, and the label shows only the city. Settings and caches stay in this browser.

## Known limits

- **Phone over Wi-Fi:** the page opens from another device at `http://<this Mac's address>:8766/web/`, but browsers block location on plain `http` from another device — pick a place there (the place name in the weather box).
- **Image sharpness:** Minneapolis only offers 800 px or a ~17 MB original, so its prints look soft on large screens (local image cache is the planned fix). Rijksmuseum and AIC images load at 1,600–1,700 px.
- **Season** is neutral for about half the pilot prints until they are re-tagged with taxonomy draft 3.

## Interface notes

- **Light and dark mode** follow the system setting. Colours are tokens in `app.css` (`:root`), redefined for dark mode. The accent colour comes from each print's palette in two versions, `--accent-l` and `--accent-d`, each adjusted in `app.js` until it has at least 4.5 : 1 contrast against the light or dark panel. The sun in the weather icons has its own colour, `--sun-l` / `--sun-d`: the lighter ink if it is warm, else the print's most colourful warm ink, else a soft ochre, adjusted only to 3 : 1 against the panel. The washi around the print is the print's own paper colour in light mode (`--paper-l`); in dark mode it is a near-black paper (11% lightness) carrying the hue of the print's dark ink with a little of its colour (`--paper-d`, `darkPaper()` in `app.js`), with softer light fibres so they don't read as white streaks.
- **Touch screens** (phones, tablets) get the panel, buttons and dialogs 20 % larger: `--ui-scale` in `app.css`; all interface sizes are multiples of `--u`, and the layout scales the panel widths by the same factor.
- **Two boxes:** the weather box and the print's label (title, artist, date, series, museum link), each minimised on its own to a pill and opened again from it. Both start minimised; a click on the print minimises whichever are open. `layout()` places them by mode: *overlay* (weather bottom left, label at the top), *side* (a column on the right, label at the top, weather at the bottom) or *below* (a tall window: label just above the print, growing upwards out of its pill, weather below it in the bottom left corner; the print stays where it rests unless the boxes need the room). On screens too narrow for both side by side (phones), opening one box first minimises the other.
- **Pills:** the weather pill rests in the bottom left corner, or just above About when the print's pill sits top right. The print's pill (its title) goes above the print, centred on it, where there is room above it; top right where there is room beside the print; top centre where the print fills the window. About sits bottom right. Each box grows out of its pill and shrinks back into it.
- **Sharper prints on big screens:** every print first loads at about 800 px (Chicago: 843 px, the size it recommends), so it shows quickly. Where the museum's image server gives any width (Rijksmuseum; Chicago up to 1686 px; Wikimedia Commons in steps up to 1920 px), a copy as wide as the print shows in device pixels then loads in the background and is swapped in once decoded (`sharpenPrint`), again after the print grows. Not on data-saver or slow connections. Minneapolis offers only 800 px or its full scan (often 7–15 MB), so its prints stay at 800 px.
- **Titles:** museum titles are tidied as they are shown (`splitTitle`, `cleanSeries`, `cleanArtist` in `app.js`): romaji in parentheses, print numbers ("No. 62, Samegai") and notes like "[first state]" go; "o_" becomes ō and "Tsuchiyama--Spring Rain" "Tsuchiyama: Spring Rain"; series lose "From the series", "Untitled series known as" and ", here called …"; artists lose "(mentioned on object)", "(self-published)" and life dates. What a rule can't fix (Dutch and romaji titles, typos, missing macrons and series) is corrected by hand in `pilot/data/title_fixes.json`, which `export_index.py` applies.
- **Location picker:** there is no settings button; the place name at the top of the open weather box opens the location dialog. The weather pill always opens the weather box (only if the weather failed to load does it open the location dialog, the one thing left to do). "Fit to window" is no longer offered (the layout code for it stays).
- **Colours from the scan:** `pilot/scripts/colors.py` measures each print's paper colour (the surround) and two inks — a dark one for the light panel, a lighter one for dark mode — by clustering the scan's colours and skipping the beige paper tones. Faded prints with no clear ink fall back to the colours the tagger saw.
- **Dynamic Type (iPhone/iPad):** on Apple touch devices the interface follows the text size from Settings → Display & Brightness → Text Size (via Safari's `-apple-system-body`), capped so it never covers the whole print.
