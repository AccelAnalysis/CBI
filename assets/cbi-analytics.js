/* Accel Analysis — Regional CBI GA4 Analytics (G-Y0934EF6VT)
   Privacy-safe engagement tracking for cbi.accelanalysis.com.
   Never sends names, emails, or personal contact fields to Google Analytics. */
(function () {
  "use strict";
  const GA_ID = "G-Y0934EF6VT";

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;

  const s = document.createElement("script");
  s.async = true;
  s.src = "https://www.googletagmanager.com/gtag/js?id=" + GA_ID;
  document.head.appendChild(s);

  gtag("js", new Date());
  gtag("config", GA_ID, { send_page_view: true });

  function track(eventName, params) {
    try { gtag("event", eventName, params || {}); } catch (e) {}
  }
  window.cbiTrack = track;

  // Track hash-based profile & section views on the main CBI SPA
  let lastHash = location.hash || "";
  window.addEventListener("hashchange", function () {
    const h = location.hash || "";
    if (h === lastHash) return;
    lastHash = h;
    const path = location.pathname + h;
    setTimeout(function () {
      track("page_view", {
        page_path: path,
        page_title: document.title,
        page_location: location.href
      });
    }, 60);
  });

  // Track metro/Market perspective toggle, Energy Insights map interactions, and clicks
  document.addEventListener("click", function (e) {
    const persp = e.target.closest("[data-perspective]");
    if (persp) {
      track("perspective_change", { perspective: persp.getAttribute("data-perspective") });
      return;
    }
    const lv = e.target.closest("[data-em-level]");
    if (lv) {
      track("energy_map_interaction", { interaction_type: "level", value: lv.getAttribute("data-em-level") });
      return;
    }
    const mt = e.target.closest("[data-em-metric]");
    if (mt) {
      track("energy_map_interaction", { interaction_type: "metric", value: mt.getAttribute("data-em-metric") });
      return;
    }
    const md = e.target.closest("[data-em-mode]");
    if (md) {
      track("energy_map_interaction", { interaction_type: "mode", value: md.getAttribute("data-em-mode") });
      return;
    }
    const qs = e.target.closest("[data-quick-state]");
    if (qs) {
      track("energy_map_interaction", { interaction_type: "state_drill", value: qs.getAttribute("data-quick-state") });
      return;
    }
    if (e.target.closest("#energyTransitionBtn")) {
      track("energy_map_interaction", { interaction_type: "transition", value: "states_markets_toggle" });
    }
  });

  // Track CBI map interactions (controls, selections) and the remaining Energy Insights map controls.
  // Only control values and area IDs/levels are sent; no names, emails, or typed search text.
  const perspective = function () {
    try { return typeof isMarketView === "function" && isMarketView() ? "market" : "metro"; } catch (e) { return "metro"; }
  };
  document.addEventListener("click", function (e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const inMap = t.closest("#cbiMapSection");
    if (inMap) {
      const m = t.closest("#cbiMapMeasure [data-measure]");
      if (m) return track("cbi_map_interaction", { interaction_type: "color_by", value: m.getAttribute("data-measure"), perspective: perspective() });
      const md = t.closest("#cbiMapMode [data-mode]");
      if (md) return track("cbi_map_interaction", { interaction_type: "view", value: md.getAttribute("data-mode"), perspective: perspective() });
      const h = t.closest("#cbiMapHeight [data-height]");
      if (h) return track("cbi_map_interaction", { interaction_type: "height_by", value: h.getAttribute("data-height"), perspective: perspective() });
      const area = t.closest("#cbiMap2d path[data-id]");
      if (area) return track("cbi_map_interaction", { interaction_type: "select_area", value: area.getAttribute("data-id"), perspective: perspective() });
      const pick = t.closest("#cbiMapCard [data-peer], #cbiMapCard [data-pick], #cbiMapFindResults [role=option], #cbiMapFindResults [data-id]");
      if (pick) return track("cbi_map_interaction", { interaction_type: pick.hasAttribute("data-peer") ? "select_peer" : "select_from_list", value: pick.getAttribute("data-peer") || pick.getAttribute("data-pick") || pick.getAttribute("data-id") || "", perspective: perspective() });
      const opt = t.closest("#cbiMapOptionsBtn");
      if (opt) return track("cbi_map_interaction", { interaction_type: "options", value: opt.getAttribute("aria-expanded") === "true" ? "close" : "open", perspective: perspective() });
    }
    const eArea = t.closest("#energyMapStage path[data-id], #energyMapStage canvas");
    if (eArea) {
      const lvl = document.querySelector('[data-em-level][aria-pressed="true"]');
      return track("energy_map_interaction", { interaction_type: eArea.tagName.toLowerCase() === "canvas" ? "select_area_3d" : "select_area", value: eArea.getAttribute("data-id") || "", level: lvl ? lvl.getAttribute("data-em-level") : "" });
    }
    const ePick = t.closest("[data-pick-mkt]");
    if (ePick) return track("energy_map_interaction", { interaction_type: "select_market", value: ePick.getAttribute("data-pick-mkt") });
  });
  document.addEventListener("change", function (e) {
    const t = e.target;
    if (!t) return;
    if (t.id === "cbiMapBand") track("cbi_map_interaction", { interaction_type: "show", value: t.value, perspective: perspective() });
    else if (t.id === "cbiMapRegion") track("cbi_map_interaction", { interaction_type: "focus_region", value: t.value, perspective: perspective() });
    else if (t.id === "energyBandSelect") track("energy_map_interaction", { interaction_type: "show", value: t.value });
    else if (t.id === "energyRegionSelect") track("energy_map_interaction", { interaction_type: "region", value: t.value });
  });
  // Keyboard selection in the CBI Find results and Enter in the Energy Insights search.
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || !e.target) return;
    if (e.target.id === "cbiMapFind") track("cbi_map_interaction", { interaction_type: "find", perspective: perspective() });
    else if (e.target.id === "energyMapSearch") track("energy_map_interaction", { interaction_type: "find" });
  });

  // Track state dropdown drill-downs on Energy Insights
  document.addEventListener("change", function (e) {
    if (e.target && e.target.id === "energyStateSelect" && e.target.value) {
      track("energy_map_interaction", { interaction_type: "state_drill", value: e.target.value });
    }
  });
})();
