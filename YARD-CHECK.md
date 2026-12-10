# Yard Check

Before each book-mailer drop goes out, someone looks at every household's yard from the air and rates it. Then Yard Check builds the printer's Excel: one tab per mailer (cover letter), exactly 250 books.

**Address:** `portal.newvistaent.com/yard-check/`
**Who can use it:** admins, plus any staff member with Yard Check turned on.

## How it works

1. **Check yards.** Pick the drop. Each house has links to the aerial view (Google Earth), Google Maps and listing photos. Tick what you see, then rate it **Good / Mid / Low / Can't tell**. Mark **For sale** or **Pending** if it's on the market. Control households (no book) get checked too, so the test stays fair. **Bench** households are next in line to fill open spots.
2. **Build mail list.** Good, Mid and unchecked households stay. Low and for-sale houses come out, and the best-rated bench households take their spots. **Download printer Excel** gives one tab per mailer (cover letter, code, QR file, quantity, names and addresses) plus an order summary. Every download is saved in `yard_mailings`, so we always know exactly who was mailed.

## Where the data lives

This repository is public, so **no names or addresses are in it**. Households are imported into Supabase (`yard_households`) and only people with Yard Check access can read them.

| Table | What's in it |
|---|---|
| `yard_households` | Every household in each drop: mailed, control or bench. Names and mailing addresses. |
| `yard_reviews` | The ratings, flags, for-sale marks and notes. |
| `yard_mailings` | Each printer file downloaded, with who was in it, who came out and who came in. |

## First-time setup

1. **Database:** Supabase → SQL Editor → paste `supabase/migrations/20261210000000_yard_check.sql` → Run.
2. **Households:** SQL Editor → paste `yard-check-import.sql` → Run. That file is **not** in this repository. It's in the `Target List` data folder on Jeremy's computer, because it holds names and addresses.
3. **Who gets access** (admins already have it):
   ```sql
   update staff set yard_check = true where lower(email) = 'name@newvistaent.com';
   ```
   They also need to be on the staff list, which an admin can do from the Admin page's **Team** tab.
4. Push to `main`. The page goes live at `/yard-check/` with the rest of the portal.

## Each month

The list scripts are in `tools/target-list/`. They run in the `Target List` data folder, never in this repository (its `.gitignore` blocks data files).

1. Refresh the county data and Aspire export, then run `score_list.py` (scores and drops), `make_review.py` (adds the bench) and `yard_import.py` (writes `yard-check-import.sql`).
2. Paste `yard-check-import.sql` into the SQL Editor and run it. It adds new households and updates existing ones. Ratings are never touched.
3. Optional: `make_kml.py` rebuilds the Google Earth map; `matchback.py` checks a fresh Aspire export for list households that became clients.
