// Document Builder: looks up one proposal (opportunity) or invoice in Aspire and returns
// clean data for web/builder/. Read-only. Staff only (any active staff member).
//   { kind: "proposal", number: 5354 }
//   { kind: "invoice",  number: 9499 }
//   { kind: "changeorder", number: 4282, original?: 4100 }  (original = the job it changes, if Aspire doesn't link it)
//   add  debug: true  (admins only) to also get Aspire's raw rows. Use it on the first live
//   run to confirm field names; everything Aspire-specific is in the pick() lists below.
import { cors, fail, json, callerEmail, staffFor } from "../_shared/util.ts";
import { aspireGet } from "../_shared/aspire.ts";

type Row = Record<string, unknown>;

// Aspire field names vary a little between endpoints and API versions.
// pick() returns the first one that has a value, so a renamed field is a one-word fix here.
function pick(r: Row | null | undefined, ...keys: string[]): unknown {
  if (!r) return null;
  for (const k of keys) {
    const v = r[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return null;
}
const s = (v: unknown) => (v == null ? "" : String(v).trim());
const n = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const day = (v: unknown) => (v ? String(v).slice(0, 10) : null);

// Keep only simple formatting from Aspire's rich text (proposal and service descriptions).
function cleanHtml(html: unknown): string {
  let h = s(html);
  if (!h) return "";
  h = h.replace(/<(script|style|iframe|object)[\s\S]*?<\/\1>/gi, "");
  h = h.replace(/<\/?([a-z0-9]+)\b[^>]*>/gi, (m, tag) => {
    const t = String(tag).toLowerCase();
    if (!["p", "br", "ul", "ol", "li", "b", "strong", "i", "em", "u"].includes(t)) return m.startsWith("</") ? " " : "";
    return m.startsWith("</") ? `</${t}>` : `<${t}>`;
  });
  return h.replace(/&nbsp;/g, " ").replace(/\s+\n/g, "\n").trim();
}

function address(r: Row | null, prefix: string): string[] {
  if (!r) return [];
  const l1 = s(pick(r, `${prefix}AddressLine1`, `${prefix}Address1`));
  const l2 = s(pick(r, `${prefix}AddressLine2`, `${prefix}Address2`));
  const city = s(pick(r, `${prefix}AddressCity`, `${prefix}City`));
  const st = s(pick(r, `${prefix}AddressStateProvinceCode`, `${prefix}StateProvinceCode`, `${prefix}State`));
  const zip = s(pick(r, `${prefix}AddressZipCode`, `${prefix}ZipCode`, `${prefix}Zip`));
  return [l1, l2, [city, [st, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean);
}

async function one(resource: string, filter: string): Promise<Row | null> {
  const r = await aspireGet<Row>(resource, { filter, top: 1 });
  return r[0] ?? null;
}

async function propertyBlock(propertyId: unknown) {
  if (!propertyId) return { row: null, lines: [] as string[] };
  const p = await one("Properties", `PropertyID eq ${n(propertyId)}`).catch(() => null);
  return { row: p, lines: [s(pick(p, "PropertyName")), ...address(p, "Property")].filter(Boolean) };
}

async function contactBlock(contactId: unknown, fallbackName = "", fallback: (Row | null)[] = []) {
  if (!contactId) {
    let addr: string[] = [];
    for (const f of fallback) for (const pre of ["Billing", "OpportunityBilling", "InvoiceBilling"]) { if (!addr.length) addr = address(f, pre); }
    return { row: null, key: "", name: fallbackName, company: "", email: "", phone: "", lines: [fallbackName, ...addr].filter(Boolean) };
  }
  const c = await one("Contacts", `ContactID eq ${n(contactId)}`).catch(() => null);
  const name = [s(pick(c, "FirstName")), s(pick(c, "LastName"))].filter(Boolean).join(" ") || fallbackName;
  const company = s(pick(c, "CompanyName"));
  const companyId = pick(c, "CompanyID");
  // Aspire usually keeps the billing street address on the job or invoice, not the contact.
  const tries: [Row | null, string][] = [];
  for (const f of fallback) for (const pre of ["Billing", "OpportunityBilling", "InvoiceBilling", "BillingContact"]) tries.push([f, pre]);
  tries.push([c, "Billing"], [c, "Office"], [c, ""], [c, "Mailing"]);
  let addr: string[] = [];
  for (const [r, pre] of tries) { const a = address(r, pre); if (a.length) { addr = a; break; } }
  return {
    row: c,
    key: companyId ? `company:${companyId}` : `contact:${contactId}`,
    name, company,
    email: s(pick(c, "Email", "EmailAddress")),
    phone: s(pick(c, "MobilePhone", "OfficePhone", "HomePhone", "Phone")),
    lines: [name, company && company !== name ? company : "", ...addr].filter(Boolean),
  };
}

// Services and their line items on an opportunity, in Aspire's order.
async function services(oppId: number) {
  const svcs = await aspireGet<Row>("OpportunityServices", { filter: `OpportunityID eq ${oppId}` });
  // Line items (plants, materials, labor). Items link to a service, not the job, so ask a few
  // services at a time; if Aspire rejects the combined filter, ask one service at a time.
  // Errors are kept so the admin check can show them.
  const items: Row[] = [];
  const itemErrors: string[] = [];
  for (let i = 0; i < svcs.length; i += 10) {
    const batch = svcs.slice(i, i + 10).map((x) => n(x.OpportunityServiceID));
    const r = await aspireGet<Row>("OpportunityServiceItems", { filter: batch.map((id) => `OpportunityServiceID eq ${id}`).join(" or ") })
      .catch(() => null);
    if (r) { items.push(...r); continue; }
    for (const id of batch) {
      const one = await aspireGet<Row>("OpportunityServiceItems", { filter: `OpportunityServiceID eq ${id}` })
        .catch((e) => { itemErrors.push(`service ${id}: ${String(e).slice(0, 200)}`); return [] as Row[]; });
      items.push(...one);
    }
  }
  const out = svcs.map((x) => {
    const id = n(x.OpportunityServiceID);
    const its = items.filter((it) => n(it.OpportunityServiceID) === id)
      .sort((a, b) => n(a.SortOrder) - n(b.SortOrder))
      .map((it) => ({
        name: s(pick(it, "DisplayName", "ItemName", "CatalogItemName", "Description")),
        type: s(pick(it, "ItemType", "ItemTypeName", "CatalogItemType", "CatalogItemTypeName")),
        qty: n(pick(it, "ItemQuantity", "Quantity", "ExtendedQuantity", "Occur")),
        unit: s(pick(it, "ItemUnitTypeName", "UnitTypeName", "AllocationUnitTypeName")),
        rate: n(pick(it, "PerPriceOverride", "PerPrice", "UnitPrice")),
        amount: n(pick(it, "ExtendedPrice", "ItemExtendedPrice", "TotalPrice")),
      }));
    return {
      id,
      group: s(pick(x, "OpportunityServiceGroupName", "GroupName")),
      name: s(pick(x, "DisplayName", "ServiceName")),
      description: cleanHtml(pick(x, "ServiceDescription", "Description", "ProposalDescription")),
      amount: n(pick(x, "ExtendedPrice", "Price", "TotalPrice", "ServiceExtendedPrice")),
      tax: n(pick(x, "TaxAmount", "SalesTaxAmount", "ServiceTaxDollars")),
      optional: Boolean(pick(x, "Optional", "IsOptional")),
      sort: n(x.SortOrder),
      items: its,
    };
  }).sort((a, b) => a.sort - b.sort);
  return { list: out, raw: { svcs, items, itemErrors } };
}

async function proposal(number: number, debug: boolean) {
  const o = await one("Opportunities", `OpportunityNumber eq ${number}`);
  if (!o) return null;
  const oppId = n(o.OpportunityID);
  const [prop, bill, svc] = await Promise.all([
    propertyBlock(o.PropertyID),
    contactBlock(o.BillingContactID, s(o.BillingContactName), [o]),
    services(oppId),
  ]);
  const subtotal = svc.list.filter((x) => !x.optional).reduce((a, x) => a + x.amount, 0) || n(pick(o, "EstimatedDollars", "OpportunityEstimatedDollars"));
  const tax = svc.list.filter((x) => !x.optional).reduce((a, x) => a + x.tax, 0);
  return {
    kind: "proposal",
    id: oppId,
    number: s(pick(o, "OpportunityNumber")),
    title: s(pick(o, "OpportunityName")),
    status: s(pick(o, "OpportunityStatusName")),
    branch: s(pick(o, "BranchName")),
    date: day(pick(o, "ProposedDate", "OpportunityProposedDate", "CreatedDateTime", "CreatedDate")),
    rep: { name: s(pick(o, "SalesRepContactName")), title: "", email: "" },
    pm: s(pick(o, "OperationsManagerContactName", "ProjectManagerContactName")),
    start: day(pick(o, "StartDate", "EstimatedStartDate", "AnticipatedStartDate")),
    end: day(pick(o, "EndDate", "EstimatedEndDate", "EstimatedCompletionDate")),
    contract: s(pick(o, "CustomerContractNumber", "ContractNumber")),
    contact: { email: bill.email, phone: bill.phone },
    client: { key: bill.key || `property:${o.PropertyID}`, name: bill.company || bill.name || s(pick(o, "PropertyName")) },
    bill: bill.lines,
    property: prop.lines,
    description: cleanHtml(pick(o, "ProposalDescription1", "ProposalDescription", "OpportunityProposalDescription1")),
    services: svc.list,
    subtotal, tax, total: subtotal + tax,
    raw: debug ? { opportunity: o, property: prop.row, billing: bill.row, ...svc.raw } : undefined,
  };
}

async function invoice(number: number, debug: boolean) {
  // Some Aspire accounts don't allow $expand on Invoices; fall back to a plain lookup.
  let invRows: Row[];
  try { invRows = await aspireGet<Row>("Invoices", { filter: `InvoiceNumber eq ${number}`, expand: "InvoiceOpportunities", top: 1 }); }
  catch (e) { console.warn("Invoices with expand failed, retrying without", String(e)); invRows = await aspireGet<Row>("Invoices", { filter: `InvoiceNumber eq ${number}`, top: 1 }); }
  const inv = invRows[0];
  if (!inv) return null;
  const invId = n(inv.InvoiceID);
  const links = (inv.InvoiceOpportunities as Row[] | undefined) ?? [];
  const revenues = await aspireGet<Row>("InvoiceRevenues", { filter: `InvoiceID eq ${invId}` }).catch(() => []);
  const taxes = await aspireGet<Row>("InvoiceTaxes", { filter: `InvoiceID eq ${invId}` }).catch(() => []);

  // Which jobs are on this invoice, and how much of each is billed here.
  const oppIds = [...new Set([...links.map((l) => n(pick(l, "OpportunityID", "InvoiceOpportunityID"))), ...revenues.map((r) => n(pick(r, "OpportunityID", "InvoiceOpportunityID")))])].filter(Boolean);
  if (!oppIds.length && inv.InvoiceOpportunityID) oppIds.push(n(inv.InvoiceOpportunityID));
  const opps: Row[] = [];
  for (const id of oppIds) { const o = await one("Opportunities", `OpportunityID eq ${id}`).catch(() => null); if (o) opps.push(o); }

  const jobs = [];
  for (const o of opps) {
    const id = n(o.OpportunityID);
    const billed = revenues.filter((r) => n(pick(r, "OpportunityID", "InvoiceOpportunityID")) === id).reduce((a, r) => a + n(r.Amount), 0)
      || n(pick(links.find((l) => n(pick(l, "OpportunityID")) === id), "Amount", "InvoiceAmount"));
    const svc = await services(id).catch(() => ({ list: [], raw: {} }));
    const tickets = await aspireGet<Row>("WorkTickets", { filter: `OpportunityID eq ${id}` }).catch(() => [] as Row[]);
    const done = tickets.map((t) => day(pick(t, "CompleteDate", "CompletedDate"))).filter(Boolean).sort() as string[];
    jobs.push({
      id, number: s(pick(o, "OpportunityNumber")), name: s(pick(o, "OpportunityName")),
      description: cleanHtml(pick(o, "InvoiceDescription", "ProposalDescription1")),
      po: s(pick(o, "CustomerPONumber", "PONumber", "CustomerPurchaseOrderNumber")),
      contract: s(pick(o, "CustomerContractNumber", "ContractNumber")),
      worked: done.length ? { from: done[0], to: done[done.length - 1] } : null,
      amount: billed,
      services: svc.list.map((x) => ({ name: x.name, amount: x.amount, items: x.items })),
    });
  }
  const first = opps[0] ?? null;
  const [prop, bill] = await Promise.all([
    propertyBlock(pick(inv, "PropertyID") ?? pick(first, "PropertyID")),
    contactBlock(pick(inv, "BillingContactID") ?? pick(first, "BillingContactID"), s(pick(first, "BillingContactName")), [inv, first]),
  ]);
  const tax = taxes.reduce((a, t) => a + n(pick(t, "TaxAmount", "Amount", "InvoiceTaxAmount")), 0);
  const taxLines = taxes.map((t) => ({ name: s(pick(t, "TaxJurisdictionName", "TaxEntityName", "TaxName", "TaxDescription")) || "Sales tax", amount: n(pick(t, "TaxAmount", "Amount", "InvoiceTaxAmount")) })).filter((t) => t.amount);

  // Open balance on this property by age (days past due), from Aspire's open invoices.
  let aging: Record<string, number> | null = null;
  const propId = pick(inv, "PropertyID") ?? pick(first, "PropertyID");
  if (propId) {
    const open = await aspireGet<Row>("Invoices", { filter: `PropertyID eq ${n(propId)}` }).catch(() => null);
    if (open) {
      aging = { current: 0, d30: 0, d60: 0, d90: 0, over90: 0 };
      const today = Date.now();
      for (const r of open) {
        const left = n(pick(r, "AmountRemaining", "BalanceDue"));
        if (left <= 0 || r.InvoiceVoid === true) continue;
        const due = day(pick(r, "DueDate", "InvoiceDueDate", "InvoiceDate"));
        const late = due ? Math.floor((today - new Date(due + "T12:00:00").getTime()) / 86400000) : 0;
        const k = late <= 0 ? "current" : late <= 30 ? "d30" : late <= 60 ? "d60" : late <= 90 ? "d90" : "over90";
        aging[k] += left;
      }
    }
  }
  const amount = n(inv.Amount);
  const remaining = inv.AmountRemaining != null ? n(inv.AmountRemaining) : amount;
  return {
    kind: "invoice",
    id: invId,
    number: s(inv.InvoiceNumber),
    branch: s(pick(inv, "BranchName") ?? pick(first, "BranchName")),
    date: day(inv.InvoiceDate),
    due: day(pick(inv, "DueDate", "InvoiceDueDate")),
    terms: s(pick(inv, "PaymentTermsName", "InvoicePaymentTerms", "PaymentTerms") ?? pick(first, "PaymentTermsName")),
    rep: s(pick(first, "SalesRepContactName")),
    po: [...new Set(jobs.map((j) => j.po).filter(Boolean))].join(", "),
    contract: [...new Set(jobs.map((j) => j.contract).filter(Boolean))].join(", "),
    contact: { email: bill.email, phone: bill.phone },
    taxLines, aging,
    client: { key: bill.key || `property:${pick(first, "PropertyID")}`, name: bill.company || bill.name },
    bill: bill.lines,
    property: prop.lines,
    jobs,
    // Aspire's invoice Amount includes tax; subtotal is what's left after tax.
    subtotal: amount - tax, tax, total: amount, paid: amount - remaining, due_amount: remaining,
    raw: debug ? { invoice: inv, revenues, taxes, opportunities: opps, property: prop.row, billing: bill.row } : undefined,
  };
}

// A change order is its own opportunity in Aspire. We show it like a proposal, plus where it
// sits against the original job: original amount, earlier approved changes, this change, new total.
const MASTER_KEYS = ["MasterOpportunityID", "ParentOpportunityID", "OriginalOpportunityID", "ChangeOrderOpportunityID"];
const oppAmount = (o: Row | null) => n(pick(o, "WonDollars", "EstimatedDollars", "OpportunityEstimatedDollars", "EstimateDollars"));

async function changeOrder(number: number, original: number, debug: boolean) {
  const p = await proposal(number, debug);
  if (!p) return null;
  const me = await one("Opportunities", `OpportunityID eq ${p.id}`);
  let masterId = n(pick(me, ...MASTER_KEYS));
  let master: Row | null = null;
  if (original) master = await one("Opportunities", `OpportunityNumber eq ${original}`).catch(() => null);
  else if (masterId && masterId !== p.id) master = await one("Opportunities", `OpportunityID eq ${masterId}`).catch(() => null);
  if (master) masterId = n(master.OpportunityID);

  let originalAmount = oppAmount(master);
  if (master && !originalAmount) {
    const sv = await services(masterId).catch(() => ({ list: [] as { amount: number; optional: boolean }[] }));
    originalAmount = sv.list.filter((x) => !x.optional).reduce((a, x) => a + x.amount, 0);
  }

  // Earlier approved change orders on the same job (only if Aspire links them).
  let previous = 0, previousCount = 0;
  if (master) {
    for (const key of MASTER_KEYS) {
      const rows = await aspireGet<Row>("Opportunities", { filter: `${key} eq ${masterId}` }).catch(() => null);
      if (!rows) continue;
      for (const r of rows) {
        const id = n(r.OpportunityID);
        if (id === p.id || id === masterId || id > p.id) continue;
        if (!/won|complete/i.test(s(pick(r, "OpportunityStatusName")))) continue;
        previous += oppAmount(r); previousCount++;
      }
      break;
    }
  }
  return {
    ...p,
    kind: "changeorder",
    original: master ? { id: masterId, number: s(pick(master, "OpportunityNumber")), name: s(pick(master, "OpportunityName")), amount: originalAmount } : null,
    previous, previousCount,
    raw: debug ? { ...(p.raw ?? {}), master } : undefined,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const email = await callerEmail(req);
  const me = email ? await staffFor(email) : null;
  if (!me) return fail(req, "Please sign in with your New Vista email.", 401);

  let b: Row;
  try { b = await req.json(); } catch { return fail(req, "Bad request"); }
  const number = Math.trunc(n(b.number));
  if (!number || number < 1) return fail(req, "Enter a proposal or invoice number.");
  const debug = Boolean(b.debug) && me.role === "admin";

  try {
    const original = Math.trunc(n(b.original));
    const doc = b.kind === "invoice" ? await invoice(number, debug)
      : b.kind === "proposal" ? await proposal(number, debug)
      : b.kind === "changeorder" ? await changeOrder(number, original, debug)
      : undefined;
    if (doc === undefined) return fail(req, "Unknown document type.");
    if (!doc) return fail(req, `Aspire has no ${b.kind === "changeorder" ? "change order (opportunity)" : b.kind} #${number}.`, 404);
    return json(req, doc);
  } catch (e) {
    console.error("doc-builder", b.kind, number, e);
    // Admins see Aspire's actual reply so a field or permission problem can be fixed quickly.
    const detail = me.role === "admin" ? ` (Aspire said: ${String((e as Error)?.message ?? e).slice(0, 300)})` : "";
    return fail(req, `Couldn't load that ${b.kind} from Aspire.${detail}`, 502);
  }
});
