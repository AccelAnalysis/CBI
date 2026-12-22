/* Accel Analysis CBI: profile insights (metros and Marketplace markets).
   Computes, from the published scores already in the page, a short written summary,
   strongest and weakest indicators, a peer comparison, Inc. 5000 and private equity notes,
   and a metro-versus-market ranking comparison. Adds the section to each profile and
   supplies the same content to the profile PDF. Does not change any score, rank or value. */
(function () {
  "use strict";

  const isNum = v => v !== null && v !== undefined && Number.isFinite(v);
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const fmt1 = v => v.toFixed(1);
  const listJoin = arr => arr.length <= 1 ? (arr[0] || "") : arr.length === 2 ? arr[0] + " and " + arr[1] : arr.slice(0, -1).join(", ") + ", and " + arr[arr.length - 1];
  const PILLAR_FULL = { foundations: "Economic Foundations", agents: "Economic Agents", outcomes: "Desired Outcomes" };
  const PILLAR_KEYS = ["foundations", "agents", "outcomes"];
  const MARKET_MISSING_ALL = ["F03", "F10", "A07", "O05", "O06", "O09"];
  const MEANINGFUL_PP = 10; // national-standing gap (percentile points) treated as meaningful

  const regionPhrase = r => r === "Territory" ? "the territories" : "the " + r;
  function fmtVal(v, fmt) {
    if (fmt === "pct1") return (v * 100).toFixed(1) + "%";
    if (fmt === "pct2") return (v * 100).toFixed(2) + "%";
    if (fmt === "curr0") return "$" + Math.round(v).toLocaleString("en-US");
    if (fmt === "k1") return "$" + v.toFixed(1) + "K";
    if (fmt === "num0") return Math.round(v).toLocaleString("en-US");
    if (fmt === "num1") return v.toFixed(1);
    if (fmt === "num2") return v.toFixed(2);
    if (fmt === "num3") return v.toFixed(3);
    return String(v);
  }
  function pctile(arr, p) {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const idx = (s.length - 1) * p, lo = Math.floor(idx), hi = Math.ceil(idx);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo);
  }

  // ---------- cohort cache (one per perspective) ----------
  let cache = { key: null };
  function cohort() {
    const market = typeof isMarketView === "function" && isMarketView();
    const key = (market ? "market" : "metro") + ":" + MODEL.length;
    if (cache.key === key) return cache;
    const N = METRO_NAMES.length, useW = N >= 25;
    const inds = INDICATORS_36.map((ind) => {
      const vals = ind.vals;
      const present = vals.filter(isNum);
      let scaled = vals.map(() => null), lo = 0, hi = 1;
      if (present.length) {
        lo = useW ? pctile(present, 0.05) : Math.min(...present);
        hi = useW ? pctile(present, 0.95) : Math.max(...present);
        const span = hi - lo || 1;
        scaled = vals.map(v => { if (!isNum(v)) return null; const c = Math.max(lo, Math.min(hi, v)); const n = (c - lo) / span; return 10 + (ind.pol === 1 ? n : 1 - n) * 90; });
      }
      const ranks = vals.map(v => !isNum(v) ? null : 1 + present.filter(x => ind.pol === 1 ? x > v : x < v).length);
      const tieCount = {};
      ranks.forEach(r => { if (r !== null) tieCount[r] = (tieCount[r] || 0) + 1; });
      return { id: ind.id, name: ind.name, pol: ind.pol, fmt: ind.fmt, pillar: ind.pillar, subcat: ind.subcat, vals, scaled, ranks, n: present.length, tieCount, lo, hi };
    });
    const idxOf = {};
    METRO_NAMES.forEach((n, i) => { idxOf[n] = i; });
    cache = { key, market, inds, idxOf, scored: MODEL.filter(m => m.cbi !== null).length };
    return cache;
  }

  // Other perspective's model, computed once with the same scoring method.
  const otherCache = {};
  function otherCohort(wantMarket) {
    const k = wantMarket ? "market" : "metro";
    if (otherCache[k]) return otherCache[k];
    let areas;
    if (wantMarket) {
      areas = MARKET_DATA.markets.map(m => ({ key: m.id, name: m.name, region: m.region, pop: m.pop, type: m.type, metros: m.metros || [], vals: m.vals }));
    } else {
      areas = REAL_DATA.metros.map(m => ({ key: m.cbsa, name: m.name, region: m.region, pop: m.pop, states: m.states || [], vals: m.vals }));
    }
    const N = areas.length, useW = N >= 25;
    const scaled = INDICATORS_36.map((ind, i) => {
      const vals = areas.map(a => a.vals[i]);
      const present = vals.filter(isNum);
      if (!present.length) return vals.map(() => null);
      const lo = useW ? pctile(present, 0.05) : Math.min(...present);
      const hi = useW ? pctile(present, 0.95) : Math.max(...present);
      const span = hi - lo || 1;
      return vals.map(v => { if (!isNum(v)) return null; const c = Math.max(lo, Math.min(hi, v)); const n = (c - lo) / span; return 10 + (ind.pol === 1 ? n : 1 - n) * 90; });
    });
    const ranks = INDICATORS_36.map((ind, i) => {
      const vals = areas.map(a => a.vals[i]);
      const present = vals.filter(isNum);
      return { r: vals.map(v => !isNum(v) ? null : 1 + present.filter(x => ind.pol === 1 ? x > v : x < v).length), n: present.length };
    });
    const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const rows = areas.map((a, j) => {
      const sub = {};
      SUBCAT_ORDER.forEach(sc => { const got = INDICATORS_36.map((ind, i) => ind.subcat === sc ? scaled[i][j] : undefined).filter(x => x !== undefined && x !== null); const av = mean(got); sub[sc] = av === null ? null : Number(av.toFixed(1)); });
      const pil = ks => mean(ks.map(x => sub[x]).filter(x => x !== null));
      const f = pil([SC.TAX, SC.INF, SC.LIV]), g = pil([SC.HC, SC.PRD, SC.INN]), o = pil([SC.GRW, SC.AFF, SC.INC]);
      const un = [f, g, o].some(x => x === null || !Number.isFinite(x));
      const cbi = un ? null : Number((Math.pow(Math.max(1, f), 1 / 3) * Math.pow(Math.max(1, g), 1 / 3) * Math.pow(Math.max(1, o), 1 / 3)).toFixed(1));
      return Object.assign({}, a, { idx: j, foundations: f === null ? null : Number(f.toFixed(1)), agents: g === null ? null : Number(g.toFixed(1)), outcomes: o === null ? null : Number(o.toFixed(1)), cbi });
    });
    rows.forEach(r => { r.nationalRank = r.cbi === null ? null : 1 + rows.filter(x => x.cbi !== null && x.cbi > r.cbi).length; });
    rows.forEach(r => { const l = rows.filter(x => x.region === r.region); r.regionalRank = r.cbi === null ? null : 1 + l.filter(x => x.cbi !== null && x.cbi > r.cbi).length; });
    const byKey = {};
    rows.forEach(r => { byKey[r.key] = r; });
    otherCache[k] = { rows, byKey, scaled, ranks, scored: rows.filter(r => r.cbi !== null).length, market: wantMarket };
    return otherCache[k];
  }

  // ---------- helpers ----------
  function standing(rank, n) { return (rank - 1) / (n - 1); } // 0 = best
  function natTied(m) { return MODEL.filter(x => x.cbi !== null && x.nationalRank === m.nationalRank).length; }
  function regTied(m) { return MODEL.filter(x => x.cbi !== null && x.region === m.region && x.regionalRank === m.regionalRank).length; }
  function regionSize(region) { return MODEL.filter(x => x.cbi !== null && x.region === region).length; }
  function availCount(c, j) { return c.inds.filter(ind => isNum(ind.vals[j])).length; }
  function ordinalBand(rank, n) {
    const p = rank / n;
    if (p <= 0.10) return "top10";
    if (p <= 0.25) return "top25";
    if (p <= 0.50) return "upper";
    if (p <= 0.75) return "lower";
    return "bottom";
  }

  // ---------- summary ----------
  function summaryText(m, c, j) {
    const plural = c.market ? "markets" : "metros";
    const avail = availCount(c, j);
    const out = [];
    if (m.cbi === null) {
      out.push(`${m.name} is not scored in this edition: data are missing for one or more pillars, so no composite score or rank is published. It has values for ${avail} of 36 indicators.`);
      return out;
    }
    const nt = natTied(m), rt = regTied(m), rs = regionSize(m.region);
    let s = `${m.name} ranks ${nt > 1 ? "tied at " : ""}#${m.nationalRank} of ${c.scored} scored ${plural} nationally, with a composite CBI of ${fmt1(m.cbi)}`;
    s += `, and ${rt > 1 ? "tied at " : ""}#${m.regionalRank} of ${rs} in ${regionPhrase(m.region)}.`;
    out.push(s);
    const band = ordinalBand(m.nationalRank, c.scored);
    let bandText;
    if (m.nationalRank === 1 && nt === 1) bandText = `That places it first among all scored ${plural}.`;
    else bandText = { top10: `That places it in the top 10% of scored ${plural}.`, top25: `That places it in the top quarter of scored ${plural}.`, upper: `That places it in the upper half of scored ${plural}.`, lower: `That places it in the lower half of scored ${plural}.`, bottom: `That places it in the bottom quarter of scored ${plural}.` }[band];
    const pil = PILLAR_KEYS.map(k => ({ k, v: m[k] })).filter(p => isNum(p.v));
    let ps = "";
    if (pil.length === 3) {
      const sorted = pil.slice().sort((a, b) => b.v - a.v);
      const best = pil.filter(p => p.v === sorted[0].v), worst = pil.filter(p => p.v === sorted[2].v);
      if (sorted[0].v === sorted[2].v) ps = ` Its three pillar scores are equal, at ${fmt1(sorted[0].v)}.`;
      else {
        const bTxt = best.length > 1 ? `${listJoin(best.map(p => PILLAR_FULL[p.k]))} are tied as its highest pillar scores, at ${fmt1(best[0].v)}` : `${PILLAR_FULL[best[0].k]} is its highest pillar score, at ${fmt1(best[0].v)}`;
        const wTxt = worst.length > 1 ? `${listJoin(worst.map(p => PILLAR_FULL[p.k]))} are tied as its lowest, at ${fmt1(worst[0].v)}` : `${PILLAR_FULL[worst[0].k]} is its lowest, at ${fmt1(worst[0].v)}`;
        ps = ` ${bTxt}; ${wTxt}.`;
      }
    }
    out.push(bandText + ps);
    if (c.market) {
      const extra = c.inds.filter(ind => !MARKET_MISSING_ALL.includes(ind.id) && ind.n > 0 && !isNum(ind.vals[j]));
      let cov = `This market has values for ${avail} of 36 indicators. Six indicators are not available for any market, and missing indicators are never counted as strengths or weaknesses.`;
      if (extra.length) cov += ` This market is also missing ${listJoin(extra.map(e => e.name))}.`;
      out.push(cov);
    } else if (avail < 36) {
      const miss = c.inds.filter(ind => !isNum(ind.vals[j]));
      out.push(`This metro has values for ${avail} of 36 indicators; ${listJoin(miss.map(e => e.name))} ${miss.length === 1 ? "is" : "are"} missing and not counted as a strength or weakness.`);
    }
    return out;
  }

  // ---------- strongest / weakest ----------
  function indicatorRows(c, j) {
    return c.inds.map((ind, i) => ({ i, ind, v: ind.vals[j], s: ind.scaled[j], r: ind.ranks[j] })).filter(x => isNum(x.v) && isNum(x.s) && x.r !== null);
  }
  function pickEnds(rows) {
    const order = INDICATORS_36.map(x => x.id);
    const best = rows.slice().sort((a, b) => b.s - a.s || a.r - b.r || order.indexOf(a.ind.id) - order.indexOf(b.ind.id));
    const worst = rows.slice().sort((a, b) => a.s - b.s || b.r - a.r || order.indexOf(a.ind.id) - order.indexOf(b.ind.id));
    const take = (arr) => {
      const out = arr.slice(0, 3);
      for (let k = 3; k < arr.length && out.length < 5; k++) { const t = arr[2]; if (arr[k].s === t.s && arr[k].r === t.r) out.push(arr[k]); else break; }
      return out;
    };
    let s = take(best), w = take(worst);
    const sIds = new Set(s.map(x => x.ind.id));
    w = w.filter(x => !sIds.has(x.ind.id));
    return { strongest: s, weakest: w };
  }
  function itemText(x) {
    const tied = x.ind.tieCount[x.r] > 1;
    return { name: x.ind.name, value: fmtVal(x.v, x.ind.fmt), rank: `Score ${x.s.toFixed(1)} of 100 \u00b7 ${tied ? "tied at " : ""}#${x.r} of ${x.ind.n}`, score: x.s };
  }

  // ---------- peers ----------
  function choosePeers(m) {
    const reg = MODEL.filter(x => x.cbi !== null && x.region === m.region && x.name !== m.name);
    const byClose = (a, b) => Math.abs(a.nationalRank - m.nationalRank) - Math.abs(b.nationalRank - m.nationalRank) || a.name.localeCompare(b.name);
    const tied = reg.filter(x => x.regionalRank === m.regionalRank).sort(byClose);
    const aboveAll = reg.filter(x => x.regionalRank < m.regionalRank);
    const belowAll = reg.filter(x => x.regionalRank > m.regionalRank);
    const groupsAbove = [...new Set(aboveAll.map(x => x.regionalRank))].sort((a, b) => b - a);
    const groupsBelow = [...new Set(belowAll.map(x => x.regionalRank))].sort((a, b) => a - b);
    const grp = (list, r) => list.filter(x => x.regionalRank === r).sort(byClose);
    const peers = [];
    const push = (x, rel) => { if (x && peers.length < 3 && !peers.some(p => p.m.name === x.name)) peers.push({ m: x, rel }); };
    const isTop = groupsAbove.length === 0, isBottom = groupsBelow.length === 0;
    if (isTop) {
      for (const r of groupsBelow) { for (const x of grp(belowAll, r)) push(x, "below"); if (peers.length >= 3) break; }
    } else if (isBottom) {
      for (const r of groupsAbove) { for (const x of grp(aboveAll, r)) push(x, "above"); if (peers.length >= 3) break; }
    } else {
      push(grp(aboveAll, groupsAbove[0])[0], "above");
      push(grp(belowAll, groupsBelow[0])[0], "below");
      if (tied.length) push(tied[0], "tied");
      const fill = [];
      if (groupsAbove[1] !== undefined) fill.push(...grp(aboveAll, groupsAbove[1]).map(x => ({ x, rel: "above" })));
      if (groupsBelow[1] !== undefined) fill.push(...grp(belowAll, groupsBelow[1]).map(x => ({ x, rel: "below" })));
      fill.push(...grp(aboveAll, groupsAbove[0]).slice(1).map(x => ({ x, rel: "above" })));
      fill.push(...grp(belowAll, groupsBelow[0]).slice(1).map(x => ({ x, rel: "below" })));
      fill.push(...tied.slice(1).map(x => ({ x, rel: "tied" })));
      for (const f of fill) { if (peers.length >= 3) break; push(f.x, f.rel); }
    }
    peers.sort((a, b) => a.m.regionalRank - b.m.regionalRank || a.m.name.localeCompare(b.m.name));
    return { peers, isTop, isBottom, tiedCount: tied.length };
  }
  function peersBlock(m, c) {
    const plural = c.market ? "markets" : "metros";
    const { peers, isTop, isBottom, tiedCount } = choosePeers(m);
    const rp = regionPhrase(m.region);
    let why;
    if (isTop && !tiedCount) why = `${m.name} is ranked first in ${rp}, so the peers are the ${plural} ranked immediately below it in ${rp}.`;
    else if (isTop) why = `${m.name} is tied for first in ${rp}, so the peers are the ${plural} tied with it and those ranked immediately below it in ${rp}.`;
    else if (isBottom && !tiedCount) why = `${m.name} is ranked last in ${rp}, so the peers are the ${plural} ranked immediately above it in ${rp}.`;
    else if (isBottom) why = `${m.name} is tied for last in ${rp}, so the peers are the ${plural} tied with it and those ranked immediately above it in ${rp}.`;
    else why = `Peers are ${plural} in ${rp} with the nearest regional ranks: those ranked just above ${m.name}, those ranked just below it${tiedCount ? ", and " + plural + " tied with it" : ""}.`;
    const head = [c.market ? "Market" : "Metro", "National rank", "Regional rank", "Composite CBI", "Foundations", "Agents", "Outcomes"];
    const rowOf = (x, self) => ({ self, name: x.name, rr: x.regionalRank, cells: [x.name, "#" + x.nationalRank, "#" + x.regionalRank, fmt1(x.cbi), isNum(x.foundations) ? fmt1(x.foundations) : "Missing", isNum(x.agents) ? fmt1(x.agents) : "Missing", isNum(x.outcomes) ? fmt1(x.outcomes) : "Missing"] });
    const rows = [rowOf(m, true)].concat(peers.map(p => rowOf(p.m, false))).sort((a, b) => (a.rr - b.rr) || a.name.localeCompare(b.name));
    const notes = [];
    for (const p of peers) {
      const x = p.m;
      const d = m.cbi - x.cbi;
      const relTxt = p.rel === "tied" ? "tied with it in the region" : p.rel === "above" ? "ranked above it in the region" : "ranked below it in the region";
      let s;
      if (Math.abs(d) < 0.05) s = `${x.name} (${relTxt}) has the same composite CBI, ${fmt1(x.cbi)}.`;
      else s = `${x.name} (${relTxt}) has a composite CBI of ${fmt1(x.cbi)}, ${fmt1(Math.abs(d))} points ${d > 0 ? "lower" : "higher"}.`;
      const diffs = PILLAR_KEYS.filter(k => isNum(m[k]) && isNum(x[k])).map(k => ({ k, d: m[k] - x[k] }));
      if (diffs.length) {
        const lead = diffs.filter(z => z.d > 0.05).sort((a, b) => b.d - a.d)[0];
        const lag = diffs.filter(z => z.d < -0.05).sort((a, b) => a.d - b.d)[0];
        const parts = [];
        if (lead) parts.push(`ahead on ${PILLAR_FULL[lead.k]} (${fmt1(m[lead.k])} vs ${fmt1(x[lead.k])})`);
        if (lag) parts.push(`behind on ${PILLAR_FULL[lag.k]} (${fmt1(m[lag.k])} vs ${fmt1(x[lag.k])})`);
        if (parts.length) s += ` ${m.name} is ${listJoin(parts)}.`;
        else s += ` Their pillar scores are the same.`;
      }
      notes.push(s);
    }
    return { why, head, rows, notes, peers: peers.map(p => p.m.name) };
  }

  // ---------- Inc. 5000 and private equity ----------
  function firmCount(c, j, pop) {
    const ind = c.inds.find(x => x.id === "A11");
    const v = ind.vals[j];
    if (!isNum(v) || !isNum(pop)) return null;
    return Math.round(v * pop / 1e6);
  }
  function incPeSentence(m, c, j) {
    const plural = c.market ? "markets" : "metros";
    const a11 = c.inds.find(x => x.id === "A11"), a10 = c.inds.find(x => x.id === "A10");
    const parts = [];
    const rk = ind => `${ind.tieCount[ind.ranks[j]] > 1 ? "tied at " : ""}#${ind.ranks[j]} of ${ind.n} ${plural} with a value`;
    if (isNum(a11.vals[j])) {
      const cnt = firmCount(c, j, m.meta.pop);
      const cntTxt = cnt === null ? "" : ` (${cnt} ${cnt === 1 ? "company" : "companies"} on the 2026 list)`;
      parts.push(`${fmtVal(a11.vals[j], a11.fmt)} Inc. 5000 firms per 1 million residents${cntTxt}, ${rk(a11)}`);
    }
    if (isNum(a10.vals[j])) parts.push(`${fmtVal(a10.vals[j], a10.fmt)} in Private Equity / Capita ($), ${rk(a10)}`);
    const miss = [];
    if (!isNum(a11.vals[j])) miss.push("Inc. 5000 firms per 1 million residents");
    if (!isNum(a10.vals[j])) miss.push("Private Equity / Capita ($)");
    let s = parts.length === 2 ? `${m.name} has ${parts[0]}; it has ${parts[1]}.` : parts.length ? `${m.name} has ${parts[0]}.` : "";
    if (miss.length) s += `${s ? " " : ""}${listJoin(miss)} ${miss.length === 1 ? "is" : "are"} missing for ${m.name} and ${miss.length === 1 ? "is" : "are"} not counted as a strength or weakness.`;
    return s;
  }

  function cbiWith(c, j, indId, newScaled) {
    const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const sub = {};
    SUBCAT_ORDER.forEach(sc => {
      const got = c.inds.map(ind => ind.subcat === sc ? (ind.id === indId ? newScaled : ind.scaled[j]) : undefined).filter(x => x !== undefined && x !== null);
      const av = mean(got); sub[sc] = av === null ? null : Number(av.toFixed(1));
    });
    const pil = ks => mean(ks.map(x => sub[x]).filter(x => x !== null));
    const f = pil([SC.TAX, SC.INF, SC.LIV]), g = pil([SC.HC, SC.PRD, SC.INN]), o = pil([SC.GRW, SC.AFF, SC.INC]);
    if ([f, g, o].some(x => x === null || !Number.isFinite(x))) return null;
    return Number((Math.pow(Math.max(1, f), 1 / 3) * Math.pow(Math.max(1, g), 1 / 3) * Math.pow(Math.max(1, o), 1 / 3)).toFixed(1));
  }
  function scaledFor(ind, v) {
    const span = ind.hi - ind.lo || 1;
    const cl = Math.max(ind.lo, Math.min(ind.hi, v));
    const n = (cl - ind.lo) / span;
    return 10 + (ind.pol === 1 ? n : 1 - n) * 90;
  }
  function scarcityBlock(m, c, j) {
    const plural = c.market ? "markets" : "metros";
    const cnt = firmCount(c, j, m.meta.pop);
    if (cnt === null || cnt > 2 || m.cbi === null) return null;
    const a11 = c.inds.find(x => x.id === "A11");
    const head = cnt === 0 ? `${m.name} has no companies on the 2026 Inc. 5000 list.` : `${m.name} has ${cnt === 1 ? "one company" : "two companies"} on the 2026 Inc. 5000 list.`;
    const text = [head + ` Attracting more Inc. 5000 companies, or growing them locally, is one way ${m.name} could become more competitive.`];
    const pop = m.meta.pop;
    const scen = [];
    for (const add of [1, 3]) {
      const nv = (cnt + add) * 1e6 / pop;
      const nc = cbiWith(c, j, "A11", scaledFor(a11, nv));
      if (nc === null) continue;
      const nr = 1 + MODEL.filter(x => x.cbi !== null && x.name !== m.name && x.cbi > nc).length;
      scen.push({ add, nc, nr, capped: nv >= a11.hi });
    }
    if (scen.length) {
      const desc = s => {
        const dc = s.nc - m.cbi;
        const move = s.nr < m.nationalRank ? `its national rank would move from #${m.nationalRank} to #${s.nr}` : `its national rank would stay #${m.nationalRank}`;
        return `with ${s.add === 1 ? "one more" : "three more"} Inc. 5000 ${s.add === 1 ? "company" : "companies"}, its composite CBI would be ${fmt1(s.nc)} instead of ${fmt1(m.cbi)}${Math.abs(dc) < 0.05 ? " (no change at one decimal place)" : ""}, and ${move}${s.capped ? " (the rate would reach the top of the scoring range for this indicator)" : ""}`;
      };
      const use = scen.length === 2 && scen[1].nc === scen[0].nc && scen[1].nr === scen[0].nr ? [scen[0]] : scen;
      text.push(`Illustration, not a forecast: if nothing else changed and every other ${plural.slice(0, -1)} kept its current scores, ${listJoin(use.map(desc))}.`);
    }
    return { count: cnt, text };
  }

  // ---------- metro vs market ----------
  function typeWord(t) { return { metro: "metropolitan", micropolitan: "micropolitan", "rural/noncore": "rural" }[t] || t; }
  function indicatorDrivers(curInds, jCur, oth, jOth) {
    const diffs = [];
    curInds.forEach((ind, i) => {
      const rc = ind.ranks[jCur], ro = oth.ranks[i].r[jOth];
      if (rc === null || ro === null || !ind.n || !oth.ranks[i].n) return;
      const pc = (rc - 1) / Math.max(1, ind.n - 1), po = (ro - 1) / Math.max(1, oth.ranks[i].n - 1);
      diffs.push({ name: ind.name, id: ind.id, d: po - pc, rc, nc: ind.n, ro, no: oth.ranks[i].n });
    });
    return diffs;
  }
  const metroNameByCbsa = cb => { const x = REAL_DATA.metros.find(y => y.cbsa === cb); return x ? x.name : null; };

  // a = current area, b = overlapping area in the other perspective
  function pairText(a, b, metroMultiState) {
    const aNoun = a.market ? "market" : "metro", bNoun = b.market ? "market" : "metro";
    const bPlural = b.market ? "markets" : "metros", aPlural = a.market ? "markets" : "metros";
    if (b.rank === null) return `The overlapping ${bNoun}, ${b.name}, is not scored, so the rankings cannot be compared.`;
    const pa = standing(a.rank, a.n), pb = standing(b.rank, b.n);
    const gap = Math.round(Math.abs(pa - pb) * 100);
    let s = `The ${b.name} ${bNoun} ranks #${b.rank} of ${b.n} ${bPlural} nationally (composite ${fmt1(b.cbi)}), while the ${a.name} ${aNoun} ranks #${a.rank} of ${a.n} ${aPlural} (composite ${fmt1(a.cbi)}).`;
    const better = pb < pa ? b : a;
    if (gap === 0) s += ` Their national standings are essentially the same, so the difference is small.`;
    else s += ` On national standing, the ${better.name} ${better.market ? "market" : "metro"} sits about ${gap} percentile point${gap === 1 ? "" : "s"} higher, ${gap >= MEANINGFUL_PP ? "a meaningful difference" : "a small difference"}.`;
    const facts = [];
    if (b.market) {
      const others = (b.metros || []).map(metroNameByCbsa).filter(n => n && n !== a.name);
      if (others.length) facts.push(`the ${b.name} market also overlaps ${listJoin(others)}`);
      if (metroMultiState) facts.push(`markets do not cross state lines, so this market covers only the part of the metro in its own state`);
    } else {
      if ((b.states || []).length > 1) facts.push(`the ${b.name} metro spans ${listJoin(b.states)}, while markets do not cross state lines`);
      const mk = MARKET_DATA.markets.find(x => x.name === a.name);
      const others = mk ? (mk.metros || []).map(metroNameByCbsa).filter(n => n && n !== b.name) : [];
      if (others.length) facts.push(`the ${a.name} market also overlaps ${listJoin(others)}`);
    }
    if (facts.length) s += ` Boundary note: ${facts.join("; ")}.`;
    const pd = PILLAR_KEYS.map((k, i) => ({ k, a: a.pil[i], b: b.pil[i] })).filter(x => isNum(x.a) && isNum(x.b)).map(x => Object.assign(x, { d: x.b - x.a }));
    if (pd.length) {
      const top = pd.slice().sort((x, y) => Math.abs(y.d) - Math.abs(x.d))[0];
      if (Math.abs(top.d) >= 0.05) s += ` The largest pillar difference is ${PILLAR_FULL[top.k]}: ${fmt1(top.a)} for the ${aNoun} and ${fmt1(top.b)} for the ${bNoun}.`;
      else s += ` The pillar scores are the same in both.`;
    }
    const dd = indicatorDrivers(a.inds, a.j, b.oth, b.j);
    const higher = dd.filter(x => x.d < -0.10).sort((x, y) => x.d - y.d).slice(0, 2);
    const lower = dd.filter(x => x.d > 0.10).sort((x, y) => y.d - x.d).slice(0, 2);
    const fmtD = x => `${x.name} (${aNoun} #${x.rc} of ${x.nc}, ${bNoun} #${x.ro} of ${x.no})`;
    if (higher.length) s += ` The ${bNoun} has a better national standing on ${listJoin(higher.map(fmtD))}.`;
    if (lower.length) s += ` The ${bNoun} has a weaker national standing on ${listJoin(lower.map(fmtD))}.`;
    return s;
  }

  const COVERAGE = "The Markets give full coverage of U.S. territory: every U.S. county and county equivalent belongs to exactly one Market, including places outside the 387 metros.";
  function withCoverage(out) { out.paras.push(COVERAGE); return out; }
  function crossBlockRaw(m, c, j) {
    const out = { title: c.market ? "Market and Metro Rankings Compared" : "Metro and Marketplace Market Rankings Compared", paras: [] };
    if (!c.market) {
      const oth = otherCohort(true);
      const links = (MARKET_DATA.metroToMarkets[m.cbsa] || []).map(([id]) => oth.byKey[id]).filter(Boolean);
      if (!links.length) { out.paras.push(`No overlapping Marketplace market is recorded for ${m.name}.`); return out; }
      const states = m.meta.states || [];
      const multiState = states.length > 1;
      if (m.cbi === null) { out.paras.push(`${m.name} is not scored, so its ranking cannot be compared with its overlapping markets.`); return out; }
      if (multiState && links.length > 1) out.paras.push(`${m.name} spans ${states.length} states (${listJoin(states)}). Marketplace markets do not cross state lines, so the metro overlaps ${links.length} markets.`);
      else if (links.length > 1) out.paras.push(`${m.name} overlaps ${links.length} Marketplace markets.`);
      const sorted = links.slice().sort((a, b) => (a.nationalRank === null) - (b.nationalRank === null) || a.nationalRank - b.nationalRank);
      for (const k of sorted) {
        out.paras.push(pairText(
          { name: m.name, rank: m.nationalRank, n: c.scored, cbi: m.cbi, pil: PILLAR_KEYS.map(x => m[x]), inds: c.inds, j, market: false },
          { name: k.name, rank: k.nationalRank, n: oth.scored, cbi: k.cbi, pil: PILLAR_KEYS.map(x => k[x]), oth, j: k.idx, market: true, type: k.type, metros: k.metros, region: k.region }, multiState));
      }
      return out;
    }
    const oth = otherCohort(false);
    const metros = (m.meta.metros || []).map(cb => oth.byKey[cb]).filter(Boolean);
    if (!metros.length) {
      const tw = typeWord(m.meta.type);
      out.paras.push(`${m.name} does not overlap any of the 387 metros${m.region === "Territory" ? "; it is a territory market outside the metropolitan cohort" : (tw === "micropolitan" || tw === "rural" ? `; it is a ${tw} area outside the metropolitan cohort` : "")}. There is no metro ranking to compare it with, which is why the market perspective matters for areas like this.`);
      return out;
    }
    if (m.cbi === null) { out.paras.push(`${m.name} is not scored, so its ranking cannot be compared with its overlapping metros.`); return out; }
    if (metros.length > 1) out.paras.push(`The ${m.name} market overlaps ${metros.length} metros: ${listJoin(metros.map(x => x.name))}.`);
    for (const mm of metros.slice().sort((a, b) => a.nationalRank - b.nationalRank)) {
      out.paras.push(pairText(
        { name: m.name, rank: m.nationalRank, n: c.scored, cbi: m.cbi, pil: PILLAR_KEYS.map(x => m[x]), inds: c.inds, j, market: true },
        { name: mm.name, rank: mm.nationalRank, n: oth.scored, cbi: mm.cbi, pil: PILLAR_KEYS.map(x => mm[x]), oth, j: mm.idx, market: false, states: mm.states, region: mm.region }, false));
    }
    return out;
  }

  function crossBlock(m, c, j) { return withCoverage(crossBlockRaw(m, c, j)); }

  // ---------- regional insight (metros only) ----------
  // One text per U.S. Census Region, shared by every metro report in that region. Each statement
  // compares the region's median metro score with the median across all 387 metros, using the
  // index's 10-100 indicator scale (a higher score is always better) and the published
  // sub-category and pillar scores.
  const REGIONAL_INSIGHTS = {
    "Northeast": [
      "The Northeast includes 49 of the 387 scored metros, and its median national rank is 195. Its median pillar scores are 54.9 for Economic Foundations, 47.7 for Economic Agents, and 53.0 for Desired Outcomes, compared with 59.2, 44.0, and 51.4 across all metros.",
      "The region's clearest strength is Livability & Safety, where its median sub-category score is 71.7, against 62.7 nationally. Within it, the Northeast has the best regional median on the violent crime rate (91.2, against 69.8), on the share of days with good air quality (77.4, against 65.7), and on healthcare practitioners per 1,000 residents (67.7, against 51.7). Human Capital is also strong, at 62.1 against 54.6: the prime-age labor force rate scores 75.0 against 60.4, and the share of young adults aged 25 to 34 with a bachelor's degree or higher scores 58.8 against 44.6. In Desired Outcomes, Economic Inclusion stands at 70.3 against 61.0, led by adult health insurance coverage at 90.9 against 71.0, and Affluence & Income stands at 53.5 against 44.6, with median household income at 59.5 against 42.5.",
      "The region's main weakness is Economic Foundations, and within it Business Tax & Cost, with a median of 39.3 against 71.6 nationally. The state tax competitiveness rank scores 18.0 against 58.0, the state and local tax burden scores 36.1 against 78.1, and household energy burden scores 35.1 against 57.6. Growth & Momentum is the other clear weakness, at 33.4 against 42.9: 5-year employment growth scores 30.0 against 49.1, and 5-year real GDP growth scores 25.2 against 44.3. Within Entrepreneurship & Innovation, which is close to the national median overall at 31.9 against 30.7, the new firm entry rate is weaker, at 27.2 against 47.3, while Inc. 5000 firms per million residents are stronger, at 41.8 against 31.2."
    ],
    "Midwest": [
      "The Midwest includes 94 of the 387 scored metros and has the best median national rank of the four Census Regions, 142. Only one Midwest metro (Mansfield, OH, at #363) is among the 25 lowest-ranked metros nationally. Its median pillar scores are 63.1 for Economic Foundations, 48.1 for Economic Agents, and 51.3 for Desired Outcomes, compared with 59.2, 44.0, and 51.4 across all metros.",
      "Economic Foundations is the region's strongest pillar relative to the nation. Within Business Tax & Cost, regional price parity scores 77.3 against 69.1 nationally, and the state tax competitiveness rank scores 68.0 against 58.0. Infrastructure & Mobility stands at 49.6 against 46.7, with mean commute time at 78.1 against 61.3, and Livability & Safety stands at 67.0 against 62.7, led by the housing cost-burdened share at 85.0 against 66.5. In Economic Agents, Human Capital stands at 64.0 against 54.6, with the prime-age labor force rate at 80.1 against 60.4 and the unemployment rate at 78.4 against 62.4, and Regional Productivity stands at 53.5 against 45.3, with the private industry share of GDP at 86.3 against 79.2. Economic Inclusion stands at 69.4 against 61.0, with the Gini inequality index at 65.5 against 54.3 and adult health insurance coverage at 85.0 against 71.0.",
      "The region's main weakness is Growth & Momentum, at 35.7 against 42.9: 5-year population growth scores 30.1 against 39.4, net domestic migration scores 37.4 against 42.6, 5-year employment growth scores 35.8 against 49.1, and 5-year real GDP growth scores 36.3 against 44.3. Entrepreneurship & Innovation is slightly below the national median, at 28.8 against 30.7. Within it, the new firm entry rate scores 31.9 against 47.3 and Inc. 5000 firms per million residents score 26.0 against 31.2, while utility patents per 10,000 residents are stronger, at 28.2 against 20.4. Within Affluence & Income, which is close to the national median overall, 5-year private wage growth scores 40.8 against 48.2."
    ],
    "South": [
      "The South includes 157 of the 387 scored metros, the most of the four Census Regions. Its median national rank is 233, and 14 of the 25 lowest-ranked metros nationally are in the South; 13 of those 14 are small metros. Its median pillar scores are 59.6 for Economic Foundations, 38.3 for Economic Agents, and 47.0 for Desired Outcomes, compared with 59.2, 44.0, and 51.4 across all metros.",
      "The region's strengths are Business Tax & Cost and Growth & Momentum. Business Tax & Cost has a median of 78.3, against 71.6 nationally: the state and local tax burden scores 91.6 against 78.1, industrial and power costs score 93.6 against 89.8, and regional price parity scores 76.1 against 69.1. Growth & Momentum stands at 54.3 against 42.9, with 5-year employment growth at 59.9 against 49.1, 5-year population growth at 49.4 against 39.4, net domestic migration at 52.7 against 42.6, and 5-year real GDP growth at 52.0 against 44.3. Within Entrepreneurship & Innovation, the new firm entry rate is also above the national median, at 51.1 against 47.3.",
      "Economic Agents is the region's weakest pillar, at 38.3 against 44.0. Human Capital stands at 46.6 against 54.6: the prime-age labor force rate scores 49.1 against 60.4, the share of adults 25 and older with a bachelor's degree or higher scores 35.0 against 43.8, and the share of young adults aged 25 to 34 with a bachelor's degree or higher scores 35.1 against 44.6. Regional Productivity stands at 42.1 against 45.3, with real GDP per capita at 34.4 against 41.1 and the STEM workforce share at 30.9 against 41.4, and within Entrepreneurship & Innovation, utility patents per 10,000 residents score 15.1 against 20.4. In Desired Outcomes, Affluence & Income stands at 35.6 against 44.6, with median household income at 31.2 against 42.5, and Economic Inclusion stands at 48.5 against 61.0, with adult health insurance coverage at 43.9 against 71.0. Infrastructure & Mobility is also below the national median, at 41.8 against 46.7, with the broadband subscription rate at 51.1 against 61.3. Results also differ by metro size: the South's 22 large metros have a median national rank of 72.5, while its 73 small metros have a median national rank of 291."
    ],
    "West": [
      "The West includes 87 of the 387 scored metros, and its median national rank is 188. Its median pillar scores are 55.3 for Economic Foundations, 45.4 for Economic Agents, and 55.9 for Desired Outcomes, compared with 59.2, 44.0, and 51.4 across all metros. The region appears at both ends of the ranking: all 8 Western metros in the top 25 are outside California, while 8 of the 9 Western metros in the bottom 25 are in California. California's 25 metros have a median national rank of 301 and a median Economic Foundations score of 36.5, compared with 58.0 for the 62 Western metros outside California.",
      "Desired Outcomes is the region's strongest pillar relative to the nation. Affluence & Income stands at 55.2 against 44.6 nationally, with median household income at 58.9 against 42.5 and 5-year private wage growth at 58.7 against 48.2. Growth & Momentum stands at 48.9 against 42.9, with 5-year employment growth at 62.3 against 49.1, and Economic Inclusion stands at 65.4 against 61.0, with the regional poverty rate at 73.4 against 64.7. Entrepreneurship & Innovation stands at 36.8 against 30.7, led by the new firm entry rate at 66.4 against 47.3. Within Infrastructure & Mobility, the broadband subscription rate scores 79.6 against 61.3.",
      "Economic Foundations is the region's weakest pillar relative to the nation, at 55.3 against 59.2. Business Tax & Cost stands at 62.0 against 71.6, with regional price parity at 38.5 against 69.1 and the state tax competitiveness rank at 34.0 against 58.0, partially offset by a lower household energy burden (81.1 against 57.6). Livability & Safety stands at 52.2 against 62.7, with the housing cost-burdened share at 40.7 against 66.5 and healthcare practitioners per 1,000 residents at 41.0 against 51.7. These gaps are much wider in California, whose median scores are 26.6 for Business Tax & Cost and 31.7 for Livability & Safety."
    ]
  };
  const REGIONAL_NOTE = "Each figure is the median score of the metros in the region, compared with the median across all 387 metros, on the index's 10\u2013100 scale, where a higher score is better.";
  function regionalBlock(m, c) {
    if (c.market) return null;
    const paras = REGIONAL_INSIGHTS[m.region];
    if (!paras) return null;
    return { title: "Regional Insight: " + m.region, region: m.region, paras: paras.slice(), note: REGIONAL_NOTE };
  }

  // ---------- assemble ----------
  function compute(m) {
    const c = cohort();
    const j = c.idxOf[m.name];
    const rows = indicatorRows(c, j);
    const res = { market: c.market, name: m.name, summary: summaryText(m, c, j), strongest: [], weakest: [], endsNote: "", incpe: "", scarcity: null, peers: null, cross: null };
    const unit = c.market ? "market" : "metro";
    if (rows.length >= 4) {
      const ends = pickEnds(rows);
      res.strongest = ends.strongest.map(itemText);
      res.weakest = ends.weakest.map(itemText);
      res.strongTitle = Math.max(...ends.strongest.map(x => x.s)) >= 75 ? "Strongest indicators" : "Highest-scoring indicators";
      res.weakTitle = Math.min(...ends.weakest.map(x => x.s)) <= 40 ? "Weakest indicators" : "Lowest-scoring indicators";
      res.endsNote = `Chosen from the ${rows.length} indicators with a value for this ${unit}, using each indicator's score on the index's 10\u2013100 scale; ties are ordered by national rank. Missing indicators are excluded.`;
    } else if (rows.length) {
      res.endsNote = `Only ${rows.length} indicator${rows.length === 1 ? " has" : "s have"} a value for this ${unit}, too few to separate strongest and weakest indicators.`;
      res.available = rows.map(itemText);
    } else {
      res.endsNote = `No indicator has a value for this ${unit}.`;
    }
    res.incpe = incPeSentence(m, c, j);
    res.scarcity = scarcityBlock(m, c, j);
    if (m.cbi !== null) res.peers = peersBlock(m, c);
    res.cross = crossBlock(m, c, j);
    res.regional = regionalBlock(m, c);
    return res;
  }

  // ---------- render ----------
  function linkBtn(market, name) {
    return `<button type="button" class="ins-link" onclick="openCrossLink('${market ? "market" : "metro"}', '${name.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}')">${esc(name)}</button>`;
  }
  function renderHtml(r) {
    const items = arr => `<ul class="ins-list">${arr.map(x => `<li><span class="ins-ind">${esc(x.name)}</span><span class="ins-val">${esc(x.value)}</span><span class="ins-rank">${esc(x.rank)}</span></li>`).join("")}</ul>`;
    let h = `<section class="bg-white border border-accel-border p-6" id="profileInsights" aria-labelledby="profileInsightsTitle">
      <h2 id="profileInsightsTitle" class="font-serif text-xl font-bold text-accel-navy mb-3">Insights</h2>
      <div class="ins-summary" data-ins="summary">${r.summary.map(s => `<p>${esc(s)}</p>`).join("")}</div>`;
    if (r.strongest.length || r.weakest.length) {
      h += `<div class="ins-ends">
        <div data-ins="strongest"><h3 class="ins-h3">${esc(r.strongTitle)}</h3>${items(r.strongest)}</div>
        <div data-ins="weakest"><h3 class="ins-h3">${esc(r.weakTitle)}</h3>${items(r.weakest)}</div>
      </div>`;
    } else if (r.available) {
      h += `<div data-ins="available"><h3 class="ins-h3">Available indicators</h3>${items(r.available)}</div>`;
    }
    h += `<p class="ins-note" data-ins="endsnote">${esc(r.endsNote)}</p>`;
    if (r.regional) {
      h += `<div class="ins-block ins-regional" data-ins="regional"><h3 class="ins-h3">${esc(r.regional.title)}</h3>${r.regional.paras.map(x => `<p>${esc(x)}</p>`).join("")}<p class="ins-note">${esc(r.regional.note)}</p></div>`;
    }
    if (r.incpe || r.scarcity) {
      h += `<div class="ins-block" data-ins="incpe"><h3 class="ins-h3">Inc. 5000 Firms and Private Equity</h3>`;
      if (r.incpe) h += `<p>${esc(r.incpe)}</p>`;
      if (r.scarcity) h += r.scarcity.text.map((t, i) => `<p class="${i ? "ins-illus" : "ins-scarce"}">${esc(t)}</p>`).join("");
      h += `</div>`;
    }
    if (r.peers) {
      const p = r.peers;
      h += `<div class="ins-block" data-ins="peers"><h3 class="ins-h3">Peer Comparison</h3><p class="ins-why">${esc(p.why)}</p>
        <div class="ins-tablewrap"><table class="ins-table"><thead><tr>${p.head.map((x, i) => `<th scope="col" class="${i ? "num" : ""}">${esc(x)}</th>`).join("")}</tr></thead><tbody>
        ${p.rows.map(row => `<tr class="${row.self ? "self" : ""}">${row.cells.map((x, i) => i === 0 ? `<th scope="row">${row.self ? esc(x) : linkBtn(r.market, x)}</th>` : `<td class="num">${esc(x)}</td>`).join("")}</tr>`).join("")}
        </tbody></table></div>
        ${p.notes.map(n => `<p>${esc(n)}</p>`).join("")}</div>`;
    }
    if (r.cross) {
      h += `<div class="ins-block" data-ins="cross"><h3 class="ins-h3">${esc(r.cross.title)}</h3>${r.cross.paras.map(x => `<p>${esc(x)}</p>`).join("")}</div>`;
    }
    h += `</section>`;
    return h;
  }

  const CSS = `
    #profileInsights p { font-size: 0.9375rem; line-height: 1.6; color: #1B1B1B; margin: 0 0 0.5rem; max-width: 72ch; }
    #profileInsights .ins-summary p:first-child { font-size: 1.0625rem; }
    #profileInsights .ins-h3 { font-size: 0.9375rem; font-weight: 700; color: #00072E; margin: 0 0 0.5rem; }
    #profileInsights .ins-ends { display: grid; grid-template-columns: 1fr; gap: 16px; margin-top: 16px; }
    @media (min-width: 768px) { #profileInsights .ins-ends { grid-template-columns: 1fr 1fr; } }
    #profileInsights .ins-ends > div, #profileInsights [data-ins="available"] { border: 1px solid #D5DCEA; border-radius: 8px; padding: 14px 16px; background: #FFFFFF; }
    #profileInsights [data-ins="available"] { margin-top: 16px; }
    #profileInsights .ins-ends > div[data-ins="strongest"] { border-top: 3px solid #0163FD; }
    #profileInsights .ins-ends > div[data-ins="weakest"] { border-top: 3px solid #2F5597; }
    #profileInsights .ins-list { list-style: none; margin: 0; padding: 0; }
    #profileInsights .ins-list li { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; padding: 7px 0; border-bottom: 1px solid #EEF1F8; font-size: 0.9375rem; }
    #profileInsights .ins-list li:last-child { border-bottom: 0; }
    #profileInsights .ins-ind { color: #1B1B1B; grid-column: 1; }
    #profileInsights .ins-val { color: #00072E; font-weight: 600; grid-column: 2; text-align: right; font-variant-numeric: tabular-nums; }
    #profileInsights .ins-rank { color: #5E5E5E; grid-column: 1 / span 2; font-size: 0.8125rem; font-variant-numeric: tabular-nums; }
    #profileInsights .ins-note { font-size: 0.8125rem !important; color: #5E5E5E !important; margin-top: 8px !important; }
    #profileInsights .ins-regional p + p { margin-top: 0.5rem; }
    #profileInsights .ins-block { margin-top: 20px; padding-top: 16px; border-top: 1px solid #D5DCEA; }
    #profileInsights .ins-why { color: #5E5E5E !important; }
    #profileInsights .ins-illus { color: #5E5E5E !important; font-size: 0.875rem !important; }
    #profileInsights .ins-tablewrap { overflow-x: auto; margin: 8px 0 10px; }
    #profileInsights .ins-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; font-variant-numeric: tabular-nums; }
    #profileInsights .ins-table th, #profileInsights .ins-table td { padding: 8px 10px; border-bottom: 1px solid #D5DCEA; text-align: left; white-space: nowrap; }
    #profileInsights .ins-table th.num, #profileInsights .ins-table td.num { text-align: right; }
    #profileInsights .ins-table thead th { color: #2F5597; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.04em; }
    #profileInsights .ins-table tbody th { font-weight: 500; color: #1B1B1B; white-space: normal; min-width: 160px; }
    #profileInsights .ins-table tr.self th, #profileInsights .ins-table tr.self td { background: #F2F6FF; font-weight: 700; color: #00072E; }
    #profileInsights .ins-link { color: #0163FD; font-weight: 600; text-align: left; background: none; border: 0; padding: 4px 0; min-height: 32px; cursor: pointer; }
    #profileInsights .ins-link:hover { text-decoration: underline; }
    #profileInsights .ins-link:focus-visible { outline: 3px solid #00072E; outline-offset: 2px; }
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
