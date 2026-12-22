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

  // Track state dropdown drill-downs on Energy Insights
  document.addEventListener("change", function (e) {
    if (e.target && e.target.id === "energyStateSelect" && e.target.value) {
      track("energy_map_interaction", { interaction_type: "state_drill", value: e.target.value });
    }
  });
})();
