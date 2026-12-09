// Document Builder: email a document (PDF made in the browser) to a client.
// Staff only. Sent from the staff member's own address when the mail service allows it,
// otherwise from MAIL_FROM with their name; replies go to them and they get a copy.
//   { to: [..], cc?: [..], subject, message, filename, pdf (base64), brand: {name, legal, phone, web, logo, color}, kind, number,
//     sign?: { html, css, optional: [{id, name, amount}], base_total, title, client_name, opportunity_id } }
// With `sign`, the email also carries a "Review & sign" link to a locked copy of the document
// (see doc-sign and web/sign/). Sending a new link for the same document cancels the older ones.
import { admin, callerEmail, clientUrl, cors, esc, fail, isEmail, json, staffFor } from "../_shared/util.ts";
import { sendMail } from "../_shared/email.ts";

const kindLabel = (k: string) => (k === "changeorder" ? "change order" : k === "proposal" ? "proposal" : "");
const MAX_PDF = 12 * 1024 * 1024; // base64 characters, about 9 MB of PDF

function emailHtml(message: string, sender: { name: string; title: string | null; phone: string | null; email: string }, brand: Record<string, string>, signUrl?: string, label?: string) {
  const paras = message.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const color = /^#[0-9a-f]{6}$/i.test(brand.color || "") ? brand.color : "#2F3F31";
  const button = signUrl ? `<p style="margin:20px 0 22px"><a href="${esc(signUrl)}" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:6px">Review &amp; sign ${esc(label || "")}</a></p>` : "";
  return `<!doctype html><html><body style="margin:0;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1c1c1a">
<div style="max-width:560px">${paras}${button}
<p style="margin:22px 0 0">${esc(sender.name)}${sender.title ? `<br><span style="color:#5e5e58">${esc(sender.title)}</span>` : ""}<br><span style="color:#5e5e58">${esc(brand.legal || brand.name || "")}${sender.phone || brand.phone ? ` · ${esc(sender.phone || brand.phone)}` : ""}</span>${brand.web ? `<br><span style="color:#5e5e58">${esc(brand.web)}</span>` : ""}</p>
</div></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const email = await callerEmail(req);
  const me = email ? await staffFor(email) : null;
  if (!me) return fail(req, "Please sign in with your New Vista email.", 401);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return fail(req, "Bad request"); }
  const list = (v: unknown) => (Array.isArray(v) ? v : String(v ?? "").split(/[,;\s]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  const to = list(b.to), cc = list(b.cc);
  if (!to.length) return fail(req, "Add at least one email address.");
  const bad = [...to, ...cc].filter((x) => !isEmail(x));
  if (bad.length) return fail(req, `Check this email address: ${bad[0]}`);
  if (to.length + cc.length > 10) return fail(req, "That's a lot of people. Send to 10 or fewer at a time.");
  const subject = String(b.subject ?? "").trim().slice(0, 200);
  const message = String(b.message ?? "").trim().slice(0, 5000);
  const pdf = String(b.pdf ?? "").replace(/^data:application\/pdf[^,]*,/, "");
  const filename = String(b.filename ?? "document.pdf").replace(/[^\w .#()-]/g, "").slice(0, 120) || "document.pdf";
  if (!subject) return fail(req, "Add a subject.");
  if (!pdf || pdf.length > MAX_PDF) return fail(req, "The PDF is missing or too large to email.");
  const brand = (b.brand ?? {}) as Record<string, string>;

  // Review & sign link
  let signUrl: string | undefined, signId: string | undefined;
  const sign = b.sign as Record<string, unknown> | undefined;
  if (sign) {
    const kind = String(b.kind);
    if (kind !== "proposal" && kind !== "changeorder") return fail(req, "Only proposals and change orders can be signed online.");
    const html = String(sign.html ?? ""), css = String(sign.css ?? "");
    if (!html || html.length > 2_000_000 || css.length > 300_000) return fail(req, "The document is missing or too large to sign online.");
    const optional = (Array.isArray(sign.optional) ? sign.optional : []).slice(0, 50).map((o: Record<string, unknown>) => ({ id: String(o.id), name: String(o.name ?? "").slice(0, 200), amount: Number(o.amount) || 0 }));
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(html + "\n" + css)))).map((x) => x.toString(16).padStart(2, "0")).join("");
    const db = admin();
    // Only the newest link for a document can be signed.
    await db.from("doc_signings").update({ status: "void" }).eq("kind", kind).eq("number", String(b.number)).in("status", ["sent", "opened"]);
    const { data, error } = await db.from("doc_signings").insert({
      token, kind, number: String(b.number), opportunity_id: Number(sign.opportunity_id) || null,
      title: String(sign.title ?? "").slice(0, 300), client_name: String(sign.client_name ?? "").slice(0, 300),
      brand: { name: brand.name, legal: brand.legal, phone: brand.phone, web: brand.web, logo: brand.logo, color: brand.color },
      sent_by_email: me.email, sent_by_name: me.name, sent_to: [...to, ...cc],
      html_snapshot: html, css_snapshot: css, doc_hash: hash, optional,
      base_total: Number(sign.base_total) || null,
    }).select("id").single();
    if (error) { console.error("doc-send sign", error); return fail(req, "Couldn't create the signing link. Try again, or send without it.", 500); }
    signId = data.id;
    signUrl = `${clientUrl()}/sign/?t=${token}`;
  }

  const mail = {
    to, cc, subject,
    html: emailHtml(message, me, brand, signUrl, kindLabel(String(b.kind))),
    replyTo: me.email,
    bcc: [me.email],
    attachments: [{ filename: filename.endsWith(".pdf") ? filename : `${filename}.pdf`, content: pdf }],
  };
  const fromName = String(me.name).replace(/[<>"]/g, "");
  try {
    try { await sendMail({ ...mail, from: `${fromName} <${me.email}>` }); }
    catch { await sendMail({ ...mail, from: `${fromName} via ${String(brand.name || "New Vista").replace(/[<>"]/g, "")} <${(Deno.env.get("MAIL_FROM") ?? "").replace(/^.*<|>.*$/g, "")}>` }); }
  } catch (e) {
    console.error("doc-send", b.kind, b.number, e);
    if (signId) await admin().from("doc_signings").update({ status: "void" }).eq("id", signId);
    return fail(req, "The email didn't go out. Try again, or save the PDF and attach it yourself.", 502);
  }
  return json(req, { ok: true, to, cc, signUrl: signUrl ?? null });
});
