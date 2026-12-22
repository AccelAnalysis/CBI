/* CBI maps: national choropleth (2D) and extruded view (3D), plus profile locator maps.
   Geometry: assets/maps/cbi-map-geo.js (loaded on demand). Scores are read from the page's own MODEL. */
(function () {
  "use strict";
  const GEO_URL = "assets/maps/cbi-map-geo.js";
  const REDUCED = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const MEASURES = [
    { key: "cbi", label: "Composite" },
    { key: "f", label: "Foundations", full: "Economic Foundations" },
    { key: "a", label: "Agents", full: "Economic Agents" },
    { key: "o", label: "Outcomes", full: "Desired Outcomes" }
  ];
  const REGIONS = ["Northeast", "Midwest", "South", "West"];
  // Restrained sequential blue scale, light (lower) to deep navy (higher).
  const SCALE = ["#E6EEF9", "#C5D6F0", "#9DBBE6", "#6C97D6", "#3B6FBE", "#1D4389", "#00072E"];
  const NO_DATA = "#E3E6EC";
  const LAND = "#F3F5F9";
  const SVGNS = "http://www.w3.org/2000/svg";

  let geoPromise = null;
  function loadGeo() {
    if (window.CBI_MAP_GEO) return Promise.resolve(window.CBI_MAP_GEO);
    if (!geoPromise) geoPromise = new Promise((res, rej) => {
      const s = document.createElement("script"); s.src = GEO_URL; s.onload = () => res(window.CBI_MAP_GEO); s.onerror = rej; document.head.appendChild(s);
    });
    return geoPromise;
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = v => (v === null || v === undefined || !Number.isFinite(v)) ? "Not scored" : v.toFixed(1);
  const isMarket = () => typeof isMarketView === "function" && isMarketView();
  const viewKey = () => isMarket() ? "markets" : "metros";
  const noun = () => isMarket() ? "market" : "metro";
  const plural = () => isMarket() ? "markets" : "metros";

  // Rows from the page model, keyed by the map id (CBSA code for metros, market id for markets).
  function modelRows() {
    const out = new Map();
    if (typeof MODEL === "undefined") return out;
    MODEL.forEach(m => out.set(String(m.cbsa), { id: String(m.cbsa), name: m.name, region: m.region, cbi: m.cbi, rank: m.nationalRank, rr: m.regionalRank, f: m.foundations, a: m.agents, o: m.outcomes, row: m }));
    return out;
  }
  function scoredCount(rows) { let n = 0; rows.forEach(r => { if (r.cbi !== null) n++; }); return n; }

  function quantileBreaks(values, k) {
    const v = values.filter(x => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
    if (!v.length) return [];
    const br = [];
    for (let i = 1; i < k; i++) {
      const pos = (v.length - 1) * i / k, lo = Math.floor(pos), hi = Math.ceil(pos);
      br.push(v[lo] + (v[hi] - v[lo]) * (pos - lo));
    }
    return br;
  }
  function classOf(v, br) { let c = 0; for (const b of br) { if (v > b) c++; } return Math.min(c, SCALE.length - 1); }
  function hex2rgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function shade(col, f) { const [r, g, b] = col[0] === "#" ? hex2rgb(col) : col.match(/\d+/g).map(Number); const m = x => Math.round(Math.max(0, Math.min(255, x * f))); return `rgb(${m(r)},${m(g)},${m(b)})`; }

  // ---------- path parsing ("M x y L x y ... Z") ----------
  const ringCache = new WeakMap();
  function ringsOf(geo, id, d) {
    let c = ringCache.get(geo); if (!c) { c = new Map(); ringCache.set(geo, c); }
    if (c.has(id)) return c.get(id);
    const rings = [];
    d.split("M").forEach(seg => {
      seg = seg.replace(/Z$/, "").trim(); if (!seg) return;
      const pts = seg.split("L").map(p => p.trim().split(/\s+/).map(Number));
      if (pts.length >= 3) rings.push(pts);
    });
    c.set(id, rings);
    return rings;
  }

  // ======================================================================
  // National map
  // ======================================================================
  const S = {
    measure: "cbi", mode: "3d", height: "score", region: "All",
    selected: null, hover: null, geo: null, built: false, breaks: [], rows: null,
    band: "top10", peers: [], riseFromBase: false, arcT0: 0, phoneAuto3d: false, peersOpen: false, leadRegion: null
  };

  function sectionHtml() {
    return `
    <section class="band band-white" id="cbiMapSection" aria-labelledby="cbiMapTitle">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-14 cbimap-outer">
        <h2 class="font-serif text-2xl sm:text-3xl font-bold text-accel-navy" id="cbiMapTitle">The Geography of Competitiveness</h2>
        <p class="cbimap-eyebrow">Map</p>
        <p class="text-sm sm:text-base text-accel-muted mt-2 max-w-3xl" id="cbiMapIntro"></p>
        <div class="cbimap-options-bar">
          <button type="button" class="cbimap-options-btn" id="cbiMapOptionsBtn" aria-expanded="false" aria-controls="cbiMapControls"><svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2 4h12M2 8h12M2 12h12"/><circle cx="5.5" cy="4" r="1.6" fill="#fff"/><circle cx="10.5" cy="8" r="1.6" fill="#fff"/><circle cx="6.5" cy="12" r="1.6" fill="#fff"/></svg>Options<span class="cbimap-options-sum" id="cbiMapOptionsSum"></span></button>
        </div>
        <div class="cbimap-controls" id="cbiMapControls" role="group" aria-label="Map controls">
          <div class="cbimap-ctl"><span class="cbimap-ctl-label" id="cbiMapMeasureLbl">Color by</span>
            <div class="cbimap-seg" role="radiogroup" aria-labelledby="cbiMapMeasureLbl" id="cbiMapMeasure">
              ${MEASURES.map((m, i) => `<button type="button" role="radio" data-measure="${m.key}" aria-checked="${i === 0}">${m.label}</button>`).join("")}
            </div></div>
          <div class="cbimap-ctl"><span class="cbimap-ctl-label" id="cbiMapModeLbl">View</span>
            <div class="cbimap-seg" role="radiogroup" aria-labelledby="cbiMapModeLbl" id="cbiMapMode">
              <button type="button" role="radio" data-mode="2d" aria-checked="false">2D map</button>
              <button type="button" role="radio" data-mode="3d" aria-checked="true">3D view</button>
            </div></div>
          <div class="cbimap-ctl" id="cbiMapHeightCtl" hidden><span class="cbimap-ctl-label" id="cbiMapHeightLbl">Height by</span>
            <div class="cbimap-seg" role="radiogroup" aria-labelledby="cbiMapHeightLbl" id="cbiMapHeight">
              <button type="button" role="radio" data-height="score" aria-checked="true">Score</button>
              <button type="button" role="radio" data-height="rank" aria-checked="false">Rank</button>
            </div></div>
          <div class="cbimap-ctl"><label class="cbimap-ctl-label" for="cbiMapBand">Show</label>
            <select id="cbiMapBand" class="cbimap-select">
              <option value="all">All</option>
              <option value="top10" selected>Top 10</option>
              <option value="top25">Top 25</option>
              <option value="top50">Top 50</option>
              <option value="bottom25">Bottom 25</option>
              <option value="bottom50">Bottom 50</option>
            </select></div>
          <div class="cbimap-ctl"><label class="cbimap-ctl-label" for="cbiMapRegion">Focus region</label>
            <select id="cbiMapRegion" class="cbimap-select">
              <option value="All">All regions</option>${REGIONS.map(r => `<option value="${r}">${r}</option>`).join("")}
            </select></div>
          <div class="cbimap-ctl cbimap-find"><label class="cbimap-ctl-label" for="cbiMapFind">Find</label>
            <div class="cbimap-find-box"><input id="cbiMapFind" class="cbimap-select" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="cbiMapFindResults" placeholder="Name, city or state" autocomplete="off" spellcheck="false">
            <ul id="cbiMapFindResults" class="cbimap-find-results" role="listbox" aria-label="Matching places" hidden></ul></div>
            <p id="cbiMapFindMsg" class="cbimap-find-msg" role="status" aria-live="polite" hidden></p></div>
        </div>
        <div class="cbimap-stage" id="cbiMapStage">
          <div class="cbimap-canvas-wrap" id="cbiMap2d"></div>
          <canvas class="cbimap-canvas3d" id="cbiMap3d" hidden aria-label="3D map" role="img"></canvas>
          <div class="cbimap-tip" id="cbiMapTip" hidden></div>
          <p class="cbimap-loading" id="cbiMapLoading">Loading map&hellip;</p>
          <div class="cbimap-legend" id="cbiMapLegend" role="img" aria-label="Color scale"></div>
        </div>
        <div class="cbimap-below">
          <div class="cbimap-card" id="cbiMapCard" aria-live="polite"></div>
        </div>
      </div>
    </section>`;
  }

  const CSS = `
  #cbiMapSection .cbimap-eyebrow { font-size: 0.8125rem; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; color: #2F5597; margin: 6px 0 0; }
  .cbimap-controls { display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: flex-end; margin: 18px 0 14px; }
  .cbimap-ctl { display: flex; flex-direction: column; gap: 5px; }
  .cbimap-ctl-label { font-size: 0.75rem; font-weight: 600; color: #5E5E5E; }
  .cbimap-seg { display: inline-flex; background: #F2F4F8; border: 1px solid #D5DCEA; border-radius: 9px; padding: 2px; }
  .cbimap-seg button { border: 0; background: transparent; font: inherit; font-size: 0.8125rem; font-weight: 600; color: #1B1B1B; padding: 6px 12px; border-radius: 7px; cursor: pointer; min-height: 32px; }
  .cbimap-seg button[aria-checked="true"] { background: #FFFFFF; color: #00072E; box-shadow: 0 1px 2px rgba(0,7,46,0.14), 0 0 0 0.5px rgba(0,7,46,0.06); }
  .cbimap-seg button:focus-visible, .cbimap-select:focus-visible, .cbimap-card a:focus-visible { outline: 2px solid #0163FD; outline-offset: 2px; }
  .cbimap-select { font: inherit; font-size: 0.8125rem; color: #1B1B1B; background: #fff; border: 1px solid #D5DCEA; border-radius: 8px; padding: 6px 10px; min-height: 36px; }
  .cbimap-find input { width: 190px; }
  .cbimap-ctl[hidden], .cbimap-canvas-wrap[hidden], .cbimap-canvas3d[hidden] { display: none !important; }
  .cbimap-stage { position: relative; background: #FFFFFF; border: 1px solid #D5DCEA; border-radius: 12px; overflow: hidden; }
  .cbimap-canvas-wrap svg { display: block; width: 100%; height: auto; }
  .cbimap-canvas3d { display: block; width: 100%; touch-action: pan-y; }
  .cbimap-loading { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #5E5E5E; font-size: 0.875rem; margin: 0; }
  .cbimap-tip { position: absolute; pointer-events: none; background: #FFFFFF; border: 1px solid #D5DCEA; border-radius: 8px; box-shadow: 0 4px 14px rgba(0,7,46,0.12); padding: 8px 10px; font-size: 0.8125rem; color: #1B1B1B; z-index: 3; max-width: 240px; }
  .cbimap-tip strong { display: block; color: #00072E; }
  .cbimap-below { display: block; margin-top: 14px; }
  .cbimap-options-bar { display: none; }
  .cbimap-options-btn { display: inline-flex; align-items: center; gap: 8px; font: inherit; font-size: 0.875rem; font-weight: 600; color: #00072E; background: #FFFFFF; border: 1px solid #D5DCEA; border-radius: 999px; padding: 7px 14px; min-height: 36px; cursor: pointer; }
  .cbimap-options-btn[aria-expanded="true"] { background: #F2F4F8; }
  .cbimap-options-btn:focus-visible { outline: 2px solid #0163FD; outline-offset: 2px; }
  .cbimap-options-sum { font-weight: 400; color: #5E5E5E; font-size: 0.75rem; }
  .cbimap-peers-fold > summary { display: none; }
  .cbimap-m-only { display: none; }
  @media (max-width: 640px) { .cbimap-m-only { display: block; } }
  .cbimap-legend-row { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; }
  .cbiloc .cbimap-legend { font-size: 0.8125rem; color: #1B1B1B; }
  .cbiloc .cbimap-sw { width: 18px; height: 12px; border: 1px solid rgba(0,7,46,0.12); }
  /* Floating heat-scale legend in the empty white space above the map drawing. */
  #cbiMapLegend.cbimap-legend { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); z-index: 2; pointer-events: none;
    display: flex; flex-wrap: nowrap; align-items: center; gap: 4px 14px; white-space: nowrap; max-width: calc(100% - 20px);
    background: rgba(255,255,255,0.94); border: 1px solid #D5DCEA; border-radius: 14px; padding: 5px 14px;
    box-shadow: 0 1px 3px rgba(0,7,46,0.08); font-size: 0.75rem; color: #1B1B1B; line-height: 1.2; }
  .cbimap-legend-title { font-weight: 600; color: #00072E; }
  .cbimap-legend-scale { display: inline-flex; align-items: center; gap: 6px; color: #5E5E5E; }
  .cbimap-heat { display: inline-block; width: 132px; height: 9px; border-radius: 999px; border: 1px solid rgba(0,7,46,0.12);
    background: linear-gradient(to right, ${SCALE.join(", ")}); }
  .cbimap-legend-item { display: inline-flex; align-items: center; gap: 5px; color: #5E5E5E; }
  .cbimap-sw { width: 14px; height: 10px; border-radius: 3px; border: 1px solid rgba(0,7,46,0.18); display: inline-block; }
  .cbimap-card { border: 1px solid #D5DCEA; border-radius: 10px; padding: 16px 18px; background: #FFFFFF; font-size: 0.875rem; min-height: 64px; }
  .cbimap-card h3 { font-family: 'Playfair Display', Georgia, serif; font-size: 1.1875rem; color: #00072E; margin: 0 0 4px; }
  .cbimap-card dl { display: grid; grid-template-columns: repeat(3, auto); gap: 2px 22px; margin: 6px 0 8px; justify-content: start; }
  .cbimap-card dt { font-size: 0.6875rem; color: #5E5E5E; font-weight: 600; }
  .cbimap-card dd { margin: 0; font-weight: 700; color: #00072E; font-variant-numeric: tabular-nums; }
  .cbimap-cmp { display: grid; grid-template-columns: 1fr; gap: 14px 32px; }
  @media (min-width: 900px) { .cbimap-cmp { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); } .cbimap-cmp-side { border-left: 1px solid #EEF1F6; padding-left: 32px; } }
  .cbimap-cmp .cbimap-peers { margin-top: 0; padding-top: 0; border-top: 0; }
  .cbimap-insight { margin: 10px 0 0; padding: 10px 12px; background: #F7F9FC; border-left: 3px solid #0163FD; border-radius: 6px; font-size: 0.875rem; color: #1B1B1B; line-height: 1.55; }
  .cbimap-insight strong { color: #00072E; }
  .cbimap-lead-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 16px; margin-bottom: 8px; }
  .cbimap-lead-head h3 { margin: 0; }
  .cbimap-lead-hint { margin: 0; font-size: 0.8125rem; color: #5E5E5E; }
  .cbimap-lead-grid { display: grid; grid-template-columns: 1fr; gap: 14px 32px; }
  @media (min-width: 760px) { .cbimap-lead-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr); } }
  .cbimap-lead-title { font-size: 0.75rem; font-weight: 700; color: #00072E; margin: 0 0 4px; }
  .cbimap-lead-list { list-style: none; margin: 0; padding: 0; font-size: 0.875rem; }
  .cbimap-lead-list li { border-bottom: 1px solid #EEF1F6; }
  .cbimap-lead-list li:last-child { border-bottom: 0; }
  .cbimap-lead-list button.cbimap-lb-row { display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; align-items: center; gap: 10px; width: 100%;
    background: none; border: 0; padding: 7px 6px; margin: 0; font: inherit; color: #00072E; text-align: left; cursor: pointer; border-radius: 8px; min-height: 44px; }
  .cbimap-lead-list button.cbimap-lb-row:hover { background: #F5F8FC; }
  .cbimap-lead-list button.cbimap-lb-row:focus-visible { outline: 2px solid #0163FD; outline-offset: -2px; }
  .cbimap-lb-badge { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 999px; background: #EAF0FA; color: #1D4389;
    font-size: 0.75rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .cbimap-lb-badge.is-first { background: #00072E; color: #FFFFFF; }
  .cbimap-lb-main { display: block; min-width: 0; }
  .cbimap-lb-name { display: block; font-weight: 600; color: #00072E; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.3; }
  .cbimap-lb-track { display: block; height: 5px; border-radius: 999px; background: #EEF1F6; margin-top: 5px; overflow: hidden; }
  .cbimap-lb-fill { display: block; height: 100%; border-radius: 999px; background: #3B6FBE; }
  .cbimap-lb-score { font-weight: 700; font-size: 0.9375rem; color: #00072E; font-variant-numeric: tabular-nums; white-space: nowrap; min-width: 2.6em; text-align: right; }
  .cbimap-regions { display: grid; grid-template-columns: 1fr; gap: 4px 28px; }
  @media (min-width: 641px) { .cbimap-regions { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .cbimap-region-name { font-size: 0.6875rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #2F5597; margin: 8px 0 0; }
  .cbimap-lead-phone-only { display: none; }
  .cbimap-regtabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; padding: 2px; background: #F2F4F8; border-radius: 10px; margin: 2px 0 4px; }
  .cbimap-regtabs button { font: inherit; font-size: 0.75rem; font-weight: 600; color: #2F5597; background: transparent; border: 0; border-radius: 8px; min-height: 34px; padding: 4px 2px; cursor: pointer; }
  .cbimap-regtabs button[aria-selected="true"] { background: #FFFFFF; color: #00072E; box-shadow: 0 1px 3px rgba(0,7,46,0.14); }
  .cbimap-regtabs button:focus-visible { outline: 2px solid #0163FD; outline-offset: 1px; }
  @media (max-width: 640px) {
    .cbimap-lead-phone-only { display: block; }
    .cbimap-lead-desk-only { display: none; }
    .cbimap-lead-list button.cbimap-lb-row { padding: 7px 2px; gap: 10px; }
  }
  .cbimap-card a { color: #2F5597; font-weight: 600; text-decoration: underline; }
  .cbimap-card .cbimap-card-empty { color: #5E5E5E; margin: 0; }
  .cbimap-peers { margin-top: 10px; padding-top: 8px; border-top: 1px solid #EEF1F6; }
  .cbimap-peers-title { font-size: 0.75rem; font-weight: 700; color: #00072E; margin: 0 0 2px; display: flex; align-items: center; gap: 6px; }
  .cbimap-peers-title::before { content: ""; width: 22px; height: 0; border-top: 3px dashed #E8A317; display: inline-block; filter: drop-shadow(0 0 0.6px #00072E); }
  .cbimap-peers-why { font-size: 0.75rem; color: #5E5E5E; margin: 0 0 4px; line-height: 1.45; }
  .cbimap-peers ul { list-style: none; margin: 0; padding: 0; font-size: 0.8125rem; }
  .cbimap-peers li { display: flex; justify-content: space-between; gap: 10px; padding: 4px 0; border-bottom: 1px solid #F3F5F9; }
  .cbimap-peers button { background: none; border: 0; padding: 0; font: inherit; color: #2F5597; text-decoration: underline; cursor: pointer; text-align: left; }
  .cbimap-peers button:focus-visible { outline: 2px solid #0163FD; outline-offset: 2px; }
  .cbimap-peers span.v { font-variant-numeric: tabular-nums; color: #1B1B1B; white-space: nowrap; }
  #cbiMap2d path.cbimap-area.is-soft { opacity: 0.55; }
  #cbiMap2d path.cbimap-area.is-peer { stroke: #0163FD; stroke-width: 1.6; }
  #cbiMap2d path.cbimap-area.is-band { stroke: #00072E; stroke-width: 1.1; }
  #cbiMap2d g.cbimap-arcs { pointer-events: none; }
  /* negative offset animates toward decreasing values, which moves dashes forward along the path (origin -> peer) */
  @keyframes cbimapArcOut { from { stroke-dashoffset: 0; } to { stroke-dashoffset: -14px; } }
  #cbiMap2d path.cbimap-arc-dash { animation: cbimapArcOut 1s linear infinite; }
  @media (prefers-reduced-motion: reduce) { #cbiMap2d path.cbimap-arc-dash { animation: none; stroke-dashoffset: 0; } }
  .cbimap-bandnote { font-size: 0.8125rem; color: #1B1B1B; margin: 0 0 10px; }
  #cbiMap2d path.cbimap-area { stroke: #FFFFFF; stroke-width: 0.6; vector-effect: non-scaling-stroke; cursor: pointer; transition: opacity 160ms ease; }
  #cbiMap2d path.cbimap-area.is-dim { opacity: 0.28; }
  #cbiMap2d path.cbimap-area.is-hover { stroke: #00072E; stroke-width: 1.4; }
  #cbiMap2d path.cbimap-area.is-selected { stroke: #00072E; stroke-width: 2; }
  #cbiMap2d path.cbimap-area:focus { outline: none; stroke: #0163FD; stroke-width: 2; }
  @media (prefers-reduced-motion: reduce) { #cbiMap2d path.cbimap-area { transition: none; } }
  @media (max-width: 640px) {
    .cbimap-controls { gap: 10px 12px; }
    .cbimap-seg button { padding: 6px 9px; font-size: 0.75rem; }
    /* Phone: full-width map, controls behind one Options button */
    #cbiMapSection .cbimap-outer { padding-left: 0; padding-right: 0; }
    #cbiMapSection .cbimap-outer > :not(.cbimap-stage) { margin-left: 16px; margin-right: 16px; }
    #cbiMapSection .cbimap-stage { border-left: 0; border-right: 0; border-radius: 0; }
    .cbimap-options-bar { display: flex; margin-top: 14px; margin-bottom: 12px; }
    .cbimap-controls { display: none; margin: 0 16px 12px; padding: 12px; border: 1px solid #D5DCEA; border-radius: 12px; background: #FBFCFE; }
    .cbimap-controls.is-open { display: flex; }
    .cbimap-find { display: flex; }
    .cbimap-find input { width: 100%; }
    .cbimap-below { margin-left: 16px; margin-right: 16px; }
    .cbimap-card .cbimap-desk-only { display: none !important; }
    .cbimap-peers-fold > summary { list-style: none; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 40px; font-size: 0.8125rem; font-weight: 700; color: #00072E; }
    .cbimap-peers-fold > summary::-webkit-details-marker { display: none; }
    .cbimap-peers-fold > summary::after { content: ""; width: 8px; height: 8px; border-right: 2px solid #2F5597; border-bottom: 2px solid #2F5597; transform: rotate(45deg); margin-right: 4px; transition: transform 160ms ease; }
    .cbimap-peers-fold[open] > summary::after { transform: rotate(-135deg); }
    .cbimap-peers-fold > summary:focus-visible { outline: 2px solid #0163FD; outline-offset: 2px; border-radius: 6px; }
    .cbimap-peers-fold .cbimap-peers { margin-top: 0; }
    .cbimap-m-profile { display: inline-block; margin-top: 8px; }
    #cbiMapLegend.cbimap-legend { top: 6px; gap: 2px 8px; padding: 4px 10px; font-size: 0.6563rem; flex-wrap: wrap; justify-content: center; }
    .cbimap-heat { width: 64px; height: 8px; }
    .cbimap-card { padding: 12px 14px; }
    .cbimap-card dl { gap: 2px 16px; }
  }

  /* ---- redesigned selected-area tile: peer comparison as the visual focus ---- */
  .cbimap-tile-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px 24px; padding-bottom: 14px; border-bottom: 1px solid #EEF1F6; }
  .cbimap-tile-id { min-width: 0; flex: 1 1 260px; }
  .cbimap-card .cbimap-tile-id h3 { font-size: 1.375rem; line-height: 1.25; margin: 0 0 6px; }
  .cbimap-tile-meta { margin: 0; font-size: 0.875rem; color: #5E5E5E; display: flex; flex-wrap: wrap; gap: 2px 0; }
  .cbimap-tile-meta span { white-space: nowrap; }
  .cbimap-tile-meta span + span::before { content: "·"; margin: 0 8px; color: #9AA4B5; }
  .cbimap-tile-meta strong { color: #00072E; font-weight: 700; font-variant-numeric: tabular-nums; }
  .cbimap-tile-score { display: flex; flex-direction: column; align-items: flex-end; text-align: right; }
  .cbimap-tile-score .v { font-family: 'Playfair Display', Georgia, serif; font-size: 2.125rem; line-height: 1; font-weight: 700; color: #00072E; font-variant-numeric: tabular-nums; }
  .cbimap-tile-score .l { font-size: 0.75rem; font-weight: 600; color: #5E5E5E; margin-top: 4px; }
  .cbimap-card .cbimap-tile-link { display: inline-flex; align-items: center; min-height: 32px; margin-top: 6px; font-size: 0.875rem; }
  .cbimap-tile-peers { padding-top: 14px; }
  .cbimap-tile-peers-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 16px; margin-bottom: 12px; }
  .cbimap-tile-peers-head h4 { margin: 0; font-size: 1rem; font-weight: 700; color: #00072E; display: flex; align-items: center; gap: 8px; }
  .cbimap-tile-peers-head h4::before { content: ""; width: 22px; height: 0; border-top: 3px dashed #E8A317; display: inline-block; }
  .cbimap-tile-take { margin: 0; font-size: 0.875rem; color: #1B1B1B; }
  .cbimap-tile-take strong { color: #00072E; }
  .cbimap-tile-grid { display: grid; grid-template-columns: 1fr; gap: 20px 36px; }
  @media (min-width: 900px) { .cbimap-tile-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); } }
  .cbimap-chart-title { margin: 0 0 8px; font-size: 0.75rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #2F5597; }
  .cbimap-cb { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
  .cbimap-cb li { display: grid; grid-template-columns: minmax(0, 38%) minmax(0, 1fr) 42px 48px; align-items: center; gap: 10px; min-height: 36px; }
  .cbimap-cb .nm { font-size: 0.8125rem; color: #1B1B1B; line-height: 1.25; overflow-wrap: anywhere; }
  .cbimap-cb .nm button { background: none; border: 0; padding: 0; font: inherit; color: #2F5597; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; text-align: left; min-height: 32px; }
  .cbimap-cb .nm button:focus-visible { outline: 2px solid #0163FD; outline-offset: 2px; border-radius: 4px; }
  .cbimap-cb li.is-self .nm { font-weight: 700; color: #00072E; }
  .cbimap-cb .tr { position: relative; display: block; height: 14px; border-radius: 4px; background: #F2F4F8; overflow: hidden; }
  .cbimap-cb .fl { display: block; height: 100%; border-radius: 4px; background: #B9C6DC; }
  .cbimap-cb li.is-self .fl { background: #0163FD; }
  .cbimap-cb .dl { font-size: 0.75rem; font-weight: 600; color: #5E5E5E; text-align: right; font-variant-numeric: tabular-nums; }
  .cbimap-cb .vl { font-size: 0.875rem; font-weight: 700; color: #00072E; text-align: right; font-variant-numeric: tabular-nums; }
  .cbimap-pg { display: grid; gap: 12px; }
  .cbimap-pg-legend { list-style: none; margin: 0 0 8px; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 0.75rem; color: #1B1B1B; }
  .cbimap-pg-legend li { display: inline-flex; align-items: center; gap: 6px; }
  .cbimap-pg-legend .sw { width: 12px; height: 12px; border-radius: 3px; display: inline-block; }
  .cbimap-pg-row { display: grid; grid-template-columns: minmax(0, 30%) minmax(0, 1fr); gap: 10px; align-items: center; }
  .cbimap-pg-name { font-size: 0.8125rem; font-weight: 600; color: #1B1B1B; line-height: 1.25; }
  .cbimap-pg-bars { display: grid; gap: 3px; }
  .cbimap-pg-bar { display: grid; grid-template-columns: minmax(0, 1fr) 36px; gap: 8px; align-items: center; }
  .cbimap-pg-bar .tr { display: block; height: 8px; border-radius: 3px; background: #F2F4F8; overflow: hidden; }
  .cbimap-pg-bar .fl { display: block; height: 100%; border-radius: 3px; }
  .cbimap-pg-bar .vl { font-size: 0.75rem; font-weight: 600; color: #1B1B1B; text-align: right; font-variant-numeric: tabular-nums; }
  .cbimap-pg-bar.is-self .vl { font-weight: 700; color: #00072E; }
  .cbimap-why { min-width: 0; }
  .cbimap-why-text { margin: 0; font-size: 0.9375rem; line-height: 1.55; color: #1B1B1B; }
  .cbimap-why-src { margin: 10px 0 0; font-size: 0.75rem; line-height: 1.45; color: #5E5E5E; }
  .cbimap-why-link { background: none; border: 0; padding: 0; font: inherit; color: #2F5597; text-decoration: underline; cursor: pointer; }
  .cbimap-why-link:focus-visible { outline: 2px solid #0163FD; outline-offset: 2px; }
  .cbimap-tile-gaps { margin: 16px 0 0; padding: 10px 12px; background: #F7F9FC; border-radius: 8px; font-size: 0.875rem; line-height: 1.5; color: #1B1B1B; }
  .cbimap-tile-gaps strong { color: #00072E; }
  @media (max-width: 640px) {
    .cbimap-card .cbimap-tile-id h3 { font-size: 1.1875rem; }
    .cbimap-tile-score .v { font-size: 1.75rem; }
    .cbimap-cb li { grid-template-columns: minmax(0, 42%) minmax(0, 1fr) 38px 44px; gap: 8px; }
    .cbimap-tile-head { flex-wrap: nowrap; }
    .cbimap-tile-score { flex: 0 0 auto; }
    .cbimap-pg-row { grid-template-columns: 1fr; gap: 4px; }
  }

  /* Find: live suggestions, keyboard selection, and a message when nothing matches */
  .cbimap-find-box { position: relative; }
  .cbimap-find-box input { width: 190px; }
  .cbimap-find-results { position: absolute; z-index: 20; top: calc(100% + 4px); left: 0; min-width: 280px; max-width: min(420px, 90vw); max-height: 320px; overflow-y: auto;
    margin: 0; padding: 4px; list-style: none; background: #FFFFFF; border: 1px solid #D5DCEA; border-radius: 10px; box-shadow: 0 10px 28px rgba(0,7,46,0.14); }
  .cbimap-find-results[hidden] { display: none; }
  .cbimap-find-results li { display: flex; justify-content: space-between; gap: 12px; align-items: center; padding: 9px 10px; min-height: 40px; border-radius: 7px; font-size: 0.8125rem; color: #1B1B1B; cursor: pointer; }
  .cbimap-find-results li .st { color: #5E5E5E; font-size: 0.75rem; white-space: nowrap; }
  .cbimap-find-results li.is-active, .cbimap-find-results li:hover { background: #F2F6FF; }
  .cbimap-find-results li.is-state { font-weight: 600; color: #00072E; }
  .cbimap-find-msg { margin: 4px 0 0; font-size: 0.75rem; color: #5E5E5E; max-width: 260px; line-height: 1.4; }
  .cbimap-find-msg[hidden] { display: none; }
  .cbimap-find-msg.is-none { color: #B42318; }
  #cbiMap2d path.cbimap-area.is-found { stroke: #0163FD; stroke-width: 1.8; }
  @media (max-width: 640px) { .cbimap-find-box, .cbimap-find-box input { width: 100%; } .cbimap-find-results { min-width: 0; width: 100%; } }
  .cbiloc { display: grid; grid-template-columns: 1fr; gap: 16px; }
  @media (min-width: 820px) { .cbiloc { grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); align-items: center; } }
  .cbiloc svg { display: block; width: 100%; height: auto; background: #FFFFFF; border: 1px solid #D5DCEA; border-radius: 10px; }
  .cbiloc path.cbiloc-area { cursor: pointer; }
  .cbiloc path.cbiloc-area:hover { stroke: #00072E; stroke-width: 1.5; vector-effect: non-scaling-stroke; }
  .cbiloc-side p { margin: 0 0 10px; font-size: 0.875rem; color: #1B1B1B; line-height: 1.55; }
  .cbiloc-list { list-style: none; margin: 0; padding: 0; font-size: 0.8125rem; }
  .cbiloc-list li { display: flex; justify-content: space-between; gap: 10px; padding: 5px 0; border-bottom: 1px solid #EEF1F6; }
  .cbiloc-list button { background: none; border: 0; padding: 0; font: inherit; color: #2F5597; text-decoration: underline; cursor: pointer; text-align: left; }
  .cbiloc-list .cbiloc-self { font-weight: 700; color: #00072E; }
  .cbiloc-list span.v { font-variant-numeric: tabular-nums; color: #1B1B1B; white-space: nowrap; }
  `;

  function addCss() { if (document.getElementById("cbiMapsCss")) return; const s = document.createElement("style"); s.id = "cbiMapsCss"; s.textContent = CSS; document.head.appendChild(s); }

  function insertSection() {
    if (document.getElementById("cbiMapSection")) return;
    const why = document.getElementById("whyCbi");
    const host = why ? (why.nextElementSibling || why.parentElement) : null;
    const wrap = document.createElement("div"); wrap.innerHTML = sectionHtml();
    const node = wrap.firstElementChild;
    if (why && why.parentElement) why.parentElement.insertBefore(node, why.nextElementSibling);
    else document.getElementById("page-overview").appendChild(node);
  }

  // The national map has one home on the overview (after "Why the Regional CBI Matters") and one on the
  // Explore Map & Rankings page (#hubMapSlot). The single map section moves between them with the page,
  // so its controls, selection and ids are never duplicated.
  let mapHome = null;
  function placeMapSection() {
    const sec = document.getElementById("cbiMapSection");
    const hub = document.getElementById("page-hub");
    const slot = document.getElementById("hubMapSlot");
    if (!sec) return;
    if (!mapHome) mapHome = { parent: sec.parentElement, next: sec.nextElementSibling };
    const onHub = !!(hub && slot && !hub.classList.contains("hidden"));
    if (onHub) {
      if (sec.parentElement !== slot) slot.appendChild(sec);
      sec.classList.add("in-hub");
    } else if (mapHome.parent && sec.parentElement !== mapHome.parent) {
      if (mapHome.next && mapHome.next.parentElement === mapHome.parent) mapHome.parent.insertBefore(sec, mapHome.next);
      else mapHome.parent.appendChild(sec);
      sec.classList.remove("in-hub");
    } else sec.classList.remove("in-hub");
    if (onHub && !S.built) startMap();
    if (S.built && sec.offsetParent !== null) {
      try { if (S.mode === "3d") draw3d(); else placeLegend(); } catch (e) { console.error("map place", e); }
    }
  }
  function hookNavigation() {
    if (typeof window.navigateTo !== "function" || window.navigateTo.__mapsPlace) return;
    const prev = window.navigateTo;
    const w = function () { const r = prev.apply(this, arguments); try { placeMapSection(); } catch (e) { console.error("map place", e); } return r; };
    w.__mapsPlace = true;
    Object.keys(prev).forEach(k => { w[k] = prev[k]; });
    window.navigateTo = w;
    try { navigateTo = w; } catch (e) {}
  }
  let startMap = () => {};

  // ---------- data helpers ----------
  function geoSet() { return S.geo[viewKey()]; }
  // Default view: the area ranked #1 nationally in published 2027.1 is selected, and the map opens in 3D.
  function nationalTopId() {
    refreshRows();
    let best = null;
    S.rows.forEach(r => { if (r.cbi !== null && r.rank === 1 && (!best || r.name.localeCompare(best.name) < 0)) best = r; });
    return best ? best.id : null;
  }
  function selectDefaultTop() {
    const id = nationalTopId();
    if (!id) return;
    S.selected = id;
    refreshPeers();
  }
  function refreshRows() { S.rows = modelRows(); }
  function measureVal(r) { return r ? r[S.measure] : null; }
  function computeBreaks() {
    const g = geoSet(); const vals = [];
    S.rows.forEach((r, id) => { if (g[id]) vals.push(measureVal(r)); });
    S.breaks = quantileBreaks(vals, SCALE.length);
  }
  function colorFor(r) {
    const v = measureVal(r);
    if (!r || v === null || v === undefined) return NO_DATA;
    return SCALE[classOf(v, S.breaks)];
  }
  function inFocusRegion(r) { return S.region === "All" || (r && r.region === S.region); }

  // Inset labels sit centered under each inset (Alaska and Hawaii were moved down and left for separation).
  const INSET_LABELS = [["Alaska", 125, 547, "middle"], ["Hawaii", 291, 545, "middle"], ["Puerto Rico", 772, 604, "start"]];
  // ---------- peers (same definition as the profile "Peer Comparison" and the explorer comparison) ----------
  // The three areas with the most similar population and characteristics, from assets/peers.js. Rank is not used.
  function peersOf(id) {
    const m = S.rows.get(id);
    if (!m || m.cbi === null) return [];
    const table = (window.CBI_PEERS || {})[isMarket() ? "market" : "metro"] || {};
    return (table[String(id)] || []).map(pid => S.rows.get(String(pid))).filter(x => x && x.cbi !== null).slice(0, 3).map(x => ({ m: x }));
  }
  function refreshPeers() { S.peers = S.selected ? peersOf(S.selected).map(p => p.m.id) : []; S.arcT0 = performance.now(); }
  const isPeer = id => !!S.selected && S.peers.includes(id);

  // ---------- top / bottom band ----------
  const BANDS = { top10: ["top", 10], top25: ["top", 25], top50: ["top", 50], bottom25: ["bottom", 25], bottom50: ["bottom", 50] };
  function bandSet() {
    if (S.band === "all" || !BANDS[S.band]) return null;
    if (S.bandKey === cacheBandKey()) return S.bandSet;
    const [dir, n] = BANDS[S.band];
    const pool = [...S.rows.values()].filter(r => geoSet()[r.id] && r.cbi !== null && measureVal(r) !== null && measureVal(r) !== undefined && (S.region === "All" || r.region === S.region));
    pool.sort((a, b) => (dir === "top" ? measureVal(b) - measureVal(a) : measureVal(a) - measureVal(b)) || a.name.localeCompare(b.name));
    const set = new Set();
    if (pool.length <= n) pool.forEach(r => set.add(r.id));
    else { const cut = measureVal(pool[n - 1]); pool.forEach(r => { if (dir === "top" ? measureVal(r) >= cut : measureVal(r) <= cut) set.add(r.id); }); }
    S.bandSet = set; S.bandPool = pool.length; S.bandKey = cacheBandKey();
    return set;
  }
  function cacheBandKey() { return [S.band, S.measure, S.region, viewKey(), S.rows && S.rows.size].join("|"); }
  function bandLabel() {
    if (S.band === "all") return "";
    const [dir, n] = BANDS[S.band];
    const ml = S.measure === "cbi" ? "composite CBI" : MEASURES.find(m => m.key === S.measure).full;
    return (dir === "top" ? "Top " : "Bottom ") + n + " " + plural() + " by " + ml + (S.region !== "All" ? " in the " + S.region : "");
  }
  // ---------- 2D ----------
  function build2d() {
    const host = document.getElementById("cbiMap2d");
    const [W, H] = S.geo.viewBox;
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("role", "img");
    svg.id = "cbiMapSvg";
    const land = document.createElementNS(SVGNS, "g");
    Object.entries(S.geo.states).forEach(([st, d]) => { const p = document.createElementNS(SVGNS, "path"); p.setAttribute("d", d); p.setAttribute("fill", LAND); land.appendChild(p); });
    svg.appendChild(land);
    ["metros", "markets"].forEach(k => {
      const g = document.createElementNS(SVGNS, "g"); g.setAttribute("data-layer", k);
      Object.entries(S.geo[k]).forEach(([id, f]) => {
        if (["60", "66", "69", "78"].includes(f.st)) return;
        const p = document.createElementNS(SVGNS, "path");
        p.setAttribute("d", f.d); p.setAttribute("class", "cbimap-area"); p.setAttribute("data-id", id);
        p.setAttribute("fill-rule", "evenodd");
        g.appendChild(p);
      });
      svg.appendChild(g);
    });
    const borders = document.createElementNS(SVGNS, "g"); borders.setAttribute("pointer-events", "none");
    Object.entries(S.geo.states).forEach(([st, d]) => { const p = document.createElementNS(SVGNS, "path"); p.setAttribute("d", d); p.setAttribute("fill", "none"); p.setAttribute("stroke", "#9AA4B5"); p.setAttribute("stroke-width", "0.7"); p.setAttribute("vector-effect", "non-scaling-stroke"); borders.appendChild(p); });
    svg.appendChild(borders);
    // inset labels
    INSET_LABELS.forEach(([t, x, y, anchor]) => {
      const el = document.createElementNS(SVGNS, "text"); el.setAttribute("x", x); el.setAttribute("y", y); el.setAttribute("text-anchor", anchor); el.setAttribute("font-size", "13"); el.setAttribute("fill", "#5E5E5E"); el.setAttribute("font-family", "Open Sans, sans-serif"); el.textContent = t; svg.appendChild(el);
    });
    host.innerHTML = ""; host.appendChild(svg);
    svg.addEventListener("pointermove", e => { if (e.pointerType === "touch") return; const t = e.target.closest("path.cbimap-area"); onHover(t ? t.getAttribute("data-id") : null, e); });
    svg.addEventListener("pointerleave", () => onHover(null));
    svg.addEventListener("click", e => { const t = e.target.closest("path.cbimap-area"); if (t) select(t.getAttribute("data-id")); else select(null); });
  }

  function paint2d() {
    const svg = document.getElementById("cbiMapSvg"); if (!svg) return;
    const k = viewKey();
    svg.querySelectorAll("g[data-layer]").forEach(g => { g.style.display = g.getAttribute("data-layer") === k ? "" : "none"; });
    const g = geoSet();
    svg.querySelectorAll(`g[data-layer="${k}"] path`).forEach(p => {
      const id = p.getAttribute("data-id"); const r = S.rows.get(id);
      p.setAttribute("fill", colorFor(r));
      const band = bandSet();
      const sel = S.selected, peer = isPeer(id);
      let dim = !inFocusRegion(r), soft = false;
      if (band && !band.has(id) && id !== sel && !peer) dim = true;
      if (sel && id !== sel && !peer && !dim) soft = true;
      p.classList.toggle("is-dim", dim);
      p.classList.toggle("is-soft", soft);
      p.classList.toggle("is-band", !!band && band.has(id) && !sel);
      p.classList.toggle("is-peer", peer);
      p.classList.toggle("is-selected", sel === id);
      p.classList.toggle("is-hover", S.hover === id && sel !== id);
    });
    drawArcs2d();
    svg.setAttribute("aria-label", `${isMarket() ? "Market" : "Metro"} map colored by ${measureLabel()}`);
  }
  function measureLabel() { const m = MEASURES.find(x => x.key === S.measure); return m.full || (m.key === "cbi" ? "composite CBI score" : m.label); }

  // ---------- 3D (canvas extrusion) ----------
  const T3 = { ky: 0.56, maxH: 64, liftArea: 30, liftPeer: 16, liftBand: 12, liftRegion: 18, W: 975, H: 624 };
  const anim = { h: new Map(), lift: new Map(), fromH: new Map(), fromL: new Map(), raf: 0, t0: 0, dur: 460 };
  // Start a new transition from whatever is on screen now. fromBase makes every shape rise from the flat base.
  function beginAnim(fromBase) {
    cancelAnimationFrame(anim.raf);
    anim.fromH = fromBase ? new Map() : new Map(anim.h);
    anim.fromL = fromBase ? new Map() : new Map(anim.lift);
    anim.t0 = performance.now();
  }
  const PHONE = () => window.matchMedia && window.matchMedia("(max-width: 640px)").matches;
  // On phones, an automatic switch to 3D (after a selection, a Top/Bottom filter, or a region focus) keeps every
  // shape flat on the base and raises only the selection, so it stands out. Choosing 3D from Options uses score heights.
  function phoneFocus3d() { return PHONE() && S.mode === "3d" && S.phoneAuto3d; }
  // Heights are in map units (975 wide), so on a ~390 px phone they shrink to ~40%. Scale the phone focus rise up
  // so the selection, its peers, or a filtered group clearly stand above the flat base on screen.
  function phoneRiseBoost() {
    if (!phoneFocus3d()) return 1;
    const wrap = document.getElementById("cbiMapStage");
    const scale = ((wrap && wrap.clientWidth) || 390) / T3.W;
    return Math.max(1, Math.min(3, 0.68 / scale));
  }
  function topPad3d() {
    const base = T3.maxH + T3.liftArea + 8;
    if (!phoneFocus3d()) return base;
    const wrap = document.getElementById("cbiMapStage");
    const scale = ((wrap && wrap.clientWidth) || 390) / T3.W;
    // room for the tallest raised shape plus its label
    return Math.max(base, (30 + 22) * phoneRiseBoost() + 34 / scale);
  }
  function targetHeight(id, r) {
    if (!r || r.cbi === null) return 0;
    if (phoneFocus3d()) {
      // give the raised selection a little body so its colored sides read on a small screen
      if (S.selected === id) return 22 * phoneRiseBoost();
      if (isPeer(id)) return 11 * phoneRiseBoost();
      // Top/Bottom filter or focused region with nothing selected: that group gets a little body too
      if (!S.selected) {
        const band = bandSet();
        if (band) return band.has(id) ? 18 * phoneRiseBoost() : 0;
        if (S.region !== "All" && r && r.region === S.region) return 18 * phoneRiseBoost();
      }
      return 0;
    }
    const band = bandSet();
    if (band && !band.has(id) && S.selected !== id && !isPeer(id) && S.hover !== id) return 0;
    if (S.region !== "All" && r.region !== S.region && S.selected !== id && !isPeer(id) && S.hover !== id) return 0;
    if (S.height === "rank") {
      const n = scoredCount(S.rows); if (!r.rank || n < 2) return 4;
      return 3 + (1 - (r.rank - 1) / (n - 1)) * (T3.maxH - 3);
    }
    const v = measureVal(r); if (v === null || v === undefined) return 0;
    return 3 + Math.max(0, Math.min(100, v)) / 100 * (T3.maxH - 3);
  }
  function targetLift(id, r) {
    if (phoneFocus3d() && S.selected && S.selected !== id && !isPeer(id)) {
      // with a selection, only it (and its peers, partway) rises
      if (S.hover === id) return T3.liftPeer * phoneRiseBoost();
      return 0;
    }
    const pb = phoneRiseBoost();
    if (S.selected === id) return T3.liftArea * pb;
    if (isPeer(id)) return T3.liftPeer * pb;
    if (S.hover === id) return (S.selected ? T3.liftPeer : T3.liftArea) * pb;
    const band = bandSet();
    if (band) return band.has(id) ? (phoneFocus3d() ? 30 * pb : T3.liftBand) : 0;
    if (S.region !== "All" && r && r.region === S.region) return phoneFocus3d() ? 30 * pb : T3.liftRegion;
    return 0;
  }
  let shapes3d = [];
  function prep3d() {
    const g = geoSet(); const k = viewKey();
    if (shapes3d.key === k && shapes3d.geo === S.geo) return;
    const arr = [];
    Object.entries(g).forEach(([id, f]) => {
      if (["60", "66", "69", "78"].includes(f.st)) return;
      const rings = ringsOf(S.geo[k], id, f.d);
      // drop tiny island slivers (under ~2.6 px²) so they do not become spikes in the extrusion
      let big = rings.filter(r => Math.abs(signedArea(r)) >= 2.6);
      if (!big.length && rings.length) big = [rings.slice().sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)))[0]];
      rings.length = 0; big.forEach(r => rings.push(r));
      const p = new Path2D(); rings.forEach(r => { p.moveTo(r[0][0], r[0][1]); for (let i = 1; i < r.length; i++) p.lineTo(r[i][0], r[i][1]); p.closePath(); });
      arr.push({ id, rings, path: p, depth: f.c[1], b: f.b });
    });
    arr.sort((a, b) => a.depth - b.depth);
    arr.key = k; arr.geo = S.geo; shapes3d = arr;
  }
  function draw3d() {
    const cv = document.getElementById("cbiMap3d"); if (!cv || cv.hidden) return;
    prep3d();
    const wrap = document.getElementById("cbiMapStage");
    const cssW = wrap.clientWidth; const topPad = topPad3d();
    const scale = cssW / T3.W;
    const cssH = (T3.H * T3.ky + topPad + 6) * scale;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) { cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr); }
    cv.style.height = cssH + "px";
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, dpr * scale * topPad);
    ctx.clearRect(-10, -topPad - 10, T3.W + 20, T3.H * T3.ky + topPad + 20);
    const ky = T3.ky;
    // ground: state outlines, flat
    ctx.save(); ctx.scale(1, ky);
    ctx.fillStyle = LAND; ctx.strokeStyle = "#C3CAD6"; ctx.lineWidth = 0.7 / scale;
    groundPaths().forEach(p => { ctx.fill(p); ctx.stroke(p); });
    ctx.restore();
    const labelFont = `${12 / scale}px "Open Sans", sans-serif`;
    let moving = false;
    // time-based ease-out (~460 ms) from the heights captured when the last change happened
    const now = performance.now();
    const reduced = REDUCED();
    const t = reduced ? 1 : Math.min(1, (now - anim.t0) / anim.dur);
    const ease = 1 - Math.pow(1 - t, 3);
    shapes3d.forEach(s => {
      const r = S.rows.get(s.id);
      const th = targetHeight(s.id, r), tl = targetLift(s.id, r);
      let fh = anim.fromH.get(s.id), fl = anim.fromL.get(s.id);
      if (fh === undefined) fh = 0; if (fl === undefined) fl = 0;
      const ch = fh + (th - fh) * ease, cl = fl + (tl - fl) * ease;
      anim.h.set(s.id, ch); anim.lift.set(s.id, cl);
      s.h = ch; s.lift = cl; s.r = r;
    });
    if (t < 1) moving = true;
    const arcsOn = !!S.selected && S.peers.length > 0;
    if (arcsOn && !reduced) moving = true;
    // pass 1: shadows on the ground for raised shapes
    ctx.save(); ctx.scale(1, ky);
    shapes3d.forEach(s => {
      if (s.lift > 0.5) { ctx.save(); ctx.translate(3, 5); ctx.fillStyle = "rgba(0,7,46,0.16)"; ctx.fill(s.path, "evenodd"); ctx.restore(); }
    });
    ctx.restore();
    // pass 2: prisms back to front
    const order = shapes3d.slice().sort((a, b) => (a.depth) - (b.depth));
    order.forEach(s => drawPrism(ctx, s, scale, false));
    // pass 3: focused shapes on top so their outline stays readable
    order.forEach(s => { if (S.selected === s.id || S.hover === s.id) drawPrism(ctx, s, scale, true); });
    // peer arcs
    if (S.selected && S.peers.length) drawArcs3d(ctx, scale);
    // focused-area label
    const fid = S.hover || S.selected;
    const fshape = fid ? shapes3d.find(s => s.id === fid) : null;
    if (fshape && fshape.r) {
      const g = geoSet()[fid];
      const lx = g.c[0], ly = g.b[1] * ky - (fshape.h + fshape.lift) - 8 / scale;
      const txt = fshape.r.name;
      ctx.font = "600 " + (12.5 / scale) + "px 'Open Sans', sans-serif";
      const w = ctx.measureText(txt).width, pad = 5 / scale, hh = 18 / scale;
      let bx = Math.max(2, Math.min(T3.W - w - 2 * pad - 2, lx - w / 2 - pad));
      const by = ly - hh;
      ctx.save();
      ctx.fillStyle = "#FFFFFF"; ctx.strokeStyle = "#00072E"; ctx.lineWidth = 1 / scale;
      ctx.beginPath(); ctx.rect(bx, by, w + 2 * pad, hh); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#00072E"; ctx.textBaseline = "middle"; ctx.fillText(txt, bx + pad, by + hh / 2);
      ctx.restore();
    }
    // labels
    ctx.fillStyle = "#5E5E5E"; ctx.font = labelFont;
    ctx.font = `${Math.max(12, 10.5 / scale)}px "Open Sans", sans-serif`;
    ctx.save(); INSET_LABELS.forEach(([t, x, y, anchor]) => { ctx.textAlign = anchor; ctx.fillText(t, x, y * ky); }); ctx.restore();
    if (moving) { cancelAnimationFrame(anim.raf); anim.raf = requestAnimationFrame(draw3d); }
    // peer arcs keep redrawing, so place the legend once the rise animation has settled
    if (t >= 1) {
      const key = [S.selected, S.hover, S.band, S.region, S.measure, S.height, viewKey(), cv.width, cv.height, document.getElementById("cbiMapLegend").textContent].join("|");
      if (key !== legendPlaced.key) { legendPlaced.key = key; placeLegend(); }
    }
  }
  let _ground = null;
  function groundPaths() {
    if (_ground) return _ground;
    _ground = Object.values(S.geo.states).map(d => new Path2D(d));
    return _ground;
  }
  function mixWhite(col, t) {
    let rgb;
    if (col[0] === "#") rgb = hex2rgb(col); else rgb = col.match(/\d+/g).map(Number);
    const m = x => Math.round(x + (255 - x) * t);
    return `rgb(${m(rgb[0])},${m(rgb[1])},${m(rgb[2])})`;
  }
  function signedArea(r) { let s = 0; for (let i = 0, n = r.length; i < n; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % n]; s += x1 * y2 - x2 * y1; } return s / 2; }
  function drawPrism(ctx, s, scale, focusedPass) {
    const ky = T3.ky;
    const r = s.r;
    let base = colorFor(r);
    const band = bandSet();
    const peer = isPeer(s.id);
    let dim = !inFocusRegion(r) && S.region !== "All";
    if (band && !band.has(s.id) && S.selected !== s.id && !peer) dim = true;
    const focused = S.selected === s.id || S.hover === s.id;
    if (dim && !focused) base = mixWhite(base, 0.5);
    else if (S.selected && S.selected !== s.id && !peer && !focused) base = mixWhite(base, phoneFocus3d() ? 0.35 : 0.2);
    const top = s.h + s.lift;
    const yTop = -top, yBot = -s.lift;
    ctx.save();
    if (focusedPass) { ctx.shadowColor = "rgba(0,7,46,0.28)"; ctx.shadowBlur = 7 / scale; ctx.shadowOffsetY = 3 / scale; }
    if (top > 0.3) {
      // side walls: only edges facing the viewer (south-facing), filled as one path per ring
      s.rings.forEach((ring, ri) => {
        const ccw = signedArea(ring) < 0; // in screen coords (y down) exterior rings are clockwise; holes opposite
        ctx.beginPath();
        for (let i = 0; i < ring.length; i++) {
          const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
          const facesViewer = ccw ? (x2 > x1) : (x2 < x1);
          if (!facesViewer) continue;
          ctx.moveTo(x1, y1 * ky + yTop); ctx.lineTo(x2, y2 * ky + yTop); ctx.lineTo(x2, y2 * ky + yBot); ctx.lineTo(x1, y1 * ky + yBot); ctx.closePath();
        }
        // sides are a shaded version of the area's own top color: lighter near the top, slightly darker toward the base
        const grad = ctx.createLinearGradient(0, yTop, 0, Math.min(yBot, yTop + 0.01));
        grad.addColorStop(0, mixWhite(base, ri === 0 ? 0.22 : 0.12));
        grad.addColorStop(1, shade(base, ri === 0 ? 0.86 : 0.78));
        ctx.fillStyle = grad;
        ctx.fill();
        // thin seam in a darker tint of the same color separates neighboring walls
        ctx.strokeStyle = shade(base, 0.8); ctx.lineWidth = 0.4 / scale; ctx.stroke();
      });
    }
    ctx.shadowColor = "transparent";
    // top face
    ctx.save(); ctx.translate(0, yTop); ctx.scale(1, ky);
    ctx.fillStyle = base; ctx.fill(s.path, "evenodd");
    ctx.lineWidth = (focused ? 2.2 : peer ? 1.6 : (band && band.has(s.id) && !S.selected ? 1 : 0.6)) / scale;
    ctx.strokeStyle = focused ? "#00072E" : peer ? "#0163FD" : (band && band.has(s.id) && !S.selected ? "#00072E" : (dim ? mixWhite(base, 0.35) : "#FFFFFF"));
    ctx.stroke(s.path);
    ctx.restore();
    // lifted shapes: outline the raised base so the footprint reads as lifted
    if (s.lift > 1 && focused) {
      ctx.save(); ctx.translate(0, yBot); ctx.scale(1, ky);
      ctx.setLineDash([3 / scale, 2 / scale]); ctx.lineWidth = 1 / scale; ctx.strokeStyle = "#00072E"; ctx.stroke(s.path); ctx.restore();
    }
    ctx.restore();
  }
  // ---------- peer arcs ----------
  // gold arcs: #E8A317 is a vivid gold (the site itself only uses pale golds #F7EBD2 / #F1E6CC), cased in dark navy #00072E
  const ARC = { gold: "#E8A317", casing: "#00072E", dash: [8, 6], dash2d: "8 6", w2d: 2.6, w3d: 2.6, speed: 14 };
  function arcGeom(a, b, ky) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    // control point offset perpendicular to the chord, always bowed upward on screen
    let nx = -dy / len, ny = dx / len;
    if (ny > 0) { nx = -nx; ny = -ny; }
    const bow = Math.min(90, Math.max(14, len * 0.22));
    return { a, b, c: [(a[0] + b[0]) / 2 + nx * bow, (a[1] + b[1]) / 2 + ny * bow], len };
  }
  function bez(g, t) { const u = 1 - t; return [u * u * g.a[0] + 2 * u * t * g.c[0] + t * t * g.b[0], u * u * g.a[1] + 2 * u * t * g.c[1] + t * t * g.b[1]]; }
  function arcAnchors2d() {
    const g = geoSet(); const out = [];
    if (!S.selected || !g[S.selected]) return out;
    S.peers.forEach(p => { if (g[p]) out.push(arcGeom(g[S.selected].c, g[p].c)); });
    return out;
  }
  function drawArcs2d() {
    const svg = document.getElementById("cbiMapSvg"); if (!svg) return;
    let grp = svg.querySelector("g.cbimap-arcs");
    if (!grp) { grp = document.createElementNS(SVGNS, "g"); grp.setAttribute("class", "cbimap-arcs"); svg.appendChild(grp); }
    grp.innerHTML = "";
    if (S.mode !== "2d") return;
    const arcs = arcAnchors2d();
    const mk = (d, attrs) => { const e = document.createElementNS(SVGNS, "path"); e.setAttribute("d", d); e.setAttribute("fill", "none"); e.setAttribute("vector-effect", "non-scaling-stroke"); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
    arcs.forEach(g => {
      const d = "M" + g.a[0].toFixed(1) + " " + g.a[1].toFixed(1) + "Q" + g.c[0].toFixed(1) + " " + g.c[1].toFixed(1) + " " + g.b[0].toFixed(1) + " " + g.b[1].toFixed(1);
      // dark-navy casing under the dashed gold line keeps it readable over light and dark areas
      grp.appendChild(mk(d, { stroke: ARC.casing, "stroke-width": String(ARC.w2d + 1.8), "stroke-opacity": "0.85", "stroke-linecap": "butt", "stroke-dasharray": ARC.dash2d, class: "cbimap-arc-dash cbimap-arc-casing" }));
      grp.appendChild(mk(d, { stroke: ARC.gold, "stroke-width": String(ARC.w2d), "stroke-linecap": "butt", "stroke-dasharray": ARC.dash2d, class: "cbimap-arc-dash cbimap-arc-gold" }));
      [g.a, g.b].forEach((pt, i) => { const c = document.createElementNS(SVGNS, "circle"); c.setAttribute("cx", pt[0]); c.setAttribute("cy", pt[1]); c.setAttribute("r", i ? "3.2" : "4"); c.setAttribute("fill", ARC.gold); c.setAttribute("stroke", ARC.casing); c.setAttribute("stroke-width", "1.4"); c.setAttribute("vector-effect", "non-scaling-stroke"); grp.appendChild(c); });
    });
  }
  function drawArcs3d(ctx, scale) {
    const g = geoSet(); const ky = T3.ky;
    const topOf = id => { const sh = shapes3d.find(x => x.id === id); return sh ? (sh.h || 0) + (sh.lift || 0) : 0; };
    if (!g[S.selected]) return;
    const src = [g[S.selected].c[0], g[S.selected].c[1] * ky - topOf(S.selected)];
    const reduced = REDUCED();
    // dashes travel from the selected center (path start) toward each peer: a decreasing dash offset moves the pattern forward along the path
    const period = (ARC.dash[0] + ARC.dash[1]) / scale;
    const off = reduced ? 0 : -(((performance.now() - S.arcT0) / 1000) * ARC.speed / scale) % period;
    S.arcOffset3d = off;
    S.peers.forEach(p => {
      if (!g[p]) return;
      const dst = [g[p].c[0], g[p].c[1] * ky - topOf(p)];
      const arc = arcGeom(src, dst, ky);
      ctx.save();
      ctx.lineCap = "butt";
      ctx.beginPath(); ctx.moveTo(arc.a[0], arc.a[1]); ctx.quadraticCurveTo(arc.c[0], arc.c[1], arc.b[0], arc.b[1]);
      ctx.setLineDash([ARC.dash[0] / scale, ARC.dash[1] / scale]); ctx.lineDashOffset = off;
      ctx.strokeStyle = ARC.casing; ctx.globalAlpha = 0.85; ctx.lineWidth = (ARC.w3d + 1.8) / scale; ctx.stroke();
      ctx.globalAlpha = 1; ctx.strokeStyle = ARC.gold; ctx.lineWidth = ARC.w3d / scale; ctx.stroke();
      ctx.setLineDash([]);
      [arc.a, arc.b].forEach((pt, i) => { ctx.beginPath(); ctx.arc(pt[0], pt[1], (i ? 3.2 : 4) / scale, 0, Math.PI * 2); ctx.fillStyle = ARC.gold; ctx.fill(); ctx.lineWidth = 1.4 / scale; ctx.strokeStyle = ARC.casing; ctx.stroke(); });
      ctx.restore();
    });
  }


  // hit test in 3D: invert projection for candidate heights, front shapes first
  function hit3d(mx, my, cssW) {
    const scale = cssW / T3.W; const topPad = topPad3d();
    const X = mx / scale, Y = my / scale - topPad;
    const cv = document.getElementById("cbiMap3d"); const ctx = cv.getContext("2d");
    const order = shapes3d.slice().sort((a, b) => b.depth - a.depth);
    // focused shapes are drawn last
    const foc = order.filter(s => S.selected === s.id || S.hover === s.id);
    const seq = foc.reverse().concat(order);
    for (const s of seq) {
      const top = (s.h || 0) + (s.lift || 0);
      // top face
      const yTopPlane = (Y + top) / T3.ky;
      if (pointIn(s, X, yTopPlane)) return s.id;
      // walls: sample down the height
      for (let hh = top; hh >= (s.lift || 0); hh -= 3) {
        const yy = (Y + hh) / T3.ky; if (pointIn(s, X, yy)) return s.id;
      }
    }
    return null;
  }
  function pointIn(s, x, y) {
    let inside = false;
    s.rings.forEach(r => { for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    } });
    return inside;
  }

  // ---------- interaction ----------
  function tipFor(id) {
    const r = S.rows.get(id);
    const n = scoredCount(S.rows);
    if (!r) return `<strong>${esc(id)}</strong>`;
    if (r.cbi === null) return `<strong>${esc(r.name)}</strong>Not scored`;
    const extra = S.measure !== "cbi" ? `<br>${esc(MEASURES.find(m => m.key === S.measure).full)}: ${fmt(r[S.measure])}` : "";
    return `<strong>${esc(r.name)}</strong>Composite CBI ${fmt(r.cbi)} &middot; National rank #${r.rank} of ${n}${extra}`;
  }
  function showTip(id, x, y) {
    const tip = document.getElementById("cbiMapTip");
    if (!id) { tip.hidden = true; return; }
    tip.innerHTML = tipFor(id); tip.hidden = false;
    const st = document.getElementById("cbiMapStage").getBoundingClientRect();
    let left = x - st.left + 14, top = y - st.top + 14;
    if (left + tip.offsetWidth > st.width - 6) left = x - st.left - tip.offsetWidth - 12;
    if (top + tip.offsetHeight > st.height - 6) top = y - st.top - tip.offsetHeight - 12;
    tip.style.left = Math.max(4, left) + "px"; tip.style.top = Math.max(4, top) + "px";
  }
  function onHover(id, e) {
    if (S.hover !== id) { S.hover = id; redraw(false); }
    if (e && id) showTip(id, e.clientX, e.clientY); else showTip(null);
  }
  function redraw(fromBase) {
    if (S.mode === "2d") paint2d(); else { beginAnim(!!fromBase); draw3d(); }
  }
  function phoneFocusActive() { return !!S.selected || S.band !== "all" || S.region !== "All"; }
  function syncPhoneMode() {
    if (!PHONE()) { S.phoneAuto3d = false; return false; }
    const want = phoneFocusActive();
    if (want && S.mode !== "3d") { S.mode = "3d"; S.phoneAuto3d = true; S.riseFromBase = true; syncModeButtons(); return true; }
    if (!want && S.mode === "3d" && S.phoneAuto3d) { S.mode = "2d"; S.phoneAuto3d = false; syncModeButtons(); return true; }
    return false;
  }
  function syncModeButtons() {
    document.querySelectorAll("#cbiMapMode button").forEach(x => x.setAttribute("aria-checked", String(x.getAttribute("data-mode") === S.mode)));
    document.getElementById("cbiMapHeightCtl").hidden = S.mode !== "3d";
    updateOptionsSummary();
  }
  function updateOptionsSummary() {
    const el = document.getElementById("cbiMapOptionsSum"); if (!el) return;
    const parts = [MEASURES.find(m => m.key === S.measure).label, S.mode === "3d" ? "3D" : "2D"];
    if (S.band !== "all") parts.push(document.querySelector(`#cbiMapBand option[value="${S.band}"]`).textContent);
    if (S.region !== "All") parts.push(S.region);
    el.textContent = "· " + parts.join(" · ");
  }
  function select(id) {
    S.selected = (id && S.selected === id) ? null : id;
    S.peersOpen = false;
    refreshPeers();
    if (syncPhoneMode()) { renderAll(); return; }
    renderCard();
    redraw(false);
  }
  function profileHref(r) {
    if (!r) return "#";
    return isMarket() ? "#market/" + r.id : "#metro/" + (typeof METRO_SLUG !== "undefined" && METRO_SLUG[r.id] ? METRO_SLUG[r.id] : r.id);
  }
  function openProfile(id) {
    const r = S.rows.get(id); if (!r) return;
    if (typeof openMetroDetail === "function") openMetroDetail(r.name);
  }
  function bindSelectButtons(card) {
    card.querySelectorAll("button[data-peer], button[data-pick]").forEach(b => b.addEventListener("click", () => {
      const id = b.getAttribute("data-peer") || b.getAttribute("data-pick");
      S.selected = id; refreshPeers(); if (syncPhoneMode()) renderAll(); else { renderCard(); redraw(false); }
      document.getElementById("cbiMapStage").scrollIntoView({ block: "nearest", behavior: REDUCED() ? "auto" : "smooth" });
    }));
  }
  const PILLARS = [["f", "Economic Foundations"], ["a", "Economic Agents"], ["o", "Desired Outcomes"]];
  function insightHtml(r, n) {
    const parts = [];
    const pct = n > 1 ? Math.round(100 * (n - r.rank) / (n - 1)) : 100;
    const topShare = Math.max(1, Math.round(100 * r.rank / n));
    let s1 = `${esc(r.name)} ranks <strong>#${r.rank} of ${n}</strong> ${plural()} nationally`;
    if (r.rank <= n / 2) s1 += ` (top ${topShare}%)`;
    else s1 += `, ahead of ${pct}% of scored ${plural()}`;
    if (r.rr !== null && r.rr !== undefined && r.region && r.region !== "Territory") {
      const rn = [...S.rows.values()].filter(x => x.cbi !== null && x.region === r.region).length;
      s1 += ` and <strong>#${r.rr} of ${rn}</strong> in the ${esc(r.region)}`;
    }
    parts.push(s1 + ".");
    const pv = PILLARS.filter(([k]) => r[k] !== null && r[k] !== undefined && Number.isFinite(r[k]));
    if (pv.length) {
      const sorted = pv.slice().sort((a, b) => r[b[0]] - r[a[0]]);
      const best = sorted[0], worst = sorted[sorted.length - 1];
      if (r[best[0]] !== r[worst[0]]) parts.push(`Its strongest pillar is ${best[1]} (${fmt(r[best[0]])}); its weakest is ${worst[1]} (${fmt(r[worst[0]])}).`);
    }
    const peers = peersOf(r.id);
    if (peers.length) {
      const diffs = peers.map(p => ({ p, d: r.cbi - p.m.cbi }));
      const ahead = diffs.filter(x => x.d > 0).length, behind = diffs.filter(x => x.d < 0).length;
      const list = peers.map(p => `${esc(p.m.name)} (${fmt(p.m.cbi)})`).join(", ");
      let ps;
      if (behind === 0 && ahead > 0) ps = `It scores above all ${peers.length} of its peers`;
      else if (ahead === 0 && behind > 0) ps = `It scores below all ${peers.length} of its peers`;
      else if (ahead === 0 && behind === 0) ps = `It ties all ${peers.length} of its peers`;
      else ps = `It scores above ${ahead} of its ${peers.length} peers and below ${behind}`;
      const near = peers.slice().sort((a, b) => Math.abs(a.m.cbi - r.cbi) - Math.abs(b.m.cbi - r.cbi))[0];
      const gap = Math.abs(near.m.cbi - r.cbi);
      ps += `: ${list}.`;
      if (gap > 0) ps += ` The closest is ${esc(near.m.name)}, ${gap.toFixed(1)} points ${near.m.cbi > r.cbi ? "higher" : "lower"}.`;
      parts.push(ps);
    }
    return `<p class="cbimap-insight"><strong>Comparison insight.</strong> ${parts.join(" ")}</p>`;
  }
  function bandNoteHtml() {
    if (S.band === "all") return "";
    return `<p class="cbimap-bandnote"><strong>${esc(bandLabel())}</strong>: ${bandSet() ? bandSet().size : 0} ${plural()} highlighted${S.mode === "3d" ? " and raised; the others drop to the base" : ", the others dimmed"}.</p>`;
  }
  // Short display names for compact lists ("Austin, TX", "Nashville, TN"); the full name stays in the accessible label and profile.
  function shortName(name) {
    let t = String(name).replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    let st = "";
    const m = t.match(/,\s*([A-Z]{2}(?:--|-[A-Z]{2})*)$/);
    if (m) { st = m[1].split(/--|-/)[0]; t = t.slice(0, m.index); }
    t = t.replace(/ consolidated government$/, "").replace(/ (city )?area$/, "").replace(/ (city|town|CDP)$/, "").replace(/ zona urbana$/, "");
    let city = t.split(/--/)[0].split("/")[0];
    if (!/^Winston-Salem/.test(city)) city = city.split(/-(?=[A-Z])/)[0];
    city = city.trim();
    return st ? city + ", " + st : city;
  }
  function leadersHtml() {
    const g = geoSet();
    const mv = r => S.measure === "cbi" ? r.cbi : measureVal(r);
    let pool = [...S.rows.values()].filter(r => g[r.id] && r.cbi !== null && mv(r) !== null && mv(r) !== undefined);
    const band = bandSet();
    const inRegion = S.region !== "All";
    if (inRegion) pool = pool.filter(r => r.region === S.region);
    const bottom = !!(band && BANDS[S.band][0] === "bottom");
    if (band) pool = pool.filter(r => band.has(r.id));
    const byScore = (a, b) => (bottom ? mv(a) - mv(b) : mv(b) - mv(a)) || a.name.localeCompare(b.name);
    const sorted = pool.slice().sort(byScore);
    const ml = S.measure === "cbi" ? "composite CBI" : MEASURES.find(m => m.key === S.measure).full;
    const rankOf = r => 1 + pool.filter(x => bottom ? mv(x) < mv(r) : mv(x) > mv(r)).length;
    const item = (r, rk) => {
      const v = mv(r), w = Math.max(3, Math.min(100, Number(v) || 0));
      const num = String(rk).replace(/^#/, "");
      const full = r.name + ", rank " + rk + ", " + fmt(v);
      return '<li><button type="button" class="cbimap-lb-row" data-pick="' + esc(r.id) + '" aria-label="' + esc(full) + '" title="' + esc(r.name) + '">' +
        '<span class="cbimap-lb-badge' + (num === "1" ? " is-first" : "") + '" aria-hidden="true">' + esc(num) + '</span>' +
        '<span class="cbimap-lb-main"><span class="cbimap-lb-name">' + esc(shortName(r.name)) + '</span>' +
        '<span class="cbimap-lb-track" aria-hidden="true"><span class="cbimap-lb-fill" style="width:' + w.toFixed(1) + '%;background:' + colorFor(r) + '"></span></span></span>' +
        '<span class="cbimap-lb-score">' + fmt(v) + '</span></button></li>';
    };
    const rkLabel = r => S.measure === "cbi" ? "#" + r.rank : "#" + rankOf(r);
    const regRk = (rs, i) => { let k = i; while (k > 0 && mv(rs[k - 1]) === mv(rs[i])) k--; return "#" + (k + 1); };
    const top = sorted.slice(0, 5);
    const scopeTxt = inRegion ? " in the " + esc(S.region) : "";
    const leftTitle = band ? esc(bandLabel()) + ": " + (bottom ? "lowest" : "highest") : (bottom ? "Lowest" : "Leading") + " " + plural() + scopeTxt + " by " + esc(ml);
    const left = '<div><p class="cbimap-lead-title">' + leftTitle + '</p><ul class="cbimap-lead-list">' + top.map(r => item(r, rkLabel(r))).join("") + '</ul></div>';
    let right = "";
    if (!inRegion) {
      const regs = REGIONS.filter(rg => pool.some(r => r.region === rg));
      const regList = rg => {
        const rs = pool.filter(r => r.region === rg).sort(byScore).slice(0, 3);
        return '<ul class="cbimap-lead-list">' + rs.map((r, i) => item(r, regRk(rs, i))).join("") + '</ul>';
      };
      const title = '<p class="cbimap-lead-title">' + (bottom ? "Lowest" : "Leaders") + " in each Census region by " + esc(ml) + '</p>';
      const desk = '<div class="cbimap-lead-desk-only">' + title + '<div class="cbimap-regions">' + regs.map(rg =>
        '<div><p class="cbimap-region-name">' + esc(rg) + '</p>' + regList(rg) + '</div>').join("") + '</div></div>';
      let cur = S.leadRegion && regs.includes(S.leadRegion) ? S.leadRegion : regs[0];
      const phone = regs.length ? '<div class="cbimap-lead-phone-only"><p class="cbimap-lead-title">' + (bottom ? "Lowest" : "Leaders") + " by Census region, " + esc(ml) + '</p>' +
        '<div class="cbimap-regtabs" role="tablist" aria-label="Census region">' + regs.map(rg =>
        '<button type="button" role="tab" data-leadregion="' + esc(rg) + '" aria-selected="' + (rg === cur) + '">' + esc(rg) + '</button>').join("") + '</div>' +
        '<div role="tabpanel" aria-label="' + esc(cur) + '">' + regList(cur) + '</div></div>' : "";
      right = desk + phone;
    } else {
      const next = sorted.slice(5, 11);
      right = next.length ? '<div><p class="cbimap-lead-title">Next ' + (bottom ? "lowest" : "highest") + '</p><ul class="cbimap-lead-list">' + next.map(r => item(r, rkLabel(r))).join("") + '</ul></div>' : "";
    }
    const tap = "ontouchstart" in window ? "Tap" : "Click";
    const head = '<div class="cbimap-lead-head"><h3>' + (band ? esc(bandLabel()) : (inRegion ? esc(S.region) + " " : "National ") + (bottom ? "lowest" : "leaders") + " and regional comparison") + '</h3>' +
      '<p class="cbimap-lead-hint">' + tap + " a " + noun() + " on the map, or a row below, to compare it with its peers.</p></div>";
    return bandNoteHtml() + head + '<div class="cbimap-lead-grid">' + left + right + '</div>';
  }
  function renderCard() {
    const card = document.getElementById("cbiMapCard"); if (!card) return;
    const r = S.selected ? S.rows.get(S.selected) : null;
    if (!r) {
      card.innerHTML = leadersHtml();
      bindSelectButtons(card);
      card.querySelectorAll("button[data-leadregion]").forEach(b => b.addEventListener("click", () => {
        S.leadRegion = b.getAttribute("data-leadregion"); renderCard();
        const again = document.querySelector('#cbiMapCard button[data-leadregion="' + S.leadRegion + '"]'); if (again) again.focus({ preventScroll: true });
      }));
      return;
    }
    const n = scoredCount(S.rows);
    if (r.cbi === null) { card.innerHTML = bandNoteHtml() + `<h3>${esc(r.name)}</h3><p class="cbimap-card-empty">Not scored.</p>`; return; }
    const desk = bandNoteHtml() + tileHtml(r, n);
    card.innerHTML = desk;
    card.querySelectorAll("a[data-open]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); openProfile(r.id); }));
    card.querySelectorAll("button[data-why-method]").forEach(b => b.addEventListener("click", () => {
      if (typeof navigateTo === "function") navigateTo("methodology"); else location.hash = "#methodology";
      const note = document.getElementById("peerMethodNote"); if (note) setTimeout(() => note.scrollIntoView({ block: "start" }), 60);
    }));
    const fold = card.querySelector("details.cbimap-peers-fold");
    if (fold) fold.addEventListener("toggle", () => { S.peersOpen = fold.open; });
    bindSelectButtons(card);
  }

  // Selected-area tile: key facts in a compact header, then the peer comparison drawn as charts.
  // Peers come from peersOf(), whichever peer rule is in place.
  const isNumV = v => v !== null && v !== undefined && Number.isFinite(v);
  const barPct = v => isNumV(v) ? Math.max(0, Math.min(100, v)).toFixed(1) : "0";
  const shortSub = s => String(s).replace(/^\d[A-Z]\.\s*/, "").replace("Infrastr.", "Infrastructure").replace("Productiv.", "Productivity").replace("Entrepr.", "Entrepreneurship").replace("Innov.", "Innovation");
  const deltaTxt = d => Math.abs(d) < 0.05 ? "tie" : (d > 0 ? "+" : "−") + Math.abs(d).toFixed(1);
  // ---------- why these are peers ----------
  // Explains a pairing from the public characteristics used to choose peers (assets/peer-traits.js, Methodology section 7).
  // Each characteristic is compared with how similar random pairs of similarly sized areas are, so the text names the
  // characteristics this particular group shares most closely.
  const TRAIT_REF = {
    metro: { pop: 0.087, air: 0.388, ports: 0.871, industry: 1.49, edu: 1.316, stem: 0.776 },
    market: { pop: 0.037, air: 0.177, ports: 0.605, industry: 1.049, edu: 0.871, stem: 0.596 }
  };
  const SECTOR_PLAIN = { "Agriculture & forestry": "agriculture and forestry", "Mining & oil/gas": "mining and oil and gas", "Utilities": "utilities", "Construction": "construction", "Manufacturing": "manufacturing", "Wholesale trade": "wholesale trade", "Retail trade": "retail trade", "Transportation & warehousing": "transportation and warehousing", "Information": "information", "Finance & insurance": "finance and insurance", "Real estate": "real estate", "Professional & business services": "professional and business services", "Educational services (private)": "private education", "Health care & social assistance": "health care", "Arts & recreation": "arts and recreation", "Accommodation & food": "hotels and restaurants", "Other services": "other services", "Government": "government" };
  let traitStats = null;
  function traitTable() { return (window.CBI_PEER_TRAITS || {})[isMarket() ? "market" : "metro"] || {}; }
  function traitsOf(id) {
    const t = traitTable()[String(id)];
    if (!t) return null;
    const [pop, tons, ports, air, logi, top, heN, he4N, heNames, bach, stem] = t;
    return { pop, tons, ports: ports || [], air, logi, top: top || [], heN, he4N, heNames: heNames || [], bach, stem };
  }
  function statsFor() {
    const key = viewKey();
    if (traitStats && traitStats.key === key) return traitStats;
    const tbl = traitTable();
    const ids = Object.keys(tbl).filter(id => tbl[id][0] > 0);
    const z = arr => { const v = arr.filter(Number.isFinite); const m = v.reduce((a, b) => a + b, 0) / (v.length || 1); const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length || 1)) || 1; return arr.map(x => ((Number.isFinite(x) ? x : m) - m) / sd); };
    const num = x => (x === null || x === undefined) ? NaN : Number(x);
    const cols = {
      pop: z(ids.map(id => Math.log(tbl[id][0]))),
      air: z(ids.map(id => Math.log1p(num(tbl[id][3])))),
      logi: z(ids.map(id => Math.log1p(Math.max(num(tbl[id][4]), 0)))),
      port: z(ids.map(id => Math.log1p(tbl[id][1] / 1e6))),
      portflag: z(ids.map(id => tbl[id][1] > 0 ? 1 : 0)),
      bach: z(ids.map(id => num(tbl[id][9]))),
      stem: z(ids.map(id => num(tbl[id][10]))),
      he: z(ids.map(id => Math.log1p(tbl[id][6] / tbl[id][0] * 1e5))),
      he4: z(ids.map(id => Math.log1p(tbl[id][7] / tbl[id][0] * 1e5)))
    };
    const ix = {}; ids.forEach((id, n) => { ix[id] = n; });
    traitStats = { key, ids, ix, cols };
    return traitStats;
  }
  function joinList(a) { return a.length <= 1 ? (a[0] || "") : a.length === 2 ? a[0] + " and " + a[1] : a.slice(0, -1).join(", ") + ", and " + a[a.length - 1]; }
  function fmtPop(p) {
    if (p >= 995000) { const m = p / 1e6; return (m >= 10 ? m.toFixed(0) : m.toFixed(1)).replace(/\.0$/, "") + " million"; }
    return (Math.round(p / 1000) * 1000).toLocaleString("en-US");
  }
  const pctTxt = x => (x * 100).toFixed(x < 0.1 ? 1 : 0) + "%";
  function portName(n) {
    const t = String(n).trim();
    let m = t.match(/^(.*?), (?:[A-Z]{2}), Port of$/); if (m) return "the Port of " + m[1];
    m = t.match(/^Port of (.*?), [A-Z]{2}(?:, [A-Z]{2})*$/); if (m) return "the Port of " + m[1];
    m = t.match(/^(.*?), [A-Z]{2}/); if (m) { const nm = m[1].split(",")[0].trim(); return /port/i.test(nm) ? "the " + nm : "the port of " + nm; }
    return /port/i.test(t) ? "the " + t : "the port of " + t;
  }
  const NUMW = ["none", "one", "two", "three"];
  function peerWhyHtml(r, peers) {
    const me = traitsOf(r.id);
    const pt = peers.map(p => ({ m: p.m, t: traitsOf(p.m.id) }));
    if (!me || !pt.length || pt.some(p => !p.t) || !me.pop) return "";
    const st = statsFor();
    const ref = TRAIT_REF[isMarket() ? "market" : "metro"];
    const N = pt.length;
    const sq = (k, a, b) => { const ia = st.ix[String(a)], ib = st.ix[String(b)]; if (ia === undefined || ib === undefined) return null; const v = (st.cols[k][ia] - st.cols[k][ib]) ** 2; return Number.isFinite(v) ? v : null; };
    const avg = k => { const v = pt.map(p => sq(k, r.id, p.m.id)).filter(x => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 1; };
    const rel = {
      pop: avg("pop") / ref.pop,
      air: avg("air") / ref.air,
      ports: (0.5 * avg("logi") + 0.75 * avg("port") + 0.5 * avg("portflag")) / 1.75 / ref.ports,
      edu: (0.75 * avg("bach") + 0.5 * avg("he") + 0.5 * avg("he4")) / 1.75 / ref.edu,
      stem: avg("stem") / ref.stem
    };
    const group = [me].concat(pt.map(p => p.t));
    const G = group.length;
    const names = pt.map(p => shortName(p.m.name));
    const meName = shortName(r.name);
    const cands = [];
    // Population
    const pops = group.map(t => t.pop), plo = Math.min(...pops), phi = Math.max(...pops);
    const popTxt = phi / plo <= 1.35 ? `all have similar populations, between ${fmtPop(plo)} and ${fmtPop(phi)} people`
      : phi / plo <= 2.2 ? `their populations are in a similar range, from ${fmtPop(plo)} to ${fmtPop(phi)} people`
      : `their populations range from ${fmtPop(plo)} to ${fmtPop(phi)} people`;
    // Ports
    {
      const wp = pt.filter(p => p.t.tons > 0).length;
      let txt = null, shared = false;
      if (me.tons > 0 && wp === N) {
        const list = pt.map(p => p.t.ports.length ? portName(p.t.ports[0]) : null).filter(Boolean);
        const portList = (me.ports.length ? [portName(me.ports[0])] : []).concat(list);
        txt = `each includes a major cargo port in its port and logistics activity${portList.length > 1 ? ", such as " + joinList([...new Set(portList)].slice(0, 3)) : ""}`;
        shared = true;
      } else if (me.tons === 0 && wp === 0) { txt = "none has a major cargo port"; shared = true; }
      else if (me.tons > 0 && wp > 0) txt = `${meName} and ${NUMW[wp]} of its peers ${wp === 1 ? "has" : "have"} a major port`;
      else if (me.tons === 0 && wp < N) txt = `${meName} and ${NUMW[N - wp]} of its peers have no major cargo port`;
      if (txt) cands.push({ g: "ports", score: rel.ports + (shared ? 0 : 0.5), txt });
    }
    // Airports
    if (me.air !== null && pt.every(p => p.t.air !== null)) {
      const a = group.map(t => t.air), lo = Math.min(...a), hi = Math.max(...a);
      let txt;
      if (hi === 0) txt = "none has nonstop commercial air service";
      else if (lo === hi) txt = `each has nonstop flights to ${lo} ${lo === 1 ? "destination" : "destinations"}`;
      else if (lo === 0) txt = null;
      else txt = `each has nonstop flights to between ${lo} and ${hi} destinations`;
      if (txt) cands.push({ g: "air", score: rel.air, txt });
    }
    // Industries
    {
      const cnt = {};
      group.forEach(t => t.top.forEach(s => { cnt[s] = (cnt[s] || 0) + 1; }));
      const plain = s => SECTOR_PLAIN[s] || s;
      const byMe = (a, b) => (cnt[b] - cnt[a]) || ((me.top.indexOf(a) + 1 || 9) - (me.top.indexOf(b) + 1 || 9));
      const allC = Object.keys(cnt).filter(s => cnt[s] === G).sort(byMe);
      const mostC = Object.keys(cnt).filter(s => cnt[s] === G - 1).sort(byMe);
      let txt = null, ov = 0;
      if (allC.length >= 2) { txt = `${joinList(allC.slice(0, 3).map(plain))} are among the three largest industries in every one of them`; ov = 3; }
      else if (allC.length === 1) {
        txt = `${plain(allC[0])} is among the three largest industries in all of them` + (mostC.length ? `, and ${plain(mostC[0])} in ${G - 1} of the ${G}` : "");
        ov = 2;
      } else if (mostC.length) {
        txt = `${joinList(mostC.slice(0, 2).map(plain))} ${mostC.length > 1 ? "are" : "is"} among the three largest industries in ${G - 1} of the ${G}`;
        ov = 1;
      }
      const meanOv = pt.map(p => p.t.top.filter(s => me.top.includes(s)).length).reduce((a, b) => a + b, 0) / N;
      if (txt) cands.push({ g: "industry", score: (1 - meanOv / 3) / 0.5 + (ov ? 0 : 1), txt });
    }
    // Higher education
    {
      const he = group.map(t => t.he4N);
      const b = group.map(t => t.bach);
      const bits = [];
      if (he.every(x => x >= 1)) {
        const lo = Math.min(...he), hi = Math.max(...he);
        bits.push(lo === hi ? `each has ${lo} four-year ${lo === 1 ? "college or university" : "colleges and universities"}` : `each has between ${lo} and ${hi} four-year colleges and universities`);
      } else if (he.every(x => x === 0)) bits.push("none has a four-year college or university");
      if (b.every(x => x !== null && x !== undefined)) {
        const lo = Math.min(...b), hi = Math.max(...b);
        bits.push(hi - lo <= 0.06 ? `about ${pctTxt((lo + hi) / 2)} of adults hold a bachelor's degree or higher in each` : `${pctTxt(lo)} to ${pctTxt(hi)} of adults hold a bachelor's degree or higher`);
      }
      if (bits.length) cands.push({ g: "edu", score: rel.edu, txt: bits.join(", and ") });
    }
    // STEM workforce
    {
      const s = group.map(t => t.stem);
      if (s.every(x => x !== null && x !== undefined)) {
        const lo = Math.min(...s), hi = Math.max(...s);
        if (hi - lo <= 0.03) cands.push({ g: "stem", score: rel.stem, txt: `STEM jobs make up a similar share of employment in each, ${pctTxt(lo)} to ${pctTxt(hi)}` });
      }
    }
    cands.sort((a, b) => a.score - b.score);
    const chosen = cands.filter(c => c.score <= 0.8).slice(0, 3);
    // Having a major port is a defining shared trait, so name it whenever the whole group has one.
    const portAll = cands.find(c => c.g === "ports" && /^each includes a major cargo port/.test(c.txt));
    if (portAll && !chosen.includes(portAll)) { if (chosen.length >= 3) chosen.pop(); chosen.push(portAll); }
    cands.forEach(c => { if (chosen.length < 2 && !chosen.includes(c)) chosen.push(c); });
    const order = ["ports", "air", "industry", "edu", "stem"];
    chosen.sort((a, b) => order.indexOf(a.g) - order.indexOf(b.g));
    const peerWord = N === 1 ? "peer" : "peers";
    const lead = `<strong>Why these are peers.</strong> ${esc(meName)} is matched with ${esc(joinList(names))} because they are alike in population and other characteristics, not because they rank near each other: ${esc(popTxt)}.`;
    const body = chosen.length ? ` They are also alike in these ways: ${chosen.map(c => esc(c.txt)).join("; ")}.` : "";
    return `<div class="cbimap-why"><p class="cbimap-chart-title">Why these are peers</p><p class="cbimap-why-text">${lead.replace("<strong>Why these are peers.</strong> ", "")}${body}</p><p class="cbimap-why-src">Based on the population, airport, port, industry, and higher education data used to choose peers. <button type="button" class="cbimap-why-link" data-why-method>See Methodology, section 7</button>.</p></div>`;
  }

  function tileHtml(r, n) {
    const peers = peersOf(r.id);
    const regN = [...S.rows.values()].filter(x => x.cbi !== null && x.region === r.region).length;
    const meta = [`<span>National rank <strong>#${r.rank}</strong> of ${n}</span>`];
    if (r.rr !== null && r.rr !== undefined) meta.push(`<span>${esc(r.region)} rank <strong>#${r.rr}</strong>${r.region !== "Territory" ? " of " + regN : ""}</span>`);
    const head = `<div class="cbimap-tile-head"><div class="cbimap-tile-id"><h3>${esc(r.name)}</h3><p class="cbimap-tile-meta">${meta.join("")}</p>
      <a class="cbimap-tile-link" href="${esc(profileHref(r))}" data-open="${esc(r.id)}">Open the ${noun()} profile &rarr;</a></div>
      <div class="cbimap-tile-score"><span class="v">${fmt(r.cbi)}</span><span class="l">Composite CBI</span></div></div>`;
    if (!peers.length) return `<div class="cbimap-tile">${head}</div>`;
    const ahead = peers.filter(p => r.cbi > p.m.cbi).length, behind = peers.filter(p => r.cbi < p.m.cbi).length;
    let take;
    if (behind === 0 && ahead > 0) take = `Scores above all ${peers.length} peers`;
    else if (ahead === 0 && behind > 0) take = `Scores below all ${peers.length} peers`;
    else if (ahead === 0 && behind === 0) take = `Ties all ${peers.length} peers`;
    else take = `Scores above ${ahead} of ${peers.length} peers`;
    const comp = [{ m: r, self: true }].concat(peers.map(p => ({ m: p.m, self: false }))).sort((a, b) => b.m.cbi - a.m.cbi || a.m.name.localeCompare(b.m.name));
    const compHtml = `<div><p class="cbimap-chart-title">Composite CBI</p><ul class="cbimap-cb" aria-label="Composite CBI of ${esc(r.name)} and its peers">` + comp.map(x =>
      `<li class="${x.self ? "is-self" : ""}"><span class="nm">${x.self ? esc(x.m.name) : `<button type="button" data-peer="${esc(x.m.id)}">${esc(x.m.name)}</button>`}</span><span class="tr" aria-hidden="true"><span class="fl" style="width:${barPct(x.m.cbi)}%"></span></span><span class="vl">${fmt(x.m.cbi)}</span><span class="dl">${x.self ? "" : deltaTxt(x.m.cbi - r.cbi)}</span></li>`).join("") + `</ul></div>`;
    const whyHtml = peerWhyHtml(r, peers);
    let gaps = "";
    const sc = r.row && r.row.subcats;
    if (sc) {
      const diffs = Object.keys(sc).map(key => {
        const pv = peers.map(p => p.m.row && p.m.row.subcats ? p.m.row.subcats[key] : null).filter(isNumV);
        if (!isNumV(sc[key]) || !pv.length) return null;
        const avg = pv.reduce((a, b) => a + b, 0) / pv.length;
        return { key, d: sc[key] - avg };
      }).filter(Boolean);
      const lead = diffs.filter(x => x.d >= 0.05).sort((a, b) => b.d - a.d)[0];
      const lag = diffs.filter(x => x.d <= -0.05).sort((a, b) => a.d - b.d)[0];
      const bits = [];
      if (lead) bits.push(`largest lead in <strong>${esc(shortSub(lead.key))}</strong> (+${lead.d.toFixed(1)})`);
      if (lag) bits.push(`largest gap in <strong>${esc(shortSub(lag.key))}</strong> (${lag.d.toFixed(1).replace("-", "\u2212")})`);
      if (bits.length) gaps = `<p class="cbimap-tile-gaps">Compared with the peer average, ${esc(r.name)} has its ${bits.join(" and its ")}.</p>`;
      else if (diffs.length) gaps = `<p class="cbimap-tile-gaps">${esc(r.name)} is within 0.1 points of the peer average in every sub-category.</p>`;
    }
    return `<div class="cbimap-tile">${head}<div class="cbimap-tile-peers"><div class="cbimap-tile-peers-head"><h4>Peer comparison</h4><p class="cbimap-tile-take"><strong>${take}.</strong></p></div>
      <div class="cbimap-tile-grid">${compHtml}${whyHtml}</div>${gaps}</div></div>`;
  }
  function peersHtml(r) {
    const peers = peersOf(r.id);
    if (!peers.length) return "";
    return `<div class="cbimap-peers"><p class="cbimap-peers-title">Most similar peers</p>
      <ul>${peers.map(p => `<li><button type="button" data-peer="${esc(p.m.id)}">${esc(p.m.name)}</button><span class="v">${fmt(p.m.cbi)} &middot; #${p.m.rank} <span style="color:#5E5E5E">(${esc(r.region)} #${p.m.rr})</span></span></li>`).join("")}</ul></div>`;
  }
  function measureTitle() {
    if (S.measure === "cbi") return "Composite CBI score";
    return MEASURES.find(m => m.key === S.measure).full;
  }
  function drawnUnscored() {
    const g = geoSet();
    return [...S.rows.values()].some(r => g[r.id] && !["60", "66", "69", "78"].includes(g[r.id].st) && (r.cbi === null || measureVal(r) === null || measureVal(r) === undefined));
  }
  function renderLegend() {
    const el = document.getElementById("cbiMapLegend"); if (!el) return;
    const title = measureTitle();
    let html = `<span class="cbimap-legend-title">${esc(title)}</span>` +
      `<span class="cbimap-legend-scale"><span>Lower</span><span class="cbimap-heat" aria-hidden="true"></span><span>Higher</span></span>`;
    if (drawnUnscored()) html += `<span class="cbimap-legend-item"><span class="cbimap-sw" style="background:${NO_DATA}"></span>Not scored</span>`;
    if (!isMarket()) html += `<span class="cbimap-legend-item"><span class="cbimap-sw" style="background:${LAND};border-color:#C3CAD6"></span>Outside metros</span>`;
    el.innerHTML = html;
    el.setAttribute("aria-label", `${title}: lighter shades are lower, darker shades are higher` + (!isMarket() ? "; gray land is outside metropolitan areas" : ""));
    placeLegend();
  }
  // Keep the floating legend clear of map shapes. The top strip of the drawing is empty white space;
  // if the legend would not fit there (small screens), extra white space is added above the drawing.
  const legendPlaced = { key: null };
  function placeLegend() {
    const el = document.getElementById("cbiMapLegend"), stage = document.getElementById("cbiMapStage");
    if (!el || !stage || !S.built) return;
    stage.style.paddingTop = "0px";
    const sr = stage.getBoundingClientRect();
    if (!sr.width) return;
    const lr = el.getBoundingClientRect();
    const x0 = lr.left - sr.left - 6, x1 = lr.right - sr.left + 6;
    let top = Infinity;
    try {
      if (S.mode === "2d") {
        const svg = document.getElementById("cbiMapSvg"); if (!svg) return;
        const vr = svg.getBoundingClientRect();
        const k = vr.width / S.geo.viewBox[0];
        const sy = vr.top - sr.top;
        svg.querySelectorAll(`g[data-layer="${viewKey()}"] path, #cbiMapSvg > g:first-child path`).forEach(p => {
          const b = p.getBBox();
          const px0 = b.x * k, px1 = (b.x + b.width) * k;
          if (px1 >= x0 && px0 <= x1) top = Math.min(top, sy + b.y * k);
        });
      } else {
        const cv = document.getElementById("cbiMap3d"); if (!cv || !cv.width) return;
        const dpr = cv.width / cv.clientWidth;
        const cy = cv.getBoundingClientRect().top - sr.top;
        const w = cv.width, h = cv.height;
        const data = cv.getContext("2d").getImageData(0, 0, w, h).data;
        const xa = Math.max(0, Math.floor(x0 * dpr)), xb = Math.min(w - 1, Math.ceil(x1 * dpr));
        outer: for (let y = 0; y < h; y++) {
          for (let x = xa; x <= xb; x++) { const i = (y * w + x) * 4; if (data[i + 3] > 10 && (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250)) { top = cy + y / dpr; break outer; } }
        }
      }
    } catch (e) { return; }
    if (!Number.isFinite(top)) return;
    const need = lr.bottom - sr.top + (window.innerWidth <= 640 ? 8 : 12);
    const pad = Math.max(0, Math.ceil(need - top));
    if (pad > 0) stage.style.paddingTop = pad + "px";
  }

  function renderText() {
    const intro = document.getElementById("cbiMapIntro");
    if (intro) intro.textContent = isMarket()
      ? "Every part of the United States competes. See how all 720 Markets compare, from the largest cities to the rural areas between them."
      : "See which metros and Markets lead the country in competitiveness, and where each one stands against its peers.";
  }

  function renderAll() {
    if (!S.built) return;
    refreshRows();
    if (S.selected && !S.rows.has(S.selected)) S.selected = null;
    if (S.selected && !geoSet()[S.selected]) S.selected = null;
    computeBreaks();
    const d2 = document.getElementById("cbiMap2d"), d3 = document.getElementById("cbiMap3d");
    d2.hidden = S.mode !== "2d"; d3.hidden = S.mode !== "3d";
    document.getElementById("cbiMapHeightCtl").hidden = S.mode !== "3d";
    refreshPeers();
    if (S.mode === "2d") paint2d(); else { beginAnim(S.riseFromBase); S.riseFromBase = false; draw3d(); }
    renderLegend(); renderCard(); renderText(); updateOptionsSummary();
  }

  function bindControls() {
    document.querySelectorAll("#cbiMapMeasure button").forEach(b => b.addEventListener("click", () => {
      S.measure = b.getAttribute("data-measure");
      document.querySelectorAll("#cbiMapMeasure button").forEach(x => x.setAttribute("aria-checked", String(x === b)));
      renderAll();
    }));
    document.querySelectorAll("#cbiMapMode button").forEach(b => b.addEventListener("click", () => {
      const next = b.getAttribute("data-mode");
      if (next === S.mode) return;
      S.mode = next;
      S.phoneAuto3d = false;
      if (next === "3d") S.riseFromBase = true;
      document.querySelectorAll("#cbiMapMode button").forEach(x => x.setAttribute("aria-checked", String(x === b)));
      renderAll();
    }));
    document.querySelectorAll("#cbiMapHeight button").forEach(b => b.addEventListener("click", () => {
      S.height = b.getAttribute("data-height");
      document.querySelectorAll("#cbiMapHeight button").forEach(x => x.setAttribute("aria-checked", String(x === b)));
      renderAll();
    }));
    document.getElementById("cbiMapRegion").addEventListener("change", e => { S.region = e.target.value; syncPhoneMode(); renderAll(); });
    document.getElementById("cbiMapBand").addEventListener("change", e => { S.band = e.target.value; syncPhoneMode(); renderAll(); });
    const optBtn = document.getElementById("cbiMapOptionsBtn"), ctl = document.getElementById("cbiMapControls");
    optBtn.addEventListener("click", () => {
      const open = optBtn.getAttribute("aria-expanded") !== "true";
      optBtn.setAttribute("aria-expanded", String(open));
      ctl.classList.toggle("is-open", open);
      placeLegend();
    });
    window.addEventListener("resize", () => { if (S.built && syncPhoneMode()) renderAll(); });
    bindFind();
    // 3D pointer
    const cv = document.getElementById("cbiMap3d");
    let downAt = null;
    cv.addEventListener("pointermove", e => {
      if (e.pointerType === "touch") return;
      const rc = cv.getBoundingClientRect();
      const id = hit3d(e.clientX - rc.left, e.clientY - rc.top, rc.width);
      cv.style.cursor = id ? "pointer" : "default";
      onHover(id, e);
    });
    cv.addEventListener("pointerleave", () => onHover(null));
    cv.addEventListener("pointerdown", e => { downAt = [e.clientX, e.clientY]; });
    cv.addEventListener("pointerup", e => {
      if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 8) { downAt = null; return; }
      downAt = null;
      const rc = cv.getBoundingClientRect();
      const id = hit3d(e.clientX - rc.left, e.clientY - rc.top, rc.width);
      select(id);
    });
    window.addEventListener("resize", () => { if (S.mode === "3d") draw3d(); else placeLegend(); });
  }


  // ---------- Find: matches names, cities and states; shows suggestions; reports no match ----------
  const STATE_NAMES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico" };
  const norm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  function rowStateCodes(r) {
    const row = r.row || {};
    if (Array.isArray(row.states) && row.states.length) return row.states;
    if (row.state) return [row.state];
    const m = /,\s*([A-Z]{2}(?:-[A-Z]{2})*)$/.exec(r.name);
    return m ? m[1].split("-") : [];
  }
  function stateMatches(q) {
    // a state name (or its start, 3+ letters) or a 2-letter code
    if (q.length === 2) { const ab = q.toUpperCase(); return STATE_NAMES[ab] ? ab : null; }
    if (q.length < 3) return null;
    const hit = Object.keys(STATE_NAMES).find(ab => norm(STATE_NAMES[ab]) === q) || Object.keys(STATE_NAMES).find(ab => norm(STATE_NAMES[ab]).startsWith(q));
    return hit || null;
  }
  function findMatches(raw) {
    const q = norm(raw);
    if (!q) return { items: [], state: null };
    const g = geoSet();
    const rows = [...S.rows.values()].filter(r => g[r.id]);
    const st = stateMatches(q);
    const items = [];
    if (st) {
      const inState = rows.filter(r => rowStateCodes(r).includes(st)).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
      if (inState.length) items.push({ state: st, name: STATE_NAMES[st] + ": all " + inState.length + " " + plural() + " in the state", ids: inState.map(r => r.id) });
    }
    const score = r => {
      const n = norm(r.name);
      if (n === q) return 0;
      if (n.startsWith(q)) return 1;
      if (n.split(" ").some(w => w.startsWith(q))) return 2;
      if (n.includes(q)) return 3;
      return 9;
    };
    rows.map(r => ({ r, s: score(r) })).filter(x => x.s < 9)
      .sort((a, b) => a.s - b.s || (a.r.rank ?? 1e9) - (b.r.rank ?? 1e9) || a.r.name.localeCompare(b.r.name))
      .slice(0, 8).forEach(x => items.push({ id: x.r.id, name: x.r.name, rank: x.r.rank }));
    if (st) rows.filter(r => rowStateCodes(r).includes(st) && score(r) === 9).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9))
      .slice(0, 8).forEach(x => items.push({ id: x.id, name: x.name, rank: x.rank }));
    return { items, state: st };
  }
  function clearFound() { document.querySelectorAll("#cbiMap2d path.cbimap-area.is-found").forEach(p => p.classList.remove("is-found")); }
  function bindFind() {
    const find = document.getElementById("cbiMapFind");
    const box = document.getElementById("cbiMapFindResults");
    const msg = document.getElementById("cbiMapFindMsg");
    if (!find || !box || !msg) return;
    let current = [], active = -1;
    const say = (t, none) => { msg.textContent = t || ""; msg.hidden = !t; msg.classList.toggle("is-none", !!none); };
    const closeList = () => { box.hidden = true; find.setAttribute("aria-expanded", "false"); active = -1; };
    const draw = () => {
      const q = find.value.trim();
      if (!q) { current = []; closeList(); say(""); clearFound(); return; }
      current = findMatches(q).items;
      if (!current.length) {
        closeList();
        say(`No ${noun()} matches "${q}". Try a city, ${noun()} or state name.`, true);
        return;
      }
      say("");
      box.innerHTML = current.map((it, i) => `<li role="option" id="cbiMapFindOpt${i}" data-i="${i}" aria-selected="false" class="${it.state ? "is-state" : ""}"><span>${esc(it.name)}</span>${it.rank ? `<span class="st">#${it.rank}</span>` : ""}</li>`).join("");
      box.hidden = false; find.setAttribute("aria-expanded", "true");
      active = 0; mark();
    };
    const mark = () => { [...box.children].forEach((li, i) => { li.classList.toggle("is-active", i === active); li.setAttribute("aria-selected", String(i === active)); }); if (active >= 0) find.setAttribute("aria-activedescendant", "cbiMapFindOpt" + active); else find.removeAttribute("aria-activedescendant"); };
    const choose = i => {
      const it = current[i]; if (!it) return;
      closeList();
      if (it.state) {
        find.value = STATE_NAMES[it.state];
        const top = S.rows.get(it.ids[0]);
        if (top && top.cbi !== null) S.selected = top.id; else S.selected = null;
        refreshPeers();
        renderCard(); redraw(false);
        clearFound();
        if (S.mode === "2d") document.querySelectorAll("#cbiMap2d path.cbimap-area").forEach(p => { if (it.ids.includes(p.getAttribute("data-id"))) p.classList.add("is-found"); });
        say(`${STATE_NAMES[it.state]}: ${it.ids.length} ${it.ids.length === 1 ? noun() : plural()} outlined on the map${top && top.cbi !== null ? `; showing ${top.name}, the highest ranked` : ""}.`);
        return;
      }
      find.value = it.name;
      clearFound();
      S.selected = it.id; refreshPeers();
      if (syncPhoneMode()) renderAll(); else { renderCard(); redraw(false); }
      const r = S.rows.get(it.id);
      say(r ? `Showing ${r.name}.` : "");
    };
    find.addEventListener("input", draw);
    find.addEventListener("focus", () => { if (find.value.trim()) draw(); });
    find.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (box.hidden) draw();
        if (!current.length) return;
        e.preventDefault();
        active = (active + (e.key === "ArrowDown" ? 1 : -1) + current.length) % current.length; mark();
        box.children[active]?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (box.hidden) draw();
        if (current.length) choose(active >= 0 ? active : 0);
      } else if (e.key === "Escape") { closeList(); }
    });
    box.addEventListener("mousedown", e => { const li = e.target.closest("li[data-i]"); if (!li) return; e.preventDefault(); choose(+li.getAttribute("data-i")); });
    find.addEventListener("change", () => {
      // typed or pasted full name, then left the field: apply it
      const q = norm(find.value);
      if (!q) return;
      const items = findMatches(find.value).items;
      const exact = items.findIndex(it => !it.state && norm(it.name) === q);
      const st = items.findIndex(it => it.state && norm(STATE_NAMES[it.state]) === q);
      const pick = exact >= 0 ? exact : st;
      if (pick < 0) return;
      const it = items[pick];
      if (!it.state && S.selected === it.id) return;
      current = items; choose(pick);
    });
    find.addEventListener("blur", () => setTimeout(closeList, 120));
    // after a full redraw the outlines are repainted; reapply a state highlight if one is showing
  }

  // Perspective changes rebuild MODEL; re-render the map afterwards.
  function hookPerspective() {
    if (typeof setPerspective !== "function" || setPerspective.__maps) return;
    const prev = setPerspective;
    const w = function () { const r = prev.apply(this, arguments); try { if (S.built) { S.hover = null; S.selected = null; selectDefaultTop(); syncPhoneMode(); if (S.mode === "3d") S.riseFromBase = true; renderAll(); } renderLocator(); } catch (e) { console.error(e); } return r; };
    w.__maps = true; setPerspective = w; window.setPerspective = w;
  }

  // ======================================================================
  // Profile locator
  // ======================================================================
  function currentArea() { try { return typeof currentDetailArea === "function" ? currentDetailArea() : null; } catch (e) { return null; } }

  let peerMapRaf = 0;
  let peerMapMode = "3d";
  function stopPeerMapAnim() { if (peerMapRaf) { cancelAnimationFrame(peerMapRaf); peerMapRaf = 0; } }
  function addPeerMapCss() {
    if (document.getElementById("cbiPeerMapCss")) return;
    const s = document.createElement("style");
    s.id = "cbiPeerMapCss";
    s.textContent = `
      #profileLocator { border-radius: 12px; }
      .cbipm-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
      .cbipm-sub { font-size: 0.75rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: #2F5597; margin: 3px 0 0; }
      .cbipm-seg { display: inline-flex; background: #F2F5FA; border: 1px solid #D5DCEA; border-radius: 8px; padding: 2px; gap: 2px; }
      .cbipm-seg button { border: 0; background: transparent; color: #2F5597; font-size: 0.8125rem; font-weight: 600; padding: 5px 12px; border-radius: 6px; cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }
      .cbipm-seg button[aria-pressed="true"] { background: #FFFFFF; color: #00072E; box-shadow: 0 1px 3px rgba(0,7,46,0.10); }
      .cbipm-seg button:focus-visible { outline: 2px solid #0163FD; outline-offset: 1px; }
      .cbipm-stage { position: relative; background: #FAFBFE; border: 1px solid #D5DCEA; border-radius: 10px; overflow: hidden; }
      .cbipm-stage svg, .cbipm-stage canvas { display: block; width: 100%; height: auto; }
      .cbipm-stage path.cbipm-area { transition: opacity 150ms ease; }
      .cbipm-stage path.cbipm-area.is-peer { cursor: pointer; stroke: #0163FD; stroke-width: 1.8; }
      .cbipm-stage path.cbipm-area.is-self { stroke: #00072E; stroke-width: 2.4; }
      .cbipm-stage path.cbipm-area.is-dim { opacity: 0.42; }
      .cbipm-stage path.cbipm-arc-dash { animation: cbimapArcOut 1s linear infinite; }
      @media (prefers-reduced-motion: reduce) { .cbipm-stage path.cbipm-arc-dash { animation: none; stroke-dashoffset: 0; } }
      .cbipm-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px; padding-top: 14px; border-top: 1px solid #E6ECF5; }
      .cbipm-peers { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .cbipm-arc-badge { display: inline-flex; align-items: center; gap: 7px; font-size: 0.75rem; font-weight: 700; color: #00072E; margin-right: 4px; }
      .cbipm-arc-badge::before { content: ""; width: 22px; height: 0; border-top: 3px dashed #E8A317; display: inline-block; }
      .cbipm-chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px; border-radius: 999px; border: 1px solid #D5DCEA; background: #FFFFFF; font-size: 0.8125rem; color: #00072E; font-variant-numeric: tabular-nums; }
      .cbipm-chip.is-self { background: #F2F6FF; border-color: #0163FD; font-weight: 700; }
      button.cbipm-chip { cursor: pointer; transition: border-color 140ms ease, background-color 140ms ease; }
      button.cbipm-chip:hover { border-color: #0163FD; background: #F8FAFE; }
      button.cbipm-chip:focus-visible { outline: 2px solid #0163FD; outline-offset: 2px; }
      .cbipm-chip-score { color: #2F5597; font-weight: 600; }
      .cbipm-scale { display: flex; align-items: center; gap: 6px; font-size: 0.75rem; color: #5E5E5E; }
      .cbipm-swatches { display: inline-flex; gap: 2px; }
      .cbipm-swatches span { width: 14px; height: 8px; border-radius: 2px; display: inline-block; }
    `;
    document.head.appendChild(s);
  }

  function renderLocator() {
    stopPeerMapAnim();
    const body = document.getElementById("detailBody");
    if (!body || !S.geo) return;
    const old = document.getElementById("profileLocator"); if (old) old.remove();
    const m = currentArea(); if (!m) return;
    addPeerMapCss();
    const id = String(m.cbsa);
    const k = viewKey();
    const g = S.geo[k];
    const f = g && g[id];
    const rows = modelRows();
    const me = rows.get(id);
    const peerList = peersOf(id);
    const peerIds = peerList.map(p => p.m.id);
    const peerSet = new Set(peerIds);
    const kindNoun = noun();

    const wrap = document.createElement("section");
    wrap.id = "profileLocator";
    wrap.className = "bg-white border border-accel-border p-6";
    wrap.setAttribute("aria-label", "Peer map locked on " + m.name);

    if (!f) {
      wrap.innerHTML = `<div class="cbipm-head"><div><h2 class="font-serif text-xl font-bold text-accel-navy">Peer Map</h2><p class="cbipm-sub">Locked on ${esc(m.name)}</p></div></div>
        <p class="text-sm text-accel-muted">A map boundary is not available for this ${kindNoun}.</p>`;
    } else {
      const vals = [];
      rows.forEach(r => { if (g[r.id] && r.cbi !== null) vals.push(r.cbi); });
      const br = quantileBreaks(vals, SCALE.length);
      const colOf = r => (!r || r.cbi === null) ? NO_DATA : SCALE[classOf(r.cbi, br)];

      const peerChips = [
        `<span class="cbipm-chip is-self">${esc(shortName(m.name))}<span class="cbipm-chip-score">${me && me.cbi !== null ? me.cbi.toFixed(1) + " · #" + me.rank : "Not scored · no data for a whole pillar"}</span></span>`
      ].concat(peerList.map(p =>
        `<button type="button" class="cbipm-chip" data-go="${esc(p.m.id)}">${esc(shortName(p.m.name))}<span class="cbipm-chip-score">${p.m.cbi !== null ? p.m.cbi.toFixed(1) + " · #" + p.m.rank : "—"}</span></button>`
      )).join("");

      const scaleHtml = `<div class="cbipm-scale"><span>Lower CBI</span><span class="cbipm-swatches">${SCALE.map(c => `<span style="background:${c}"></span>`).join("")}</span><span>Higher</span></div>`;

      wrap.innerHTML = `
        <div class="cbipm-head">
          <div>
            <h2 class="font-serif text-xl font-bold text-accel-navy">Peer Map</h2>
            <p class="cbipm-sub">Locked on ${esc(m.name)} &middot; Characteristic peers &amp; composite CBI</p>
          </div>
          <div class="cbipm-seg" role="group" aria-label="Peer map view">
            <button type="button" data-pm-mode="3d" aria-pressed="${peerMapMode === "3d" ? "true" : "false"}">3D</button>
            <button type="button" data-pm-mode="2d" aria-pressed="${peerMapMode === "2d" ? "true" : "false"}">2D</button>
          </div>
        </div>
        <div class="cbipm-stage" id="profilePeerMapStage">
          <canvas id="profilePeerMap3d" ${peerMapMode === "3d" ? "" : "hidden"} aria-label="3D peer map locked on ${esc(m.name)} showing its characteristic peers"></canvas>
          <div id="profilePeerMap2d" ${peerMapMode === "2d" ? "" : "hidden"}></div>
        </div>
        <div class="cbipm-footer">
          <div class="cbipm-peers">
            <span class="cbipm-arc-badge">Peers</span>
            ${peerChips}
          </div>
          ${scaleHtml}
        </div>
      `;

      // Build 2D SVG (matching main CBI map + animated gold peer arcs)
      const host2d = wrap.querySelector("#profilePeerMap2d");
      const [W, H] = S.geo.viewBox;
      const svg = document.createElementNS(SVGNS, "svg");
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", `2D peer map locked on ${m.name} showing its characteristic peers`);
      Object.entries(S.geo.states).forEach(([, d]) => {
        const p = document.createElementNS(SVGNS, "path"); p.setAttribute("d", d); p.setAttribute("fill", LAND); svg.appendChild(p);
      });
      const areaGrp = document.createElementNS(SVGNS, "g");
      Object.entries(g).forEach(([ak, af]) => {
        if (["60", "66", "69", "78"].includes(af.st)) return;
        const r = rows.get(ak);
        const p = document.createElementNS(SVGNS, "path");
        p.setAttribute("d", af.d);
        p.setAttribute("fill", colOf(r));
        p.setAttribute("fill-rule", "evenodd");
        p.setAttribute("data-id", ak);
        const cls = ["cbipm-area"];
        if (ak === id) cls.push("is-self");
        else if (peerSet.has(ak)) cls.push("is-peer");
        else cls.push("is-dim");
        p.setAttribute("class", cls.join(" "));
        if (ak !== id && !peerSet.has(ak)) { p.setAttribute("stroke", "#FFFFFF"); p.setAttribute("stroke-width", "0.5"); }
        areaGrp.appendChild(p);
      });
      svg.appendChild(areaGrp);
      Object.entries(S.geo.states).forEach(([, d]) => {
        const p = document.createElementNS(SVGNS, "path");
        p.setAttribute("d", d); p.setAttribute("fill", "none"); p.setAttribute("stroke", "#9AA4B5");
        p.setAttribute("stroke-width", "0.7"); p.setAttribute("vector-effect", "non-scaling-stroke"); p.setAttribute("pointer-events", "none");
        svg.appendChild(p);
      });
      // Gold peer arcs in 2D
      const arcGrp = document.createElementNS(SVGNS, "g");
      arcGrp.setAttribute("pointer-events", "none");
      peerIds.forEach(pid => {
        if (!g[pid]) return;
        const ag = arcGeom(f.c, g[pid].c);
        const dStr = "M" + ag.a[0].toFixed(1) + " " + ag.a[1].toFixed(1) + "Q" + ag.c[0].toFixed(1) + " " + ag.c[1].toFixed(1) + " " + ag.b[0].toFixed(1) + " " + ag.b[1].toFixed(1);
        const mk = (attrs) => { const e = document.createElementNS(SVGNS, "path"); e.setAttribute("d", dStr); e.setAttribute("fill", "none"); e.setAttribute("vector-effect", "non-scaling-stroke"); for (const kk in attrs) e.setAttribute(kk, attrs[kk]); return e; };
        arcGrp.appendChild(mk({ stroke: ARC.casing, "stroke-width": String(ARC.w2d + 1.8), "stroke-opacity": "0.85", "stroke-dasharray": ARC.dash2d, class: "cbipm-arc-dash" }));
        arcGrp.appendChild(mk({ stroke: ARC.gold, "stroke-width": String(ARC.w2d), "stroke-dasharray": ARC.dash2d, class: "cbipm-arc-dash" }));
        [ag.a, ag.b].forEach((pt, idx) => {
          const c = document.createElementNS(SVGNS, "circle");
          c.setAttribute("cx", pt[0]); c.setAttribute("cy", pt[1]); c.setAttribute("r", idx ? "3.4" : "4.2");
          c.setAttribute("fill", ARC.gold); c.setAttribute("stroke", ARC.casing); c.setAttribute("stroke-width", "1.4"); c.setAttribute("vector-effect", "non-scaling-stroke");
          arcGrp.appendChild(c);
        });
      });
      svg.appendChild(arcGrp);
      INSET_LABELS.forEach(([t, x, y, anchor]) => {
        const el = document.createElementNS(SVGNS, "text");
        el.setAttribute("x", x); el.setAttribute("y", y); el.setAttribute("text-anchor", anchor);
        el.setAttribute("font-size", "13"); el.setAttribute("fill", "#5E5E5E"); el.setAttribute("font-family", "Open Sans, sans-serif");
        el.textContent = t; svg.appendChild(el);
      });
      svg.addEventListener("click", e => {
        const target = e.target.closest("path.cbipm-area.is-peer");
        if (!target) return;
        const r = rows.get(target.getAttribute("data-id"));
        if (r && typeof openMetroDetail === "function") openMetroDetail(r.name);
      });
      host2d.appendChild(svg);

      // 3D canvas renderer locked on id + peerSet
      const cv = wrap.querySelector("#profilePeerMap3d");
      const stage = wrap.querySelector("#profilePeerMapStage");
      const arcStart = performance.now();
      const drawLocked3d = () => {
        if (!document.body.contains(cv) || cv.hidden) { peerMapRaf = 0; return; }
        const pd = document.getElementById("page-detail");
        if (pd && pd.classList.contains("hidden")) { peerMapRaf = 0; return; }
        prep3d();
        const cssW = stage.clientWidth || 720;
        const phone = PHONE();
        const scale = cssW / T3.W;
        const boost = phone ? Math.max(1, Math.min(2.6, 0.68 / scale)) : 1;
        const topPad = Math.max(T3.maxH + T3.liftArea + 12, phone ? (30 + 22) * boost + 34 / scale : 0);
        const cssH = (T3.H * T3.ky + topPad + 6) * scale;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) {
          cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
        }
        cv.style.height = cssH + "px";
        const ctx = cv.getContext("2d");
        ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, dpr * scale * topPad);
        ctx.clearRect(-10, -topPad - 10, T3.W + 20, T3.H * T3.ky + topPad + 20);
        const ky = T3.ky;

        // Ground states
        ctx.save(); ctx.scale(1, ky);
        ctx.fillStyle = LAND; ctx.strokeStyle = "#C3CAD6"; ctx.lineWidth = 0.7 / scale;
        groundPaths().forEach(p => { ctx.fill(p); ctx.stroke(p); });
        ctx.restore();

        const heightFor = (sid, r) => {
          if (!r || r.cbi === null) return 0;
          if (sid === id) return phone ? 22 * boost : (6 + Math.max(0, Math.min(100, r.cbi)) / 100 * (T3.maxH - 6));
          if (peerSet.has(sid)) return phone ? 13 * boost : (5 + Math.max(0, Math.min(100, r.cbi)) / 100 * (T3.maxH - 12));
          return 0;
        };
        const liftFor = (sid) => {
          if (sid === id) return T3.liftArea * boost;
          if (peerSet.has(sid)) return T3.liftPeer * boost;
          return 0;
        };

        // Shadows for raised shapes
        ctx.save(); ctx.scale(1, ky);
        shapes3d.forEach(s => {
          const lf = liftFor(s.id);
          if (lf > 0.5) { ctx.save(); ctx.translate(3, 5); ctx.fillStyle = "rgba(0,7,46,0.18)"; ctx.fill(s.path, "evenodd"); ctx.restore(); }
        });
        ctx.restore();

        const drawOne = (s, focusedPass) => {
          const r = rows.get(s.id);
          let base = colOf(r);
          const isSelf = s.id === id;
          const isP = peerSet.has(s.id);
          if (!isSelf && !isP) base = mixWhite(base, 0.45);
          const h = heightFor(s.id, r), lf = liftFor(s.id);
          const top = h + lf, yTop = -top, yBot = -lf;
          ctx.save();
          if (focusedPass) { ctx.shadowColor = "rgba(0,7,46,0.28)"; ctx.shadowBlur = 7 / scale; ctx.shadowOffsetY = 3 / scale; }
          if (top > 0.3) {
            s.rings.forEach((ring, ri) => {
              const ccw = signedArea(ring) < 0;
              ctx.beginPath();
              for (let i = 0; i < ring.length; i++) {
                const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
                const facesViewer = ccw ? (x2 > x1) : (x2 < x1);
                if (!facesViewer) continue;
                ctx.moveTo(x1, y1 * ky + yTop); ctx.lineTo(x2, y2 * ky + yTop); ctx.lineTo(x2, y2 * ky + yBot); ctx.lineTo(x1, y1 * ky + yBot); ctx.closePath();
              }
              const grad = ctx.createLinearGradient(0, yTop, 0, Math.min(yBot, yTop + 0.01));
              grad.addColorStop(0, mixWhite(base, ri === 0 ? 0.22 : 0.12));
              grad.addColorStop(1, shade(base, ri === 0 ? 0.86 : 0.78));
              ctx.fillStyle = grad; ctx.fill();
              ctx.strokeStyle = shade(base, 0.8); ctx.lineWidth = 0.4 / scale; ctx.stroke();
            });
          }
          ctx.shadowColor = "transparent";
          ctx.save(); ctx.translate(0, yTop); ctx.scale(1, ky);
          ctx.fillStyle = base; ctx.fill(s.path, "evenodd");
          ctx.lineWidth = (isSelf ? 2.4 : isP ? 1.8 : 0.5) / scale;
          ctx.strokeStyle = isSelf ? "#00072E" : isP ? "#0163FD" : mixWhite(base, 0.35);
          ctx.stroke(s.path);
          ctx.restore();
          ctx.restore();
        };

        // Pass 1: flat non-focus areas, then peers, then self on top
        shapes3d.forEach(s => { if (s.id !== id && !peerSet.has(s.id)) drawOne(s, false); });
        shapes3d.forEach(s => { if (peerSet.has(s.id)) drawOne(s, true); });
        shapes3d.forEach(s => { if (s.id === id) drawOne(s, true); });

        // Gold peer arcs in 3D
        const topOf = sid => heightFor(sid, rows.get(sid)) + liftFor(sid);
        const src = [f.c[0], f.c[1] * ky - topOf(id)];
        const reduced = REDUCED();
        const period = (ARC.dash[0] + ARC.dash[1]) / scale;
        const off = reduced ? 0 : -(((performance.now() - arcStart) / 1000) * ARC.speed / scale) % period;
        peerIds.forEach(pid => {
          if (!g[pid]) return;
          const dst = [g[pid].c[0], g[pid].c[1] * ky - topOf(pid)];
          const arc = arcGeom(src, dst, ky);
          ctx.save();
          ctx.lineCap = "butt";
          ctx.beginPath(); ctx.moveTo(arc.a[0], arc.a[1]); ctx.quadraticCurveTo(arc.c[0], arc.c[1], arc.b[0], arc.b[1]);
          ctx.setLineDash([ARC.dash[0] / scale, ARC.dash[1] / scale]); ctx.lineDashOffset = off;
          ctx.strokeStyle = ARC.casing; ctx.globalAlpha = 0.85; ctx.lineWidth = (ARC.w3d + 1.8) / scale; ctx.stroke();
          ctx.globalAlpha = 1; ctx.strokeStyle = ARC.gold; ctx.lineWidth = ARC.w3d / scale; ctx.stroke();
          ctx.setLineDash([]);
          [arc.a, arc.b].forEach((pt, idx) => {
            ctx.beginPath(); ctx.arc(pt[0], pt[1], (idx ? 3.4 : 4.2) / scale, 0, Math.PI * 2);
            ctx.fillStyle = ARC.gold; ctx.fill(); ctx.lineWidth = 1.4 / scale; ctx.strokeStyle = ARC.casing; ctx.stroke();
          });
          ctx.restore();
        });

        // Label pill for the locked area
        const lx = f.c[0], ly = f.b[1] * ky - topOf(id) - 8 / scale;
        const txt = shortName(m.name);
        ctx.font = "600 " + (12 / scale) + "px 'Open Sans', sans-serif";
        const tw = ctx.measureText(txt).width, pad = 6 / scale, hh = 18 / scale;
        const bx = Math.max(2, Math.min(T3.W - tw - 2 * pad - 2, lx - tw / 2 - pad));
        const by = ly - hh;
        ctx.save();
        ctx.fillStyle = "#FFFFFF"; ctx.strokeStyle = "#00072E"; ctx.lineWidth = 1 / scale;
        ctx.beginPath(); ctx.rect(bx, by, tw + 2 * pad, hh); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#00072E"; ctx.textBaseline = "middle"; ctx.fillText(txt, bx + pad, by + hh / 2);
        ctx.restore();

        // Inset labels
        ctx.fillStyle = "#5E5E5E";
        ctx.font = `${Math.max(12, 10.5 / scale)}px "Open Sans", sans-serif`;
        ctx.save(); INSET_LABELS.forEach(([t, x, y, anchor]) => { ctx.textAlign = anchor; ctx.fillText(t, x, y * ky); }); ctx.restore();

        if (peerIds.length && !reduced) peerMapRaf = requestAnimationFrame(drawLocked3d);
      };

      // Mode switch buttons
      wrap.querySelectorAll("[data-pm-mode]").forEach(btn => {
        btn.addEventListener("click", () => {
          peerMapMode = btn.getAttribute("data-pm-mode");
          wrap.querySelectorAll("[data-pm-mode]").forEach(b => b.setAttribute("aria-pressed", b.getAttribute("data-pm-mode") === peerMapMode ? "true" : "false"));
          cv.hidden = peerMapMode !== "3d";
          host2d.hidden = peerMapMode !== "2d";
          stopPeerMapAnim();
          if (peerMapMode === "3d") drawLocked3d();
          if (typeof window.cbiTrack === "function") window.cbiTrack("cbi_map_interaction", { interaction_type: "profile_peer_map_view", value: peerMapMode, perspective: isMarket() ? "market" : "metro" });
        });
      });

      // Peer chip navigation
      wrap.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => {
        const r = rows.get(b.getAttribute("data-go"));
        if (r && typeof openMetroDetail === "function") openMetroDetail(r.name);
      }));

      // Insert after #profileInsights (or after score cards)
      const ins = document.getElementById("profileInsights");
      const anchor = (ins && ins.parentElement === body) ? ins : body.children[0];
      if (anchor && anchor.nextSibling) body.insertBefore(wrap, anchor.nextSibling); else body.appendChild(wrap);

      if (peerMapMode === "3d") requestAnimationFrame(drawLocked3d);
      return;
    }

    const ins = document.getElementById("profileInsights");
    const anchor = (ins && ins.parentElement === body) ? ins : body.children[0];
    if (anchor && anchor.nextSibling) body.insertBefore(wrap, anchor.nextSibling); else body.appendChild(wrap);
  }

  let locatorLabelJob = null;
  function hookDetail() {
    if (typeof openMetroDetail !== "function" || openMetroDetail.__locator) return;
    const prev = openMetroDetail;
    const w = function () { const r = prev.apply(this, arguments); if (S.geo) { try { renderLocator(); } catch (e) { console.error("locator", e); } } else loadGeo().then(g => { S.geo = g; renderLocator(); }); return r; };
    w.__locator = true; w.__insights = prev.__insights;
    openMetroDetail = w; window.openMetroDetail = w;
  }

  // ======================================================================
  async function init() {
    addCss(); insertSection();
    hookPerspective(); hookDetail(); hookNavigation(); placeMapSection();
    // load geometry when the section approaches the viewport, or right away if a profile is open
    const sec = document.getElementById("cbiMapSection");
    startMap = () => start();
    const start = async () => {
      if (S.built) return;
      try { S.geo = await loadGeo(); } catch (e) { const l = document.getElementById("cbiMapLoading"); if (l) l.textContent = "The map could not be loaded."; return; }
      build2d(); bindControls(); S.built = true;
      selectDefaultTop();
      const l = document.getElementById("cbiMapLoading"); if (l) l.remove();
      renderAll();
      const pd = document.getElementById("page-detail");
      if (pd && !pd.classList.contains("hidden")) renderLocator();
    };
    if (location.hash.startsWith("#metro/") || location.hash.startsWith("#market/")) start();
    if ("IntersectionObserver" in window && sec) {
      const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: "600px" });
      io.observe(sec);
    } else start();
    // profile pages may open later
    const rehook = () => { hookDetail(); hookPerspective(); hookNavigation(); placeMapSection(); };
    document.addEventListener("DOMContentLoaded", rehook);
    window.addEventListener("load", rehook);
    window.addEventListener("hashchange", () => setTimeout(placeMapSection, 0));
    setTimeout(rehook, 0);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  window.CBIMaps = { state: S, renderAll, renderLocator, select: id => select(id),
    peersOf, beginAnim, heights: () => new Map(anim.h), lifts: () => new Map(anim.lift), bandSet };
})();
