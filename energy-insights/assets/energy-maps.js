/* Accel Analysis — Energy Insights Interactive Map Studio
   Reuses CBI map geometry (../assets/maps/cbi-map-geo.js) and visual language:
   - State-level heat map smoothly transitioning into Market-level heat maps (and Metros)
   - State drill-down with animated viewBox zoom & within-state Market weight inspector
   - 2D choropleth + 3D canvas extrusion with ease-out rising animation & gold peer arcs
   - Pure energy data + published 2027.1 CBI scores (no 2027.2 ranking shifts) */
(function () {
  "use strict";

  const SCALE = ["#E6EEF9", "#C5D6F0", "#9DBBE6", "#6C97D6", "#3B6FBE", "#1D4389", "#00072E"];
  const NO_DATA = "#E3E6EC";
  const LAND = "#F3F5F9";
  const GOLD = "#C89B2B";
  const SVGNS = "http://www.w3.org/2000/svg";
  const REDUCED = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const METRICS = {
    f13: {
      key: "f13", label: "Household Energy Burden (% Income)", short: "Energy Burden",
      unit: "%", fmt: v => v == null ? "N/A" : v.toFixed(2) + "%",
      lowLabel: "Lower burden (more affordable)", highLabel: "Higher burden (greater strain)",
      favorableLow: true
    },
    f04: {
      key: "f04", label: "Industrial Electricity Price (¢/kWh)", short: "Industrial Rate",
      unit: "¢/kWh", fmt: v => v == null ? "N/A" : v.toFixed(2) + "¢",
      lowLabel: "Lower industrial rate", highLabel: "Higher industrial rate",
      favorableLow: true
    },
    cbi: {
      key: "cbi", label: "Published 2027.1 CBI Score", short: "2027.1 CBI",
      unit: "", fmt: v => v == null ? "Unscored" : v.toFixed(1),
      lowLabel: "Lower 2027.1 CBI", highLabel: "Higher 2027.1 CBI",
      favorableLow: false
    }
  };

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function quantileBreaks(values, k) {
    const v = values.filter(x => x !== null && x !== undefined && Number.isFinite(x)).sort((a, b) => a - b);
    if (!v.length) return [];
    const br = [];
    for (let i = 1; i < k; i++) {
      const pos = (v.length - 1) * i / k, lo = Math.floor(pos), hi = Math.ceil(pos);
      br.push(v[lo] + (v[hi] - v[lo]) * (pos - lo));
    }
    return br;
  }
  function classOf(v, br) {
    let c = 0;
    for (const b of br) { if (v > b) c++; }
    return Math.min(c, SCALE.length - 1);
  }
  function hex2rgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function shade(col, f) {
    const [r, g, b] = col[0] === "#" ? hex2rgb(col) : col.match(/\d+/g).map(Number);
    const m = x => Math.round(Math.max(0, Math.min(255, x * f)));
    return "rgb(" + m(r) + "," + m(g) + "," + m(b) + ")";
  }
  function signedArea(ring) {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
    return a / 2;
  }
  function parseRings(d) {
    const rings = [];
    d.split("M").forEach(seg => {
      seg = seg.replace(/Z$/, "").trim();
      if (!seg) return;
      const pts = seg.split("L").map(p => p.trim().split(/\s+/).map(Number));
      if (pts.length >= 3) rings.push(pts);
    });
    return rings;
  }
  function bboxOfRings(rings) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    rings.forEach(r => r.forEach(([x, y]) => {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }));
    return [x0, y0, x1, y1];
  }

  function init() {
    const geo = window.CBI_MAP_GEO;
    const data = window.CBI_ENERGY_DATA;
    if (!geo || !data) return;

    const marketsById = new Map(data.markets.map(m => [m.id, m]));
    const metrosById = new Map(data.metros.map(m => [m.id, m]));
    const statesByFips = data.states;

    // Precompute state bounding boxes & centroids from geo.states
    const stateGeom = {};
    Object.entries(geo.states).forEach(([fips, d]) => {
      const rings = parseRings(d);
      const b = bboxOfRings(rings);
      stateGeom[fips] = { d, rings, b, c: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] };
    });

    const S = {
      level: "states",      // "states" | "markets" | "metros"
      metric: "f13",        // "f13" | "f04" | "cbi"
      mode: "3d",           // "2d" | "3d"; opens in 3D
      region: "All",
      band: "all",          // "all" | "top10" | "low10" | "high10"; opens showing All Values, at the States level, in 3D
      focusState: null,     // state FIPS when drilled into a state
      selected: null,       // selected id (fips, market id, or metro cbsa)
      hover: null,
      peers: [],
      breaks: [],
      viewBox: [0, 0, geo.viewBox[0], geo.viewBox[1]],
      vbAnim: null
    };

    const T3 = { W: geo.viewBox[0], H: geo.viewBox[1], ky: 0.62, maxH: 52, liftArea: 18, liftPeer: 10, liftBand: 10, liftRegion: 8 };
    const anim = { t0: 0, dur: 460, fromH: new Map(), fromL: new Map(), h: new Map(), lift: new Map(), raf: null };
    let shapes3d = { key: null, arr: [] };
    let groundCache = null;

    function getGroundPaths() {
      if (groundCache) return groundCache;
      groundCache = Object.values(geo.states).map(d => new Path2D(d));
      return groundCache;
    }

    function currentItems() {
      if (S.level === "states") {
        const m = new Map();
        Object.entries(statesByFips).forEach(([fips, st]) => {
          if (!geo.states[fips]) return;
          m.set(fips, { id: fips, name: st.name, abbr: st.abbr, region: st.region, f13: st.f13, f04: st.f04, cbi: st.avgCbi, raw: st });
        });
        return m;
      }
      if (S.level === "markets") {
        const m = new Map();
        data.markets.forEach(mk => {
          if (!geo.markets[mk.id]) return;
          m.set(mk.id, { id: mk.id, name: mk.name, state: mk.state, fips: mk.fips, region: mk.region, type: mk.type, popShare: mk.popShare, f13: mk.f13, f04: mk.f04, cbi: mk.cbi, raw: mk });
        });
        return m;
      }
      const m = new Map();
      data.metros.forEach(mt => {
        if (!geo.metros[mt.id]) return;
        m.set(mt.id, { id: mt.id, name: mt.name, region: mt.region, tier: mt.tier, f13: mt.f13, f04: mt.f04, cbi: mt.cbi, raw: mt });
      });
      return m;
    }

    function metricVal(item) {
      if (!item) return null;
      return item[S.metric];
    }

    function computeBandSet(items) {
      if (S.band === "all") return null;
      const scored = [...items.values()].filter(it => metricVal(it) !== null && Number.isFinite(metricVal(it)));
      scored.sort((a, b) => metricVal(a) - metricVal(b));
      const k = Math.max(5, Math.round(scored.length * 0.1));
      // Top 10: the ten areas with the highest value of the displayed measure (ties at the cutoff included).
      if (S.band === "top10") {
        const desc = scored.slice().reverse();
        const n = Math.min(10, desc.length);
        const cut = n ? metricVal(desc[n - 1]) : null;
        return new Set(desc.filter((x, i) => i < n || metricVal(x) === cut).map(x => x.id));
      }
      const slice = S.band === "low10" ? scored.slice(0, k) : scored.slice(-k);
      return new Set(slice.map(x => x.id));
    }

    // Peers: the same peer definition as the main CBI site. The three metros or Markets most similar in
    // population and characteristics, from /assets/peers.js (see the CBI Methodology, section 7). Rank and energy
    // values are not used to choose peers. States have no peers.
    // The metro or Market with the highest published 2027.1 CBI score (national rank #1).
    function nationalTopId(level) {
      const list = level === "markets" ? data.markets : data.metros;
      let best = null;
      list.forEach(x => { if (x.cbi !== null && x.cbi !== undefined && (!best || x.cbi > best.cbi || (x.cbi === best.cbi && x.name.localeCompare(best.name) < 0))) best = x; });
      return best ? best.id : null;
    }

    function computePeers(items) {
      S.peers = [];
      if (S.level === "states" || !S.selected || !items.has(S.selected)) return;
      const table = (window.CBI_PEERS || {})[S.level === "markets" ? "market" : "metro"] || {};
      S.peers = (table[String(S.selected)] || []).map(String).filter(pid => pid !== String(S.selected) && items.has(pid)).slice(0, 3);
    }

    function centroidOf(id) {
      if (S.level === "states") return stateGeom[id] ? stateGeom[id].c : null;
      if (S.level === "markets") return geo.markets[id] ? geo.markets[id].c : null;
      return geo.metros[id] ? geo.metros[id].c : null;
    }

    // ---------- Build 2D SVG once ----------
    const svg = document.getElementById("energyMapSvg");
    const cv3d = document.getElementById("energyMap3d");
    const tip = document.getElementById("energyMapTip");
    const stage = document.getElementById("energyMapStage");

    const gBase = document.createElementNS(SVGNS, "g"); gBase.setAttribute("data-layer", "base");
    const gStates = document.createElementNS(SVGNS, "g"); gStates.setAttribute("data-layer", "states");
    const gMarkets = document.createElementNS(SVGNS, "g"); gMarkets.setAttribute("data-layer", "markets");
    const gMetros = document.createElementNS(SVGNS, "g"); gMetros.setAttribute("data-layer", "metros");
    const gBorders = document.createElementNS(SVGNS, "g"); gBorders.setAttribute("data-layer", "borders"); gBorders.style.pointerEvents = "none";
    const gArcs = document.createElementNS(SVGNS, "g"); gArcs.setAttribute("data-layer", "arcs"); gArcs.style.pointerEvents = "none";

    [gBase, gStates, gMarkets, gMetros, gBorders, gArcs].forEach(g => svg.appendChild(g));

    // Populate base land + state fills + borders
    Object.entries(geo.states).forEach(([fips, d]) => {
      const bp = document.createElementNS(SVGNS, "path");
      bp.setAttribute("d", d); bp.setAttribute("fill", LAND); bp.setAttribute("stroke", "#D5DCEA"); bp.setAttribute("stroke-width", "0.7");
      gBase.appendChild(bp);

      const sp = document.createElementNS(SVGNS, "path");
      sp.setAttribute("d", d); sp.setAttribute("data-id", fips); sp.setAttribute("class", "em-shape");
      gStates.appendChild(sp);

      const bd = document.createElementNS(SVGNS, "path");
      bd.setAttribute("d", d); bd.setAttribute("fill", "none"); bd.setAttribute("stroke", "#FFFFFF"); bd.setAttribute("stroke-width", "0.95"); bd.setAttribute("data-st", fips);
      gBorders.appendChild(bd);
    });

    // Populate markets
    Object.entries(geo.markets).forEach(([id, f]) => {
      const p = document.createElementNS(SVGNS, "path");
      p.setAttribute("d", f.d); p.setAttribute("data-id", id); p.setAttribute("data-st", f.st || ""); p.setAttribute("class", "em-shape");
      gMarkets.appendChild(p);
    });

    // Populate metros
    Object.entries(geo.metros).forEach(([id, f]) => {
      const p = document.createElementNS(SVGNS, "path");
      p.setAttribute("d", f.d); p.setAttribute("data-id", id); p.setAttribute("data-st", f.st || ""); p.setAttribute("class", "em-shape");
      gMetros.appendChild(p);
    });

    // Animated viewBox zoom for state drill-down
    function animateViewBox(target) {
      if (S.vbAnim) cancelAnimationFrame(S.vbAnim);
      const from = [...S.viewBox];
      if (REDUCED()) {
        S.viewBox = [...target];
        svg.setAttribute("viewBox", target.join(" "));
        return;
      }
      const t0 = performance.now(), dur = 520;
      function step(now) {
        const u = Math.min(1, (now - t0) / dur);
        const e = 1 - Math.pow(1 - u, 3);
        const cur = from.map((v, i) => v + (target[i] - v) * e);
        S.viewBox = cur;
        svg.setAttribute("viewBox", cur.map(n => n.toFixed(1)).join(" "));
        if (u < 1) S.vbAnim = requestAnimationFrame(step);
        else S.vbAnim = null;
      }
      S.vbAnim = requestAnimationFrame(step);
    }

    function zoomToState(fips) {
      if (!fips || !stateGeom[fips]) {
        animateViewBox([0, 0, geo.viewBox[0], geo.viewBox[1]]);
        return;
      }
      const [x0, y0, x1, y1] = stateGeom[fips].b;
      const w = x1 - x0, h = y1 - y0;
      const pad = Math.max(w, h) * 0.24 + 14;
      let vx = Math.max(0, x0 - pad), vy = Math.max(0, y0 - pad);
      let vw = Math.min(geo.viewBox[0] - vx, w + pad * 2);
      let vh = Math.min(geo.viewBox[1] - vy, h + pad * 2);
      // Maintain aspect ratio of national viewBox
      const aspect = geo.viewBox[0] / geo.viewBox[1];
      if (vw / vh < aspect) {
        const nw = vh * aspect;
        vx = Math.max(0, vx - (nw - vw) / 2);
        vw = Math.min(geo.viewBox[0] - vx, nw);
      } else {
        const nh = vw / aspect;
        vy = Math.max(0, vy - (nh - vh) / 2);
        vh = Math.min(geo.viewBox[1] - vy, nh);
      }
      animateViewBox([vx, vy, vw, vh]);
    }

    // ---------- Paint 2D ----------
    function paint2d(items, bandSet) {
      const mInfo = METRICS[S.metric];
      const showStates = S.level === "states";
      const showMarkets = S.level === "markets";
      const showMetros = S.level === "metros";

      gStates.style.opacity = showStates ? "1" : "0";
      gStates.style.pointerEvents = showStates ? "auto" : "none";
      gMarkets.style.opacity = showMarkets ? "1" : "0";
      gMarkets.style.pointerEvents = showMarkets ? "auto" : "none";
      gMetros.style.opacity = showMetros ? "1" : "0";
      gMetros.style.pointerEvents = showMetros ? "auto" : "none";

      // State border overlay style: crisp navy-slate in market/metro view so state boundaries frame the sub-markets
      gBorders.querySelectorAll("path").forEach(bd => {
        const st = bd.getAttribute("data-st");
        if (S.focusState && st === S.focusState) {
          bd.setAttribute("stroke", "#00072E");
          bd.setAttribute("stroke-width", "1.6");
        } else if (showMarkets || showMetros) {
          bd.setAttribute("stroke", "#3A4E73");
          bd.setAttribute("stroke-width", "0.95");
          bd.setAttribute("stroke-opacity", S.focusState ? "0.28" : "0.65");
        } else {
          bd.setAttribute("stroke", "#FFFFFF");
          bd.setAttribute("stroke-width", "1.0");
          bd.setAttribute("stroke-opacity", "0.9");
        }
      });

      const activeLayer = showStates ? gStates : (showMarkets ? gMarkets : gMetros);
      const peerSet = new Set(S.peers);

      activeLayer.querySelectorAll("path").forEach(p => {
        const id = p.getAttribute("data-id");
        const it = items.get(id);
        const v = metricVal(it);
        let fill = (v === null || v === undefined || !Number.isFinite(v)) ? NO_DATA : SCALE[classOf(v, S.breaks)];
        let opacity = 1;
        let stroke = showStates ? "#FFFFFF" : "rgba(255,255,255,0.55)";
        let sw = showStates ? 0.9 : 0.4;

        if (S.region !== "All" && it && it.region !== S.region) opacity = 0.16;
        if (S.focusState && showMarkets && it && it.fips !== S.focusState) opacity = 0.12;
        if (bandSet && !bandSet.has(id) && S.selected !== id && !peerSet.has(id)) opacity = Math.min(opacity, 0.18);

        if (S.selected === id) { stroke = "#00072E"; sw = showStates ? 2.2 : 1.5; opacity = 1; }
        else if (peerSet.has(id)) { stroke = GOLD; sw = 1.4; opacity = 1; }
        else if (S.hover === id) { stroke = "#0163FD"; sw = 1.4; opacity = 1; }

        p.setAttribute("fill", fill);
        p.setAttribute("fill-opacity", String(opacity));
        p.setAttribute("stroke", stroke);
        p.setAttribute("stroke-width", String(sw));
      });

      // Gold peer arcs in 2D
      gArcs.innerHTML = "";
      if (S.selected && S.peers.length) {
        const c0 = centroidOf(S.selected);
        if (c0) {
          S.peers.forEach((pid, idx) => {
            const c1 = centroidOf(pid);
            if (!c1) return;
            const mx = (c0[0] + c1[0]) / 2;
            const dist = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]);
            const my = (c0[1] + c1[1]) / 2 - Math.min(95, dist * 0.24 + 14);
            const path = document.createElementNS(SVGNS, "path");
            path.setAttribute("d", "M" + c0[0].toFixed(1) + " " + c0[1].toFixed(1) + " Q" + mx.toFixed(1) + " " + my.toFixed(1) + " " + c1[0].toFixed(1) + " " + c1[1].toFixed(1));
            path.setAttribute("fill", "none");
            path.setAttribute("stroke", GOLD);
            path.setAttribute("stroke-width", S.focusState ? "1.2" : "1.8");
            path.setAttribute("stroke-linecap", "round");
            path.setAttribute("class", "em-arc");
            path.style.animationDelay = (idx * 65) + "ms";
            gArcs.appendChild(path);

            const dot = document.createElementNS(SVGNS, "circle");
            dot.setAttribute("cx", c1[0].toFixed(1)); dot.setAttribute("cy", c1[1].toFixed(1));
            dot.setAttribute("r", S.focusState ? "2.4" : "3.5");
            dot.setAttribute("fill", GOLD); dot.setAttribute("stroke", "#FFFFFF"); dot.setAttribute("stroke-width", "1");
            gArcs.appendChild(dot);
          });
          const selDot = document.createElementNS(SVGNS, "circle");
          selDot.setAttribute("cx", c0[0].toFixed(1)); selDot.setAttribute("cy", c0[1].toFixed(1));
          selDot.setAttribute("r", S.focusState ? "3.2" : "4.6");
          selDot.setAttribute("fill", "#0163FD"); selDot.setAttribute("stroke", "#FFFFFF"); selDot.setAttribute("stroke-width", "1.4");
          gArcs.appendChild(selDot);
        }
      }
    }

    // ---------- 3D Canvas Extrusion (exact CBI style) ----------
    function prep3d() {
      if (shapes3d.key === S.level) return;
      const arr = [];
      if (S.level === "states") {
        Object.entries(stateGeom).forEach(([fips, f]) => {
          if (["60", "66", "69", "78", "72"].includes(fips)) return;
          const big = f.rings.filter(r => Math.abs(signedArea(r)) >= 2.6);
          const rings = big.length ? big : f.rings.slice(0, 1);
          const p = new Path2D();
          rings.forEach(r => { p.moveTo(r[0][0], r[0][1]); for (let i = 1; i < r.length; i++) p.lineTo(r[i][0], r[i][1]); p.closePath(); });
          arr.push({ id: fips, rings, path: p, depth: f.c[1], b: f.b, c: f.c });
        });
      } else {
        const src = S.level === "markets" ? geo.markets : geo.metros;
        Object.entries(src).forEach(([id, f]) => {
          if (["60", "66", "69", "78", "72"].includes(f.st)) return;
          const rings = parseRings(f.d).filter(r => Math.abs(signedArea(r)) >= 2.4);
          if (!rings.length) return;
          const p = new Path2D();
          rings.forEach(r => { p.moveTo(r[0][0], r[0][1]); for (let i = 1; i < r.length; i++) p.lineTo(r[i][0], r[i][1]); p.closePath(); });
          arr.push({ id, rings, path: p, depth: f.c[1], b: f.b, c: f.c, st: f.st });
        });
      }
      arr.sort((a, b) => a.depth - b.depth);
      shapes3d = { key: S.level, arr };
    }

    function beginAnim3d(fromZero) {
      anim.fromH.clear(); anim.fromL.clear();
      shapes3d.arr.forEach(s => {
        anim.fromH.set(s.id, fromZero ? 0 : (anim.h.get(s.id) || 0));
        anim.fromL.set(s.id, fromZero ? 0 : (anim.lift.get(s.id) || 0));
      });
      anim.t0 = performance.now();
    }

    function draw3d(items, bandSet) {
      if (cv3d.hidden) return;
      prep3d();
      const cssW = stage.clientWidth || 800;
      const topPad = 68;
      const scale = cssW / T3.W;
      const cssH = Math.round((T3.H * T3.ky + topPad + 10) * scale);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (cv3d.width !== Math.round(cssW * dpr) || cv3d.height !== Math.round(cssH * dpr)) {
        cv3d.width = Math.round(cssW * dpr);
        cv3d.height = Math.round(cssH * dpr);
      }
      cv3d.style.height = cssH + "px";
      const ctx = cv3d.getContext("2d");
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, dpr * scale * topPad);
      ctx.clearRect(-10, -topPad - 10, T3.W + 20, T3.H * T3.ky + topPad + 20);

      // Ground states
      ctx.save(); ctx.scale(1, T3.ky);
      ctx.fillStyle = LAND; ctx.strokeStyle = "#C3CAD6"; ctx.lineWidth = 0.7 / scale;
      getGroundPaths().forEach(p => { ctx.fill(p); ctx.stroke(p); });
      ctx.restore();

      const vals = [...items.values()].map(metricVal).filter(v => v !== null && Number.isFinite(v));
      const minV = vals.length ? Math.min(...vals) : 0;
      const maxV = vals.length ? Math.max(...vals) : 1;
      const span = (maxV - minV) || 1;
      const peerSet = new Set(S.peers);

      const now = performance.now();
      const u = REDUCED() ? 1 : Math.min(1, (now - anim.t0) / anim.dur);
      const ease = 1 - Math.pow(1 - u, 3);
      let moving = u < 1;

      shapes3d.arr.forEach(s => {
        const it = items.get(s.id);
        const v = metricVal(it);
        let th = 0, tl = 0;
        const dimRegion = S.region !== "All" && it && it.region !== S.region;
        const dimState = S.focusState && S.level === "markets" && it && it.fips !== S.focusState;
        const dimBand = bandSet && !bandSet.has(s.id) && S.selected !== s.id && !peerSet.has(s.id);

        if (v !== null && Number.isFinite(v) && !dimRegion && !dimState && !dimBand) {
          // Cap extreme outliers like rural AK at 95th percentile visually while preserving order
          const capMax = S.metric === "f13" ? Math.min(maxV, 8.5) : maxV;
          const norm = Math.max(0, Math.min(1, (v - minV) / ((capMax - minV) || 1)));
          th = 4 + norm * (T3.maxH - 4);
        }
        if (S.selected === s.id) tl = T3.liftArea;
        else if (peerSet.has(s.id)) tl = T3.liftPeer;
        else if (S.hover === s.id) tl = T3.liftPeer;
        else if (bandSet && bandSet.has(s.id)) tl = T3.liftBand;

        const fh = anim.fromH.get(s.id) || 0, fl = anim.fromL.get(s.id) || 0;
        const ch = fh + (th - fh) * ease;
        const cl = fl + (tl - fl) * ease;
        anim.h.set(s.id, ch); anim.lift.set(s.id, cl);

        if (ch < 0.3 && cl < 0.3) return;
        const baseCol = (v === null || v === undefined || !Number.isFinite(v)) ? NO_DATA : SCALE[classOf(v, S.breaks)];
        const sideCol = shade(baseCol, 0.72);
        const topCol = S.selected === s.id ? "#0163FD" : (peerSet.has(s.id) ? shade(baseCol, 1.08) : baseCol);
        const yOff = -(ch + cl);

        // Side walls
        ctx.fillStyle = sideCol;
        s.rings.forEach(ring => {
          for (let i = 0; i < ring.length; i++) {
            const p1 = ring[i], p2 = ring[(i + 1) % ring.length];
            const x1 = p1[0], y1 = p1[1] * T3.ky, x2 = p2[0], y2 = p2[1] * T3.ky;
            ctx.beginPath();
            ctx.moveTo(x1, y1 - cl); ctx.lineTo(x2, y2 - cl);
            ctx.lineTo(x2, y2 + yOff); ctx.lineTo(x1, y1 + yOff);
            ctx.closePath(); ctx.fill();
          }
        });

        // Top face
        ctx.save();
        ctx.translate(0, yOff);
        ctx.scale(1, T3.ky);
        ctx.fillStyle = topCol;
        ctx.strokeStyle = S.selected === s.id ? "#00072E" : (peerSet.has(s.id) ? GOLD : "rgba(255,255,255,0.45)");
        ctx.lineWidth = (S.selected === s.id ? 1.8 : (peerSet.has(s.id) ? 1.3 : 0.45)) / scale;
        ctx.fill(s.path); ctx.stroke(s.path);
        ctx.restore();
      });

      // Gold peer arcs in 3D
      if (S.selected && S.peers.length) {
        const s0 = shapes3d.arr.find(x => x.id === S.selected);
        if (s0) {
          const h0 = (anim.h.get(s0.id) || 0) + (anim.lift.get(s0.id) || 0);
          const x0 = s0.c[0], y0 = s0.c[1] * T3.ky - h0;
          S.peers.forEach(pid => {
            const s1 = shapes3d.arr.find(x => x.id === pid);
            if (!s1) return;
            const h1 = (anim.h.get(s1.id) || 0) + (anim.lift.get(s1.id) || 0);
            const x1 = s1.c[0], y1 = s1.c[1] * T3.ky - h1;
            const mx = (x0 + x1) / 2, my = Math.min(y0, y1) - 36;
            ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(mx, my, x1, y1);
            ctx.strokeStyle = GOLD; ctx.lineWidth = 1.9 / scale; ctx.stroke();
            ctx.beginPath(); ctx.arc(x1, y1, 3.2 / scale, 0, Math.PI * 2);
            ctx.fillStyle = GOLD; ctx.fill();
          });
        }
      }

      if (moving) anim.raf = requestAnimationFrame(() => draw3d(items, bandSet));
      else anim.raf = null;
    }

    // ---------- Legend, Selection Card & State Weight Inspector ----------
    function renderLegend() {
      const mInfo = METRICS[S.metric];
      const leg = document.getElementById("energyMapLegend");
      if (!leg) return;
      const b = S.breaks;
      const loTxt = b.length ? mInfo.fmt(b[0]) : "";
      const hiTxt = b.length ? mInfo.fmt(b[b.length - 1]) : "";
      leg.innerHTML =
        '<div class="text-[11px] font-semibold text-accel-navy mb-1">' + esc(mInfo.label) + '</div>' +
        '<div class="flex items-center gap-1">' +
        '<span class="text-[10px] text-accel-muted whitespace-nowrap">' + esc(loTxt) + '</span>' +
        '<div class="flex h-2.5 flex-1 rounded overflow-hidden border border-accel-border">' +
        SCALE.map(c => '<span style="background:' + c + ';flex:1"></span>').join("") +
        '</div>' +
        '<span class="text-[10px] text-accel-muted whitespace-nowrap">' + esc(hiTxt) + '</span>' +
        '</div>' +
        '<div class="flex justify-between text-[10px] text-accel-muted mt-0.5">' +
        '<span>' + esc(mInfo.lowLabel) + '</span><span>' + esc(mInfo.highLabel) + '</span></div>';
    }

    function renderSelectionCard(items) {
      const el = document.getElementById("energySelectionCard");
      if (!el) return;
      if (!S.selected || !items.has(S.selected)) {
        const hint = S.level === "states"
          ? "Click any state to transition into its Market heat map and see which Markets carry the weight of the state’s energy indicator."
          : "Click any " + (S.level === "markets" ? "Market" : "metro") + " to inspect its energy profile, published 2027.1 CBI score, and its 3 most similar peers (gold arcs).";
        el.innerHTML = '<div class="text-xs text-accel-muted leading-relaxed">' + hint + '</div>';
        return;
      }
      const it = items.get(S.selected);
      const r = it.raw;
      let extra = "";
      if (S.level === "states") {
        extra =
          '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">State Household Burden</div><div class="text-base font-bold text-accel-navy">' + METRICS.f13.fmt(r.f13) + '</div><div class="text-[11px] text-accel-muted">Avg $' + (r.avgEnergy ? r.avgEnergy.toLocaleString() : "—") + '/yr</div></div>' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">Industrial Power Rate</div><div class="text-base font-bold text-accel-navy">' + METRICS.f04.fmt(r.f04) + '</div><div class="text-[11px] text-accel-muted">EIA 2024 state avg</div></div>' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">Gap between lowest and highest Market</div><div class="text-base font-bold text-accel-navy">' + r.spread.toFixed(2) + ' pp</div><div class="text-[11px] text-accel-muted">' + r.marketCount + ' Markets</div></div>' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">Largest Market&#39;s share of residents</div><div class="text-base font-bold text-accel-navy">' + (r.anchorShare != null ? r.anchorShare + '%' : '—') + '</div><div class="text-[11px] text-accel-muted truncate">' + esc(r.anchorName || "") + '</div></div>' +
          '</div>' +
          '<div class="mt-3"><button type="button" id="drillIntoStateBtn" class="px-3.5 py-2 rounded-md bg-accel-blue text-white text-xs font-semibold hover:bg-accel-teal transition-colors">Transition into ' + esc(r.name) + ' Markets &rarr;</button></div>';
      } else if (S.level === "markets") {
        const st = statesByFips[r.fips];
        const diff = (st && st.f13 != null && r.f13 != null) ? (r.f13 - st.f13) : null;
        extra =
          '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">Household Energy Burden</div><div class="text-base font-bold text-accel-navy">' + METRICS.f13.fmt(r.f13) + '</div><div class="text-[11px] text-accel-muted">' + (diff !== null ? ((diff >= 0 ? "+" : "−") + Math.abs(diff).toFixed(2) + " pp vs. " + r.state) : "") + '</div></div>' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">State Industrial Rate</div><div class="text-base font-bold text-accel-navy">' + METRICS.f04.fmt(r.f04) + '</div><div class="text-[11px] text-accel-muted">Same across ' + esc(r.state) + '</div></div>' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">Weight in ' + esc(r.state) + '</div><div class="text-base font-bold text-accel-navy">' + r.popShare + '%</div><div class="text-[11px] text-accel-muted">' + r.pop.toLocaleString() + ' residents</div></div>' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">Published 2027.1 CBI</div><div class="text-base font-bold text-accel-navy">' + METRICS.cbi.fmt(r.cbi) + '</div><div class="text-[11px] text-accel-muted">' + esc(r.type) + '</div></div>' +
          '</div>';
      } else {
        extra =
          '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">Household Energy Burden</div><div class="text-base font-bold text-accel-navy">' + METRICS.f13.fmt(r.f13) + '</div><div class="text-[11px] text-accel-muted">DOE LEAD 2022</div></div>' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">Industrial Power Rate</div><div class="text-base font-bold text-accel-navy">' + METRICS.f04.fmt(r.f04) + '</div><div class="text-[11px] text-accel-muted">EIA 2024 (F04)</div></div>' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">Published 2027.1 CBI</div><div class="text-base font-bold text-accel-navy">' + METRICS.cbi.fmt(r.cbi) + '</div><div class="text-[11px] text-accel-muted">' + esc(r.region) + ' &middot; ' + esc(r.tier) + '</div></div>' +
          '<div class="p-2.5 rounded bg-accel-ice border border-accel-border"><div class="text-[11px] text-accel-muted">2027.1 Pillars (F / A / O)</div><div class="text-sm font-bold text-accel-navy mt-0.5">' + (r.f ?? "—") + ' / ' + (r.a ?? "—") + ' / ' + (r.o ?? "—") + '</div><div class="text-[11px] text-accel-muted">Published 2027.1</div></div>' +
          '</div>';
      }

      const peerNames = S.peers.map(pid => items.get(pid)).filter(Boolean).map(p => esc(p.name) + " (" + METRICS[S.metric].fmt(metricVal(p)) + ")");
      el.innerHTML =
        '<div class="flex flex-wrap items-center justify-between gap-2">' +
        '<div><span class="text-sm font-bold text-accel-navy">' + esc(it.name) + '</span>' +
        '<span class="ml-2 text-xs text-accel-muted">' + esc(it.region) + '</span></div>' +
        '<button type="button" id="clearSelBtn" class="text-xs font-semibold text-accel-link hover:underline px-2 py-1">Clear selection</button>' +
        '</div>' + extra +
        (peerNames.length ? '<div class="mt-2.5 text-xs text-accel-muted"><strong class="text-accel-navy">Most similar peers (gold arcs):</strong> ' + peerNames.join(" &middot; ") + '</div>' : "");

      const clr = document.getElementById("clearSelBtn");
      if (clr) clr.addEventListener("click", () => { S.selected = null; render(); });
      const drill = document.getElementById("drillIntoStateBtn");
      if (drill) drill.addEventListener("click", () => drillState(it.id));
    }

    function renderStateInspector() {
      const box = document.getElementById("stateWeightInspector");
      if (!box) return;
      if (!S.focusState || !statesByFips[S.focusState]) {
        box.hidden = true;
        return;
      }
      const st = statesByFips[S.focusState];
      const mkts = data.markets.filter(m => m.fips === S.focusState && m.f13 !== null).sort((a, b) => b.popShare - a.popShare);
      const maxBurden = Math.max(...mkts.map(m => m.f13), 1);
      box.hidden = false;
      box.innerHTML =
        '<div class="flex flex-wrap items-start justify-between gap-3 mb-4">' +
        '<div><h3 class="font-serif text-xl font-bold text-accel-navy">' + esc(st.name) + ' (' + mkts.length + ' Markets)</h3>' +
        '<p class="text-[11px] font-semibold uppercase tracking-wider text-accel-blue mt-1">Markets in this state</p>' +
        '<p class="text-xs text-accel-muted mt-0.5">State weighted burden: <strong class="text-accel-navy">' + METRICS.f13.fmt(st.f13) + '</strong> &middot; Industrial rate: <strong class="text-accel-navy">' + METRICS.f04.fmt(st.f04) + '</strong> &middot; Fuel mix: ' + st.elecShare + '% elec / ' + st.gasShare + '% gas / ' + st.fuelShare + '% other fuels &middot; Within-state spread: <strong class="text-accel-navy">' + st.spread.toFixed(2) + ' pp</strong></p></div>' +
        '<button type="button" id="resetStateZoomBtn" class="px-3 py-2 rounded-md border border-accel-border text-xs font-semibold text-accel-navy hover:bg-accel-ice">Back to All U.S. States</button>' +
        '</div>' +
        '<div class="overflow-x-auto"><table class="w-full text-xs text-left border-collapse">' +
        '<thead><tr class="border-b border-accel-border text-accel-muted"><th class="py-2 pr-3 font-semibold">Market</th><th class="py-2 px-2 font-semibold">Type</th><th class="py-2 px-2 font-semibold text-right">Share of state residents</th><th class="py-2 px-2 font-semibold text-right">Energy Burden</th><th class="py-2 px-2 font-semibold hidden sm:table-cell">Relative Burden</th><th class="py-2 pl-2 font-semibold text-right">2027.1 CBI</th></tr></thead>' +
        '<tbody>' +
        mkts.slice(0, 18).map(m => {
          const pctW = Math.min(100, (m.f13 / maxBurden) * 100).toFixed(1);
          const above = st.f13 != null && m.f13 > st.f13;
          const active = S.selected === m.id ? ' bg-accel-ice font-semibold' : '';
          return '<tr class="border-b border-accel-border/60 hover:bg-accel-ice/70 cursor-pointer' + active + '" data-pick-mkt="' + esc(m.id) + '">' +
            '<td class="py-2 pr-3 text-accel-navy">' + esc(m.name) + '</td>' +
            '<td class="py-2 px-2 text-accel-muted capitalize">' + esc(m.type) + '</td>' +
            '<td class="py-2 px-2 text-right font-semibold text-accel-navy">' + m.popShare.toFixed(1) + '%</td>' +
            '<td class="py-2 px-2 text-right font-semibold ' + (above ? 'text-accel-navy' : 'text-accel-teal') + '">' + m.f13.toFixed(2) + '%</td>' +
            '<td class="py-2 px-2 hidden sm:table-cell w-36"><div class="h-2 bg-accel-ice rounded overflow-hidden"><div class="h-full rounded" style="width:' + pctW + '%;background:' + (above ? '#00072E' : '#0163FD') + '"></div></div></td>' +
            '<td class="py-2 pl-2 text-right text-accel-muted">' + (m.cbi != null ? m.cbi.toFixed(1) : '—') + '</td>' +
            '</tr>';
        }).join("") +
        '</tbody></table></div>' +
        (mkts.length > 18 ? '<p class="text-[11px] text-accel-muted mt-2">Showing the 18 largest Markets in ' + esc(st.name) + ' by population weight (out of ' + mkts.length + ' total). Click any Market on the map to inspect it.</p>' : '');

      const rst = document.getElementById("resetStateZoomBtn");
      if (rst) rst.addEventListener("click", () => {
        S.focusState = null; S.selected = null; S.level = "states";
        const sel = document.getElementById("energyStateSelect");
        if (sel) sel.value = "";
        zoomToState(null);
        render(true);
      });
      box.querySelectorAll("[data-pick-mkt]").forEach(tr => {
        tr.addEventListener("click", () => {
          S.selected = tr.getAttribute("data-pick-mkt");
          render();
        });
      });
    }

    function drillState(fips) {
      if (!fips || !statesByFips[fips]) {
        S.focusState = null;
        zoomToState(null);
        render(true);
        return;
      }
      S.focusState = fips;
      S.level = "markets";
      const topMkt = data.markets.filter(m => m.fips === fips && m.f13 !== null).sort((a, b) => b.pop - a.pop)[0];
      S.selected = topMkt ? topMkt.id : null;
      const sel = document.getElementById("energyStateSelect");
      if (sel) sel.value = fips;
      zoomToState(fips);
      render(true);
    }

    // ---------- Main Render ----------
    function syncButtons() {
      document.querySelectorAll("[data-em-level]").forEach(b => {
        const on = b.getAttribute("data-em-level") === S.level;
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.classList.toggle("bg-accel-navy", on); b.classList.toggle("text-white", on);
        b.classList.toggle("text-accel-ink", !on);
      });
      document.querySelectorAll("[data-em-metric]").forEach(b => {
        const on = b.getAttribute("data-em-metric") === S.metric;
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.classList.toggle("bg-accel-blue", on); b.classList.toggle("text-white", on);
        b.classList.toggle("text-accel-ink", !on);
      });
      document.querySelectorAll("[data-em-mode]").forEach(b => {
        const on = b.getAttribute("data-em-mode") === S.mode;
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.classList.toggle("bg-accel-navy", on); b.classList.toggle("text-white", on);
        b.classList.toggle("text-accel-ink", !on);
      });
      const transBtn = document.getElementById("energyTransitionBtn");
      if (transBtn) {
        transBtn.innerHTML = S.level === "states"
          ? 'Transition: States &rarr; Markets'
          : 'Back to State-Level View &larr;';
      }
      // Update datalist for search
      const dl = document.getElementById("energyMapSearchList");
      if (dl) {
        const items = currentItems();
        dl.innerHTML = [...items.values()].sort((a, b) => a.name.localeCompare(b.name)).map(it => '<option value="' + esc(it.name) + '"></option>').join("");
      }
    }

    function render(fromZero) {
      const items = currentItems();
      const vals = [...items.values()].map(metricVal);
      S.breaks = quantileBreaks(vals, SCALE.length);
      const bandSet = computeBandSet(items);
      computePeers(items);

      svg.hidden = S.mode !== "2d"; svg.classList.toggle("hidden", S.mode !== "2d");
      cv3d.hidden = S.mode !== "3d"; cv3d.classList.toggle("hidden", S.mode !== "3d");

      if (S.mode === "2d") {
        paint2d(items, bandSet);
      } else {
        prep3d();
        beginAnim3d(!!fromZero);
        draw3d(items, bandSet);
      }
      syncButtons();
      renderLegend();
      renderSelectionCard(items);
      renderStateInspector();
    }

    // ---------- Pointer interactions (2D SVG) ----------
    function showTip(e, it) {
      if (!tip || !it) return;
      const mInfo = METRICS[S.metric];
      const v = metricVal(it);
      let sub = "Burden: " + METRICS.f13.fmt(it.f13) + " &middot; Ind. rate: " + METRICS.f04.fmt(it.f04);
      if (S.level === "markets") sub += " &middot; " + it.popShare + "% of " + it.state + " pop.";
      if (S.level === "states") sub += " &middot; Click to see " + it.raw.marketCount + " Markets";
      tip.innerHTML = '<div class="font-bold text-accel-navy">' + esc(it.name) + '</div>' +
        '<div class="text-accel-blue font-semibold">' + esc(mInfo.short) + ': ' + esc(mInfo.fmt(v)) + '</div>' +
        '<div class="text-[11px] text-accel-muted">' + sub + '</div>';
      tip.hidden = false;
      const rect = stage.getBoundingClientRect();
      let x = e.clientX - rect.left + 14, y = e.clientY - rect.top - 12;
      if (x + 230 > rect.width) x = Math.max(8, rect.width - 240);
      if (y < 8) y = 12;
      tip.style.left = x + "px"; tip.style.top = y + "px";
    }

    svg.addEventListener("pointermove", e => {
      const p = e.target.closest("path[data-id]");
      if (!p) { S.hover = null; tip.hidden = true; return; }
      const id = p.getAttribute("data-id");
      const items = currentItems();
      const it = items.get(id);
      if (!it) return;
      S.hover = id;
      showTip(e, it);
    });
    svg.addEventListener("pointerleave", () => { S.hover = null; tip.hidden = true; });
    svg.addEventListener("click", e => {
      const p = e.target.closest("path[data-id]");
      if (!p) return;
      const id = p.getAttribute("data-id");
      if (S.level === "states") {
        drillState(id);
      } else {
        S.selected = (S.selected === id) ? null : id;
        render();
      }
    });

    // ---------- Wire Controls ----------
    document.querySelectorAll("[data-em-level]").forEach(b => {
      b.addEventListener("click", () => {
        const lv = b.getAttribute("data-em-level");
        S.level = lv;
        S.selected = null;
        // Metros or Markets view: start with the published 2027.1 national #1 selected.
        if (lv === "metros" || lv === "markets") S.selected = nationalTopId(lv);
        if (lv !== "markets") { S.focusState = null; zoomToState(null); const sel = document.getElementById("energyStateSelect"); if (sel) sel.value = ""; }
        render(true);
      });
    });
    document.querySelectorAll("[data-em-metric]").forEach(b => {
      b.addEventListener("click", () => { S.metric = b.getAttribute("data-em-metric"); render(false); });
    });
    document.querySelectorAll("[data-em-mode]").forEach(b => {
      b.addEventListener("click", () => {
        S.mode = b.getAttribute("data-em-mode");
        if (S.mode === "3d") { S.focusState = null; zoomToState(null); }
        render(true);
      });
    });
    const transBtn = document.getElementById("energyTransitionBtn");
    if (transBtn) {
      transBtn.addEventListener("click", () => {
        if (S.level === "states") { S.level = "markets"; S.selected = nationalTopId("markets"); render(true); }
        else { S.level = "states"; S.focusState = null; S.selected = null; zoomToState(null); const sel = document.getElementById("energyStateSelect"); if (sel) sel.value = ""; render(true); }
      });
    }

    const regSel = document.getElementById("energyRegionSelect");
    if (regSel) regSel.addEventListener("change", () => { S.region = regSel.value; render(false); });
    const bandSel = document.getElementById("energyBandSelect");
    if (bandSel) bandSel.addEventListener("change", () => { S.band = bandSel.value; render(false); });

    // Populate state drill-down selector
    const stSel = document.getElementById("energyStateSelect");
    if (stSel) {
      const opts = Object.values(statesByFips)
        .filter(s => s.marketCount > 1 && s.abbr !== "PR")
        .sort((a, b) => a.name.localeCompare(b.name));
      stSel.innerHTML = '<option value="">All U.S. States (National)</option>' +
        opts.map(s => '<option value="' + s.fips + '">' + esc(s.name) + ' (' + s.marketCount + ' Markets, ' + s.spread.toFixed(1) + ' point gap)</option>').join("");
      stSel.addEventListener("change", () => {
        if (!stSel.value) { S.focusState = null; zoomToState(null); render(true); }
        else drillState(stSel.value);
      });
    }

    // Quick-jump search
    const searchInput = document.getElementById("energyMapSearch");
    if (searchInput) {
      searchInput.addEventListener("change", () => {
        const q = searchInput.value.trim().toLowerCase();
        if (!q) return;
        const items = currentItems();
        const hit = [...items.values()].find(it => it.name.toLowerCase() === q) || [...items.values()].find(it => it.name.toLowerCase().includes(q));
        if (hit) {
          if (S.level === "states") drillState(hit.id);
          else { S.selected = hit.id; render(); }
        }
      });
    }

    // Quick state pills
    document.querySelectorAll("[data-quick-state]").forEach(btn => {
      btn.addEventListener("click", () => {
        const fips = btn.getAttribute("data-quick-state");
        S.mode = "2d";
        drillState(fips);
        document.getElementById("mapStudio")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    window.addEventListener("resize", () => { if (S.mode === "3d") render(false); });
    render(true);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
