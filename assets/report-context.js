/* Accel Analysis CBI: "Why the Regional CBI Matters" context section and pillar visualization
   on the 2027.1 Report Overview. The charts are drawn from the published pillar scores. */
(function () {
  "use strict";
  const isNum = v => v !== null && v !== undefined && Number.isFinite(v);
  const cache = {};

  function pctile(arr, p) {
    const s = [...arr].sort((a, b) => a - b);
    const idx = (s.length - 1) * p, lo = Math.floor(idx), hi = Math.ceil(idx);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo);
  }
  // Pillar scores for one perspective, using the same scoring method as the published rankings.
  function totalFor(kind) { return kind === "market" ? MARKET_DATA.markets.length : REAL_DATA.metros.length; }
  function pillarsFor(kind) {
    if (cache[kind]) return cache[kind];
    const areas = kind === "market" ? MARKET_DATA.markets.map(m => m.vals) : REAL_DATA.metros.map(m => m.vals);
    const names = kind === "market" ? MARKET_DATA.markets.map(m => m.name) : REAL_DATA.metros.map(m => m.name);
    const N = areas.length, useW = N >= 25;
    const scaled = INDICATORS_36.map((ind, i) => {
      const vals = areas.map(a => a[i]);
      const present = vals.filter(isNum);
      if (!present.length) return vals.map(() => null);
      const lo = useW ? pctile(present, 0.05) : Math.min(...present);
      const hi = useW ? pctile(present, 0.95) : Math.max(...present);
      const span = hi - lo || 1;
      return vals.map(v => { if (!isNum(v)) return null; const c = Math.max(lo, Math.min(hi, v)); const n = (c - lo) / span; return 10 + (ind.pol === 1 ? n : 1 - n) * 90; });
    });
    const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const rows = areas.map((a, j) => {
      const sub = {};
      SUBCAT_ORDER.forEach(sc => { const got = INDICATORS_36.map((ind, i) => ind.subcat === sc ? scaled[i][j] : undefined).filter(x => x !== undefined && x !== null); const av = mean(got); sub[sc] = av === null ? null : Number(av.toFixed(1)); });
      const pil = ks => mean(ks.map(x => sub[x]).filter(x => x !== null));
      const f = pil([SC.TAX, SC.INF, SC.LIV]), g = pil([SC.HC, SC.PRD, SC.INN]), o = pil([SC.GRW, SC.AFF, SC.INC]);
      const un = [f, g, o].some(x => x === null || !Number.isFinite(x));
      return { name: names[j], f: f === null ? null : Number(f.toFixed(1)), g: g === null ? null : Number(g.toFixed(1)), o: o === null ? null : Number(o.toFixed(1)), scored: !un };
    }).filter(r => r.scored);
    cache[kind] = rows;
    return rows;
  }
  function pearson(xs, ys) {
    const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
    let s = 0, sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { s += (xs[i] - mx) * (ys[i] - my); sx += (xs[i] - mx) ** 2; sy += (ys[i] - my) ** 2; }
    return s / Math.sqrt(sx * sy);
  }
  const fmtR = r => (r < 0 ? "\u2212" : "") + Math.abs(r).toFixed(2);

  const W = 300, H = 270, L = 44, R = 12, T = 12, B = 44;
  function scatter(rows, xk, yk, xl, yl, color, label) {
    const px = v => L + (v / 100) * (W - L - R);
    const py = v => T + (1 - v / 100) * (H - T - B);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}" class="ctx-scatter">`;
    [0, 25, 50, 75, 100].forEach(t => {
      s += `<line x1="${px(t)}" y1="${T}" x2="${px(t)}" y2="${H - B}" stroke="#EEF1F8" stroke-width="1"/>`;
      s += `<line x1="${L}" y1="${py(t)}" x2="${W - R}" y2="${py(t)}" stroke="#EEF1F8" stroke-width="1"/>`;
      s += `<text x="${px(t)}" y="${H - B + 15}" text-anchor="middle" font-size="10" fill="#5E5E5E">${t}</text>`;
      s += `<text x="${L - 6}" y="${py(t) + 3.5}" text-anchor="end" font-size="10" fill="#5E5E5E">${t}</text>`;
    });
    s += `<line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" stroke="#D5DCEA"/><line x1="${L}" y1="${T}" x2="${L}" y2="${H - B}" stroke="#D5DCEA"/>`;
    rows.forEach(r => { s += `<circle cx="${px(r[xk]).toFixed(1)}" cy="${py(r[yk]).toFixed(1)}" r="3" fill="${color}" fill-opacity="0.45"/>`; });
    s += `<text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle" font-size="11" font-weight="600" fill="#00072E">${xl}</text>`;
    s += `<text transform="translate(12 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" font-size="11" font-weight="600" fill="#00072E">${yl}</text>`;
    s += `</svg>`;
    return s;
  }

  function render() {
    const host = document.getElementById("pillarViz");
    if (!host) return;
    const market = typeof isMarketView === "function" && isMarketView();
    const kind = market ? "market" : "metro";
    const rows = pillarsFor(kind);
    const plural = market ? "markets" : "metros";
    const fa = pearson(rows.map(r => r.f), rows.map(r => r.g));
    const fo = pearson(rows.map(r => r.f), rows.map(r => r.o));
    const ao = pearson(rows.map(r => r.g), rows.map(r => r.o));
    const panels = [
      { xk: "g", yk: "o", xl: "Economic Agents", yl: "Desired Outcomes", r: ao, color: "#0163FD" },
      { xk: "f", yk: "g", xl: "Economic Foundations", yl: "Economic Agents", r: fa, color: "#2F5597" },
      { xk: "f", yk: "o", xl: "Economic Foundations", yl: "Desired Outcomes", r: fo, color: "#2F5597" }
    ];
    host.innerHTML = panels.map(p => `<figure class="ctx-panel">
        <figcaption class="ctx-panel-title">${p.yl} vs. ${p.xl}</figcaption>
        ${scatter(rows, p.xk, p.yk, p.xl, p.yl, p.color, `${p.yl} against ${p.xl} for ${totalFor(kind)} ${plural}; correlation ${fmtR(p.r)}`)}
        <p class="ctx-panel-r">Correlation <strong>${fmtR(p.r)}</strong></p>
      </figure>`).join("");
    const note = document.getElementById("pillarVizNote");
    if (note) {
      const mRows = pillarsFor("metro"), kRows = pillarsFor("market");
      const c = (rs, a, b) => fmtR(pearson(rs.map(r => r[a]), rs.map(r => r[b])));
      note.textContent = `Each dot is one scored ${market ? "market" : "metro"} (${totalFor(kind)} ${plural}). Correlation (Pearson) across the ${totalFor("metro")} metros: Agents and Outcomes ${c(mRows, "g", "o")}, Foundations and Agents ${c(mRows, "f", "g")}, Foundations and Outcomes ${c(mRows, "f", "o")}. Across the ${totalFor("market")} markets: ${c(kRows, "g", "o")}, ${c(kRows, "f", "g")} and ${c(kRows, "f", "o")}. Switch between metros and markets with "View by" above.`;
    }
    const lead = document.getElementById("pillarVizLead");
    if (lead) {
      lead.textContent = `Across the ${totalFor(kind)} ${plural}, Economic Agents and Desired Outcomes tend to rise and fall together (correlation ${fmtR(ao)}). Economic Foundations is only weakly related to either (${fmtR(fa)} with Agents, ${fmtR(fo)} with Outcomes). Strong foundations help, but on their own they do not determine how competitive an area is; the capabilities of its people and firms, and the results they produce, move together and separate the leaders.`;
    }
    const tag = document.getElementById("pillarVizKind");
    if (tag) tag.textContent = market ? "720 Marketplace markets" : "387 metros";
  }

  function hook() {
    if (typeof setPerspective === "function" && !setPerspective.__ctx) {
      const prev = setPerspective;
      const w = function () { const r = prev.apply(this, arguments); try { render(); } catch (e) { console.error(e); } return r; };
      w.__ctx = true;
      setPerspective = w; window.setPerspective = w;
    }
  }
  function init() { try { hook(); render(); } catch (e) { console.error("Context section failed:", e); } }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.AccelPillarViz = { render, pillarsFor, pearson };
})();
