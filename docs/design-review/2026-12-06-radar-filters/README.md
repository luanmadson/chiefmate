# Radar filters

[before-after.html](before-after.html): the captures side by side, with numbered marks.

## Why

The Radar showed every idea in one order (highest potential first), and its counts by status were only words. With a few dozen ideas from different tracks (ideas for one kind of client, say, whose titles start with the same prefix), the owner had to scroll through all of them to find the ones worth a look: the new ones, the cheap ones, the ones added this week.

## What changed

- **The counts by status are the status filter.** Each one is a toggle (several can be on; with none on, every idea but the discarded ones shows, as before, and the discarded keep their folded list at the bottom).
- **Search** in the title and summary, accents and case aside, every word in any order; `#12` finds idea 12.
- **Order:** highest potential (the default, as before), **best bet** (2 × potential − effort − risk: high potential with low effort and risk), newest, most recently updated, least effort.
- **Filters:** track (the title's short prefix before ":", up to 4 words; only shown when some idea has one, with "No track" for the rest), minimum potential, maximum effort, maximum risk, and a period by the date added (7, 30, 90 days) or updated (7, 30 days).
- **A count line:** "Showing 4 of 12 ideas", the best bet explained when it is the order, and **Clear filters** (the order stays). With nothing left, the list says so, with Clear filters at hand.
- **The chart shows the same ideas as the list.**
- **The choice is kept in the browser** (`localStorage`, `chiefmate.radar`), cleaned when read; a track gone from the radar stops filtering.
- **Phone:** the search on its own line, the order and **Filters** on the next; the other filters fold under Filters (open by default only on wide screens), which turns brass and counts the filters in use, even folded. Every control is 44 px to tap on a touch screen; nothing scrolls sideways at 360 and 390 px (measured by the `radar` flow).

`data/radar.json` and the `radar` commands are unchanged.

## Checks

- `ui/radar.js` (pure) is tested in `scripts/unit.mjs`: tracks, every order, filters together, the discarded list, the search, a stale track and a broken stored choice.
- `node scripts/phone-keyboard/run.mjs --screens radar --phones laptop,small,iphone --prefix after` captures these screens and reports the cards shown, the count, the sideways scrolling, and whether the choice survives a reload and Clear filters.
