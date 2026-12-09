// Client signing page for proposals and change orders sent from the Document Builder.
// The link carries a secret token (?t=...). The document shown is the locked copy saved when it was sent.
(function () {
  "use strict";
  var C = window.NV_CONFIG || {};
  var app = document.getElementById("app");
  var token = new URLSearchParams(location.search).get("t") || "";
  var D = null, mode = "draw", drawn = false, chosen = {}, original = "";

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var money = function (x) { return (Number(x) || 0).toLocaleString("en-US", { style: "currency", currency: "USD" }); };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var kindName = function () { return D.kind === "changeorder" ? "change order" : "proposal"; };
  var docName = function () { return (D.kind === "changeorder" ? "Change Order " : "Proposal ") + D.number + (D.title ? " - " + D.title : ""); };
  var longDate = function (x) { return new Date(x).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }); };

  async function call(body) {
    var r = await fetch(C.supabaseUrl + "/functions/v1/doc-sign", {
      method: "POST",
      headers: { apikey: C.supabaseAnonKey, Authorization: "Bearer " + C.supabaseAnonKey, "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ t: token }, body)),
    });
    var j = {}; try { j = await r.json(); } catch (e) { /* no body */ }
    if (!r.ok) { var err = new Error(j.error || "Something went wrong. Please try again."); err.status = r.status; throw err; }
    return j;
  }

  function logo() {
    var b = D && D.brand || {};
    return b.logo ? '<img src="../' + esc(String(b.logo).replace(/^\/+/, "").replace(/\.svg$/, ".png")) + '" alt="' + esc(b.name || "") + '">' : "";
  }
  function message(title, text) {
    app.innerHTML = '<div class="sg-msg">' + (D ? '<div class="sg-msglogo">' + logo() + "</div>" : "") + "<h1>" + esc(title) + "</h1><p>" + text + "</p></div>";
  }

  async function start() {
    if (!token) return message("This link is incomplete", "Open the Review &amp; sign button in your email again, or copy the whole link into your browser.");
    try { D = await call({ action: "view" }); }
    catch (e) { return message("We couldn’t open this document", esc(e.message)); }
    document.title = "Review & sign · " + docName();
    var b = D.brand || {};
    if (D.status === "void") {
      return message("There’s a newer version", "This " + kindName() + " was updated and sent again. Please use the link in the most recent email from " + esc(D.from || b.name) + "." + (b.phone ? " Questions? Call " + esc(b.phone) + "." : ""));
    }
    page();
  }

  // ---------- layout ----------
  function page() {
    var b = D.brand || {}, opt = D.optional || [];
    document.documentElement.style.setProperty("--brand", /^#[0-9a-f]{6}$/i.test(b.color || "") ? b.color : "#2F3F31");
    app.innerHTML =
      '<header class="sg-top"><div class="sg-wrap">' + logo() + '<span class="sg-from">From ' + esc(D.from || b.name || "") + "</span></div></header>" +
      '<main class="sg-wrap sg-main">' +
      '<div class="sg-intro"><p class="sg-cap">Review &amp; sign</p><h1>' + esc(docName()) + "</h1>" +
      (D.signed ? "" : "<p>Read it over below. When you’re ready, sign at the bottom. It takes about a minute.</p>") + "</div>" +
      (D.signed ? '<div class="sg-done" role="status"><b>Signed</b> by ' + esc(D.signed.name) + " on " + esc(longDate(D.signed.at)) + ". A copy was emailed to you. Need another? Reply to that email or call " + esc(b.phone || "our office") + ".</div>" : "") +
      '<style id="doccss"></style><div class="sg-viewer" id="viewer"><div class="stage" id="stage"></div></div>' +
      (D.signed ? "" : signPanel(opt)) +
      '<p class="sg-fine">' + esc(b.legal || b.name || "") + (b.phone ? " · " + esc(b.phone) : "") + (b.web ? " · " + esc(b.web) : "") + "<br>Reference " + esc(D.ref) + "</p>" +
      "</main>" +
      (D.signed ? "" : '<a class="sg-jump" href="#sign" id="jump">Ready to sign</a>');
    $("#doccss").textContent = D.css;
    var stage = $("#stage");
    stage.innerHTML = D.html;
    // Images point at the staff site's copy of the same files; use this site's copy.
    Array.prototype.forEach.call(stage.querySelectorAll("img"), function (im) {
      var src = im.getAttribute("src") || "", i = src.indexOf("assets/");
      if (i >= 0) im.setAttribute("src", "../" + src.slice(i));
    });
    original = stage.innerHTML;
    if (!D.signed) { wire(); markOptional(); }
    fit(); window.addEventListener("resize", fit);
    Array.prototype.forEach.call(stage.querySelectorAll("img"), function (im) { im.addEventListener("load", fit); });
    if (!D.signed && "IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { $("#jump").classList.toggle("hide", es[0].isIntersecting); }).observe($("#sign"));
    }
  }

  function signPanel(opt) {
    return '<section class="sg-panel" id="sign" aria-labelledby="sign-h"><h2 id="sign-h">Sign this ' + esc(kindName()) + "</h2>" +
      (opt.length ? '<fieldset class="sg-opt"><legend>Optional add-ons</legend><p class="sg-help">Not included in the price. Tick any you’d like to add.</p>' +
        opt.map(function (o) { return '<label class="sg-check"><input type="checkbox" data-opt="' + esc(o.id) + '"><span>' + esc(o.name) + "</span><b>" + money(o.amount) + "</b></label>"; }).join("") +
        '<div class="sg-total"><span>Your total</span><b id="total"></b></div><p class="sg-help" id="taxnote"></p></fieldset>' : "") +
      '<div class="sg-fld"><label for="sg-name">Full name</label><input id="sg-name" autocomplete="name" placeholder="First and last name"></div>' +
      '<div class="sg-fld"><label for="sg-email">Email for your copy</label><input id="sg-email" type="email" autocomplete="email" value="' + esc(D.email) + '"></div>' +
      '<div class="sg-fld"><div class="sg-sighead"><span class="sg-label" id="sig-l">Signature</span><div class="sg-tabs" role="tablist"><button type="button" role="tab" aria-selected="true" data-mode="draw">Draw</button><button type="button" role="tab" aria-selected="false" data-mode="type">Type</button></div></div>' +
      '<div class="sg-pad" id="pad-draw"><canvas id="pad" aria-labelledby="sig-l"></canvas><span class="sg-x">×</span><span class="sg-hint" id="hint">Sign here with your finger or mouse</span><button type="button" class="sg-clear" id="clear">Clear</button></div>' +
      '<div class="sg-pad typed" id="pad-type" hidden><input id="sg-typed" aria-labelledby="sig-l" autocomplete="off" placeholder="Type your name"></div></div>' +
      '<label class="sg-check sg-consent"><input type="checkbox" id="sg-consent"><span>' + esc(D.consent) + "</span></label>" +
      '<p class="sg-agree">By selecting <b>Sign</b>, I accept this ' + esc(kindName()) + ", including the scope, price and terms above.</p>" +
      '<div class="sg-bad" id="bad" role="alert" hidden></div>' +
      '<button class="sg-go" type="button" id="go">Sign</button><span class="sg-status" id="status" aria-live="polite"></span></section>';
  }

  function fit() {
    var v = $("#viewer"), st = $("#stage"); if (!v || !st) return;
    var k = Math.min(1, (v.clientWidth - 2) / 816);
    st.style.transform = "scale(" + k + ")"; v.style.height = Math.ceil(st.scrollHeight * k) + "px";
  }

  // ---------- add-ons ----------
  function chosenList() { return (D.optional || []).filter(function (o) { return chosen[o.id]; }); }
  function markOptional() {
    Array.prototype.forEach.call($("#stage").querySelectorAll(".initl[data-opt]"), function (p) {
      var on = chosen[p.getAttribute("data-opt")];
      p.classList.toggle("sg-added", !!on);
      p.textContent = on ? "✓ Added by the client" : "Not added";
    });
    var t = $("#total"); if (!t) return;
    var add = chosenList().reduce(function (a, o) { return a + (Number(o.amount) || 0); }, 0);
    t.textContent = money((Number(D.baseTotal) || 0) + add);
    $("#taxnote").textContent = add ? "Includes " + money(add) + " in add-ons. Sales tax on add-ons, if any, is added when we bill." : "";
  }

  // ---------- signature ----------
  var ctx, last = null;
  function padSize() {
    var c = $("#pad"), r = c.getBoundingClientRect(), k = window.devicePixelRatio || 1;
    var keep = drawn ? c.toDataURL() : null;
    c.width = Math.round(r.width * k); c.height = Math.round(r.height * k);
    ctx = c.getContext("2d"); ctx.scale(k, k);
    ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#14213d";
    if (keep) { var im = new Image(); im.onload = function () { ctx.drawImage(im, 0, 0, r.width, r.height); }; im.src = keep; }
  }
  function wire() {
    var c = $("#pad");
    padSize(); window.addEventListener("resize", padSize);
    var pt = function (e) { var r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener("pointerdown", function (e) { e.preventDefault(); c.setPointerCapture(e.pointerId); last = pt(e); ctx.beginPath(); ctx.arc(last.x, last.y, 1.1, 0, 7); ctx.fillStyle = "#14213d"; ctx.fill(); mark(); });
    c.addEventListener("pointermove", function (e) {
      if (!last) return; e.preventDefault();
      var p = pt(e), mid = { x: (last.x + p.x) / 2, y: (last.y + p.y) / 2 };
      ctx.beginPath(); ctx.moveTo(last.lastMid ? last.lastMid.x : last.x, last.lastMid ? last.lastMid.y : last.y); ctx.quadraticCurveTo(last.x, last.y, mid.x, mid.y); ctx.stroke();
      p.lastMid = mid; last = p;
    });
    var end = function () { last = null; };
    c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end); c.addEventListener("pointerleave", end);
    $("#clear").onclick = function () { var r = c.getBoundingClientRect(); ctx.clearRect(0, 0, r.width, r.height); drawn = false; $("#hint").hidden = false; };
    Array.prototype.forEach.call(document.querySelectorAll("[data-mode]"), function (b) {
      b.onclick = function () {
        mode = b.getAttribute("data-mode");
        document.querySelectorAll("[data-mode]").forEach(function (x) { x.setAttribute("aria-selected", String(x === b)); });
        $("#pad-draw").hidden = mode !== "draw"; $("#pad-type").hidden = mode !== "type";
        if (mode === "draw") padSize(); else { var t = $("#sg-typed"); if (!t.value) t.value = $("#sg-name").value; t.focus(); }
      };
    });
    $("#sg-name").addEventListener("input", function () { var t = $("#sg-typed"); if (t.dataset.touched !== "1") t.value = this.value; });
    $("#sg-typed").addEventListener("input", function () { this.dataset.touched = "1"; });
    Array.prototype.forEach.call(document.querySelectorAll("input[data-opt]"), function (x) {
      x.onchange = function () { chosen[x.getAttribute("data-opt")] = x.checked; markOptional(); fit(); };
    });
    $("#go").onclick = sign;
  }
  function mark() { drawn = true; $("#hint").hidden = true; }

  async function signaturePng() {
    if (mode === "draw") {
      // Crop to the ink so the signature sits neatly on the line.
      var c = $("#pad"), w = c.width, h = c.height, px = c.getContext("2d").getImageData(0, 0, w, h).data;
      var x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 <= x0) return null;
      var pad = 8, out = document.createElement("canvas");
      out.width = x1 - x0 + pad * 2; out.height = y1 - y0 + pad * 2;
      out.getContext("2d").drawImage(c, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height);
      return out.toDataURL("image/png");
    }
    var text = $("#sg-typed").value.trim(); if (!text) return null;
    try { await document.fonts.load('600 72px "Dancing Script"'); } catch (e) { /* falls back to cursive */ }
    var m = document.createElement("canvas").getContext("2d"); m.font = '600 72px "Dancing Script", cursive';
    var cv = document.createElement("canvas"); cv.width = Math.ceil(m.measureText(text).width) + 30; cv.height = 110;
    var g = cv.getContext("2d"); g.font = m.font; g.fillStyle = "#14213d"; g.textBaseline = "middle"; g.fillText(text, 15, 58);
    return cv.toDataURL("image/png");
  }

  // ---------- sign ----------
  function fail(msg) { var b = $("#bad"); b.textContent = msg; b.hidden = false; b.scrollIntoView({ block: "center", behavior: "smooth" }); }

  async function sign() {
    var bad = $("#bad"); bad.hidden = true;
    var name = $("#sg-name").value.trim().replace(/\s+/g, " "), email = $("#sg-email").value.trim();
    if (name.split(" ").length < 2 && name.length < 4) return fail("Type your full name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Add your email address so we can send your copy.");
    var png = await signaturePng();
    if (!png) return fail(mode === "draw" ? "Sign in the box, or choose Type to type your signature." : "Type your signature.");
    if (!$("#sg-consent").checked) return fail("Tick the box to agree to sign electronically.");

    var go = $("#go"), st = $("#status"); go.disabled = true; st.textContent = "Preparing your signed copy…";
    var now = new Date(), stage = $("#stage");
    try {
      placeSignature(stage, png, name, now);
      stage.insertAdjacentHTML("beforeend", certificate(png, name, email, now));
      fit();
      var uri = await DocPdf.make(stage, docName() + " (signed).pdf");
      st.textContent = "Signing…";
      await call({ action: "sign", name: name, email: email, consent: true, signature: png, optional: chosenList().map(function (o) { return o.id; }), pdf: uri.split(",")[1] });
      done(uri, name, email);
    } catch (e) {
      stage.innerHTML = original; markOptional(); fit();
      go.disabled = false; st.textContent = "";
      fail(e.status === 409 || e.status === 410 ? e.message : (e.message || "Something went wrong.") + " Your signature wasn’t saved. Please try again.");
    }
  }

  function placeSignature(stage, png, name, now) {
    var cols = stage.querySelectorAll(".sigblock .sig > div:last-child");
    Array.prototype.forEach.call(cols, function (col) {
      var firstText = "";
      for (var n = col.querySelector(".ln") && col.querySelector(".ln").nextSibling; n; n = n.nextSibling) { if (n.nodeType === 3 && n.textContent.trim()) { firstText = n.textContent.trim(); break; } }
      col.classList.add("sg-signed");
      col.innerHTML = '<img class="sg-esig" src="' + png + '" alt="Signature of ' + esc(name) + '"><div class="ln"></div>' + esc(name) + (firstText ? "<br>" + esc(firstText) : "") + "<br>Signed electronically " + esc(longDate(now));
    });
  }

  function certificate(png, name, email, now) {
    var b = D.brand || {}, ch = chosenList(), total = (Number(D.baseTotal) || 0) + ch.reduce(function (a, o) { return a + (Number(o.amount) || 0); }, 0);
    var row = function (k, v) { return "<tr><th>" + esc(k) + "</th><td>" + v + "</td></tr>"; };
    return '<div class="page corp cert"><h2 class="cert-h">Electronic signature record</h2><p class="cert-sub">' + esc(b.legal || b.name || "") + "</p><table>" +
      row("Document", esc(docName())) +
      row("Reference", esc(D.ref)) +
      row("Sent by", esc(D.from) + " &lt;" + esc(D.fromEmail) + "&gt;, " + esc(longDate(D.sentAt))) +
      row("Signed by", esc(name) + " &lt;" + esc(email) + "&gt;") +
      row("Signed at", esc(now.toLocaleString("en-US", { dateStyle: "long", timeStyle: "long" })) + "<br>" + esc(now.toISOString())) +
      (D.optional && D.optional.length ? row("Optional add-ons", ch.length ? ch.map(function (o) { return esc(o.name) + " (" + money(o.amount) + ")"; }).join("<br>") : "None selected") : "") +
      (D.baseTotal != null ? row("Total accepted", money(total) + (ch.length ? " including add-ons" : "")) : "") +
      row("Signature", '<img class="sg-esig" src="' + png + '" alt="">') +
      row("Consent", esc(D.consent)) +
      row("Document fingerprint", '<span class="cert-hash">SHA-256 ' + esc(D.hash) + "</span>") +
      "</table><p class=\"cert-foot\">The signer’s IP address and device were recorded with this signature. The fingerprint identifies the exact document that was sent and signed.</p></div>";
  }

  function done(uri, name, email) {
    var panel = $("#sign"), j = $("#jump"); if (j) j.remove();
    var blob = (function () { var bin = atob(uri.split(",")[1]), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: "application/pdf" }); })();
    var url = URL.createObjectURL(blob);
    panel.innerHTML = '<div class="sg-thanks"><div class="sg-tick" aria-hidden="true"></div><h2>Signed. Thank you, ' + esc(name.split(" ")[0]) + ".</h2><p>We emailed your signed copy to " + esc(email) + ". " + esc(D.from || "We") + " will be in touch about next steps.</p>" +
      '<a class="sg-go" href="' + url + '" download="' + esc(docName().replace(/[^\w .#()-]/g, "")) + ' (signed).pdf">Download your copy</a></div>';
    panel.scrollIntoView({ block: "center", behavior: "smooth" });
    document.querySelector(".sg-intro p") && (document.querySelector(".sg-intro p").textContent = "Signed " + longDate(new Date()) + ".");
  }

  start();
})();
