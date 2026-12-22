/* Accel Analysis CBI: client-side profile PDF.
   Loaded lazily, together with the vendored jsPDF and jsPDF-AutoTable, the first time a
   visitor downloads a metro or market profile PDF. Builds a real text PDF (selectable text)
   matching the visual, digestible profile layout. */
(function () {
  "use strict";

  const NAVY = [0, 7, 46], BLUE = [1, 99, 253], SLATE = [91, 118, 168], INK = [27, 27, 27], MUTED = [94, 94, 94];
  const SUBTLE = [47, 85, 151], LINE = [213, 220, 234], TRACK = [238, 241, 248], ICE = [242, 246, 255];
  const PAGE_W = 612, PAGE_H = 792, M = 40, CW = PAGE_W - 2 * M;
  const TOP = 64, BOTTOM = 752;

  const txt = el => (el ? el.textContent : "").replace(/\s+/g, " ").trim();
  const isNum = v => typeof v === "number" && Number.isFinite(v);
  const fmt1 = v => isNum(v) ? v.toFixed(1) : "—";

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
    const subBox = document.getElementById("subcatScoresBlock") || kids.find(k => k.querySelector("h2") && /Sub-Category/i.test(k.querySelector("h2").textContent));
    const subHead = subBox ? subBox.querySelector("h2") : null;
    const subs = subBox ? Array.from(subBox.querySelectorAll("[data-subcat-row]")).map(d => ({ label: d.getAttribute("data-subcat-label") || "", value: d.getAttribute("data-subcat-val") || "" })) : [];
    let insights = null;
    try { insights = window.AccelProfileInsights ? window.AccelProfileInsights.current() : null; } catch (e) { insights = null; }
    return {
      market: market,
      kind: market ? "Marketplace Market Profile" : "Metropolitan Area Profile",
      meta: txt(document.getElementById("detailMetaLine")),
      name: txt(document.getElementById("detailTitle")),
      headline: txt(document.getElementById("detailHeadline")),
      scores: scores,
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
    const heading = (t, subLabel) => {
      need(subLabel ? 52 : 40);
      setFont("bold", 13, NAVY); doc.text(t, M, y + 12);
      if (subLabel) {
        setFont("bold", 7.5, SUBTLE); doc.text(subLabel.toUpperCase(), M, y + 23, { charSpace: 0.4 });
        doc.setDrawColor.apply(doc, BLUE); doc.setLineWidth(1.1); doc.line(M, y + 29, M + 36, y + 29);
        y += 38;
      } else {
        doc.setDrawColor.apply(doc, BLUE); doc.setLineWidth(1.1); doc.line(M, y + 18, M + 36, y + 18);
        y += 28;
      }
    };
    const paragraph = (t, size, color) => {
      setFont("normal", size, color);
      const lines = doc.splitTextToSize(t, CW);
      const lh = size * 1.35;
      lines.forEach(ln => { need(lh); doc.text(ln, M, y + size); y += lh; });
    };
    const drawBar = (x, yy, w, val, refVal, fillRgb) => {
      const pct = Math.max(0.03, Math.min(1, (Number(val) || 0) / 100));
      doc.setFillColor.apply(doc, TRACK);
      doc.roundedRect(x, yy, w, 5, 2.5, 2.5, "F");
      doc.setFillColor.apply(doc, fillRgb || BLUE);
      doc.roundedRect(x, yy, w * pct, 5, 2.5, 2.5, "F");
      if (isNum(refVal)) {
        const mx = x + w * Math.max(0, Math.min(1, refVal / 100));
        doc.setDrawColor.apply(doc, NAVY); doc.setLineWidth(1.2);
        doc.line(mx, yy - 2, mx, yy + 7);
      }
    };

    // Title block: area name first, then small label and rank line below it
    doc.setFont("times", "bold"); doc.setFontSize(26); doc.setTextColor.apply(doc, NAVY);
    doc.splitTextToSize(d.name, CW).forEach(ln => { doc.text(ln, M, y + 24); y += 30; });
    y += 2;
    setFont("bold", 8.5, SUBTLE);
    doc.text((d.kind + (d.edition ? "  |  " + d.edition : "")).toUpperCase(), M, y + 8, { charSpace: 0.6 });
    y += 15;
    if (d.meta) { setFont("bold", 9.5, SUBTLE); doc.text(d.meta, M, y + 9); y += 15; }
    if (d.headline) { paragraph(d.headline, 9.5, MUTED); }
    y += 8;

    // Photos
    const photos = d.photos.map((p, i) => ({ p: p, img: photoImgs[i] })).filter(x => x.img && x.img.naturalWidth);
    if (photos.length) {
      const n = Math.min(photos.length, 2);
      const cols = n === 1 ? 1 : 2;
      const gap = 10;
      const w = n === 1 ? CW : (CW - gap) / 2;
      const h = n === 1 ? Math.round(CW * 9 / 16 * 0.72) : Math.round(w * 9 / 16);
      need(h + 12);
      photos.slice(0, n).forEach((x, i) => {
        const px = M + i * (w + gap);
        doc.addImage(coverJpeg(x.img, w, h), "JPEG", px, y, w, h, "ph" + i, "FAST");
        doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.6); doc.rect(px, y, w, h);
      });
      y += h + 14;
    }

    // Score cards
    if (d.scores.length) {
      const n = d.scores.length, gap = 8, w = (CW - gap * (n - 1)) / n, h = 50;
      need(h + 10);
      d.scores.forEach((s, i) => {
        const x = M + i * (w + gap);
        doc.setFillColor.apply(doc, i === 0 ? ICE : [255, 255, 255]);
        doc.setDrawColor.apply(doc, i === 0 ? BLUE : LINE); doc.setLineWidth(i === 0 ? 1 : 0.6);
        doc.roundedRect(x, y, w, h, 4, 4, "FD");
        setFont("normal", 8, MUTED); doc.text(s.label, x + 10, y + 16);
        doc.setFont("times", "bold"); doc.setFontSize(20); doc.setTextColor.apply(doc, NAVY); doc.text(s.value, x + 10, y + 39);
      });
      y += h + 18;
    }

    // Performance Snapshot & Visual Insights
    if (d.insights) {
      const ins = d.insights;
      const snap = ins.snapshot || {};
      heading("Performance Snapshot", (snap.badge || "2027.1 Published Index") + " · Area vs. National Median");
      if (snap.takeaway) { paragraph(snap.takeaway, 9.5, INK); y += 6; }

      if (snap.pillars && snap.pillars.length) {
        need(48);
        const cols = 3, gap = 16, w = (CW - gap * 2) / 3;
        snap.pillars.forEach((p, i) => {
          const x = M + i * (w + gap);
          setFont("bold", 8.5, NAVY); doc.text(p.short, x, y + 9);
          setFont("bold", 8.5, BLUE); doc.text(fmt1(p.value) + " (nat " + fmt1(p.natMed) + ")", x + w, y + 9, { align: "right" });
          drawBar(x, y + 14, w, p.value, p.natMed, BLUE);
        });
        y += 30;
      }

      // Strongest & Weakest Indicator Bars
      const drawEndCol = (x, w, title, items, rgb) => {
        let yy = y;
        setFont("bold", 9.5, NAVY); doc.text(title, x, yy + 10); yy += 16;
        items.forEach(it => {
          setFont("normal", 8.5, INK);
          const nameLines = doc.splitTextToSize(it.name, w - 62);
          doc.text(nameLines, x, yy + 8);
          setFont("bold", 8.5, NAVY); doc.text(it.value, x + w, yy + 8, { align: "right" });
          yy += nameLines.length * 10 + 3;
          drawBar(x, yy, w - 48, it.score, null, rgb);
          setFont("normal", 7.5, SUBTLE); doc.text(it.rank, x + w, yy + 5, { align: "right" });
          yy += 13;
        });
        return yy;
      };
      if ((ins.strongest && ins.strongest.length) || (ins.weakest && ins.weakest.length)) {
        need(120);
        const gap = 20, w = (CW - gap) / 2;
        const y1 = drawEndCol(M, w, ins.strongTitle || "Strongest Indicators", ins.strongest || [], BLUE);
        const y2 = drawEndCol(M + w + gap, w, ins.weakTitle || "Lowest-Scoring Indicators", ins.weakest || [], SLATE);
        y = Math.max(y1, y2) + 8;
      }

      // Sub-category scores
      if (d.subs.length) {
        heading(d.subTitle, "10–100 Scale");
        const cols = 3, gap = 14, w = (CW - gap * (cols - 1)) / cols, rh = 22;
        const rowsN = Math.ceil(d.subs.length / cols);
        need(rowsN * rh + 6);
        d.subs.forEach((s, i) => {
          const c = i % cols, r = Math.floor(i / cols);
          const x = M + c * (w + gap), yy = y + r * rh;
          setFont("normal", 8.5, INK); doc.text(s.label, x, yy + 10);
          setFont("bold", 8.5, NAVY); doc.text(s.value, x + w, yy + 10, { align: "right" });
          const numVal = parseFloat(s.value);
          if (isNum(numVal)) drawBar(x, yy + 14, w, numVal, null, BLUE);
        });
        y += rowsN * rh + 14;
      }

      // Visual Regional Insight (metros only)
      if (ins.regional) {
        const reg = ins.regional;
        need(160);
        heading(reg.title, "Regional median vs. all 387 U.S. metros (10–100 scale)");
        // KPI strip
        const kpis = [
          { v: String(reg.metros), l: "Scored metros" },
          { v: "#" + reg.medianRank, l: "Median national rank" },
          { v: reg.highlight, l: "Key regional pattern" }
        ];
        const kw = [100, 115, CW - 231];
        let kx = M;
        kpis.forEach((k, idx) => {
          doc.setFillColor(248, 250, 254); doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.5);
          doc.roundedRect(kx, y, kw[idx], 34, 4, 4, "FD");
          setFont("bold", idx === 2 ? 8.5 : 11, NAVY); doc.text(k.v, kx + 8, y + 15);
          setFont("normal", 7.5, MUTED); doc.text(k.l, kx + 8, y + 27);
          kx += kw[idx] + 8;
        });
        y += 44;

        // Strengths & Gaps visual bars
        const gap = 20, w = (CW - gap) / 2;
        const drawRegCol = (x, title, arr, rgb) => {
          let yy = y;
          setFont("bold", 9, NAVY); doc.text(title, x, yy + 9); yy += 15;
          arr.forEach(item => {
            setFont("normal", 8, INK); doc.text(item.label, x, yy + 8);
            setFont("bold", 8, NAVY); doc.text(fmt1(item.reg) + " vs " + fmt1(item.nat), x + w, yy + 8, { align: "right" });
            drawBar(x, yy + 11, w, item.reg, item.nat, rgb);
            yy += 22;
          });
          return yy;
        };
        const ry1 = drawRegCol(M, "Regional Strengths (above national median)", reg.strengths || [], BLUE);
        const ry2 = drawRegCol(M + w + gap, "Regional Gaps (below national median)", reg.gaps || [], SLATE);
        y = Math.max(ry1, ry2) + 10;
      }

      // Peer Comparison (compact table, no wall of text)
      if (ins.peers) {
        const p = ins.peers;
        need(130);
        heading("Peer Comparison", "Characteristic peers · Matched by structure, not rank");
        paragraph(p.why, 8.5, MUTED); y += 6;
        doc.autoTable({
          startY: y,
          head: [p.head.slice()],
          body: p.rows.map(r => r.cells.slice()),
          margin: { left: M, right: M, top: TOP, bottom: PAGE_H - BOTTOM },
          theme: "grid",
          styles: { font: "helvetica", fontSize: 8, cellPadding: { top: 3.5, bottom: 3.5, left: 4, right: 4 }, textColor: INK, lineColor: LINE, lineWidth: 0.4, valign: "middle" },
          headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 7.8 },
          columnStyles: { 0: { cellWidth: "auto" }, 1: { halign: "right", cellWidth: 44 }, 2: { halign: "right", cellWidth: 44 }, 3: { halign: "right", cellWidth: 48 }, 4: { halign: "right", cellWidth: 56 }, 5: { halign: "right", cellWidth: 44 }, 6: { halign: "right", cellWidth: 50 } },
          didParseCell: data => {
            if (data.section === "head" && data.column.index >= 1) data.cell.styles.halign = "right";
            if (data.section === "body" && p.rows[data.row.index] && p.rows[data.row.index].self) { data.cell.styles.fillColor = ICE; data.cell.styles.fontStyle = "bold"; data.cell.styles.textColor = NAVY; }
          }
        });
        y = doc.lastAutoTable.finalY + 12;
      }

      // Metro / Market overlap (compact)
      if (ins.cross && (ins.cross.links.length || ins.cross.note)) {
        need(60);
        heading(ins.cross.title, ins.cross.subtitle);
        if (ins.cross.links.length) {
          const summary = ins.cross.links.map(lk => lk.name + " (CBI " + fmt1(lk.cbi) + (lk.rank ? ", #" + lk.rank : ", not scored: no data for a whole pillar") + ")").join("  ·  ");
          paragraph(summary, 9, INK); y += 3;
        }
        if (ins.cross.note) { paragraph(ins.cross.note, 8, MUTED); }
        y += 8;
      }
    }

    // Photo credits
    if (photos.length) {
      need(64);
      heading(photos.length > 1 ? "Photo Credits" : "Photo Credit");
      photos.slice(0, 2).forEach((x, i) => {
        const p = x.p;
        const label = photos.length > 1 ? "Photo " + (i + 1) + ": " : "Photo: ";
        const parts = [p.a, p.l].filter(Boolean).join(" · ");
        setFont("bold", 8.5, NAVY);
        const lw = doc.getTextWidth(label);
        need(24);
        doc.text(label, M, y + 9);
        setFont("normal", 8.5, INK);
        doc.splitTextToSize(parts + " · Wikimedia Commons", CW - lw).forEach((ln, k) => { doc.text(ln, M + (k === 0 ? lw : 0), y + 9); y += 11; });
        [p.lu ? "License: " + p.lu : "", p.p ? "Source: " + p.p : ""].filter(Boolean).forEach(u => {
          setFont("normal", 7.5, SUBTLE);
          doc.splitTextToSize(u, CW - lw).forEach(ln => { need(10); doc.textWithLink(ln, M + lw, y + 8, { url: ln.replace(/^(License|Source): /, "") }); y += 10; });
        });
        y += 4;
      });
    }

    // Header and footer on every page
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      let tx = M;
      if (logoData) { doc.addImage(logoData, "PNG", M, 20, 20, 18.3, "logo", "FAST"); tx = M + 26; }
      setFont("bold", 10, NAVY); doc.text("Accel Analysis", tx, 33);
      setFont("normal", 8.5, MUTED);
      doc.text("Regional Competitive Benchmark Index" + (d.edition ? " · " + d.edition : ""), PAGE_W - M, 33, { align: "right" });
      doc.setDrawColor.apply(doc, BLUE); doc.setLineWidth(1); doc.line(M, 44, PAGE_W - M, 44);

      doc.setDrawColor.apply(doc, LINE); doc.setLineWidth(0.6); doc.line(M, 762, PAGE_W - M, 762);
      setFont("normal", 8, MUTED);
      doc.textWithLink("cbi.accelanalysis.com", M, 775, { url: "https://cbi.accelanalysis.com/" });
      doc.text(d.name + " · " + d.kind, PAGE_W / 2, 775, { align: "center" });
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
