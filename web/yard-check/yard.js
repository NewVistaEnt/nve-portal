// Yard Check: step 1, rate each household's yard from the air; step 2, build the printer's mail list.
// Household data lives in Supabase (yard_households), readable only by staff with Yard Check access.
(function () {
  var $ = NV.$, $$ = NV.$$, esc = NV.esc, sb = NV.sb, app = $("#app");
  var LET = { O: "New Owner", S: "Settling In", N: "Neighbor", C: "Core" }, LDIG = { O: 1, S: 2, N: 3, C: 4 };
  var FLAGS = [["lawn", "Mostly lawn"], ["dated", "Dated or overgrown"], ["pool", "Pool"], ["patio", "Big patio / outdoor living"], ["trees", "Heavily wooded"], ["steep", "Steep or tricky lot"]];
  var LST = { sale: "For sale", pending: "Pending / contingent" };
  var RATE = [["good", "Good prospect"], ["mid", "Mid prospect"], ["low", "Low prospect"], ["unsure", "Can't tell"]];
  var me = null, drops = [], cur = null, H = [], R = {}, filter = "todo", shown = 40, timers = {}, loaded = false;

  function el(t, a) {
    var e = document.createElement(t), k;
    for (k in (a || {})) { if (k === "class") e.className = a[k]; else if (k === "text") e.textContent = a[k]; else e.setAttribute(k, a[k]); }
    for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c == null) continue; [].concat(c).forEach(function (x) { if (x != null) e.append(x.nodeType ? x : document.createTextNode(String(x))); }); }
    return e;
  }
  var k$ = function (n) { return "$" + Math.round((n || 0) / 1000).toLocaleString() + "K"; };
  var code = function (h) { return h.drop_no * 100 + LDIG[h.letter]; };
  var view = function () { return location.hash === "#build" ? "build" : "check"; };
  var rev = function (id) { return R[id] || {}; };
  var AER = { D: "looks done", O: "opportunity", U: "can't tell" }, AER_ORDER = { D: 0, U: 1, "": 2, O: 3 };
  var verdict = function (id) { return rev(id).verdict || ""; };
  var cls = function (r) { return "yc-card" + (r.verdict ? " v-" + r.verdict : "") + (r.listing ? " listed" : ""); };

  function shell() {
    app.innerHTML =
      '<header class="top"><div class="wrap">' +
      '<img src="../assets/logo/nv-horizontal-reverse.svg" alt="New Vista"><span class="ttl">Yard Check</span>' +
      '<label class="drop" for="drop">Drop <select id="drop"></select></label>' +
      '<nav class="yc-steps" aria-label="Steps"><a href="#check" data-v="check">1 · Check yards</a><a href="#build" data-v="build">2 · Build mail list</a></nav>' +
      '<div class="right"><div class="yc-prog"><span id="progtxt"></span><div class="bar"><i id="progbar"></i></div></div></div>' +
      "</div></header>" +
      '<main class="wrap yc">' +
      '<section id="v-check" class="yc-sec"><div class="yc-intro"><h1 id="title"></h1>' +
      "<p>Open the aerial view, tick what you see, then rate it. About 30 seconds a house. <b>Good</b> and <b>Mid</b> get the book. <b>Low</b> means the yard already looks done, so the book goes to someone else. Mark houses <b>for sale or pending</b> and they wait for the new owner. <b>Bench</b> houses are next in line to fill open spots; check them if the drop has Lows. Control households (no book) get checked too, so both groups stay comparable. The <b>Aerial</b> tag is a first read from state aerial photos: houses that look done come first, so check those closely; ones that look like an opportunity usually just need a quick glance.</p>" +
      '<div class="yc-tally" id="tally"></div></div>' +
      '<div class="yc-chips" role="group" aria-label="Show">' +
      [["todo", "Not checked yet"], ["all", "All"], ["good", "Good"], ["mid", "Mid"], ["low", "Low"], ["unsure", "Can't tell"], ["listed", "For sale / pending"], ["bench", "Bench"], ["aD", "Aerial: looks done"], ["aU", "Aerial: can't tell"], ["aO", "Aerial: opportunity"]]
        .map(function (c) { return '<button type="button" data-f="' + c[0] + '" aria-pressed="' + (c[0] === "todo") + '">' + c[1] + "</button>"; }).join("") +
      '</div><p class="yc-status" id="status" role="status"></p><div class="yc-list" id="list"></div>' +
      '<button class="btn" id="more" type="button" hidden style="align-self:center">Show 40 more</button></section>' +
      '<section id="v-build" class="yc-sec" hidden><div class="yc-intro"><h1 id="btitle"></h1>' +
      "<p>Good, Mid and unchecked households stay. Low and for-sale houses come out, and the best-rated bench households take their spots. The Excel has one tab per mailer, each with its cover letter, code, QR file, quantity and the addresses that get it, plus an order summary. The control group is never in it.</p></div>" +
      '<div class="yc-sum" id="bsum"></div><div id="bwarn"></div>' +
      '<div class="yc-panel"><h2>Print summary</h2><div class="yc-tbl"><table><thead><tr><th>Mailer</th><th>Book code</th><th>QR file</th><th class="r">Books</th></tr></thead><tbody id="bprint"></tbody></table></div>' +
      '<button class="btn yc-download" id="dl" type="button">Download printer Excel</button><p class="yc-saved" id="dlmsg" role="status"></p></div>' +
      '<div class="yc-panel"><h2>Changes from the original list</h2><div class="yc-tbl"><table><thead><tr><th>Change</th><th>Address</th><th>Community</th><th>Letter</th><th class="r">Score</th></tr></thead><tbody id="bchg"></tbody></table></div></div>' +
      '<div class="yc-panel"><h2>Waiting on a sale</h2><p style="margin:0;color:var(--dim);font-size:14px">Not mailed in this drop. When the county records the sale, the house comes back as a New Owner on the monthly re-run.</p>' +
      '<div class="yc-tbl"><table><thead><tr><th>Address</th><th>Community</th><th>Status</th><th>Marked</th></tr></thead><tbody id="bhold"></tbody></table></div></div>' +
      "</section></main>";
    drops.forEach(function (d) { $("#drop").append(el("option", { value: d.drop_no, text: d.drop_no + " (" + d.books + " books)" })); });
    $("#drop").value = cur;
    $("#drop").addEventListener("change", function () { cur = +this.value; try { localStorage.setItem("yc-drop", cur); } catch (e) { /* storage off */ } shown = 40; load(); });
    $$(".yc-chips button").forEach(function (b) { b.addEventListener("click", function () { filter = b.dataset.f; shown = 40; $$(".yc-chips button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); render(); }); });
    $("#more").addEventListener("click", function () { shown += 40; render(); });
    $("#dl").addEventListener("click", download);
    addEventListener("hashchange", render);
  }

  async function load() {
    loaded = false; H = []; R = {}; render();
    var a = await sb.from("yard_households").select("*").eq("drop_no", cur).order("role", { ascending: true }).order("score", { ascending: false });
    var b = await sb.from("yard_reviews").select("*").eq("drop_no", cur);
    if (a.error || b.error) { $("#status").textContent = "Couldn't load this drop. Check your connection and reload."; return; }
    var order = { 1: 0, 0: 1, 2: 2 };
    H = a.data.sort(function (x, y) { return order[x.role] - order[y.role] || y.score - x.score; });
    b.data.forEach(function (r) { R[r.household_id] = r; });
    loaded = true; $("#status").textContent = ""; render();
  }
  async function refreshReviews() {
    if (!loaded || document.hidden) return;
    var b = await sb.from("yard_reviews").select("*").eq("drop_no", cur);
    if (b.error) return;
    var next = {}; b.data.forEach(function (r) { next[r.household_id] = r; }); R = next; render();
  }

  function save(h, r, msg) {
    clearTimeout(timers[h.id]); msg.textContent = "Saving…";
    timers[h.id] = setTimeout(async function () {
      var row = { household_id: h.id, drop_no: h.drop_no, flags: r.flags || {}, verdict: r.verdict || "", listing: r.listing || "",
        listed_on: r.listing ? (r.listed_on || new Date().toLocaleDateString("en-CA")) : null, note: r.note || "", by_staff: me.id, updated_at: new Date().toISOString() };
      var x = await sb.from("yard_reviews").upsert(row);
      if (x.error) { msg.textContent = "Couldn't save. Try again."; return; }
      R[h.id] = row; msg.textContent = "Saved";
      if (["TEXTAREA", "INPUT"].indexOf((document.activeElement || {}).tagName) < 0) updateCounts();
    }, 450);
  }

  function links(h) {
    var q = encodeURIComponent(h.site + ", " + h.community + ", OH " + h.zip);
    var z = (h.site + " " + h.community + " OH " + h.zip).replace(/\s+/g, "-");
    return el("div", { class: "yc-links" },
      el("a", { href: "https://earth.google.com/web/search/" + q, target: "_blank", rel: "noopener" }, "Aerial (Earth)"),
      el("a", { href: "https://www.google.com/maps/search/?api=1&query=" + q, target: "_blank", rel: "noopener" }, "Google Maps"),
      el("a", { href: "https://www.zillow.com/homes/" + encodeURIComponent(z) + "_rb/", target: "_blank", rel: "noopener" }, "Listing photos"));
  }

  function card(h) {
    var s = rev(h.id), r = { flags: Object.assign({}, s.flags || {}), verdict: s.verdict || "", listing: s.listing || "", listed_on: s.listed_on, note: s.note || "" };
    var c = el("article", { class: cls(r), "aria-label": h.site }), msg = el("p", { class: "yc-saved" });
    var tags = el("div", { class: "yc-tags" },
      r.listing ? el("span", { class: "yc-tag sale", text: LST[r.listing] + ": hold for new owner" }) : null,
      h.role === 2 ? el("span", { class: "yc-tag bench", text: "Bench, next in line" }) : null,
      h.role === 0 ? el("span", { class: "yc-tag ctrl", text: "Control, no book" }) : null,
      AER[h.aerial] ? el("span", { class: "yc-tag aer-" + h.aerial, text: "Aerial: " + AER[h.aerial] }) : null,
      el("span", { class: "yc-tag let", text: LET[h.letter] }),
      h.near_street ? el("span", { class: "yc-tag", text: "Near our job on " + h.near_street }) : null);
    var meta = el("div", { class: "yc-meta" }, el("span", { text: h.community }), el("span", { text: "Value " + k$(h.value) }), el("span", { text: "Est. project " + k$(h.est_project) }),
      h.sqft ? el("span", { text: h.sqft.toLocaleString() + " sq ft" }) : null, h.built ? el("span", { text: "Built " + h.built }) : null);
    var flags = el("div", { class: "yc-flags" });
    FLAGS.forEach(function (f) {
      var id = "f-" + h.id + "-" + f[0], i = el("input", { type: "checkbox", id: id }); i.checked = !!r.flags[f[0]];
      i.addEventListener("change", function () { r.flags[f[0]] = i.checked; save(h, r, msg); });
      flags.append(el("label", { for: id }, i, f[1]));
    });
    var vb = el("div", { class: "yc-v", role: "group", "aria-label": "Rating" });
    RATE.forEach(function (v) {
      var b = el("button", { type: "button", "data-k": v[0], "aria-pressed": String(r.verdict === v[0]), text: v[1] });
      b.addEventListener("click", function () { r.verdict = r.verdict === v[0] ? "" : v[0]; $$("button", vb).forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.k === r.verdict)); }); c.className = cls(r); save(h, r, msg); });
      vb.append(b);
    });
    var lb = el("div", { class: "yc-lst", role: "group", "aria-label": "Listing status" }, el("span", { text: "On the market?" }));
    Object.keys(LST).forEach(function (k) {
      var b = el("button", { type: "button", "data-k": k, "aria-pressed": String(r.listing === k), text: LST[k] });
      b.addEventListener("click", function () { r.listing = r.listing === k ? "" : k; $$("button", lb).forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.k === r.listing)); }); c.className = cls(r); save(h, r, msg); });
      lb.append(b);
    });
    var note = el("textarea", { id: "n-" + h.id, placeholder: "Anything worth telling sales (optional)", "aria-label": "Note for " + h.site }); note.value = r.note;
    note.addEventListener("input", function () { r.note = note.value; save(h, r, msg); });
    c.append(el("div", { class: "yc-col" }, el("div", { class: "yc-addr", text: h.site }), meta, tags, links(h)), el("div", { class: "yc-col" }, flags, vb, lb, note, msg));
    return c;
  }

  function updateCounts() {
    var hs = H.filter(function (h) { return h.role !== 2; });
    var done = hs.filter(function (h) { return verdict(h.id) || rev(h.id).listing; }).length;
    $("#progtxt").textContent = loaded ? done + " of " + hs.length + " checked" : "";
    $("#progbar").style.width = (hs.length ? done / hs.length * 100 : 0) + "%";
    var cnt = function (k) { return hs.filter(function (h) { return verdict(h.id) === k; }).length; };
    var books = hs.filter(function (h) { return h.role === 1; }).length;
    var t = $("#tally"); if (!t) return; t.replaceChildren();
    [[books, "get the book"], [hs.length - books, "control"], [H.length - hs.length, "bench"], [cnt("good"), "good"], [cnt("mid"), "mid"], [cnt("low"), "low"], [cnt("unsure"), "can't tell"],
      [H.filter(function (h) { return rev(h.id).listing; }).length, "for sale / pending"]].forEach(function (p) { t.append(el("span", {}, el("b", { text: p[0] }), " " + p[1])); });
  }

  function render() {
    var v = view();
    $("#v-check").hidden = v !== "check"; $("#v-build").hidden = v !== "build";
    $$(".yc-steps a").forEach(function (a) { if (a.dataset.v === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    updateCounts();
    if (v === "build") return renderBuild();
    var list = $("#list");
    if (document.activeElement && list.contains(document.activeElement) && ["TEXTAREA", "INPUT"].indexOf(document.activeElement.tagName) >= 0) return;
    $("#title").textContent = "Drop " + cur + ": look at the yard before the book goes out.";
    list.replaceChildren();
    if (!loaded) { list.append(el("div", { class: "yc-empty", text: "Loading this drop…" })); $("#more").hidden = true; return; }
    var f = H.filter(function (h) {
      var r = rev(h.id);
      if (filter === "bench") return h.role === 2;
      if (filter === "all") return true;
      if (filter === "todo") return h.role !== 2 && !(r.verdict || r.listing);
      if (filter === "listed") return !!r.listing;
      if (filter.charAt(0) === "a") return h.role !== 2 && h.aerial === filter.charAt(1);
      return r.verdict === filter;
    });
    if (filter === "todo") f.sort(function (a, b) { var o = function (h) { var v = AER_ORDER[h.aerial || ""]; return v === undefined ? 2 : v; }; return o(a) - o(b); });
    if (!f.length) { list.append(el("div", { class: "yc-empty", text: filter === "todo" ? "Every house in Drop " + cur + " has been checked. Head to step 2 to build the mail list." : "Nothing here yet." })); $("#more").hidden = true; return; }
    f.slice(0, shown).forEach(function (h) { list.append(card(h)); });
    $("#more").hidden = f.length <= shown;
  }

  /* ---------- step 2 ---------- */
  function buildList() {
    var out = function (h) { var r = rev(h.id); return r.verdict === "low" || !!r.listing; };
    var orig = H.filter(function (h) { return h.role === 1; });
    var target = orig.length;
    var kept = orig.filter(function (h) { return !out(h); }), removed = orig.filter(out);
    var need = target - kept.length;
    var rank = function (h) { var v = verdict(h.id); return v === "good" ? 0 : v === "mid" ? 1 : v === "unsure" ? 2 : 3; };
    var bench = H.filter(function (h) { return h.role === 2 && !out(h); }).sort(function (a, b) { return rank(a) - rank(b) || b.score - a.score; });
    var added = bench.slice(0, Math.max(0, need));
    var final = kept.concat(added).sort(function (a, b) { return LDIG[a.letter] - LDIG[b.letter] || String(a.mail_zip).localeCompare(String(b.mail_zip)) || a.site.localeCompare(b.site); });
    return {
      target: target, final: final, removed: removed, added: added,
      held: H.filter(function (h) { return rev(h.id).listing; }),
      unchecked: orig.filter(function (h) { return !verdict(h.id) && !rev(h.id).listing; }).length,
      addedUnchecked: added.filter(function (h) { return !verdict(h.id); }).length,
      short: Math.max(0, need - added.length),
    };
  }
  function mailers(final) {
    return ["O", "S", "N", "C"].map(function (k) { return [k, final.filter(function (h) { return h.letter === k; })]; }).filter(function (g) { return g[1].length; });
  }

  function renderBuild() {
    $("#btitle").textContent = "Drop " + cur + ": build the mail list.";
    if (!loaded) return;
    var b = buildList(), s = $("#bsum");
    s.replaceChildren();
    [[b.final.length, "books in this drop (target " + b.target + ")"], [b.final.length - b.added.length, "from the original list"], [b.removed.length, "taken out: Low or for sale"], [b.added.length, "filled from the bench"], [b.held.length, "waiting on a sale"]]
      .forEach(function (p) { s.append(el("div", {}, el("b", { text: p[0] }), el("span", { text: p[1] }))); });
    var w = $("#bwarn"), m = []; w.replaceChildren();
    if (b.unchecked) m.push(b.unchecked + " household" + (b.unchecked === 1 ? "" : "s") + " on the original list haven't been checked. They stay in the mailing unless you rate them Low.");
    if (b.addedUnchecked) m.push(b.addedUnchecked + " bench household" + (b.addedUnchecked === 1 ? " was" : "s were") + " added without a check. Rate them in step 1 if you want to be sure.");
    if (b.short) m.push("The bench ran out, so this drop is " + b.short + " short of " + b.target + ". Order the full 250 and keep the extras, or pull spares from a neighboring drop.");
    if (m.length) w.append(el("div", { class: "yc-warn" }, m.map(function (t) { return el("p", { text: t }); })));
    var pt = $("#bprint"); pt.replaceChildren();
    mailers(b.final).forEach(function (g, i) { var c = cur * 100 + LDIG[g[0]]; pt.append(el("tr", {}, el("td", { text: "Mailer " + (i + 1) + ": " + LET[g[0]] + " letter" }), el("td", { text: c }), el("td", { text: "NV-book-" + c + ".png" }), el("td", { class: "r", text: g[1].length }))); });
    pt.append(el("tr", {}, el("td", {}, el("b", { text: "Total" })), el("td"), el("td"), el("td", { class: "r" }, el("b", { text: b.final.length }))));
    var ch = $("#bchg"); ch.replaceChildren();
    var rows = b.removed.map(function (h) { return ["Out: " + (rev(h.id).listing ? LST[rev(h.id).listing] : "Low prospect"), h]; })
      .concat(b.added.map(function (h) { return ["In: from the bench" + (verdict(h.id) ? "" : " (unchecked)"), h]; }));
    if (!rows.length) ch.append(el("tr", {}, el("td", { colspan: 5, text: "No changes. The original list goes out as is." })));
    rows.forEach(function (x) { var h = x[1]; ch.append(el("tr", {}, el("td", { text: x[0] }), el("td", { text: h.site }), el("td", { text: h.community }), el("td", { text: LET[h.letter] }), el("td", { class: "r", text: h.score }))); });
    var hd = $("#bhold"); hd.replaceChildren();
    if (!b.held.length) hd.append(el("tr", {}, el("td", { colspan: 4, text: "None in this drop." })));
    b.held.forEach(function (h) { var r = rev(h.id); hd.append(el("tr", {}, el("td", { text: h.site }), el("td", { text: h.community }), el("td", { text: LST[r.listing] }), el("td", { text: r.listed_on || "" }))); });
    $("#dl").disabled = !b.final.length;
  }

  async function download() {
    var msg = $("#dlmsg"); msg.textContent = "";
    if (!window.XLSX) { msg.textContent = "The spreadsheet tool didn't load. Reload the page and try again."; return; }
    var b = buildList(), groups = mailers(b.final), n = groups.length, wb = XLSX.utils.book_new(), sum = [];
    groups.forEach(function (g, i) {
      var k = g[0], hs = g[1], c = cur * 100 + LDIG[k], nb = k === "N";
      var head = [["New Vista book, Drop " + cur + " — Mailer " + (i + 1) + " of " + n], [], ["Cover letter", LET[k] + " letter"], ["Code printed on the letter", c], ["QR code file", "NV-book-" + c + ".png"], ["Quantity", hs.length],
        nb ? ["Personalize", "Each letter names the street in the last column"] : [], []];
      var cols = ["#", "Name", "Address", "City", "State", "ZIP"].concat(nb ? ["Street to name in letter"] : []);
      var rows = hs.map(function (h, j) { return [j + 1, h.mail_name, h.mail_street, h.mail_city, h.mail_state || "OH", h.mail_zip].concat(nb ? [h.near_street || ""] : []); });
      var ws = XLSX.utils.aoa_to_sheet(head.concat([cols], rows));
      ws["!cols"] = [{ wch: 26 }, { wch: 38 }, { wch: 32 }, { wch: 18 }, { wch: 6 }, { wch: 8 }, { wch: 26 }];
      ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: head.length, c: 0 }, e: { r: head.length + rows.length, c: cols.length - 1 } }) };
      XLSX.utils.book_append_sheet(wb, ws, "Mailer " + (i + 1) + " - " + LET[k]);
      sum.push(["Mailer " + (i + 1), LET[k] + " letter", c, "NV-book-" + c + ".png", hs.length]);
    });
    var ws0 = XLSX.utils.aoa_to_sheet([["New Vista book, Drop " + cur + " — order summary"], [], ["Mailer", "Cover letter", "Code on letter", "QR code file", "Quantity"]]
      .concat(sum, [["Total", "", "", "", b.final.length]], [[], ["Every book is the same. Only the cover letter, its code and its QR change by mailer. Each tab lists who gets that mailer."]]));
    ws0["!cols"] = [{ wch: 12 }, { wch: 22 }, { wch: 14 }, { wch: 20 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws0, "Order summary");
    var name = "New Vista Drop " + String(cur).padStart(2, "0") + " - mail list " + new Date().toLocaleDateString("en-CA") + ".xlsx";
    var blob = new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    var a = el("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    msg.textContent = "Downloaded " + name + ".";
    var ids = function (l) { return l.map(function (h) { return h.id; }); };
    var x = await sb.from("yard_mailings").insert({ drop_no: cur, by_staff: me.id, book_count: b.final.length, mailed: ids(b.final), removed: ids(b.removed), added: ids(b.added), held: ids(b.held) });
    if (x.error) msg.textContent += " The record of who was mailed didn't save, so download it again before sending.";
  }

  /* ---------- boot ---------- */
  (async function () {
    var s = await NV.session({ el: app, title: "Yard Check", text: "Sign in with your New Vista email to rate yards and build mail lists." });
    var email = (s.user && s.user.email || "").toLowerCase();
    var st = await sb.from("staff").select("id,name,role").ilike("email", email).eq("active", true).maybeSingle();
    var ok = await sb.rpc("can_yard");
    if (!st.data || !ok.data) {
      app.innerHTML = '<div class="wrap yc"><div class="yc-empty"><h1>Yard Check isn’t turned on for you yet.</h1><p>Ask Jeremy or Jana to give ' + esc(email) + " Yard Check access.</p></div></div>";
      return;
    }
    me = st.data;
    var d = await sb.rpc("yard_drops");
    drops = (d.data || []).map(function (x) { return { drop_no: x.drop_no, books: x.books }; });
    if (!drops.length) { app.innerHTML = '<div class="wrap yc"><div class="yc-empty">No households have been imported yet. See YARD-CHECK.md.</div></div>'; return; }
    var saved = null; try { saved = +localStorage.getItem("yc-drop"); } catch (e) { /* storage off */ }
    cur = drops.some(function (x) { return x.drop_no === saved; }) ? saved : drops[0].drop_no;
    shell(); load();
    setInterval(refreshReviews, 30000);
  })();
})();
