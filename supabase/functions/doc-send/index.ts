// Document Builder: email a document (PDF made in the browser) to a client.
// Staff only. Sent from the staff member's own address when the mail service allows it,
// otherwise from MAIL_FROM with their name; replies go to them and they get a copy.
//   { to: [..], cc?: [..], subject, message, filename, pdf (base64), brand: {name, legal, phone, web}, kind, number }
import { callerEmail, cors, esc, fail, isEmail, json, staffFor } from "../_shared/util.ts";
import { sendMail } from "../_shared/email.ts";

const MAX_PDF = 12 * 1024 * 1024; // base64 characters, about 9 MB of PDF

function emailHtml(message: string, sender: { name: string; title: string | null; phone: string | null; email: string }, brand: Record<string, string>) {
  const paras = message.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<!doctype html><html><body style="margin:0;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1c1c1a">
<div style="max-width:560px">${paras}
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

  const mail = {
    to, cc, subject,
    html: emailHtml(message, me, brand),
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
    return fail(req, "The email didn't go out. Try again, or save the PDF and attach it yourself.", 502);
  }
  return json(req, { ok: true, to, cc });
});
