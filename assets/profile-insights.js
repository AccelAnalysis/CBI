/* Accel Analysis CBI: concise, visual profile insights for metro and market profiles.
   Computes, from the published 2027.1 scores already in the page, a brief executive snapshot,
   visual strongest/weakest indicator bars, visual regional context (metros), characteristic-based
   peer comparisons, and compact metro/market overlap cards.
   Does not alter any published 2027.1 score or rank. */
(function () {
  "use strict";

  const PILLAR_KEYS = ["foundations", "agents", "outcomes"];
  const PILLAR_FULL = { foundations: "Economic Foundations", agents: "Economic Agents", outcomes: "Desired Outcomes" };
  const PILLAR_SHORT = { foundations: "Foundations", agents: "Agents", outcomes: "Outcomes" };
  const MARKET_MISSING_ALL = ["F04", "F06", "F09", "A04", "A11", "O09"];

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isNum = v => typeof v === "number" && Number.isFinite(v);
  const fmt1 = v => isNum(v) ? v.toFixed(1) : "—";
  const fmtDelta = d => (d >= 0 ? "+" : "−") + Math.abs(d).toFixed(1);
  const regionPhrase = r => r === "Territory" ? "U.S. Territories" : "the " + r;

  function fmtVal(v, fmt) {
    if (!isNum(v)) return "Missing";
    if (typeof formatIndicatorValue === "function") return formatIndicatorValue(v, fmt);
    return fmt1(v);
  }
  function pctile(arr, p) {
    const s = arr.slice().sort((a, b) => a - b);
    const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (i - lo);
  }
  function medianOf(arr) {
    const v = arr.filter(isNum);
    return v.length ? pctile(v, 0.5) : null;
  }

  // ---------- cohort stats (cached per perspective) ----------
  const cache = {};
  function cohort() {
    const market = typeof isMarketView === "function" && isMarketView();
    const key = market ? "market" : "metro";
    if (cache[key] && cache[key].model === MODEL) return cache[key];
    const n = METRO_NAMES.length;
    const idxOf = {};
    for (let j = 0; j < n; j++) idxOf[METRO_NAMES[j]] = j;
    const scoredList = MODEL.filter(x => x.cbi !== null);
    const scored = scoredList.length;
    const natMedians = {
      cbi: medianOf(scoredList.map(x => x.cbi)),
      foundations: medianOf(scoredList.map(x => x.foundations)),
      agents: medianOf(scoredList.map(x => x.agents)),
      outcomes: medianOf(scoredList.map(x => x.outcomes))
    };
    const regMedians = {};
    ["Northeast", "Midwest", "South", "West", "Territory"].forEach(reg => {
      const list = scoredList.filter(x => x.region === reg);
      if (list.length) {
        regMedians[reg] = {
          cbi: medianOf(list.map(x => x.cbi)),
          foundations: medianOf(list.map(x => x.foundations)),
          agents: medianOf(list.map(x => x.agents)),
          outcomes: medianOf(list.map(x => x.outcomes))
        };
      }
    });
    const inds = INDICATORS_36.map(ind => {
      const vals = ind.vals;
      const present = [];
      for (let j = 0; j < n; j++) if (isNum(vals[j])) present.push(vals[j]);
      let p05 = null, p95 = null;
      if (present.length >= 2) { p05 = pctile(present, 0.05); p95 = pctile(present, 0.95); }
      const scaled = new Array(n).fill(null);
      const ranks = new Array(n).fill(null);
      const span = (p05 !== null && p95 !== null) ? (p95 - p05) : 0;
      for (let j = 0; j < n; j++) {
        const v = vals[j];
        if (!isNum(v)) continue;
        if (present.length >= 2) {
          if (span === 0) scaled[j] = 55;
          else {
            const c = Math.max(p05, Math.min(p95, v));
            scaled[j] = ind.pol === 1 ? 10 + 90 * ((c - p05) / span) : 10 + 90 * ((p95 - c) / span);
          }
        }
        let better = 0;
        for (let k = 0; k < present.length; k++) if (ind.pol === 1 ? present[k] > v : present[k] < v) better++;
        ranks[j] = 1 + better;
      }
      return { id: ind.id, name: ind.name, pillar: ind.pillar, subcat: ind.subcat, pol: ind.pol, fmt: ind.fmt, vals, scaled, ranks, n: present.length, p05, p95 };
    });
    cache[key] = { market, model: MODEL, scored, idxOf, inds, natMedians, regMedians };
    return cache[key];
  }

  // ---------- other cohort (metro <-> market comparison) ----------
  const otherCache = {};
  function otherCohort(wantMarket) {
    const key = wantMarket ? "market" : "metro";
    if (otherCache[key]) return otherCache[key];
    const src = wantMarket ? MARKET_DATA : REAL_DATA;
    const list = wantMarket ? src.markets : src.metros;
    const byKey = {};
    const scoredList = [];
    for (let j = 0; j < list.length; j++) {
      const x = list[j];
      const rec = {
        idx: j,
        key: wantMarket ? x.id : x.cbsa,
        name: x.name,
        region: x.region,
        type: x.type || null,
        states: x.states || [],
        metros: x.metros || [],
        // Published 2027.1 values are stored under py { cbi, rank }.
        cbi: x.py ? x.py.cbi : null,
        foundations: x.foundations,
        agents: x.agents,
        outcomes: x.outcomes,
        nationalRank: x.py && x.py.rank !== undefined ? x.py.rank : null
      };
      byKey[rec.key] = rec;
      if (isNum(rec.cbi)) scoredList.push(rec);
    }
    scoredList.sort((a, b) => b.cbi - a.cbi);
    for (let i = 0; i < scoredList.length; i++) {
      scoredList[i].nationalRank = (i > 0 && scoredList[i].cbi === scoredList[i - 1].cbi) ? scoredList[i - 1].nationalRank : (i + 1);
    }
    otherCache[key] = { market: wantMarket, scored: scoredList.length, total: list.length, byKey };
    return otherCache[key];
  }

  // Short reason for an overlapping area that is not scored (only the four territory Markets in 2027.1).
  function linkedUnscoredWhy(lk) {
    const list = lk.targetMarket ? MARKET_DATA.markets : REAL_DATA.metros;
    const x = list.find(y => (lk.targetMarket ? y.id : y.cbsa) === lk.key);
    const ids = INDICATORS_36.map(ind => ind.id);
    if (!x || !x.vals) return "No data for a whole pillar, so no composite is computed.";
    const has = pre => x.vals.some((v, i) => ids[i].charAt(0) === pre && isNum(v));
    const miss = [["F", "Economic Foundations"], ["A", "Economic Agents"], ["O", "Desired Outcomes"]].filter(([pre]) => !has(pre)).map(([, n]) => n);
    if (!miss.length) return "No data for a whole pillar, so no composite is computed.";
    const names = miss.length === 1 ? miss[0] : miss.slice(0, -1).join(", ") + " and " + miss[miss.length - 1];
    return `No published data for the ${names} pillar${miss.length === 1 ? "" : "s"}, so no composite is computed.`;
  }
  function missingPillarPhrase(m) {
    const miss = PILLAR_KEYS.filter(k => !isNum(m[k])).map(k => PILLAR_FULL[k]);
    if (!miss.length) return "data is missing for one or more pillars, so no composite is computed";
    const list = miss.length === 1 ? miss[0] : miss.slice(0, -1).join(", ") + " and " + miss[miss.length - 1];
    return `no published data for the ${list} pillar${miss.length === 1 ? "" : "s"}, so no composite is computed`;
  }
  function natTied(m) { return MODEL.filter(x => x.cbi !== null && x.nationalRank === m.nationalRank).length; }
  function regionSize(region) { return MODEL.filter(x => x.cbi !== null && x.region === region).length; }
  function availCount(c, j) { return c.inds.filter(ind => isNum(ind.vals[j])).length; }
  function bandLabel(rank, n) {
    if (rank === null || !n) return "Not scored";
    if (rank === 1) return "#1 nationally";
    const p = (rank - 1) / Math.max(1, n - 1);
    if (p <= 0.10) return "Top 10% nationally";
    if (p <= 0.25) return "Top 25% nationally";
    if (p <= 0.50) return "Upper half nationally";
    if (p <= 0.75) return "Lower half nationally";
    return "Bottom 25% nationally";
  }

  // ---------- concise executive snapshot ----------
  function snapshotData(m, c, j) {
    const plural = c.market ? "markets" : "metros";
    const avail = availCount(c, j);
    if (m.cbi === null) {
      return {
        badge: "Not scored",
        takeaway: `${m.name} is not scored in 2027.1: ${missingPillarPhrase(m)}. Only ${avail} of 36 indicators ${avail === 1 ? "is" : "are"} published for this ${c.market ? "market" : "metro"}.`,
        pillars: [],
        coverageNote: ""
      };
    }
    const nt = natTied(m), rs = regionSize(m.region);
    const band = bandLabel(m.nationalRank, c.scored);
    const pil = PILLAR_KEYS.map(k => ({
      key: k,
      label: PILLAR_FULL[k],
      short: PILLAR_SHORT[k],
      value: m[k],
      natMed: c.natMedians[k],
      regMed: c.regMedians[m.region] ? c.regMedians[m.region][k] : null
    })).filter(p => isNum(p.value));
    const sorted = pil.slice().sort((a, b) => b.value - a.value);
    const lead = sorted[0], lag = sorted[sorted.length - 1];
    let takeaway = `Ranks ${nt > 1 ? "tied at " : ""}#${m.nationalRank} of ${c.model.length} ${plural} (#${m.regionalRank} of ${rs} in ${regionPhrase(m.region)})`;
    if (lead && lag && lead.key !== lag.key) {
      takeaway += `, led by ${lead.label} (${fmt1(lead.value)}) with the most room to gain in ${lag.label} (${fmt1(lag.value)}).`;
    } else {
      takeaway += ` with a composite CBI of ${fmt1(m.cbi)}.`;
    }
    const coverageNote = c.market
      ? `${avail} of 36 indicators published for this market (missing indicators are excluded, never penalized).`
      : (avail < 36 ? `${avail} of 36 indicators published (missing indicators are excluded, never penalized).` : "");
    return { badge: band, takeaway, pillars: pil, coverageNote };
  }

  // ---------- strongest / weakest ----------
  function indicatorRows(c, j) {
    return c.inds.map((ind, i) => ({ i, ind, v: ind.vals[j], s: ind.scaled[j], r: ind.ranks[j] })).filter(x => isNum(x.v) && isNum(x.s) && x.r !== null);
  }
  function pickEnds(rows) {
    const order = INDICATORS_36.map(x => x.id);
    const best = rows.slice().sort((a, b) => b.s - a.s || a.r - b.r || order.indexOf(a.ind.id) - order.indexOf(b.ind.id));
    const worst = rows.slice().sort((a, b) => a.s - b.s || b.r - a.r || order.indexOf(a.ind.id) - order.indexOf(b.ind.id));
    let s = best.slice(0, 3);
    let w = worst.slice(0, 3);
    const ids = new Set(s.map(x => x.ind.id));
    w = w.filter(x => !ids.has(x.ind.id));
    return { strongest: s, weakest: w };
  }
  function itemText(x) {
    return {
      name: x.ind.name,
      value: fmtVal(x.v, x.ind.fmt),
      score: Math.round(x.s * 10) / 10,
      rank: `#${x.r} / ${x.ind.n}`
    };
  }

  // ---------- characteristic-based peers ----------
  function choosePeers(m) {
    const c = cohort();
    const table = (window.CBI_PEERS || {})[c.market ? "market" : "metro"] || {};
    const keyOf = x => x.cbsa !== undefined ? x.cbsa : x.key;
    const ids = table[String(keyOf(m))] || [];
    const peers = ids.map(id => MODEL.find(x => String(keyOf(x)) === String(id) && x.cbi !== null)).filter(Boolean).slice(0, 3).map(x => ({ m: x }));
    return { peers };
  }
  function fmtPopShort(n) {
    if (!isNum(n)) return "";
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return Math.round(n / 1e3) + "K";
    return String(Math.round(n));
  }
  function peerWhySummary(m, peers, c) {
    const traitsMap = (window.CBI_PEER_TRAITS || {})[c.market ? "market" : "metro"] || {};
    const keyOf = x => String(x.cbsa !== undefined ? x.cbsa : x.key);
    const group = [m].concat(peers.map(p => p.m));
    const ts = group.map(x => traitsMap[keyOf(x)]).filter(Boolean);
    if (ts.length < 2) {
      return `Matched on population, air connectivity, port and logistics activity, industry mix, and higher education — not rank.`;
    }
    const pops = ts.map(t => t[0]).filter(isNum);
    const airs = ts.map(t => t[3]).filter(isNum);
    const degs = ts.map(t => t[9]).filter(isNum);
    const ports = ts.filter(t => isNum(t[1]) && t[1] > 0).length;
    const parts = [];
    if (pops.length) parts.push(`population ${fmtPopShort(Math.min(...pops))}–${fmtPopShort(Math.max(...pops))}`);
    if (airs.length) parts.push(`${Math.round(Math.min(...airs))}–${Math.round(Math.max(...airs))} nonstop air routes`);
    if (ports === ts.length) parts.push("active cargo port facilities");
    else if (ports === 0) parts.push("no principal cargo port");
    if (degs.length) parts.push(`${Math.round(Math.min(...degs) * 100)}%–${Math.round(Math.max(...degs) * 100)}% bachelor's+`);
    return `Matched by shared structure (not rank): ${parts.join(" · ")}.`;
  }
  function peersBlock(m, c) {
    const { peers } = choosePeers(m);
    const why = peerWhySummary(m, peers, c);
    const head = [c.market ? "Market" : "Metro", "Rank", "CBI", "vs. Area", "Foundations", "Agents", "Outcomes"];
    const rowOf = (x, self) => {
      const diff = (isNum(m.cbi) && isNum(x.cbi)) ? (x.cbi - m.cbi) : null;
      return {
        self,
        name: x.name,
        region: x.region,
        rank: x.nationalRank,
        cbi: x.cbi,
        diff,
        foundations: x.foundations,
        agents: x.agents,
        outcomes: x.outcomes,
        cells: [
          x.name,
          "#" + x.nationalRank,
          fmt1(x.cbi),
          self ? "—" : (diff === null ? "—" : fmtDelta(diff)),
          fmt1(x.foundations),
          fmt1(x.agents),
          fmt1(x.outcomes)
        ]
      };
    };
    const rows = [rowOf(m, true)].concat(peers.map(p => rowOf(p.m, false))).sort((a, b) => (a.rank - b.rank) || a.name.localeCompare(b.name));
    return { why, head, rows, peers: peers.map(p => p.m.name) };
  }

  // ---------- compact metro <-> market comparison ----------
  function crossBlock(m, c) {
    const out = {
      title: c.market ? "Metro Perspective Comparison" : "Marketplace Market Comparison",
      subtitle: c.market ? "Overlapping U.S. metropolitan areas" : "Overlapping Accel Marketplace markets",
      self: { name: m.name, rank: m.nationalRank, scored: c.model.length, cbi: m.cbi, kind: c.market ? "Market" : "Metro" },
      links: [],
      note: ""
    };
    if (!c.market) {
      const oth = otherCohort(true);
      const links = (MARKET_DATA.metroToMarkets[m.cbsa] || []).map(([id]) => oth.byKey[id]).filter(Boolean);
      links.sort((a, b) => (a.nationalRank === null) - (b.nationalRank === null) || a.nationalRank - b.nationalRank);
      out.links = links.map(k => ({ name: k.name, rank: k.nationalRank, scored: oth.total, cbi: k.cbi, targetMarket: true, key: k.key }));
      const states = m.meta.states || [];
      if (!links.length) out.note = "No overlapping Marketplace market is recorded for this metro.";
      else if (states.length > 1 && links.length > 1) out.note = `Spans ${states.length} states (${states.join(", ")}); Marketplace markets do not cross state lines.`;
      else out.note = "Marketplace markets cover every U.S. county, including areas outside the 387 metros.";
      return out;
    }
    const oth = otherCohort(false);
    const metros = (m.meta.metros || []).map(cb => oth.byKey[cb]).filter(Boolean);
    metros.sort((a, b) => (a.nationalRank === null) - (b.nationalRank === null) || a.nationalRank - b.nationalRank);
    out.links = metros.map(mm => ({ name: mm.name, rank: mm.nationalRank, scored: oth.total, cbi: mm.cbi, targetMarket: false, key: mm.key }));
    if (!metros.length) {
      const tw = { metro: "metropolitan", micropolitan: "micropolitan", "rural/noncore": "rural" }[m.meta.type] || "";
      out.note = m.region === "Territory"
        ? "U.S. territory market outside the 387-metro cohort."
        : `${tw ? tw.charAt(0).toUpperCase() + tw.slice(1) + " market" : "Market"} outside the 387 U.S. metros — scored exclusively through the Marketplace lens.`;
    } else {
      out.note = `Overlaps ${metros.length} U.S. metro${metros.length === 1 ? "" : "s"} in the primary 387-metro ranking.`;
    }
    return out;
  }

  // ---------- visual regional insight (metros only, structured data — show, don't tell) ----------
  const REGIONAL_DATA = {
    "Northeast": {
      metros: 49,
      medianRank: 204,
      highlight: "Highest Livability & Safety in the U.S.",
      pillars: [
        { label: "Economic Foundations", reg: 54.8, nat: 60.3 },
        { label: "Economic Agents", reg: 47.7, nat: 44.0 },
        { label: "Desired Outcomes", reg: 53.0, nat: 51.4 }
      ],
      strengths: [
        { label: "Livability & Safety", reg: 71.7, nat: 62.7 },
        { label: "Economic Inclusion", reg: 70.3, nat: 61.0 },
        { label: "Human Capital", reg: 62.1, nat: 54.6 },
        { label: "Affluence & Income", reg: 53.5, nat: 44.6 }
      ],
      gaps: [
        { label: "Business Tax & Cost", reg: 40.4, nat: 75.3 },
        { label: "Growth & Momentum", reg: 33.4, nat: 42.9 },
        { label: "New Firm Entry Rate", reg: 27.2, nat: 47.3 }
      ]
    },
    "Midwest": {
      metros: 94,
      medianRank: 141,
      highlight: "Best median rank in U.S. · 0 in bottom 25",
      pillars: [
        { label: "Economic Foundations", reg: 64.2, nat: 60.3 },
        { label: "Economic Agents", reg: 48.1, nat: 44.0 },
        { label: "Desired Outcomes", reg: 51.3, nat: 51.4 }
      ],
      strengths: [
        { label: "Human Capital", reg: 64.0, nat: 54.6 },
        { label: "Economic Inclusion", reg: 69.4, nat: 61.0 },
        { label: "Regional Productivity", reg: 53.5, nat: 45.3 },
        { label: "Housing Affordability", reg: 85.0, nat: 66.5 }
      ],
      gaps: [
        { label: "Growth & Momentum", reg: 35.7, nat: 42.9 },
        { label: "5-Yr Employment Growth", reg: 35.8, nat: 49.1 },
        { label: "New Firm Entry Rate", reg: 31.9, nat: 47.3 }
      ]
    },
    "South": {
      metros: 157,
      medianRank: 231,
      highlight: "Large metros #72.5 vs. Small metros #289",
      pillars: [
        { label: "Economic Foundations", reg: 61.3, nat: 60.3 },
        { label: "Economic Agents", reg: 38.3, nat: 44.0 },
        { label: "Desired Outcomes", reg: 47.0, nat: 51.4 }
      ],
      strengths: [
        { label: "Business Tax & Cost", reg: 81.4, nat: 75.3 },
        { label: "Growth & Momentum", reg: 54.3, nat: 42.9 },
        { label: "5-Yr Employment Growth", reg: 59.9, nat: 49.1 },
        { label: "New Firm Entry Rate", reg: 51.1, nat: 47.3 }
      ],
      gaps: [
        { label: "Economic Inclusion", reg: 48.5, nat: 61.0 },
        { label: "Affluence & Income", reg: 35.6, nat: 44.6 },
        { label: "Human Capital", reg: 46.6, nat: 54.6 },
        { label: "Infrastructure & Mobility", reg: 41.8, nat: 46.7 }
      ]
    },
    "West": {
      metros: 87,
      medianRank: 208,
      highlight: "Non-CA Foundations 56.8 vs. CA 32.4",
      pillars: [
        { label: "Economic Foundations", reg: 54.0, nat: 60.3 },
        { label: "Economic Agents", reg: 45.4, nat: 44.0 },
        { label: "Desired Outcomes", reg: 55.9, nat: 51.4 }
      ],
      strengths: [
        { label: "Affluence & Income", reg: 55.2, nat: 44.6 },
        { label: "Growth & Momentum", reg: 48.9, nat: 42.9 },
        { label: "Entrepreneurship & Innov.", reg: 36.8, nat: 30.7 },
        { label: "Broadband Subscription", reg: 79.6, nat: 61.3 }
      ],
      gaps: [
        { label: "Business Tax & Cost", reg: 56.9, nat: 75.3 },
        { label: "Livability & Safety", reg: 52.2, nat: 62.7 },
        { label: "Housing Affordability", reg: 40.7, nat: 66.5 }
      ]
    }
  };

  function regionalBlock(m, c) {
    if (c.market) return null;
    const d = REGIONAL_DATA[m.region];
    if (!d) return null;
    return Object.assign({ title: "Regional Insight: " + m.region, region: m.region }, d);
  }

  // ---------- assemble ----------
  function compute(m) {
    const c = cohort();
    const j = c.idxOf[m.name];
    const rows = indicatorRows(c, j);
    const res = {
      market: c.market,
      name: m.name,
      snapshot: snapshotData(m, c, j),
      strongest: [],
      weakest: [],
      strongTitle: "Strongest Indicators",
      weakTitle: "Lowest-Scoring Indicators",
      available: null,
      peers: m.cbi !== null ? peersBlock(m, c) : null,
      cross: crossBlock(m, c),
      regional: regionalBlock(m, c)
    };
    if (rows.length >= 4) {
      const ends = pickEnds(rows);
      res.strongest = ends.strongest.map(itemText);
      res.weakest = ends.weakest.map(itemText);
      res.strongTitle = Math.max(...ends.strongest.map(x => x.s)) >= 75 ? "Strongest Indicators" : "Highest-Scoring Indicators";
      res.weakTitle = Math.min(...ends.weakest.map(x => x.s)) <= 40 ? "Weakest Indicators" : "Lowest-Scoring Indicators";
    } else if (rows.length) {
      res.available = rows.map(itemText);
    }
    return res;
  }

  // ---------- render helpers ----------
  function linkBtn(market, name) {
    return `<button type="button" class="ins-link" onclick="openCrossLink('${market ? "market" : "metro"}', '${name.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}')">${esc(name)}</button>`;
  }
  function barPct(v) { return Math.max(4, Math.min(100, Number(v) || 0)).toFixed(1) + "%"; }
  function renderCompareBarRow(label, val, refVal, accentClass) {
    const diff = (isNum(val) && isNum(refVal)) ? (val - refVal) : null;
    const deltaCls = diff === null ? "" : (diff >= 0.05 ? "pos" : (diff <= -0.05 ? "neg" : "flat"));
    return `<div class="ins-bar-row">
      <div class="ins-bar-head">
        <span class="ins-bar-lbl">${esc(label)}</span>
        <span class="ins-bar-nums">
          <strong>${fmt1(val)}</strong>
          ${isNum(refVal) ? `<span class="ins-bar-ref">vs ${fmt1(refVal)}</span>` : ""}
          ${diff !== null ? `<span class="ins-delta ${deltaCls}">${fmtDelta(diff)}</span>` : ""}
        </span>
      </div>
      <div class="ins-track" aria-hidden="true">
        <div class="ins-fill ${accentClass || ""}" style="width:${barPct(val)}"></div>
        ${isNum(refVal) ? `<div class="ins-marker" style="left:${barPct(refVal)}" title="National median: ${fmt1(refVal)}"></div>` : ""}
      </div>
    </div>`;
  }

  function renderEndItems(arr, tone) {
    return `<ul class="ins-end-list">${arr.map(x => `<li>
      <div class="ins-end-top">
        <span class="ins-end-name">${esc(x.name)}</span>
        <span class="ins-end-val">${esc(x.value)}</span>
      </div>
      <div class="ins-end-bar-wrap">
        <div class="ins-track ins-track-sm" aria-hidden="true"><div class="ins-fill ${tone}" style="width:${barPct(x.score)}"></div></div>
        <span class="ins-rank-pill">${esc(x.rank)}</span>
      </div>
    </li>`).join("")}</ul>`;
  }

  function renderHtml(r) {
    const snap = r.snapshot;
    let h = `<section class="bg-white border border-accel-border rounded-xl p-6 sm:p-7 space-y-7" id="profileInsights" aria-labelledby="profileInsightsTitle">`;

    // 1. Executive Snapshot + Pillar Benchmark Bars
    h += `<div class="ins-section" data-ins="summary">
      <h2 id="profileInsightsTitle" class="font-serif text-2xl font-bold text-accel-navy">Performance Snapshot</h2>
      <p class="ins-sub-label">${esc(snap.badge)} &middot; 2027.1 Published Index</p>
      <p class="ins-takeaway">${esc(snap.takeaway)}</p>`;
    if (snap.pillars.length) {
      h += `<div class="ins-pillar-grid">${snap.pillars.map(p => renderCompareBarRow(p.label, p.value, p.natMed, "is-blue")).join("")}</div>
        <p class="ins-legend-note"><span class="ins-leg-swatch"></span> Area score &nbsp;&middot;&nbsp; <span class="ins-leg-tick"></span> National median (10&ndash;100 scale)</p>`;
    }
    if (snap.coverageNote) h += `<p class="ins-note">${esc(snap.coverageNote)}</p>`;
    h += `</div>`;

    // 2. Strongest & Weakest Indicators (visual score bars)
    if (r.strongest.length || r.weakest.length) {
      h += `<div class="ins-ends">
        <div class="ins-end-card is-strong" data-ins="strongest">
          <h3 class="ins-h3">${esc(r.strongTitle)}</h3>
          <p class="ins-sub-label-sm">Top indicators on 10&ndash;100 scale</p>
          ${renderEndItems(r.strongest, "is-blue")}
        </div>
        <div class="ins-end-card is-weak" data-ins="weakest">
          <h3 class="ins-h3">${esc(r.weakTitle)}</h3>
          <p class="ins-sub-label-sm">Lowest indicators on 10&ndash;100 scale</p>
          ${renderEndItems(r.weakest, "is-slate")}
        </div>
      </div>`;
    } else if (r.available) {
      h += `<div class="ins-end-card" data-ins="available">
        <h3 class="ins-h3">Available Indicators</h3>
        <p class="ins-sub-label-sm">Published values on 10&ndash;100 scale</p>
        ${renderEndItems(r.available, "is-blue")}
      </div>`;
    }

    // 3. Visual Regional Context (metros only — show, don't tell)
    if (r.regional) {
      const reg = r.regional;
      h += `<div class="ins-block" data-ins="regional">
        <h3 class="font-serif text-xl font-bold text-accel-navy">${esc(reg.title)}</h3>
        <p class="ins-sub-label">Regional median vs. all 387 U.S. metros (10&ndash;100 scale)</p>
        <div class="ins-kpi-strip">
          <div class="ins-kpi"><span class="ins-kpi-val">${reg.metros}</span><span class="ins-kpi-lbl">Scored metros</span></div>
          <div class="ins-kpi"><span class="ins-kpi-val">#${reg.medianRank}</span><span class="ins-kpi-lbl">Median national rank</span></div>
          <div class="ins-kpi ins-kpi-wide"><span class="ins-kpi-val-sm">${esc(reg.highlight)}</span><span class="ins-kpi-lbl">Key regional pattern</span></div>
        </div>
        <div class="ins-reg-pillars">
          ${reg.pillars.map(p => renderCompareBarRow(p.label, p.reg, p.nat, "is-navy")).join("")}
        </div>
        <div class="ins-reg-split">
          <div class="ins-reg-col">
            <h4 class="ins-h4">Regional Strengths</h4>
            <p class="ins-sub-label-sm">Above national median</p>
            ${reg.strengths.map(x => renderCompareBarRow(x.label, x.reg, x.nat, "is-blue")).join("")}
          </div>
          <div class="ins-reg-col">
            <h4 class="ins-h4">Regional Gaps</h4>
            <p class="ins-sub-label-sm">Below national median</p>
            ${reg.gaps.map(x => renderCompareBarRow(x.label, x.reg, x.nat, "is-slate")).join("")}
          </div>
        </div>
      </div>`;
    }

    // 4. Peer Comparison (concise, visual)
    if (r.peers) {
      const p = r.peers;
      h += `<div class="ins-block" data-ins="peers">
        <h3 class="font-serif text-xl font-bold text-accel-navy">Peer Comparison</h3>
        <p class="ins-sub-label">Characteristic peers &middot; Matched by structure, not rank</p>
        <p class="ins-why">${esc(p.why)}</p>
        <div class="ins-tablewrap"><table class="ins-table"><thead><tr>${p.head.map((x, i) => `<th scope="col" class="${i ? "num" : ""}">${esc(x)}</th>`).join("")}</tr></thead><tbody>
        ${p.rows.map(row => {
          const dCls = row.self || row.diff === null ? "" : (row.diff >= 0.05 ? "pos" : (row.diff <= -0.05 ? "neg" : "flat"));
          return `<tr class="${row.self ? "self" : ""}">
            <th scope="row">${row.self ? esc(row.name) : linkBtn(r.market, row.name)}</th>
            <td class="num">#${row.rank}</td>
            <td class="num">
              <div class="ins-cell-bar"><span>${fmt1(row.cbi)}</span><span class="ins-mini-track" aria-hidden="true"><span class="ins-mini-fill ${row.self ? "is-blue" : "is-slate"}" style="width:${barPct(row.cbi)}"></span></span></div>
            </td>
            <td class="num">${row.self ? "—" : `<span class="ins-delta ${dCls}">${fmtDelta(row.diff)}</span>`}</td>
            <td class="num">${fmt1(row.foundations)}</td>
            <td class="num">${fmt1(row.agents)}</td>
            <td class="num">${fmt1(row.outcomes)}</td>
          </tr>`;
        }).join("")}
        </tbody></table></div>
      </div>`;
    }

    // 5. Metro <-> Marketplace Market Comparison (compact cards)
    if (r.cross) {
      const cr = r.cross;
      h += `<div class="ins-block" data-ins="cross">
        <h3 class="font-serif text-xl font-bold text-accel-navy">${esc(cr.title)}</h3>
        <p class="ins-sub-label">${esc(cr.subtitle)}</p>`;
      if (cr.links.length) {
        h += `<div class="ins-cross-grid">
          <div class="ins-cross-card is-self">
            <div class="ins-cross-name">${esc(cr.self.name)}</div>
            <div class="ins-cross-kicker">This ${esc(cr.self.kind)}</div>
            <div class="ins-cross-metrics"><strong>${fmt1(cr.self.cbi)}</strong><span>${cr.self.rank ? "#" + cr.self.rank + " of " + cr.self.scored : "Not scored"}</span></div>
            ${cr.self.rank ? "" : `<div class="ins-cross-why">${esc(missingPillarPhrase(m).replace(/^no/, "No"))}.</div>`}
            ${isNum(cr.self.cbi) ? `<div class="ins-track ins-track-sm" aria-hidden="true"><div class="ins-fill is-blue" style="width:${barPct(cr.self.cbi)}"></div></div>` : ""}
          </div>
          ${cr.links.map(lk => `<div class="ins-cross-card">
            <div class="ins-cross-name">${linkBtn(lk.targetMarket, lk.name)}</div>
            <div class="ins-cross-kicker">${lk.targetMarket ? "Overlapping Market" : "Overlapping Metro"}</div>
            <div class="ins-cross-metrics"><strong>${fmt1(lk.cbi)}</strong><span>${lk.rank ? "#" + lk.rank + " of " + lk.scored : "Not scored"}</span></div>
            ${lk.rank ? "" : `<div class="ins-cross-why">${esc(linkedUnscoredWhy(lk))}</div>`}
            ${isNum(lk.cbi) ? `<div class="ins-track ins-track-sm" aria-hidden="true"><div class="ins-fill is-slate" style="width:${barPct(lk.cbi)}"></div></div>` : ""}
          </div>`).join("")}
        </div>`;
      }
      if (cr.note) h += `<p class="ins-note">${esc(cr.note)}</p>`;
      h += `</div>`;
    }

    h += `</section>`;
    return h;
  }

  const CSS = `
    #profileInsights { border-radius: 12px; }
    #profileInsights .ins-sub-label { font-size: 0.75rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: #2F5597; margin: 3px 0 12px; }
    #profileInsights .ins-sub-label-sm { font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #5E5E5E; margin: 2px 0 10px; }
    #profileInsights .ins-takeaway { font-size: 1.0625rem; line-height: 1.55; color: #1B1B1B; margin: 0 0 16px; max-width: 68ch; }
    #profileInsights .ins-h3 { font-size: 1rem; font-weight: 700; color: #00072E; margin: 0; }
    #profileInsights .ins-h4 { font-size: 0.9375rem; font-weight: 700; color: #00072E; margin: 0; }
    #profileInsights .ins-pillar-grid { display: grid; grid-template-columns: 1fr; gap: 14px; }
    @media (min-width: 768px) { #profileInsights .ins-pillar-grid { grid-template-columns: repeat(3, 1fr); gap: 20px; } }
    #profileInsights .ins-bar-row { margin-bottom: 10px; }
    #profileInsights .ins-bar-row:last-child { margin-bottom: 0; }
    #profileInsights .ins-bar-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 5px; font-size: 0.875rem; }
    #profileInsights .ins-bar-lbl { color: #1B1B1B; font-weight: 500; }
    #profileInsights .ins-bar-nums { display: inline-flex; align-items: baseline; gap: 6px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    #profileInsights .ins-bar-nums strong { color: #00072E; font-weight: 700; }
    #profileInsights .ins-bar-ref { font-size: 0.75rem; color: #5E5E5E; }
    #profileInsights .ins-track { position: relative; height: 8px; background: #EEF1F8; border-radius: 999px; overflow: visible; }
    #profileInsights .ins-track-sm { height: 6px; flex: 1; }
    #profileInsights .ins-fill { height: 100%; border-radius: 999px; background: #0163FD; }
    #profileInsights .ins-fill.is-navy { background: #00072E; }
    #profileInsights .ins-fill.is-slate { background: #5B76A8; }
    #profileInsights .ins-marker { position: absolute; top: -3px; bottom: -3px; width: 2px; background: #00072E; border-radius: 1px; transform: translateX(-1px); }
    #profileInsights .ins-delta { display: inline-block; font-size: 0.75rem; font-weight: 600; padding: 1px 6px; border-radius: 999px; font-variant-numeric: tabular-nums; }
    #profileInsights .ins-delta.pos { background: #EAF2FF; color: #0150CF; }
    #profileInsights .ins-delta.neg { background: #F5F6F8; color: #4A5568; }
    #profileInsights .ins-delta.flat { background: #F5F6F8; color: #5E5E5E; }
    #profileInsights .ins-legend-note { display: flex; align-items: center; gap: 6px; font-size: 0.75rem; color: #5E5E5E; margin: 12px 0 0; }
    #profileInsights .ins-leg-swatch { display: inline-block; width: 14px; height: 6px; border-radius: 999px; background: #0163FD; }
    #profileInsights .ins-leg-tick { display: inline-block; width: 2px; height: 11px; background: #00072E; }
    #profileInsights .ins-ends { display: grid; grid-template-columns: 1fr; gap: 16px; }
    @media (min-width: 768px) { #profileInsights .ins-ends { grid-template-columns: 1fr 1fr; } }
    #profileInsights .ins-end-card { border: 1px solid #D5DCEA; border-radius: 10px; padding: 16px 18px; background: #FFFFFF; }
    #profileInsights .ins-end-card.is-strong { border-top: 3px solid #0163FD; }
    #profileInsights .ins-end-card.is-weak { border-top: 3px solid #2F5597; }
    #profileInsights .ins-end-list { list-style: none; margin: 0; padding: 0; }
    #profileInsights .ins-end-list li { padding: 9px 0; border-bottom: 1px solid #EEF1F8; }
    #profileInsights .ins-end-list li:last-child { border-bottom: 0; padding-bottom: 0; }
    #profileInsights .ins-end-top { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 6px; font-size: 0.9375rem; }
    #profileInsights .ins-end-name { color: #1B1B1B; font-weight: 500; }
    #profileInsights .ins-end-val { color: #00072E; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
    #profileInsights .ins-end-bar-wrap { display: flex; align-items: center; gap: 10px; }
    #profileInsights .ins-rank-pill { font-size: 0.75rem; font-weight: 600; color: #2F5597; font-variant-numeric: tabular-nums; white-space: nowrap; }
    #profileInsights .ins-block { padding-top: 22px; border-top: 1px solid #D5DCEA; }
    #profileInsights .ins-kpi-strip { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 16px; }
    @media (min-width: 768px) { #profileInsights .ins-kpi-strip { grid-template-columns: 1fr 1fr 2fr; } }
    #profileInsights .ins-kpi { background: #F8FAFE; border: 1px solid #E3E8F2; border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 2px; }
    #profileInsights .ins-kpi-wide { grid-column: 1 / -1; }
    @media (min-width: 768px) { #profileInsights .ins-kpi-wide { grid-column: auto; } }
    #profileInsights .ins-kpi-val { font-family: "Playfair Display", Georgia, serif; font-size: 1.5rem; font-weight: 700; color: #00072E; line-height: 1.15; font-variant-numeric: tabular-nums; }
    #profileInsights .ins-kpi-val-sm { font-size: 0.9375rem; font-weight: 700; color: #00072E; line-height: 1.3; }
    #profileInsights .ins-kpi-lbl { font-size: 0.75rem; color: #5E5E5E; }
    #profileInsights .ins-reg-pillars { display: grid; grid-template-columns: 1fr; gap: 12px; margin-bottom: 18px; }
    @media (min-width: 768px) { #profileInsights .ins-reg-pillars { grid-template-columns: repeat(3, 1fr); gap: 20px; } }
    #profileInsights .ins-reg-split { display: grid; grid-template-columns: 1fr; gap: 16px; }
    @media (min-width: 768px) { #profileInsights .ins-reg-split { grid-template-columns: 1fr 1fr; gap: 24px; } }
    #profileInsights .ins-reg-col { background: #FAFBFE; border: 1px solid #E6ECF5; border-radius: 10px; padding: 14px 16px; }
    #profileInsights .ins-why { font-size: 0.875rem; color: #5E5E5E; margin: 0 0 12px; line-height: 1.5; max-width: 72ch; }
    #profileInsights .ins-note { font-size: 0.8125rem; color: #5E5E5E; margin: 10px 0 0; line-height: 1.5; }
    #profileInsights .ins-tablewrap { overflow-x: auto; }
    #profileInsights .ins-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; font-variant-numeric: tabular-nums; }
    #profileInsights .ins-table th, #profileInsights .ins-table td { padding: 9px 10px; border-bottom: 1px solid #E6ECF5; text-align: left; white-space: nowrap; }
    #profileInsights .ins-table th.num, #profileInsights .ins-table td.num { text-align: right; }
    #profileInsights .ins-table thead th { color: #2F5597; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.04em; border-bottom-color: #D5DCEA; }
    #profileInsights .ins-table tbody th { font-weight: 500; color: #1B1B1B; white-space: normal; min-width: 160px; }
    #profileInsights .ins-table tr.self th, #profileInsights .ins-table tr.self td { background: #F2F6FF; font-weight: 700; color: #00072E; }
    #profileInsights .ins-cell-bar { display: inline-flex; align-items: center; gap: 8px; justify-content: flex-end; }
    #profileInsights .ins-mini-track { display: inline-block; width: 48px; height: 6px; background: #E6ECF5; border-radius: 999px; overflow: hidden; vertical-align: middle; }
    #profileInsights .ins-mini-fill { display: block; height: 100%; border-radius: 999px; background: #0163FD; }
    #profileInsights .ins-mini-fill.is-slate { background: #5B76A8; }
    #profileInsights .ins-cross-grid { display: grid; grid-template-columns: 1fr; gap: 12px; }
    @media (min-width: 640px) { #profileInsights .ins-cross-grid { grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); } }
    #profileInsights .ins-cross-card { border: 1px solid #D5DCEA; border-radius: 10px; padding: 14px 16px; background: #FFFFFF; display: flex; flex-direction: column; gap: 6px; }
    #profileInsights .ins-cross-card.is-self { background: #F8FAFE; border-color: #B8CBEF; }
    #profileInsights .ins-cross-kicker { font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #5E5E5E; }
    #profileInsights .ins-cross-name { font-size: 0.9375rem; font-weight: 700; color: #00072E; line-height: 1.3; }
    #profileInsights .ins-cross-metrics { display: flex; align-items: baseline; gap: 8px; font-variant-numeric: tabular-nums; }
    #profileInsights .ins-cross-metrics strong { font-family: "Playfair Display", Georgia, serif; font-size: 1.375rem; color: #00072E; }
    #profileInsights .ins-cross-why { font-size: 0.75rem; line-height: 1.4; color: #5E5E5E; margin-top: 6px; }
    #profileInsights .ins-cross-metrics span { font-size: 0.8125rem; color: #5E5E5E; }
    #profileInsights .ins-link { color: #0163FD; font-weight: 600; text-align: left; background: none; border: 0; padding: 2px 0; cursor: pointer; font-size: inherit; }
    #profileInsights .ins-link:hover { text-decoration: underline; }
    #profileInsights .ins-link:focus-visible { outline: 3px solid #00072E; outline-offset: 2px; border-radius: 3px; }
  `;

  function addCss() {
    if (document.getElementById("profileInsightsCss")) return;
    const s = document.createElement("style"); s.id = "profileInsightsCss"; s.textContent = CSS; document.head.appendChild(s);
  }

  let lastData = null;
  function insert() {
    try {
      const body = document.getElementById("detailBody");
      if (!body || typeof currentDetailArea !== "function") return;
      const m = currentDetailArea();
      if (!m) return;
      addCss();
      const old = document.getElementById("profileInsights");
      if (old) old.remove();
      const data = compute(m);
      lastData = data;
      const wrap = document.createElement("div");
      wrap.innerHTML = renderHtml(data);
      const node = wrap.firstElementChild;
      const xw = document.getElementById("crosswalkBlock");
      const anchor = xw && xw.parentElement === body ? xw : body.children[0];
      if (anchor && anchor.nextSibling) body.insertBefore(node, anchor.nextSibling);
      else body.appendChild(node);
    } catch (e) { console.error("Profile insights failed:", e); }
  }

  function hook() {
    if (typeof openMetroDetail !== "function" || openMetroDetail.__insights) return;
    const prev = openMetroDetail;
    const wrapped = function () { const r = prev.apply(this, arguments); insert(); return r; };
    wrapped.__insights = true;
    openMetroDetail = wrapped;
    window.openMetroDetail = wrapped;
  }
  hook();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => {
    hook();
    const pd = document.getElementById("page-detail");
    if (!document.getElementById("profileInsights") && pd && !pd.classList.contains("hidden")) insert();
  });

  window.AccelProfileInsights = {
    compute: compute,
    current: function () { try { return compute(currentDetailArea()); } catch (e) { return lastData; } }
  };
})();
