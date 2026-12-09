# Document Builder

One place to make proposals and invoices from Aspire data, in a corporate (black and white) or residential (brand color) look, with only the sections a client wants. It replaces building a new Aspire template every time someone needs a variation.

**Address:** `/builder/` on the staff site (same sign-in as Admin; any active staff member can use it).

## How it works

1. Pick **Invoice**, **Proposal** or **Change Order**, type the number from Aspire, press **Load**. For a change order, the builder finds the original job if Aspire links it; if not, type the original job # in the second box.
2. The brand (logo, legal name, phone, AR email, colors) comes from the job's **Aspire branch**.
3. Choose **Corporate** or **Residential**, tick the sections you want. **More sections** opens extras: account aging, work dates, contract number, tax breakdown, client phone and email, optional add-ons with initials, estimated dates, project manager, and a personal note for that copy only. If Aspire has nothing for an extra on that job, the box says so.
4. **Plant & item list** shows each service's plants and materials (name and size, quantity, unit) from the Aspire estimate; labor and equipment stay off. **Detailed lists** chooses which services show their list (plant services by default; choices are saved per proposal). **Terms & conditions → Choose sections** picks which terms sections print (each "## " heading in the Wording is one checkbox; plant warranty starts on only when the proposal has a planting/lawn service). **Add plants not in Aspire** adds extra rows to a service, saved with that proposal. They carry no price, so the Aspire service price has to cover them.
5. **Save for this client** remembers the look and sections for that billing company or contact. The next person who builds that client's document starts there.
6. **Email it** makes a PDF of the document and emails it from your address (`doc-send` function, through the portal's Resend setup). The client's email fills in from Aspire; replies come to you and you get a copy. **Print or PDF** still opens the print window.

Admins also get **Wording** (edit the proposal intro and terms, and the change-order approval text; every new proposal uses it right away) and **Show Aspire fields** (the raw Aspire data behind the document, for checking).

## Files

| Part | Where |
|---|---|
| Page | `web/builder/` (`index.html`, `builder.js`, `builder.css`, default `terms.txt`) |
| Aspire lookup | `supabase/functions/doc-builder/index.ts` (read-only, staff only) |
| Saved client setups, wording, brands, added plants | `supabase/migrations/20261209000000_doc_builder.sql`, `…010000_doc_builder_change_orders.sql`, `…020000_doc_additions.sql`, `…030000_doc_lists.sql` → table `doc_presets`, settings `doc_brands`, `doc_intro`, `doc_terms` |
| Logos | `web/assets/logo/` (`nv-horizontal.svg`, `ge.png`, `dlc.png`) |

## Turning it on (about 10 minutes)

1. **Database:** Supabase → SQL Editor → paste `supabase/migrations/20261209000000_doc_builder.sql` → Run. Safe to run twice.
2. **Merge the pull request.** The existing GitHub Actions publish the page and deploy the `doc-builder` function (uses the `SUPABASE_ACCESS_TOKEN` and `SUPABASE_PROJECT_REF` repo secrets you already have). Aspire uses the same `ASPIRE_CLIENT_ID` / `ASPIRE_SECRET` secrets as the portal; nothing new to add.
3. **First live check (admin):** open `/builder/`, load a proposal you know well (e.g. 5354) and an invoice (e.g. 9499). Compare against Aspire's PDF. Then press **Show Aspire fields**.

## If a number or field comes up blank

Aspire's API field names are matched in one place: the `pick(...)` lists in `supabase/functions/doc-builder/index.ts`. Press **Show Aspire fields**, find the field that holds the value (for example the PO number or the item quantity), and add its name to the matching `pick(...)` list. Things to confirm on the first run:

* **Proposal date, sales rep, proposal description** (`ProposedDate`, `SalesRepContactName`, `ProposalDescription1`).
* **Service price, description, optional flag** on `OpportunityServices`; **item name, quantity, unit, rate, amount** on `OpportunityServiceItems`.
* **Invoice:** due date, amount remaining, payment terms, PO number, tax (`InvoiceTaxes`), and how much of each job is billed (`InvoiceRevenues`).
* **Bill-to address** on `Contacts` (office vs billing address fields).

Invoice line items only show amounts when the invoice bills the whole job. For progress or partial billing, the builder lists the services without amounts so nothing on the page disagrees with what was billed.

## Online signing

Proposals and change orders can be signed online instead of through Aspire's sign link.

1. In **Email it**, leave **Include a Review & sign button** ticked. The client gets the PDF plus a button.
2. The button opens `my.newvistaent.com/sign/?t=...`: the document exactly as it was sent (a locked copy), optional
   add-on checkboxes with a live total, a draw-or-type signature, and an agreement to sign electronically.
3. On signing, the client gets the signed PDF by email. The rep who sent it and everyone in **Settings → Who hears
   when a client signs** (Jana to start) get it too, with a reminder to mark it Won in Aspire.
4. The builder shows Sent → Opened → Signed under Email it, with **Open signed PDF**.

Sending a new sign link for the same document cancels the older link. The signed PDF ends with a signature record
page: who, when, email, add-ons, total, and a SHA-256 fingerprint of the exact document. IP address and device are
stored in `doc_signings`. Have your attorney review the consent wording in `supabase/functions/doc-sign/index.ts`
(`CONSENT`) and the acceptance line on the signing page.

Files: `supabase/functions/doc-sign/`, the `sign` part of `doc-send`, `web/sign/`, `web/assets/docpdf.js`,
migration `20261209040000_doc_signings.sql` (table, private `signed-docs` storage, the alert list).

## Not yet

* Work orders and statements (marked "Next phase" in the page).
* Change orders: the link to the original job uses Aspire's master/parent opportunity field. If the summary doesn't appear on its own, check **Show Aspire fields** for the field that holds the original job and add it to `MASTER_KEYS` in the function.
* E-signature. For now the client signs the PDF and sends it back.
* Marking a proposal Won in Aspire: Aspire's API doesn't offer that yet; do it in Aspire.
