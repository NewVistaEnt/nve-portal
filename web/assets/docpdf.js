// Turns Document Builder pages (.page elements inside `live`) into a letter-size PDF.
// Used by the builder (Email it) and the client signing page. Returns a data URI.
(function () {
  var lib = null;
  function load() {
    if (lib) return lib;
    lib = new Promise(function (ok, no) {
      var sc = document.createElement("script");
      sc.src = "https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.1/dist/html2pdf.bundle.min.js";
      sc.onload = function () { ok(window.html2pdf); };
      sc.onerror = function () { lib = null; no(new Error("Couldn't load the PDF maker. Check your connection and try again.")); };
      document.head.appendChild(sc);
    });
    return lib;
  }

  async function make(live, filename) {
    var html2pdf = await load();
    var box = document.createElement("div");
    box.className = "pdfwrap"; box.style.width = "816px"; box.style.background = "#fff";
    // The PDF maker draws SVG logos poorly; use the PNG copy of the same logo.
    box.innerHTML = live.innerHTML.replace(/nv-horizontal\.svg/g, "nv-horizontal.png");

    // It also ignores object-fit, which squashes logos: give each image its exact proportional size.
    var liveImgs = live.querySelectorAll("img"), imgs = box.querySelectorAll("img");
    Array.prototype.forEach.call(imgs, function (im, i) {
      var src = liveImgs[i]; if (!src || !src.naturalWidth) return;
      var cs = getComputedStyle(src), boxH = parseFloat(cs.height) || src.naturalHeight, maxW = parseFloat(cs.maxWidth) || 9999;
      var ratio = src.naturalWidth / src.naturalHeight, h = boxH, w = h * ratio;
      if (w > maxW) { w = maxW; h = w / ratio; }
      im.style.cssText += ";object-fit:fill;width:" + Math.round(w) + "px;height:" + Math.round(h) + "px;max-width:none";
    });

    // Page breaks: lists and tables may split between rows, but a heading stays with its first line
    // and a service title stays with its description.
    var wrap = function (a, b) { var w = document.createElement("div"); w.className = "keep"; a.parentNode.insertBefore(w, a); w.appendChild(a); if (b) w.appendChild(b); };
    Array.prototype.forEach.call(box.querySelectorAll("ul"), function (ul) {
      var lis = Array.prototype.slice.call(ul.children);
      if (lis.length < 2) return;
      lis.forEach(function (li) { var one = document.createElement("ul"); one.className = "one"; one.appendChild(li); ul.parentNode.insertBefore(one, ul); });
      ul.remove();
    });
    Array.prototype.forEach.call(box.querySelectorAll(".terms h4, .svcb, .grp"), function (h) {
      var nx = h.nextElementSibling;
      wrap(h, nx && !nx.matches("table, .svcb, h4, .grp") ? nx : null);
    });

    var y = window.scrollY; window.scrollTo(0, 0);
    try {
      return await html2pdf().set({
        margin: [54, 0, 54, 0], filename: filename || "document.pdf",
        image: { type: "jpeg", quality: 0.92 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff", windowWidth: 816, scrollX: 0, scrollY: 0, x: 0, y: 0 },
        jsPDF: { unit: "px", format: [816, 1056], hotfixes: ["px_scaling"] },
        pagebreak: { mode: ["css", "legacy"], before: ".page + .page", avoid: [".keep", ".endkeep", "tr", "li", ".rich p", ".terms > p", ".sigblock", ".tot", ".aging", ".initl", ".cert"] },
      }).from(box).outputPdf("datauristring");
    } finally { window.scrollTo(0, y); }
  }

  window.DocPdf = { load: load, make: make };
})();
