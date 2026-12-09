// Document Builder: pick a document, pull it from Aspire by number, choose a look and sections, print or save as PDF.
// Data comes from the doc-builder function; client setups live in doc_presets; wording in app_settings (doc_*).
(function () {
  var $ = NV.$, esc = NV.esc, sb = NV.sb, app = $("#app");
  var me = null, staff = [], brands = [], intro = "", terms = "", coText = "", signAlerts = [];
  var CO_DEFAULT = "By signing below, the Client authorizes this change to the original agreement. The scope and price above are added to the work already agreed; all other terms of the original agreement stay the same. Work on this change begins once New Vista receives this signed approval.";
  var S = { type: "invoice", style: "corp", on: {}, doc: null, preset: null, loading: false, error: "", note: "", moreOpen: false, adds: [], lists: {} };

  var TYPES = [["invoice", "Invoice"], ["proposal", "Proposal"], ["changeorder", "Change Order"], ["workorder", "Work Order", 1]];
  var STYLES = [["corp", "Corporate", "Black & white, prints clean"], ["res", "Residential", "Brand color, warmer"]];
  var SECS = {
    invoice: [["detail", "Line-item detail", "Off = one line per job"], ["notes", "Job descriptions", ""], ["po", "PO number", "Hidden when Aspire has none"], ["property", "Service property", ""], ["termsrep", "Terms & sales rep", ""], ["greet", "Thank-you note", "A short line above the items"], ["remit", "Remit-to address", ""]],
    changeorder: [["reason", "Description", "The change\u2019s write-up from Aspire"], ["scope", "Scope details", "Each service\u2019s description"], ["itemlist", "Plant & item list", "Plants and materials with size and quantity"], ["items", "Item pricing", "Adds rate and amount to the list"], ["summary", "Contract summary", "Original, earlier changes, this change, new total"], ["approval", "Approval & signature", ""]],
    proposal: [["cover", "Cover page", ""], ["intro", "Intro", ""], ["scope", "Scope details", "Each service's description"], ["itemlist", "Plant & item list", "Plants and materials with size and quantity"], ["items", "Item pricing", "Adds rate and amount to the list"], ["totals", "Totals", ""], ["terms", "Terms & conditions", ""], ["sig", "Signature block", ""]],
  };
  // Extra sections, tucked under "More sections" so the main list stays short.
  var MORE = {
    invoice: [["aging", "Account aging", "Open balance on this property by age"], ["worked", "Work dates", "When each job\u2019s work was completed"], ["contract", "Contract number", ""], ["taxlines", "Tax breakdown", "Each tax on its own line"], ["contact", "Client phone & email", "Under the bill-to"], ["note", "Personal note", "A line you type for this copy only"]],
    proposal: [["optional", "Optional add-ons", "Optional services with an initials line"], ["dates", "Estimated dates", "Start and finish from Aspire"], ["pm", "Project manager", "Shown with the sales rep"], ["contract", "Contract number", ""], ["contact", "Client phone & email", "Under the billing address"], ["note", "Personal note", "A line you type for this copy only"]],
    changeorder: [["dates", "Schedule", "Start and finish for this change"], ["pm", "Project manager", ""], ["contact", "Client phone & email", ""], ["note", "Personal note", "A line you type for this copy only"]],
  };
  var DEF = {
    invoice: { corp: ["notes", "po", "property", "termsrep", "remit"], res: ["detail", "notes", "po", "property", "termsrep", "greet", "remit"] },
    proposal: { corp: ["cover", "intro", "scope", "itemlist", "totals", "terms", "sig", "optional"], res: ["cover", "intro", "scope", "itemlist", "totals", "terms", "sig", "optional"] },
    changeorder: { corp: ["reason", "scope", "itemlist", "summary", "approval"], res: ["reason", "scope", "itemlist", "summary", "approval"] },
  };
  var FALLBACK_BRANDS = [
    { key: "nv", match: "New Vista", name: "New Vista", legal: "New Vista Enterprises, Inc.", addr: "7558 Mayfield Road\nChesterland, OH 44026", phone: "(216) 291-1100", email: "ar@newvistaent.com", web: "www.newvistaent.com", color: "#B84A35", tint: "#F7ECE8", logo: "assets/logo/nv-horizontal.svg" },
  ];

  var money = function (x) { return (Number(x) || 0).toLocaleString("en-US", { style: "currency", currency: "USD" }); };
  var longDate = function (d) { if (!d) return ""; var p = String(d).slice(0, 10).split("-"); var x = new Date(+p[0], +p[1] - 1, +p[2]); return isNaN(x) ? "" : x.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }); };
  var lines = function (a) { return esc((a || []).filter(Boolean).join("\n")); };

  // Aspire rich text arrives pre-cleaned from the server; clean it again here before showing it.
  function safeHtml(h) {
    var d = new DOMParser().parseFromString("<div>" + (h || "") + "</div>", "text/html");
    var ok = { P: 1, BR: 1, UL: 1, OL: 1, LI: 1, B: 1, STRONG: 1, I: 1, EM: 1, U: 1, DIV: 1 };
    (function walk(n) {
      Array.prototype.slice.call(n.childNodes).forEach(function (c) {
        if (c.nodeType === 1) {
          if (/^(SCRIPT|STYLE|IFRAME|OBJECT|TEMPLATE)$/.test(c.tagName)) { c.remove(); return; }
          if (!ok[c.tagName]) { c.replaceWith(document.createTextNode(c.textContent)); return; }
          Array.prototype.slice.call(c.attributes).forEach(function (a) { c.removeAttribute(a.name); });
          walk(c);
        } else if (c.nodeType !== 3) c.remove();
      });
    })(d.body.firstChild);
    return d.body.firstChild.innerHTML;
  }

  // "## Heading", "- bullet", "**Bold:** text", blank line = paragraph.
  function wording(txt) {
    var out = "", list = false;
    String(txt || "").split(/\r?\n/).forEach(function (raw) {
      var l = raw.trim();
      var inline = function (t) { return esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>"); };
      if (/^- /.test(l)) { if (!list) { out += "<ul>"; list = true; } out += "<li>" + inline(l.slice(2)) + "</li>"; return; }
      if (list) { out += "</ul>"; list = false; }
      if (!l) return;
      if (/^## /.test(l)) out += "<h4>" + inline(l.slice(3)) + "</h4>";
      else out += "<p>" + inline(l) + "</p>";
    });
    return out + (list ? "</ul>" : "");
  }

  function label() { return { invoice: "an invoice", proposal: "a proposal", changeorder: "a change order" }[S.type]; }

  // ---------- start ----------
  async function start() {
    await NV.session({ el: app, title: "Document Builder", text: "Enter your New Vista work email and we'll send you a sign-in link." });
    var email = (await sb.auth.getUser()).data.user.email.toLowerCase();
    me = (await sb.from("staff").select("*").ilike("email", email).eq("active", true).maybeSingle()).data;
    if (!me) {
      app.innerHTML = '<div class="wrap narrow" style="padding-block:60px"><div class="card cardb"><h2>You’re not on the team list yet</h2><p style="margin-top:8px;color:var(--dim)">' + esc(email) + ' isn’t set up for staff tools. Ask an admin to add you under Team.</p><p style="margin-top:14px"><button class="btn" id="out">Sign out</button></p></div></div>';
      $("#out").onclick = signOut; return;
    }
    staff = (await sb.from("staff").select("name,title,email,phone").eq("active", true)).data || [];
    await loadWording();
    shell();
    var q = new URLSearchParams(location.search);
    if (q.get("type") && SECS[q.get("type")]) S.type = q.get("type");
    applyDefaults();
    render();
    if (q.get("n")) { $("#num").value = q.get("n"); load(); }
  }
  async function signOut() { await sb.auth.signOut(); location.href = location.pathname; }

  async function loadWording() {
    var r = (await sb.from("app_settings").select("key,value").like("key", "doc\\_%")).data || [];
    var get = function (k) { var x = r.find(function (y) { return y.key === k; }); return x ? x.value : null; };
    brands = get("doc_brands") || FALLBACK_BRANDS;
    intro = get("doc_intro") || "";
    coText = get("doc_co_terms") || CO_DEFAULT;
    terms = get("doc_terms");
    signAlerts = (get("doc_sign_alerts") || []).map(function (x) { return String(x).toLowerCase(); });
    if (!terms) { try { terms = await (await fetch("terms.txt", { cache: "no-store" })).text(); } catch (e) { terms = ""; } }
  }

  function brandFor(branch) {
    var b = String(branch || "").toLowerCase();
    return brands.find(function (x) { return b && b.indexOf(String(x.match).toLowerCase()) >= 0; }) || brands[0];
  }

  // ---------- layout ----------
  function shell() {
    app.innerHTML =
      '<header class="top"><div class="wrap" style="max-width:none"><img src="../assets/logo/nv-horizontal-reverse.svg" alt="New Vista Enterprises"><span class="ttl">Document Builder</span><div class="right"><span class="nm">' + esc(me.name) + "</span>" +
      (me.role === "admin" ? '<button type="button" id="wbtn">Settings</button>' : "") + '<button type="button" id="out">Sign out</button></div></div></header>' +
      '<div class="bshell"><aside class="ctl" aria-label="Build options">' +
      '<div class="step"><h2>1 · Document</h2><div class="types" id="types"></div></div>' +
      '<div class="step"><h2>2 · Number from Aspire</h2><form class="look" id="look"><input id="num" inputmode="numeric" autocomplete="off" aria-label="Number"><button class="btn go" type="submit">Load</button></form><div class="look" id="origrow" hidden style="margin-top:8px"><input id="orig" inputmode="numeric" autocomplete="off" aria-label="Original job number" placeholder="Original job # (optional)"></div><div id="brandline"></div></div>' +
      '<div class="step"><h2>3 · Style</h2><div class="styles" id="styles"></div></div>' +
      '<div class="step"><h2>4 · Sections</h2><div class="secs" id="secs"></div></div>' +
      '<div class="preset" id="preset"></div>' +
      '<div class="step"><div class="sendrow"><button class="btn warm" type="button" id="email">Email it</button><button class="btn" type="button" id="print">Print or PDF</button></div><p class="note" style="margin-top:8px">Email it sends a PDF from your address. Replies come to you.</p><div id="signst"></div></div>' +
      '</aside><section class="desk" aria-label="Preview"><div class="dhead"><span id="summary"></span><span id="raw-link"></span></div><div id="rawbox"></div><div id="scaler"><div class="stage" id="stage"></div></div></section></div>';
    $("#out").onclick = signOut;
    if ($("#wbtn")) $("#wbtn").onclick = openWording;
    $("#look").addEventListener("submit", function (e) { e.preventDefault(); load(); });
    $("#print").onclick = function () { if (!S.doc) return NV.toast("Load a document first."); window.print(); };
    $("#email").onclick = function () { if (!S.doc) return NV.toast("Load a document first."); openEmail(); };
    app.addEventListener("click", onClick);
    app.addEventListener("change", onChange);
    app.addEventListener("input", function (e) { if (e.target.id === "note") { S.note = e.target.value; paper(); } });
    new ResizeObserver(fit).observe($("#scaler"));
  }

  function onClick(e) {
    var t = e.target.closest("[data-type]"), st = e.target.closest("[data-style]");
    if (t && !t.disabled) {
      if (S.type === t.dataset.type) return;
      S.type = t.dataset.type; S.doc = null; S.preset = null; S.error = ""; S.note = ""; S.adds = []; $("#num").value = ""; $("#orig").value = ""; applyDefaults(); render();
      history.replaceState(null, "", location.pathname + "?type=" + S.type);
    }
    if (st) { S.style = st.dataset.style; if (!S.preset) applyDefaults(true); render(); }
    if (e.target.id === "save") savePreset();
    if (e.target.id === "clear") clearPreset();
    if (e.target.id === "rawbtn") showRaw();
    var ex = e.target.closest("[data-exp]");
    if (ex) { S[ex.dataset.exp] = !S[ex.dataset.exp]; controls(); var nb = $('[data-exp="' + ex.dataset.exp + '"]'); if (nb) nb.focus(); }
    var rm = e.target.closest("[data-rmadd]");
    if (rm) {
      var id = rm.dataset.rmadd;
      sb.from("doc_additions").delete().eq("id", id).then(function (r) {
        if (r && r.error) return NV.toast("Couldn't remove it: " + r.error.message);
        S.adds = S.adds.filter(function (a) { return String(a.id) !== id; }); render();
      });
    }
  }
  function onChange(e) {
    if (e.target.id === "note") return;
    if (e.target.dataset && e.target.dataset.list) return setList(e.target.dataset.list, e.target.checked);
    if (e.target.dataset && e.target.dataset.term !== undefined) {
      var t = termSections().filter(function (x) { return x.head; })[+e.target.dataset.term];
      if (t) return setList("t:" + t.head, e.target.checked);
    }
    var k = e.target.dataset && e.target.dataset.sec;
    if (k) { S.on[k] = e.target.checked; render(); }
  }

  function applyDefaults(keepStyle) {
    if (!keepStyle) S.style = S.type === "proposal" ? "res" : "corp";
    S.on = {};
    (DEF[S.type][S.style] || []).forEach(function (k) { S.on[k] = true; });
  }

  // ---------- data ----------
  async function load() {
    var num = $("#num").value.replace(/\D/g, "");
    if (!num) return NV.toast("Enter the " + S.type + " number from Aspire.");
    S.loading = true; S.error = ""; S.doc = null; render();
    try {
      var orig = S.type === "changeorder" ? $("#orig").value.replace(/\D/g, "") : "";
      S.doc = await NV.fn("doc-builder", { kind: S.type, number: +num, original: orig ? +orig : undefined });
      var p = await sb.from("doc_presets").select("*").eq("client_key", S.doc.client.key).eq("doc_type", S.type).maybeSingle();
      S.preset = p.data || null;
      S.adds = [];
      S.lists = {};
      if (S.type !== "invoice") {
        S.adds = (await sb.from("doc_additions").select("*").eq("opportunity_id", S.doc.id).order("created_at")).data || [];
        var os = await sb.from("doc_opp_settings").select("lists").eq("opportunity_id", S.doc.id).maybeSingle();
        S.lists = (os && os.data && os.data.lists) || {};
      }
      await loadSign();
      if (S.preset) { S.style = S.preset.style; S.on = {}; (S.preset.sections || []).forEach(function (k) { S.on[k] = true; }); }
      else applyDefaults();
      history.replaceState(null, "", location.pathname + "?type=" + S.type + "&n=" + num);
    } catch (err) { S.error = err.message; }
    S.loading = false; render();
  }

  // ---------- online signing status ----------
  function signable() { return S.type === "proposal" || S.type === "changeorder"; }
  async function loadSign() {
    S.sign = null;
    if (!signable() || !S.doc) return;
    var r = await sb.from("doc_signings").select("id,status,sent_at,sent_by_name,sent_to,opened_at,signed_at,signer_name,signed_total,chosen_optional,signed_pdf_path").eq("kind", S.type).eq("number", String(S.doc.number)).neq("status", "void").order("sent_at", { ascending: false }).limit(1);
    S.sign = (r.data && r.data[0]) || null;
  }
  function signStatus() {
    var box = $("#signst"); if (!box) return;
    var g = S.sign;
    if (!g || !S.doc) { box.innerHTML = ""; return; }
    var dt = function (x) { return new Date(x).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
    var steps = [["Sent", g.sent_at], ["Opened", g.opened_at], ["Signed", g.signed_at]];
    box.innerHTML = '<div class="signst ' + esc(g.status) + '"><p class="cap">Online signing</p><ol>' + steps.map(function (x) { return '<li class="' + (x[1] ? "done" : "") + '"><b>' + x[0] + "</b>" + (x[1] ? " " + esc(dt(x[1])) : "") + "</li>"; }).join("") + "</ol>" +
      (g.status === "signed" ? '<p>Signed by <b>' + esc(g.signer_name) + "</b> \u00b7 " + money(g.signed_total) + ((g.chosen_optional || []).length ? " incl. " + g.chosen_optional.length + " add-on" + (g.chosen_optional.length > 1 ? "s" : "") : "") + '</p><button class="btn small" type="button" id="signpdf">Open signed PDF</button><p class="note">Remember to mark it Won in Aspire.</p>'
        : '<p class="note">Sent to ' + esc((g.sent_to || []).join(", ")) + " by " + esc(g.sent_by_name) + ". Emailing it again with a sign button replaces this link.</p>") + "</div>";
    var b = $("#signpdf");
    if (b) b.onclick = async function () {
      var w = window.open("", "_blank");
      var u = await sb.storage.from("signed-docs").createSignedUrl(g.signed_pdf_path, 300);
      if (u.error) { if (w) w.close(); return NV.toast("Couldn't open it: " + u.error.message); }
      if (w) w.location = u.data.signedUrl; else location.href = u.data.signedUrl;
    };
  }

  async function savePreset() {
    var d = S.doc; if (!d) return;
    var row = { client_key: d.client.key, doc_type: S.type, client_name: d.client.name || "", style: S.style, sections: Object.keys(S.on).filter(function (k) { return S.on[k]; }), updated_by: me.name, updated_at: new Date().toISOString() };
    var r = await sb.from("doc_presets").upsert(row);
    if (r.error) return NV.toast("Couldn't save: " + r.error.message);
    S.preset = row; render(); NV.toast("Saved. Anyone who builds " + label() + " for " + (d.client.name || "this client") + " starts here.");
  }
  async function clearPreset() {
    var d = S.doc; if (!d) return;
    await sb.from("doc_presets").delete().eq("client_key", d.client.key).eq("doc_type", S.type);
    S.preset = null; applyDefaults(); render(); NV.toast("Cleared.");
  }

  async function showRaw() {
    var box = $("#rawbox"); box.innerHTML = '<p class="note" style="max-width:816px;margin:0 auto 12px">Loading Aspire’s fields…</p>';
    try {
      var r = await NV.fn("doc-builder", { kind: S.type, number: +S.doc.number, original: S.doc.original ? +S.doc.original.number : undefined, debug: true });
      // Quick check of services and their items, the part that's hardest to read in the raw data.
      var svcs = (r.raw && r.raw.svcs) || [], items = (r.raw && r.raw.items) || [];
      var first = items[0] || {}, typeKeys = Object.keys(first).filter(function (k) { return /type|kind|categ/i.test(k); });
      var rows = svcs.map(function (x) {
        var id = x.OpportunityServiceID, mine = items.filter(function (it) { return it.OpportunityServiceID === id; });
        var shown = (S.doc.services.find(function (y) { return String(y.id) === String(id); }) || { items: [] });
        return "<tr><td>" + esc(id) + "</td><td>" + esc(x.DisplayName || x.ServiceName || "") + '</td><td class="n">' + mine.length + '</td><td class="n">' + listItems(shown).length + "</td><td>" + esc(mine.slice(0, 3).map(function (it) { return typeKeys.map(function (k) { return k + "=" + it[k]; }).join(" "); }).join(" | ")) + "</td></tr>";
      }).join("");
      box.innerHTML = '<div class="diag"><b>Services check</b><p>Services: ' + svcs.length + " · Items from Aspire: " + items.length + " · Builder services: " + S.doc.services.map(function (x) { return esc(x.name) + " (id " + esc(x.id) + ", " + x.items.length + " items)"; }).join(", ") + "</p>" +
        '<table class="li"><thead><tr><th>Service ID</th><th>Name</th><th class="n">Aspire items</th><th class="n">On the list</th><th>Type fields</th></tr></thead><tbody>' + rows + "</tbody></table>" +
        "<p>Item fields: " + esc(Object.keys(first).join(", ") || "none") + "</p>" +
        "<p>Added in the builder: " + S.adds.length + (S.adds.length ? " (" + S.adds.map(function (x) { return esc(x.name) + " \u2192 service " + esc(x.service_id); }).join(", ") + ")" : "") + "</p>" +
        ((r.raw && r.raw.itemErrors && r.raw.itemErrors.length) ? '<p style="color:#B4502E">Aspire errors: ' + esc(r.raw.itemErrors.slice(0, 4).join(" | ")) + "</p>" : "") + "</div>" +
        '<details class="raw"><summary>Aspire’s raw fields for this ' + esc(S.type) + " (admins only)</summary><pre>" + esc(JSON.stringify(r.raw, null, 2)) + "</pre></details>";
    } catch (e) { box.innerHTML = '<p class="bad" style="max-width:816px;margin:0 auto 12px">' + esc(e.message) + "</p>"; }
  }

  function termsPanel() {
    var el = $("#tchoose"); if (!el) return;
    if (!S.doc || S.type !== "proposal" || !S.on.terms || !S.termOpen) { el.innerHTML = ""; return; }
    var secs = termSections().filter(function (t) { return t.head; });
    if (!secs.length) { el.innerHTML = ""; return; }
    el.innerHTML = '<p class="note" style="margin:6px 0 2px">Include these terms:</p><div class="secs">' +
      secs.map(function (t, i) { return '<label><input type="checkbox" data-term="' + i + '"' + (termOn(t.head) ? " checked" : "") + "><span>" + esc(t.head) + "</span></label>"; }).join("") + "</div>";
  }

  // Plants or items that aren't on the Aspire estimate (saved with this proposal, no prices).
  function addsPanel() {
    var el = $("#adds"), d = S.doc;
    if (!el) return;
    if (!d || S.type === "invoice" || !S.on.itemlist || !d.services.length || !S.listOpen) { el.innerHTML = ""; return; }
    var svcs = d.services, guess = svcs.find(function (x) { return /plant/i.test(x.name); }) || svcs[0];
    var choices = svcs.map(function (x) {
      var n = listItems(x).length;
      return '<label><input type="checkbox" data-list="' + esc(x.id) + '"' + (listOn(x) ? " checked" : "") + "><span>" + esc(x.name) + "<small>" + (n ? n + (n === 1 ? " item" : " items") : "No items in Aspire") + "</small></span></label>";
    }).join("");
    el.innerHTML = '<p class="note" style="margin:6px 0 2px">Show a list for:</p><div class="secs">' + choices + "</div>" +
      '<details class="sub" id="addbox"' + (S.addOpen ? " open" : "") + "><summary>Add plants not in Aspire</summary>" +
      (S.adds.length ? '<ul class="addl">' + S.adds.map(function (a) {
        return "<li><span><b>" + esc(a.name) + "</b> \u00b7 " + esc(+Number(a.qty).toFixed(2)) + " " + esc(a.unit) + "<small>" + esc(a.service_name) + "</small></span>" + '<button type="button" class="btn small quiet" data-rmadd="' + esc(a.id) + '" aria-label="Remove ' + esc(a.name) + '">Remove</button></li>';
      }).join("") + "</ul>" : "") +
      '<form id="addf" class="grid" style="margin-top:10px">' +
      '<div class="fld"><label for="a-svc">Add to</label><select id="a-svc">' + svcs.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x === guess ? " selected" : "") + ">" + esc(x.name) + "</option>"; }).join("") + "</select></div>" +
      '<div class="fld"><label for="a-name">Plant and size</label><input id="a-name" placeholder="e.g. Annabelle Hydrangea - #3 Container" autocomplete="off"></div>' +
      '<div class="grid g2"><div class="fld"><label for="a-qty">Quantity</label><input id="a-qty" inputmode="decimal" value="1"></div><div class="fld"><label for="a-unit">Unit</label><input id="a-unit" value="Each"></div></div>' +
      '<button class="btn go" type="submit">Add to the list</button>' +
      '<p class="note">Saved with this proposal. Prices come only from Aspire, so make sure the service price covers anything you add here.</p></form></details>';
    var box = $("#addbox"); box.addEventListener("toggle", function () { S.addOpen = box.open; });
    $("#addf").addEventListener("submit", async function (e) {
      e.preventDefault();
      var name = $("#a-name").value.trim(), qty = parseFloat($("#a-qty").value) || 1, unit = $("#a-unit").value.trim() || "Each", sid = $("#a-svc").value;
      if (!name) return NV.toast("Type the plant name and size.");
      var svc = svcs.find(function (x) { return String(x.id) === sid; });
      var r = await sb.from("doc_additions").insert({ opportunity_id: d.id, service_id: +sid, service_name: svc ? svc.name : "", name: name, qty: qty, unit: unit, added_by: me.name }).select().single();
      if (r.error) return NV.toast("Couldn't add it: " + r.error.message);
      S.adds.push(r.data);
      if (svc && !listOn(svc)) await setList(svc.id, true); else render();
      NV.toast("Added " + name + ".");
      setTimeout(function () { var n = $("#a-name"); if (n) n.focus(); }, 0);
    });
  }

  // Does Aspire have anything for this extra on the loaded document?
  function has(k, d) {
    if (!d) return true;
    if (k === "note") return true;
    if (k === "contact") return Boolean(d.contact && (d.contact.email || d.contact.phone));
    if (k === "contract") return Boolean(d.contract);
    if (k === "aging") return Boolean(d.aging);
    if (k === "worked") return (d.jobs || []).some(function (j) { return j.worked; });
    if (k === "taxlines") return (d.taxLines || []).length > 0;
    if (k === "optional") return (d.services || []).some(function (x) { return x.optional; });
    if (k === "dates") return Boolean(d.start || d.end);
    if (k === "pm") return Boolean(d.pm);
    return true;
  }

  // ---------- controls ----------
  function controls() {
    $("#types").innerHTML = TYPES.map(function (t) {
      return '<button type="button" data-type="' + t[0] + '" aria-pressed="' + (S.type === t[0]) + '"' + (t[2] ? " disabled" : "") + ">" + t[1] + (t[2] ? "<small>Next phase</small>" : "") + "</button>";
    }).join("");
    $("#num").placeholder = S.type === "invoice" ? "Invoice # e.g. 9499" : S.type === "changeorder" ? "Change order # e.g. 4282" : "Proposal # e.g. 5354";
    $("#origrow").hidden = S.type !== "changeorder";
    var d = S.doc, b = d ? brandFor(d.branch) : null;
    $("#brandline").innerHTML = S.loading ? '<p class="brandline">Pulling it from Aspire…</p>'
      : S.error ? '<p class="bad" style="margin-top:8px">' + esc(S.error) + "</p>"
      : b ? '<p class="brandline"><span class="dot" style="background:' + esc(b.color) + '"></span>Brand set by the branch: <b>' + esc(b.name) + "</b></p>" + (S.type === "changeorder" && !d.original ? '<p class="note" style="margin-top:6px">Aspire didn\u2019t link this to an original job. Add the original job # above and press Load to show the contract summary.</p>' : "") : "";
    $("#styles").innerHTML = STYLES.map(function (s) { return '<button type="button" data-style="' + s[0] + '" aria-pressed="' + (S.style === s[0]) + '">' + s[1] + "<small>" + s[2] + "</small></button>"; }).join("");
    var box = function (x) {
      var none = d && !has(x[0], d);
      var lab = '<label><input type="checkbox" data-sec="' + x[0] + '"' + (S.on[x[0]] ? " checked" : "") + "><span>" + x[1] + (none ? "<small>Nothing in Aspire for this one</small>" : x[2] ? "<small>" + x[2] + "</small>" : "") + "</span></label>";
      var key = x[0] === "itemlist" ? "listOpen" : x[0] === "terms" && S.type === "proposal" ? "termOpen" : "";
      if (!key || !d || !S.on[x[0]]) return '<div class="srow">' + lab + "</div>";
      var open = Boolean(S[key]);
      return '<div class="srow">' + lab + '<button type="button" class="exp" data-exp="' + key + '" aria-expanded="' + open + '" aria-label="' + (open ? "Hide" : "Show") + " " + esc(x[1]) + ' options">' + "</button></div>";
    };
    var extras = MORE[S.type] || [];
    $("#secs").innerHTML = SECS[S.type].map(function (x) { return box(x) + (x[0] === "itemlist" ? '<div id="adds"></div>' : "") + (x[0] === "terms" ? '<div id="tchoose" class="nest"></div>' : ""); }).join("") +
      (extras.length ? '<details class="more" id="more"' + (S.moreOpen ? " open" : "") + "><summary>More sections</summary>" + extras.map(box).join("") +
        (S.on.note ? '<div class="fld" style="margin-top:10px"><label for="note">Your note</label><textarea id="note" rows="3" placeholder="e.g. Thanks for the quick turnaround on approvals, Bob.">' + esc(S.note) + "</textarea><p class=\"help\">Prints on this copy only. Not saved with the client setup.</p></div>" : "") +
        "</details>" : "");
    var more = $("#more"); if (more) more.addEventListener("toggle", function () { S.moreOpen = more.open; });
    addsPanel();
    termsPanel();
    var who = d ? (d.client.name || "this client") : "";
    $("#preset").innerHTML = !d ? "<b>Saved client setups</b>Load a document to see or save this client’s setup."
      : "<b>" + (S.preset ? "Using " + esc(who) + "’s saved setup" : "No saved setup for " + esc(who)) + "</b>" +
        (S.preset ? "Saved by " + esc(S.preset.updated_by || "the team") + ". Anyone who builds " + label() + " for them starts here." : "Save this combination so the next person gets it automatically.") +
        '<div class="acts"><button class="btn small" type="button" id="save">' + (S.preset ? "Update setup" : "Save for this client") + "</button>" + (S.preset ? '<button class="btn small quiet" type="button" id="clear">Clear</button>' : "") + "</div>";
    $("#raw-link").innerHTML = d && me.role === "admin" ? '<button class="btn small quiet" type="button" id="rawbtn">Show Aspire fields</button>' : "";
  }

  // ---------- the paper ----------
  function billBlock(d) {
    var c = S.on.contact && d.contact ? [d.contact.phone, d.contact.email].filter(Boolean).join(" \u00b7 ") : "";
    return lines(d.bill) + (c ? "\n" + esc(c) : "");
  }
  function noteBlock() { return S.on.note && S.note.trim() ? '<p class="hello">' + esc(S.note.trim()) + "</p>" : ""; }
  function datesLine(d, label) {
    if (!S.on.dates || !(d.start || d.end)) return "";
    return '<p class="when">' + (d.start ? "Estimated start: <b>" + esc(longDate(d.start)) + "</b>" : "") + (d.start && d.end ? " &nbsp;\u00b7&nbsp; " : "") + (d.end ? (label || "Estimated completion") + ": <b>" + esc(longDate(d.end)) + "</b>" : "") + "</p>";
  }
  function header(b, title, res) {
    return '<div class="pg-top"><div class="from"><b>' + esc(b.legal) + "</b>\n" + esc(b.addr) + "\n\nOffice " + esc(b.phone) + " &nbsp;|&nbsp; " + esc(b.email) + "</div>" +
      '<div class="brand"><img class="lg" src="' + esc(NV.root + b.logo) + '" alt="' + esc(b.name) + ' logo"><div class="doc-t">' + title + "</div></div></div>";
  }

  function invoicePage(d, b, res) {
    var on = S.on, rows = "";
    d.jobs.forEach(function (j) {
      rows += '<tr class="job"><td colspan="3">#' + esc(j.number) + " - " + esc(j.name) + '</td><td class="n">' + money(j.amount) + "</td></tr>";
      if (on.worked && j.worked) rows += '<tr class="desc"><td colspan="4">Work completed ' + esc(longDate(j.worked.from)) + (j.worked.to !== j.worked.from ? " \u2013 " + esc(longDate(j.worked.to)) : "") + "</td></tr>";
      if (on.notes && j.description) rows += '<tr class="desc"><td colspan="4" class="rich">' + safeHtml(j.description) + "</td></tr>";
      if (on.detail) {
        // Item amounts only when this invoice bills the whole job; for progress billing they'd be misleading.
        var whole = Math.abs(j.services.reduce(function (a, s) { return a + s.amount; }, 0) - j.amount) < 0.01;
        j.services.forEach(function (s) {
          rows += '<tr class="svc"><td colspan="3">' + esc(s.name) + '</td><td class="n">' + (whole ? money(s.amount) : "") + "</td></tr>";
          if (whole) s.items.forEach(function (it) {
            rows += '<tr class="it"><td>' + esc(it.name) + '</td><td class="n">' + (it.qty ? esc(+it.qty.toFixed(2)) + " " + esc(it.unit) : "") + '</td><td class="n">' + (it.rate ? money(it.rate) : "") + '</td><td class="n">' + (it.amount ? money(it.amount) : "") + "</td></tr>";
          });
        });
      }
      rows += '<tr class="sep"><td colspan="4"></td></tr>';
    });
    if (!d.jobs.length) rows = '<tr class="job"><td colspan="3">Services</td><td class="n">' + money(d.subtotal) + "</td></tr>";
    var meta = '<div class="meta"><b>Invoice No. ' + esc(d.number) + "</b><br>" + esc(longDate(d.date)) + (d.due ? "<br>Due " + esc(longDate(d.due)) : "") + (on.po && d.po ? "<br>PO # " + esc(d.po) : "") + (on.contract && d.contract ? "<br>Contract # " + esc(d.contract) : "") + "</div>";
    return '<div class="page ' + (res ? "res" : "corp") + '" style="--b:' + esc(b.color) + ";--bt:" + esc(b.tint) + '">' + header(b, "INVOICE", res) +
      '<div style="display:flex;justify-content:flex-end">' + meta + "</div>" +
      '<div class="grid2"><div><p class="cap">Bill to</p><div class="addr">' + billBlock(d) + "</div></div><div>" +
      (on.property && d.property.length ? '<p class="cap">Property</p><div class="addr">' + lines(d.property) + "</div>" : "") +
      (on.termsrep && (d.terms || d.rep) ? '<div class="kv">' + (d.terms ? '<div><p class="cap">Terms</p>' + esc(d.terms) + "</div>" : "") + (d.rep ? '<div><p class="cap">Your rep</p>' + esc(d.rep) + "</div>" : "") + "</div>" : "") + "</div></div>" +
      noteBlock() + (on.greet ? '<p class="hello">Thank you for trusting ' + esc(b.name) + " with your property. Questions about this invoice? Call " + esc(b.phone) + " or email " + esc(b.email) + ".</p>" : "") +
      '<table class="li"><thead><tr><th>Description</th><th class="n">' + (on.detail ? "Qty" : "") + '</th><th class="n">' + (on.detail ? "Rate" : "") + '</th><th class="n">Amount</th></tr></thead><tbody>' + rows + "</tbody></table>" +
      '<div class="tot"><div><span>Subtotal</span><span>' + money(d.subtotal) + "</span></div>" + (on.taxlines && (d.taxLines || []).length ? d.taxLines.map(function (t) { return "<div><span>" + esc(t.name) + "</span><span>" + money(t.amount) + "</span></div>"; }).join("") : "<div><span>Sales tax</span><span>" + money(d.tax) + "</span></div>") + "<div><span>Payments &amp; credits</span><span>" + money(d.paid) + '</span></div><div class="due"><span>Balance Due</span><span>' + money(d.due_amount) + "</span></div></div>" +
      (on.remit ? '<div class="remit"><b>Please remit payment to:</b>\n' + esc(b.legal) + "\n" + esc(b.addr) + "</div>" : "") +
      (on.aging && d.aging ? '<div class="aging"><p class="cap">Account summary for this property</p><table class="li"><thead><tr><th class="n">Current</th><th class="n">1\u201330 days</th><th class="n">31\u201360 days</th><th class="n">61\u201390 days</th><th class="n">90+ days</th></tr></thead><tbody><tr>' + ["current", "d30", "d60", "d90", "over90"].map(function (k) { return '<td class="n">' + money(d.aging[k]) + "</td>"; }).join("") + "</tr></tbody></table></div>" : "") +
      '<div class="foot">' + esc(b.legal) + " · " + esc(String(b.addr).replace("\n", " · ")) + " · " + esc(b.phone) + "</div></div>";
  }

  function proposalPages(d, b, res) {
    var on = S.on, out = "", rep = staff.find(function (s) { return d.rep.name && s.name.toLowerCase() === d.rep.name.toLowerCase(); }) || { name: d.rep.name };
    var place = (d.property[0] || d.client.name || "");
    if (on.cover) {
      out += '<div class="page cover ' + (res ? "res" : "corp") + '" style="--b:' + esc(b.color) + '"><div class="who">' + esc(place) + '</div><div class="what">' + esc(d.title) + "</div>" +
        '<div class="pm">Proposal #' + esc(d.number) + (d.date ? " &nbsp;·&nbsp; " + esc(longDate(d.date)) : "") + "</div>" +
        (rep.name ? '<div class="prep">Prepared by<br>' + [rep.name, rep.title, rep.email, rep.phone].filter(Boolean).map(esc).join("<br>") + (on.pm && d.pm ? "<br><br>Project manager<br>" + esc(d.pm) : "") + "</div>" : "") +
        '<img class="clogo lg" src="' + esc(NV.root + b.logo) + '" alt="' + esc(b.name) + ' logo"></div>';
    }
    var main = d.services.filter(function (x) { return !x.optional; }), opt = d.services.filter(function (x) { return x.optional; });
    // The last service travels with the totals so the total never lands on a page by itself.
    var groups = servicesHtml(main.slice(0, -1)), lastSvc = servicesHtml(main.slice(-1));
    var optional = on.optional && opt.length ? '<div class="terms"><h4>Optional add-ons</h4><p>Not included in the total above. Initial any you\u2019d like to add.</p></div>' + servicesHtml(opt, true) : "";
    out += '<div class="page ' + (res ? "res" : "corp") + '" style="--b:' + esc(b.color) + ";--bt:" + esc(b.tint) + '">' + header(b, "PROPOSAL", res) +
      '<div style="display:flex;justify-content:flex-end"><div class="meta"><b>Proposal #' + esc(d.number) + "</b>" + (d.date ? "<br>" + esc(longDate(d.date)) : "") + (on.contract && d.contract ? "<br>Contract # " + esc(d.contract) : "") + "</div></div>" +
      '<div class="grid2"><div><p class="cap">Billing address</p><div class="addr">' + billBlock(d) + '</div></div><div><p class="cap">Property</p><div class="addr">' + lines(d.property) + "</div>" +
      (on.pm && d.pm ? '<div style="margin-top:14px"><p class="cap">Project manager</p>' + esc(d.pm) + "</div>" : "") + "</div></div>" +
      '<div class="ptitle">' + esc(d.title) + "</div>" + datesLine(d) + noteBlock() +
      (on.intro && intro ? '<div class="rich">' + wording(intro) + "</div>" : "") +
      (d.description ? '<div class="rich">' + safeHtml(d.description) + "</div>" : "") +
      groups + '<div class="endkeep">' + lastSvc +
      (on.totals ? '<div class="tot" style="margin-top:26px;border-top:1px solid #cfcbc4;padding-top:10px"><div><span>Subtotal</span><span>' + money(d.subtotal) + "</span></div><div><span>Estimated tax</span><span>" + money(d.tax) + '</span></div><div class="due"><span>Total</span><span>' + money(d.total) + "</span></div></div>" : "") + "</div>" + optional +
      (on.terms && terms ? '<div class="terms">' + wording(chosenTerms()) + "</div>" : "") +
      (on.sig ? '<div class="sigblock terms"><h4>Acceptance of Proposal</h4><p>By signing below, the Client accepts this proposal, including the scope, price and terms above.</p><div class="sig"><div><div class="ln"></div>' + esc(rep.name || "") + "<br>" + esc(b.legal) + '<br><br>Date</div><div><div class="ln"></div>' + esc(place) + "<br><br><br>Date</div></div></div>" : "") +
      '<div class="foot">' + esc(b.legal) + " · " + esc(String(b.addr).replace("\n", " · ")) + " · " + esc(b.phone) + " · " + esc(b.web) + "</div></div>";
    return out;
  }

  // Which services show their detailed list. Default: plant services only. Staff choices are saved per proposal.
  function listOn(svc) {
    var k = String(svc.id);
    if (Object.prototype.hasOwnProperty.call(S.lists, k)) return Boolean(S.lists[k]);
    return /plant/i.test(svc.name);
  }
  // Terms split into sections at each "## " heading. Choices are saved per proposal, like the lists.
  function termSections() {
    var out = [], cur = { head: "", body: [] };
    String(terms || "").split(/\r?\n/).forEach(function (l) {
      if (/^## /.test(l.trim())) { if (cur.head || cur.body.join("").trim()) out.push(cur); cur = { head: l.trim().slice(3).trim(), body: [l] }; }
      else cur.body.push(l);
    });
    if (cur.head || cur.body.join("").trim()) out.push(cur);
    return out;
  }
  function termOn(head) {
    var k = "t:" + head;
    if (Object.prototype.hasOwnProperty.call(S.lists, k)) return Boolean(S.lists[k]);
    if (/plant/i.test(head)) return Boolean(S.doc && S.doc.services.some(function (x) { return /plant|sod|seed|lawn|tree|shrub/i.test(x.name); }));
    return true;
  }
  function chosenTerms() {
    return termSections().filter(function (t) { return !t.head || termOn(t.head); }).map(function (t) { return t.body.join("\n"); }).join("\n");
  }

  async function setList(id, on) {
    S.lists[String(id)] = on; render();
    var r = await sb.from("doc_opp_settings").upsert({ opportunity_id: S.doc.id, lists: S.lists, updated_by: me.name, updated_at: new Date().toISOString() });
    if (r && r.error) NV.toast("Couldn't save that choice: " + r.error.message);
  }

  // Plants and materials only: crews' labor and equipment stay off the client's list.
  // Then anything staff added in the builder for this service.
  function listItems(svc) {
    var its = svc.items || [], typed = its.some(function (it) { return it.type; });
    var keep = its.filter(function (it) { return typed ? /material|plant|kit/i.test(it.type) : !/labor|equipment|crew|hours?\b/i.test(it.name + " " + it.unit); });
    var adds = (S.adds || []).filter(function (a) { return String(a.service_id) === String(svc.id); }).map(function (a) { return { name: a.name, qty: a.qty, unit: a.unit, added: true }; });
    return keep.concat(adds);
  }

  function servicesHtml(list, initials) {
    var on = S.on, out = "", lastGroup = null;
    list.forEach(function (s) {
      if (s.group && s.group !== lastGroup) { out += '<div class="grp">' + esc(s.group) + "</div>"; lastGroup = s.group; }
      out += '<div class="svcb"' + (initials ? ' data-opt="' + esc(s.id) + '"' : "") + '><span>' + esc(s.name) + "</span><span>" + money(s.amount) + "</span></div>";
      if (on.scope && s.description) out += '<div class="rich">' + safeHtml(s.description) + "</div>";
      var list = (on.itemlist || on.items) && listOn(s) ? listItems(s) : [];
      if (list.length) {
        out += '<table class="li plist"><tbody>' + list.map(function (it) {
          return '<tr class="it"><td>' + esc(it.name) + '</td><td class="n">' + (it.qty ? esc(+Number(it.qty).toFixed(2)) : "") + '</td><td class="u">' + esc(it.unit || "") + "</td>" +
            (on.items ? '<td class="n">' + (it.rate ? money(it.rate) : "") + '</td><td class="n">' + (it.amount ? money(it.amount) : "") + "</td>" : "") + "</tr>";
        }).join("") + "</tbody></table>";
      }
      if (initials) out += '<p class="initl" data-opt="' + esc(s.id) + '">Initial to add this: ________</p>';
    });
    return out;
  }

  function changeOrderPage(d, b, res) {
    var on = S.on, o = d.original, rep = staff.find(function (s) { return d.rep.name && s.name.toLowerCase() === d.rep.name.toLowerCase(); }) || { name: d.rep.name };
    var place = d.property[0] || d.client.name || "";
    var meta = '<div class="meta"><b>Change Order #' + esc(d.number) + "</b>" + (d.date ? "<br>" + esc(longDate(d.date)) : "") + (o ? "<br>For job #" + esc(o.number) : "") + "</div>";
    var summary = "";
    if (on.summary) {
      summary = '<div class="tot" style="margin-top:26px;width:360px;border-top:1px solid #cfcbc4;padding-top:10px">' +
        (o ? "<div><span>Original contract (#" + esc(o.number) + ")</span><span>" + money(o.amount) + "</span></div>" : "") +
        (o && d.previousCount ? "<div><span>Approved changes to date (" + d.previousCount + ")</span><span>" + money(d.previous) + "</span></div>" : "") +
        "<div><span>This change</span><span>" + money(d.subtotal) + "</span></div>" +
        (d.tax ? "<div><span>Estimated tax on this change</span><span>" + money(d.tax) + "</span></div>" : "") +
        '<div class="due"><span>' + (o ? "Revised contract total" : "Change total") + "</span><span>" + money(o ? o.amount + d.previous + d.total : d.total) + "</span></div></div>";
    }
    return '<div class="page ' + (res ? "res" : "corp") + '" style="--b:' + esc(b.color) + ";--bt:" + esc(b.tint) + '">' + header(b, "CHANGE ORDER", res) +
      '<div style="display:flex;justify-content:flex-end">' + meta + "</div>" +
      '<div class="grid2"><div><p class="cap">Billing address</p><div class="addr">' + billBlock(d) + '</div></div><div><p class="cap">Property</p><div class="addr">' + lines(d.property) + "</div>" +
      (on.pm && d.pm ? '<div style="margin-top:14px"><p class="cap">Project manager</p>' + esc(d.pm) + "</div>" : "") +
      (o ? '<div style="margin-top:14px"><p class="cap">Original job</p>#' + esc(o.number) + " \u00b7 " + esc(o.name) + "</div>" : "") + "</div></div>" +
      '<div class="ptitle">' + esc(d.title) + "</div>" +
      datesLine(d, "Estimated finish") + noteBlock() +
      (on.reason && d.description ? '<div class="rich">' + safeHtml(d.description) + "</div>" : "") +
      servicesHtml(d.services) + summary +
      (on.approval ? '<div class="sigblock terms"><h4>Approval of Change</h4>' + wording(coText) + '<div class="sig"><div><div class="ln"></div>' + esc(rep.name || "") + "<br>" + esc(b.legal) + '<br><br>Date</div><div><div class="ln"></div>' + esc(place) + "<br><br><br>Date</div></div></div>" : "") +
      '<div class="foot">' + esc(b.legal) + " \u00b7 " + esc(String(b.addr).replace("\n", " \u00b7 ")) + " \u00b7 " + esc(b.phone) + " \u00b7 " + esc(b.web) + "</div></div>";
  }

  function render() { controls(); paper(); signStatus(); }

  function paper() {
    var d = S.doc, stage = $("#stage");
    $("#rawbox").innerHTML = "";
    if (!d) {
      stage.innerHTML = '<div class="blank" style="width:100%"><h2>' + (S.loading ? "Pulling it from Aspire…" : "Enter a number to start") + "</h2><p>" +
        (S.type === "invoice" ? "Type the invoice number from Aspire and press Load." : S.type === "changeorder" ? "Type the change order\u2019s opportunity number from Aspire and press Load. If Aspire doesn\u2019t link it to the original job, add that job\u2019s number too." : "Type the proposal (opportunity) number from Aspire and press Load.") + "</p></div>";
      $("#summary").textContent = ""; fit(); return;
    }
    var b = brandFor(d.branch), res = S.style === "res";
    stage.innerHTML = S.type === "invoice" ? invoicePage(d, b, res) : S.type === "changeorder" ? changeOrderPage(d, b, res) : proposalPages(d, b, res);
    $("#summary").textContent = (res ? "Residential " : "Corporate ") + ({ invoice: "invoice", proposal: "proposal", changeorder: "change order" }[S.type]) + " · " + b.name + " · " + (d.client.name || "");
    document.title = ({ invoice: "Invoice ", proposal: "Proposal ", changeorder: "Change Order " }[S.type]) + d.number + " · " + (d.client.name || "New Vista");
    // Pull the address blocks up into the header's left column, and the number/date under the logo.
    Array.prototype.forEach.call(stage.querySelectorAll(".page"), function (pg) {
      var top = pg.querySelector(".pg-top"); if (!top) return;
      var brand = top.querySelector(".brand"), from = top.querySelector(".from"), row = top.nextElementSibling, grid = pg.querySelector(".grid2");
      if (row && !row.classList.contains("grid2") && row.querySelector(".meta")) { brand.appendChild(row.querySelector(".meta")); row.remove(); }
      var left = document.createElement("div"); left.className = "lcol";
      top.insertBefore(left, top.firstChild); left.appendChild(from); if (grid) left.appendChild(grid);
    });
    fit();
  }

  function fit() {
    var sc = $("#scaler"), st = $("#stage"); if (!sc || !st) return;
    if (!S.doc) { st.style.transform = "none"; st.style.width = "100%"; sc.style.height = "auto"; return; }
    var k = Math.min(1, sc.clientWidth / 816);
    st.style.width = "816px"; st.style.transform = "scale(" + k + ")"; sc.style.height = st.scrollHeight * k + "px";
  }

  // ---------- email ----------
  function docName() {
    var d = S.doc, label = { invoice: "Invoice", proposal: "Proposal", changeorder: "Change Order" }[S.type];
    return label + " " + d.number + (d.title ? " - " + d.title : d.client && d.client.name ? " - " + d.client.name : "");
  }
  // Renders the pages at full size off screen and turns them into a letter-size PDF (base64). See assets/docpdf.js.
  async function makePdf() { return (await DocPdf.make($("#stage"), docName() + ".pdf")).split(",")[1]; }
  function defaultMessage(online) {
    var d = S.doc, first = (d.bill && d.bill[0] ? String(d.bill[0]).split(" ")[0] : "") || "there";
    if (online && S.type === "changeorder") return "Hi " + first + ",\n\nHere is change order #" + d.number + " for your project. A PDF copy is attached. When you\u2019re ready, use the button below to review and sign it online. It takes about a minute.\n\nAny questions, just reply.";
    if (online) return "Hi " + first + ",\n\nHere is your proposal for " + (d.title || "your project") + ". A PDF copy is attached. Take your time with it. When you\u2019re ready, use the button below to review and sign it online. It takes about a minute.\n\nAny questions, just reply.";
    if (S.type === "invoice") return "Hi " + first + ",\n\nAttached is invoice #" + d.number + ". Questions about it? Just reply to this email.\n\nThank you.";
    if (S.type === "changeorder") return "Hi " + first + ",\n\nAttached is change order #" + d.number + " for your project. Take a look, sign where marked, and send it back when you\u2019re ready.\n\nAny questions, just reply.";
    return "Hi " + first + ",\n\nAttached is your proposal for " + (d.title || "your project") + ". Take your time with it. When you\u2019re ready, sign the last page and send it back, or reply with any questions.\n\nLooking forward to it.";
  }
  function openEmail() {
    var d = S.doc, b = brandFor(d.branch);
    var dlg = document.createElement("dialog"); dlg.className = "wd";
    dlg.innerHTML = '<form method="dialog" class="card" style="box-shadow:none;border:0"><div class="cardh"><h2>Email ' + esc(docName()) + '</h2><button class="btn small quiet" value="cancel">Close</button></div><div class="cardb">' +
      '<div class="fld"><label for="m-to">To</label><input id="m-to" type="text" inputmode="email" autocomplete="off" value="' + esc(d.contact && d.contact.email || "") + '" placeholder="client@example.com"><p class="help">Separate more than one address with commas.</p></div>' +
      '<div class="fld"><label for="m-cc">Cc (optional)</label><input id="m-cc" type="text" inputmode="email" autocomplete="off"></div>' +
      '<div class="fld"><label for="m-sub">Subject</label><input id="m-sub" type="text" value="' + esc(docName() + " \u00b7 " + b.name) + '"></div>' +
      (signable() ? '<label class="chk"><input type="checkbox" id="m-sign" checked> <span><b>Include a Review &amp; sign button</b><small>The client signs online. You and ' + esc(alertNames()) + ' get an email with the signed copy.</small></span></label>' : "") +
      '<div class="fld"><label for="m-msg">Message</label><textarea id="m-msg" rows="7">' + esc(defaultMessage(signable())) + '</textarea><p class="help">Your name, title and phone are added below it. The PDF is attached exactly as you see it.</p></div>' +
      '<div class="bad" id="m-bad" hidden role="alert"></div>' +
      '<div style="display:flex;gap:10px;align-items:center"><button class="btn warm" type="button" id="m-send">Send</button><span class="note" id="m-status"></span></div></div></form>';
    document.body.appendChild(dlg);
    var bad = $("#m-bad", dlg), st = $("#m-status", dlg), go = $("#m-send", dlg), sg = $("#m-sign", dlg);
    if (sg) sg.onchange = function () {
      var m = $("#m-msg", dlg);
      if (m.value === defaultMessage(!sg.checked)) m.value = defaultMessage(sg.checked);
    };
    go.onclick = async function () {
      bad.hidden = true;
      var to = $("#m-to", dlg).value.trim();
      if (!to) { bad.textContent = "Add the client's email address."; bad.hidden = false; return; }
      go.disabled = true; st.textContent = "Making the PDF\u2026";
      try {
        var pdf = await makePdf();
        st.textContent = "Sending\u2026";
        var online = sg && sg.checked ? await snapshot() : undefined;
        var r = await NV.fn("doc-send", { to: to, cc: $("#m-cc", dlg).value, subject: $("#m-sub", dlg).value, message: $("#m-msg", dlg).value, filename: docName() + ".pdf", pdf: pdf, kind: S.type, number: d.number, brand: { name: b.name, legal: b.legal, phone: b.phone, web: b.web, logo: b.logo, color: b.color }, sign: online });
        dlg.close(); NV.toast("Sent to " + r.to.join(", ") + ". A copy is in your inbox." + (r.signUrl ? " We\u2019ll email you when it\u2019s signed." : ""));
        if (r.signUrl) { await loadSign(); signStatus(); }
      } catch (e) { bad.textContent = e.message; bad.hidden = false; st.textContent = ""; go.disabled = false; }
    };
    dlg.addEventListener("close", function () { dlg.remove(); });
    dlg.showModal();
    setTimeout(function () { var t = $("#m-to", dlg); (t.value ? $("#m-msg", dlg) : t).focus(); }, 0);
  }

  // The locked copy the client signs: the pages exactly as shown, plus the page styles.
  var cssText = null;
  async function snapshot() {
    var d = S.doc;
    if (cssText === null) {
      var link = document.querySelector('link[href*="builder.css"]');
      cssText = await (await fetch(link.href)).text();
    }
    var opt = S.type === "proposal" && S.on.optional ? d.services.filter(function (x) { return x.optional; }).map(function (x) { return { id: String(x.id), name: x.name, amount: x.amount }; }) : [];
    return { html: $("#stage").innerHTML, css: cssText, optional: opt, base_total: d.total, title: d.title || "", client_name: d.client.name || (d.bill && d.bill[0]) || "", opportunity_id: d.id };
  }
  function alertNames() {
    var names = signAlerts.map(function (e) { var s = staff.find(function (x) { return String(x.email).toLowerCase() === e; }); return s ? s.name.split(" ")[0] : e; });
    return names.length ? names.join(", ") : "the office";
  }

  // ---------- settings (admins) ----------
  function openWording() {
    var dlg = document.createElement("dialog"); dlg.className = "wd";
    dlg.innerHTML = '<form method="dialog" class="card" style="box-shadow:none;border:0"><div class="cardh"><h2>Document settings</h2><button class="btn small quiet" value="cancel">Close</button></div><div class="cardb">' +
      '<div class="fld"><label for="w-intro">Intro</label><textarea id="w-intro"></textarea></div>' +
      '<div class="fld"><label for="w-co">Change order approval</label><textarea id="w-co"></textarea></div>' +
      '<div class="fld"><label for="w-terms">Proposal terms &amp; conditions</label><textarea id="w-terms"></textarea><p class="help">Start a line with “## ” for a heading or “- ” for a bullet. Wrap words in **double stars** to make them bold. A blank line starts a new paragraph.</p></div>' +
      '<div class="fld"><label for="w-alerts">Who hears when a client signs</label><input id="w-alerts" type="text" inputmode="email" autocomplete="off"><p class="help">The rep who sent it always gets an email. Add anyone else here, separated by commas.</p></div>' +
      '<div><button class="btn go" type="button" id="w-save">Save settings</button></div></div></form>';
    document.body.appendChild(dlg);
    $("#w-alerts", dlg).value = signAlerts.join(", ");
    $("#w-intro", dlg).value = intro; $("#w-terms", dlg).value = terms; $("#w-co", dlg).value = coText;
    $("#w-save", dlg).onclick = async function () {
      var al = $("#w-alerts", dlg).value.split(/[,;\s]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
      var badA = al.filter(function (x) { return !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x); });
      if (badA.length) return NV.toast("Check this email address: " + badA[0]);
      var a = await sb.from("app_settings").upsert([{ key: "doc_sign_alerts", value: al, updated_at: new Date().toISOString() }, { key: "doc_intro", value: $("#w-intro", dlg).value, updated_at: new Date().toISOString() }, { key: "doc_terms", value: $("#w-terms", dlg).value, updated_at: new Date().toISOString() }, { key: "doc_co_terms", value: $("#w-co", dlg).value, updated_at: new Date().toISOString() }]);
      if (a.error) return NV.toast("Couldn't save: " + a.error.message);
      signAlerts = al; intro = $("#w-intro", dlg).value; terms = $("#w-terms", dlg).value; coText = $("#w-co", dlg).value; dlg.close(); render(); NV.toast("Saved. Every new document uses it now.");
    };
    dlg.addEventListener("close", function () { dlg.remove(); });
    dlg.showModal();
  }

  start();
})();
