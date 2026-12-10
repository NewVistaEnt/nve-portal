# Book mailer target list

Scripts that build New Vista's book-mailer list from public county records and our Aspire history. **They run in the private `Target List` data folder, not here.** This repository is public: no data files go in it (`.gitignore` blocks them).

| Script | What it does |
|---|---|
| `score_list.py` | Scores every $500K+ household in Cuyahoga, Geauga, Lake, Summit and Medina, removes past clients, and builds the drops (250 books each, Brecksville outward). Writes the target-list workbook and mail-house files. |
| `make_review.py` | Adds a bench of next-best households to each drop for Yard Check. Writes `review-houses.json`. |
| `yard_import.py` | Turns `review-houses.json` into `yard-check-import.sql` for Supabase (see `YARD-CHECK.md`). |
| `make_kml.py` | Google Earth / My Maps file of the mailing list, one pin per street, by drop. |
| `matchback.py` | Finds list households that show up in a new Aspire export. |
| `clients.py` | Matches 2024–25 Aspire clients to county records (used to calibrate the score). |

**The score** (from our own clients): value, house size, era on the east side, a recent real purchase, and being near a past New Vista project. Lot size and long ownership showed no signal and are left out. Score 45+ makes the list.
