/* Accel Analysis CBI: client-side profile PDF (staged for review).
   Loaded lazily, together with the vendored jsPDF and jsPDF-AutoTable, the first time a
   visitor downloads a metro or market profile PDF. Builds a real text PDF (selectable text). */
(function () {
  "use strict";

  const NAVY = [0, 7, 46], BLUE = [1, 99, 253], INK = [27, 27, 27], MUTED = [94, 94, 94];
  const SUBTLE = [47, 85, 151], LINE = [213, 220, 234], ICE = [242, 246, 255];
  const PAGE_W = 612, PAGE_H = 792, M = 40, CW = PAGE_W - 2 * M;
  const TOP = 64, BOTTOM = 752;

  const txt = el => (el ? el.textContent : "").replace(/\s+/g, " ").trim();

  function loadImage(src) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function coverJpeg(img, w, h) {
    const scale = 2;
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, c.width, c.height);
    const r = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight);
    const dw = img.naturalWidth * r, dh = img.naturalHeight * r;
    ctx.drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
    return c.toDataURL("image/jpeg", 0.82);
  }

  function logoPng(img) {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return c.toDataURL("image/png");
  }

  function editionLabel() {
    const t = txt(document.querySelector(".hero-eyebrow"));
    const m = t.match(/(\d{4}(?:\.\d+)?)\s*Edition/i);
    return m ? m[1] + " Edition" : "";
  }

  function profileSlug(market) {
    const h = decodeURIComponent(location.hash || "");
    const m = h.match(/^#(metro|market)\/(.+?)\/?$/);
    if (m) return m[2].toLowerCase();
    try {
      const a = currentDetailArea();
      if (market) return String(a.id || a.cbsa);
      return a.cbsa + "-" + String(a.name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    } catch (e) { return "profile"; }
  }

  function collectPhotos(market) {
    const P = window.AREA_PHOTOS || { files: {}, metro: {}, market: {} };
    let a = null;
    try { a = currentDetailArea(); } catch (e) {}
    if (!a) return [];
    const ids = (market ? P.market[a.cbsa] : P.metro[a.cbsa]) || [];
    return ids.map(id => Object.assign({ id: id }, P.files[id])).filter(p => p.hw);
  }

  function collect() {
    let market = false;
    try { market = typeof isMarketView === "function" && isMarketView(); } catch (e) {}
    const body = document.getElementById("detailBody");
    const kids = Array.from(body.children);
    const scoresBox = kids.find(k => k.classList.contains("grid"));
    const scores = scoresBox ? Array.from(scoresBox.children).map(d => ({ label: txt(d.children[0]), value: txt(d.children[1]) })) : [];
    const xw = document.getElementById("crosswalkBlock");
    const overlap = xw ? {
      title: txt(xw.querySelector("h2")),
      note: txt(xw.querySelector("p")),
      items: Array.from(xw.querySelectorAll(".xw-link")).map(txt)
    } : null;
    const subHead = kids.map(k => k.querySelector("h2")).find(h => h && /Sub-Category/i.test(h.textContent));
    const subBox = subHead ? subHead.parentElement : null;
    const subs = subBox ? Array.from(subBox.querySelectorAll("div.flex")).map(d => ({ label: txt(d.querySelector("span")), value: txt(d.querySelector("strong")) })) : [];
    // Insights replace the full indicator table in the PDF (the table stays on the profile page).
    let insights = null;
    try { insights = window.AccelProfileInsights ? window.AccelProfileInsights.current() : null; } catch (e) { insights = null; }
    return {
      market: market,
      kind: market ? "Marketplace Market Profile" : "Metropolitan Area Profile",
      meta: txt(document.getElementById("detailMetaLine")),
      name: txt(document.getElementById("detailTitle")),
      headline: txt(document.getElementById("detailHeadline")),
      scores: scores,
      overlap: overlap,
      subTitle: subHead ? txt(subHead) : "9 Sub-Category Scores",
      subs: subs,
      insights: insights,
      photos: collectPhotos(market),
      slug: profileSlug(market),
      edition: editionLabel()
    };
  }

  async function build() {
    const d = collect();
    const JsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!JsPDF) throw new Error("PDF library did not load");
    const doc = new JsPDF({ unit: "pt", format: "letter", compress: true });
    doc.setProperties({ title: d.name + " | Regional Competitive Benchmark Index" + (d.edition ? " " + d.edition : ""), author: "Accel Analysis", creator: "Accel Analysis" });

    const loaded = await Promise.all([loadImage("assets/accel-analysis-a.png")].concat(d.photos.map(p => loadImage("photos/header/" + p.id + ".webp"))));
    const logo = loaded[0];
    const photoImgs = loaded.slice(1);
    const logoData = logo ? logoPng(logo) : null;

    let y = TOP;
    const setFont = (style, size, color) => { doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor.apply(doc, color || INK); };
    const need = h => { if (y + h > BOTTOM) { doc.addPage(); y = TOP; } };
    const heading = (t) => {
      need(44);
      setFont("bold", 13, NAVY); doc.text(t, M, y + 12);
      doc.setDrawColor.apply(doc, BLUE); doc.setLineWidth(1.2); doc.line(M, y + 18, M + 36, y + 18);
      y += 30;
    };
    const paragraph = (t, size, color) => {
      setFont("normal", size, color);
      const lines = doc.splitTextToSize(t, CW);
      const lh = size * 1.35;
      lines.forEach(ln => { need(lh); doc.text(ln, M, y + size); y += lh; });
    };

    // title block: the area name first, then the small profile label and rank line below it
    doc.setFont("times", "bold"); doc.setFontSize(26); doc.setTextColor.apply(doc, NAVY);
    doc.splitTextToSize(d.name, CW).forEach(ln => { doc.text(ln, M, y + 24); y += 30; });
    y += 4;
    setFont("bold", 8.5, SUBTLE);
    doc.text((d.kind + (d.edition ? "  |  " + d.edition : "")).toUpperCase(), M, y + 8, { charSpace: 0.6 });
    y += 16;
    if (d.meta) { setFont("bold", 9.5, SUBTLE); doc.text(d.meta, M, y + 9); y += 16; }
    y += 2;
    if (d.headline) { paragraph(d.headline, 9.5, MUTED); }
    y += 8;

    // photos
    const photos = d.photos.map((p, i) => ({ p: p, img: photoImgs[i] })).filter(x => x.img && x.img.naturalWidth);
    if (photos.length) {
      const n = photos.length;
      const cols = n === 1 ? 1 : 2;
      const gap = 10;
      const w = n === 1 ? CW : (CW - gap) / 2;
      const h = n === 1 ? Math.round(CW * 9 / 16 * 0.8) : Math.round(w * 9 / 16);
      const rowsN = Math.ceil(n / cols);
      need(rowsN * h + (rowsN - 1) * gap + 4);
      photos.forEach((x, i) => {
        const c = i % cols, r = Math.floor(i / cols);
        let px = M + c * (w + gap);
        if (cols === 2 && n % 2 === 1 && i === n - 1) px = M + (CW - w) / 2;
        const py = y + r * (h + gap);
        doc.addImage(coverJpeg(x.img, w, h), "JPEG", px, py, w, h, "ph" + i, "FAST");
        doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.6); doc.rect(px, py, w, h);
      });
      y += rowsN * h + (rowsN - 1) * gap + 12;
    }

    // score cards
    if (d.scores.length) {
      const n = d.scores.length, gap = 8, w = (CW - gap * (n - 1)) / n, h = 52;
      need(h + 10);
      d.scores.forEach((s, i) => {
        const x = M + i * (w + gap);
        doc.setFillColor.apply(doc, i === 0 ? ICE : [255, 255, 255]);
        doc.setDrawColor.apply(doc, i === 0 ? BLUE : LINE); doc.setLineWidth(i === 0 ? 1 : 0.6);
        doc.roundedRect(x, y, w, h, 4, 4, "FD");
        setFont("normal", 8.5, MUTED); doc.text(s.label, x + 10, y + 17);
        doc.setFont("times", "bold"); doc.setFontSize(20); doc.setTextColor.apply(doc, NAVY); doc.text(s.value, x + 10, y + 41);
      });
      y += h + 20;
    }

    // overlapping markets / metros
    if (d.overlap && (d.overlap.title || d.overlap.note)) {
      heading(d.overlap.title);
      if (d.overlap.note) paragraph(d.overlap.note, 9, MUTED);
      if (d.overlap.items.length) { y += 2; paragraph(d.overlap.items.join("    |    "), 9.5, INK); }
      y += 12;
    }

    // sub-category scores
    if (d.subs.length) {
      heading(d.subTitle);
      const cols = 3, gap = 14, w = (CW - gap * (cols - 1)) / cols, rh = 20;
      const rowsN = Math.ceil(d.subs.length / cols);
      need(rowsN * rh + 6);
      d.subs.forEach((s, i) => {
        const c = i % cols, r = Math.floor(i / cols);
        const x = M + c * (w + gap), yy = y + r * rh;
        setFont("normal", 9.5, INK); doc.text(s.label, x, yy + 13);
        setFont("bold", 9.5, NAVY); doc.text(s.value, x + w, yy + 13, { align: "right" });
        doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.5); doc.line(x, yy + rh - 1, x + w, yy + rh - 1);
      });
      y += rowsN * rh + 18;
    }

    // insights (in place of the full indicator table)
    if (d.insights) {
      const ins = d.insights;
      need(150);
      heading("Insights");
      (ins.summary || []).forEach(t => { paragraph(t, 9.5, INK); y += 3; });
      y += 6;

      const drawList = (x, w, title, items) => {
        let yy = y;
        setFont("bold", 9.5, NAVY); doc.text(title, x, yy + 10); yy += 16;
        items.forEach(it => {
          setFont("normal", 9, INK);
          const nameLines = doc.splitTextToSize(it.name, w - 70);
          doc.text(nameLines, x, yy + 9);
          setFont("bold", 9, NAVY); doc.text(it.value, x + w, yy + 9, { align: "right" });
          yy += nameLines.length * 11;
          setFont("normal", 8, MUTED); doc.text(it.rank, x, yy + 8); yy += 14;
          doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.4); doc.line(x, yy - 3, x + w, yy - 3);
        });
        return yy;
      };
      if ((ins.strongest && ins.strongest.length) || (ins.weakest && ins.weakest.length)) {
        need(110);
        const gap = 20, w = (CW - gap) / 2;
        const y1 = drawList(M, w, ins.strongTitle || "Strongest indicators", ins.strongest || []);
        const y2 = drawList(M + w + gap, w, ins.weakTitle || "Weakest indicators", ins.weakest || []);
        y = Math.max(y1, y2) + 2;
      } else if (ins.available && ins.available.length) {
        need(60);
        y = drawList(M, CW, "Available indicators", ins.available) + 2;
      }
      if (ins.endsNote) { paragraph(ins.endsNote, 8, MUTED); }
      y += 10;

      const sub = (t) => { need(60); setFont("bold", 10.5, NAVY); doc.text(t, M, y + 10); y += 18; };

      if (ins.regional && ins.regional.paras && ins.regional.paras.length) {
        sub(ins.regional.title);
        ins.regional.paras.forEach(t => { paragraph(t, 9.5, INK); y += 3; });
        if (ins.regional.note) { paragraph(ins.regional.note, 8, MUTED); }
        y += 8;
      }
      if (ins.incpe || ins.scarcity) {
        sub("Inc. 5000 Firms and Private Equity");
        if (ins.incpe) { paragraph(ins.incpe, 9.5, INK); y += 3; }
        if (ins.scarcity) ins.scarcity.text.forEach((t, k) => { paragraph(t, k ? 8.5 : 9.5, k ? MUTED : INK); y += 3; });
        y += 8;
      }
      if (ins.peers) {
        const p = ins.peers;
        need(140);
        sub("Peer Comparison");
        paragraph(p.why, 9, MUTED); y += 5;
        doc.autoTable({
          startY: y,
          head: [p.head.slice()],
          body: p.rows.map(r => r.cells.slice()),
          margin: { left: M, right: M, top: TOP, bottom: PAGE_H - BOTTOM },
          theme: "grid",
          styles: { font: "helvetica", fontSize: 8, cellPadding: { top: 3.5, bottom: 3.5, left: 4, right: 4 }, textColor: INK, lineColor: LINE, lineWidth: 0.4, valign: "middle" },
          headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 7.8 },
          columnStyles: { 0: { cellWidth: "auto" }, 1: { halign: "right", cellWidth: 62 }, 2: { halign: "right", cellWidth: 62 }, 3: { halign: "right", cellWidth: 66 }, 4: { halign: "right", cellWidth: 60 }, 5: { halign: "right", cellWidth: 48 }, 6: { halign: "right", cellWidth: 54 } },
          didParseCell: data => {
            if (data.section === "head" && data.column.index >= 1) data.cell.styles.halign = "right";
            if (data.section === "body" && p.rows[data.row.index] && p.rows[data.row.index].self) { data.cell.styles.fillColor = ICE; data.cell.styles.fontStyle = "bold"; data.cell.styles.textColor = NAVY; }
          }
        });
        y = doc.lastAutoTable.finalY + 8;
        p.notes.forEach(t => { paragraph(t, 9, INK); y += 3; });
        y += 8;
      }
      if (ins.cross && ins.cross.paras.length) {
        sub(ins.cross.title);
        ins.cross.paras.forEach(t => { paragraph(t, 9, INK); y += 3; });
        y += 8;
      }
      y += 4;
    }

    // photo credits
    if (photos.length) {
      need(64);
      heading(photos.length > 1 ? "Photo Credits" : "Photo Credit");
      photos.forEach((x, i) => {
        const p = x.p;
        const label = photos.length > 1 ? "Photo " + (i + 1) + ": " : "Photo: ";
        const parts = [p.a, p.l].filter(Boolean).join(" \u00b7 ");
        setFont("bold", 8.5, NAVY);
        const lw = doc.getTextWidth(label);
        need(24);
        doc.text(label, M, y + 9);
        setFont("normal", 8.5, INK);
        doc.splitTextToSize(parts + " \u00b7 Wikimedia Commons", CW - lw).forEach((ln, k) => { doc.text(ln, M + (k === 0 ? lw : 0), y + 9); y += 11; });
        [p.lu ? "License: " + p.lu : "", p.p ? "Source: " + p.p : ""].filter(Boolean).forEach(u => {
          setFont("normal", 7.5, SUBTLE);
          doc.splitTextToSize(u, CW - lw).forEach(ln => { need(10); doc.textWithLink(ln, M + lw, y + 8, { url: ln.replace(/^(License|Source): /, "") }); y += 10; });
        });
        y += 4;
      });
    }

    // header and footer on every page
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      let tx = M;
      if (logoData) { doc.addImage(logoData, "PNG", M, 20, 20, 18.3, "logo", "FAST"); tx = M + 26; }
      setFont("bold", 10, NAVY); doc.text("Accel Analysis", tx, 33);
      setFont("normal", 8.5, MUTED);
      doc.text("Regional Competitive Benchmark Index" + (d.edition ? " \u00b7 " + d.edition : ""), PAGE_W - M, 33, { align: "right" });
      doc.setDrawColor.apply(doc, BLUE); doc.setLineWidth(1); doc.line(M, 44, PAGE_W - M, 44);

      doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.6); doc.line(M, 762, PAGE_W - M, 762);
      setFont("normal", 8, MUTED);
      doc.textWithLink("cbi.accelanalysis.com", M, 775, { url: "https://cbi.accelanalysis.com/" });
      doc.text(d.name + " \u00b7 " + d.kind, PAGE_W / 2, 775, { align: "center" });
      doc.text("Page " + i + " of " + pages, PAGE_W - M, 775, { align: "right" });
    }

    return { blob: doc.output("blob"), filename: "accel-cbi-" + d.slug + ".pdf", pages: pages, name: d.name };
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  window.AccelProfilePdf = {
    collect: collect,
    build: build,
    download: async function () {
      const r = await build();
      saveBlob(r.blob, r.filename);
      return { filename: r.filename, pages: r.pages, size: r.blob.size };
    }
  };
})();
