// E-signing for proposals and change orders (the client side of the Document Builder).
// Public: anyone with the secret link can view and sign. No sign-in.
//   { action: "view", t }                       -> the locked document, marks it opened
//   { action: "sign", t, name, email, consent: true, signature (PNG data URL), optional: [ids], pdf (base64) }
// On signing: records who, when, IP and device; stores the signed PDF; emails the client a copy;
// alerts the rep who sent it plus everyone in the doc_sign_alerts setting.
import { admin, cors, esc, fail, isEmail, json, setting, staffUrl } from "../_shared/util.ts";
import { plainEmail, sendMail } from "../_shared/email.ts";

export const CONSENT =
  "I agree to sign this document electronically and to receive it electronically. My electronic signature has the same legal effect as a handwritten one. I can download a copy after signing, or ask for a paper copy at no charge.";

const MAX_PDF = 12 * 1024 * 1024;
const money = (n: number) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const label = (k: string) => (k === "changeorder" ? "Change Order" : "Proposal");
const fromAddr = () => (Deno.env.get("MAIL_FROM") ?? "").replace(/^.*<|>.*$/g, "").trim();
const clean = (s: unknown) => String(s ?? "").replace(/[<>"]/g, "");

async function find(t: unknown) {
  const token = String(t ?? "");
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const { data } = await admin().from("doc_signings").select("*").eq("token", token).maybeSingle();
  return data;
}

function publicView(r: Record<string, any>) {
  return {
    status: r.status, kind: r.kind, number: r.number, title: r.title, client: r.client_name, brand: r.brand,
    from: r.sent_by_name, fromEmail: r.sent_by_email, sentAt: r.sent_at, email: (r.sent_to ?? [])[0] ?? "",
    html: r.status === "void" ? "" : r.html_snapshot, css: r.status === "void" ? "" : r.css_snapshot,
    hash: r.doc_hash, ref: String(r.id).slice(0, 8).toUpperCase(), optional: r.optional ?? [], baseTotal: r.base_total,
    consent: CONSENT,
    signed: r.status === "signed" ? { name: r.signer_name, at: r.signed_at, total: r.signed_total, chosen: r.chosen_optional ?? [] } : null,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return fail(req, "Bad request"); }
  const r = await find(b.t);
  if (!r) return fail(req, "This signing link isn't valid. Check that you used the whole link from your email.", 404);
  const db = admin();

  if (b.action === "view") {
    if (r.status === "sent") {
      await db.from("doc_signings").update({ status: "opened", opened_at: new Date().toISOString() }).eq("id", r.id).eq("status", "sent");
      r.status = "opened";
    }
    return json(req, publicView(r));
  }

  if (b.action !== "sign") return fail(req, "Bad request");
  if (r.status === "signed") return fail(req, "This document has already been signed.", 409);
  if (r.status === "void") return fail(req, "A newer version of this document was sent. Please use the link in the most recent email.", 410);

  const name = String(b.name ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
  const email = String(b.email ?? "").trim().toLowerCase();
  const sig = String(b.signature ?? "");
  const pdf = String(b.pdf ?? "").replace(/^data:application\/pdf[^,]*,/, "");
  if (name.length < 2) return fail(req, "Type your full name.");
  if (!isEmail(email)) return fail(req, "Add a valid email address so we can send your copy.");
  if (b.consent !== true) return fail(req, "Please tick the box to agree to sign electronically.");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sig) || sig.length < 200 || sig.length > 600_000) return fail(req, "Add your signature.");
  if (!pdf || pdf.length > MAX_PDF) return fail(req, "Something went wrong making your signed copy. Please try again.");

  const offered: { id: string; name: string; amount: number }[] = r.optional ?? [];
  const ids = new Set((Array.isArray(b.optional) ? b.optional : []).map(String));
  const chosen = offered.filter((o) => ids.has(String(o.id)));
  const total = (Number(r.base_total) || 0) + chosen.reduce((a, o) => a + (Number(o.amount) || 0), 0);
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64);
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 400);
  const now = new Date().toISOString();

  const path = `${r.kind}/${r.number}-${String(r.id).slice(0, 8)}.pdf`;
  const up = await db.storage.from("signed-docs").upload(path, Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0)), { contentType: "application/pdf", upsert: true });
  if (up.error) { console.error("doc-sign upload", up.error); return fail(req, "We couldn't save your signature just now. Please try again in a minute.", 500); }

  // Only one signature wins, even if the button is pressed twice.
  const { data: done, error } = await db.from("doc_signings").update({
    status: "signed", signed_at: now, signer_name: name, signer_email: email, signer_ip: ip, signer_ua: ua,
    consent_text: CONSENT, chosen_optional: chosen, signed_total: total, signed_pdf_path: path,
  }).eq("id", r.id).in("status", ["sent", "opened"]).select("id").maybeSingle();
  if (error || !done) return fail(req, "This document has already been signed.", 409);

  const brand = r.brand ?? {};
  const docName = `${label(r.kind)} ${r.number}${r.title ? " - " + r.title : ""}`;
  const attach = [{ filename: `${docName.replace(/[^\w .#()-]/g, "").slice(0, 110)} (signed).pdf`, content: pdf }];
  const from = `${clean(brand.name || "New Vista")} <${fromAddr()}>`;
  const when = new Date(now).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "long", timeStyle: "short" });
  const addons = chosen.length ? `<br>Add-ons selected: ${chosen.map((o) => `${esc(o.name)} (${money(o.amount)})`).join(", ")}` : "";

  // Copy for the client.
  try {
    const clientTo = [...new Set([email, ...(r.sent_to ?? [])])].slice(0, 10);
    await sendMail({
      from, to: clientTo, replyTo: r.sent_by_email, subject: `Signed: ${docName}`, attachments: attach,
      html: plainEmail([
        `Thank you, ${esc(name.split(" ")[0])}. Your signed ${label(r.kind).toLowerCase()} is attached for your records.`,
        `Signed ${esc(when)} (Eastern).${addons}`,
        `${esc(r.sent_by_name || brand.name || "")} will be in touch about next steps. Questions? Just reply to this email${brand.phone ? ` or call ${esc(brand.phone)}` : ""}.`,
      ], undefined, `${esc(brand.legal || brand.name || "")}${brand.web ? " · " + esc(brand.web) : ""}`),
    });
  } catch (e) { console.error("doc-sign client mail", e); }

  // Alert the rep + the alert list.
  try {
    const extra = ((await setting<string[]>("doc_sign_alerts")) ?? []).map((x) => String(x).toLowerCase()).filter(isEmail);
    const team = [...new Set([String(r.sent_by_email).toLowerCase(), ...extra])];
    await sendMail({
      from, to: team, replyTo: email, subject: `✔ Signed: ${docName} · ${r.client_name || name}`, attachments: attach,
      html: plainEmail([
        `<b>${esc(name)}</b> signed ${esc(docName)}${r.client_name ? ` for ${esc(r.client_name)}` : ""}.`,
        `Signed ${esc(when)} · ${esc(email)}${addons}<br>Total: <b>${money(total)}</b>${chosen.length ? " (includes add-ons)" : ""}${r.kind === "proposal" ? " plus tax where it applies" : ""}`,
        `<b>Next:</b> mark it Won in Aspire${chosen.length ? " and add the selected add-ons" : ""}.`,
      ], { label: "Open in the builder", url: `${staffUrl()}/builder/?type=${r.kind}&n=${encodeURIComponent(r.number)}` }, `Sent by ${esc(r.sent_by_name)} on ${esc(new Date(r.sent_at).toLocaleDateString("en-US", { timeZone: "America/New_York" }))}. The signed PDF is attached and saved in the builder.`),
    });
  } catch (e) { console.error("doc-sign team mail", e); }

  return json(req, { ok: true, at: now, total });
});
