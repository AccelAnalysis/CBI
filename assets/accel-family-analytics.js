/* Accel Analysis brand family — GA4 engagement tracking.
   <script src=".../accel-family-analytics.js" data-site="accel_analysis" data-ga-id="G-XXXX" defer></script>
     data-ga-id present  -> this file loads gtag.js and sends exactly one sanitized page_view per load
                            (plus one per SPA route change when data-spa="true").
     data-ga-id absent   -> the site already runs its own GA4 tag; this file only adds engagement events
                            through the existing window.gtag and never sends a page_view.
   Privacy: page addresses keep only utm_* and ref query values; referrers drop their query string;
   events carry site names and public link addresses only (never emails, tokens, invite codes or form text). */
(function () {
  "use strict";
  if (window.__accelFamilyAnalytics) return;
  window.__accelFamilyAnalytics = true;

  var script = document.currentScript || (function () {
    var all = document.querySelectorAll('script[src*="accel-family-analytics"]');
    return all[all.length - 1] || null;
  })();
  var SITE = (script && script.getAttribute("data-site")) || "unknown";
  var GA_ID = (script && script.getAttribute("data-ga-id")) || "";
  var SPA = !!(script && script.getAttribute("data-spa") === "true");
  var OWNS_TAG = /^G-[A-Z0-9]{6,14}$/.test(GA_ID);

  var FAMILY = {
    "accelanalysis.com": "accel_analysis",
    "www.accelanalysis.com": "accel_analysis",
    "cbi.accelanalysis.com": "cbi",
    "workspace.accelanalysis.com": "accel_workspace",
    "hi-coworking.com": "hi_coworking",
    "www.hi-coworking.com": "hi_coworking",
    "displays.accelanalysis.com": "accel_digitaldisplays",
    "rfx.accelanalysis.com": "accel_marketplace",
    "publishing.accelanalysis.com": "accel_publishing"
  };

  // Hi Coworking team screens are not visitor traffic (same rule as its AnalyticsTracker).
  var EXCLUDED = SITE === "hi_coworking" ? ["/admin", "/staff", "/kiosk", "/booth"] : [];
  function excluded(path) {
    for (var i = 0; i < EXCLUDED.length; i++) {
      if (path === EXCLUDED[i] || path.indexOf(EXCLUDED[i] + "/") === 0) return true;
    }
    return false;
  }

  var SAFE_VALUE = /^[A-Za-z0-9 _.+\-%]{1,100}$/;
  function safeQuery(search) {
    var kept = [];
    try {
      var src = new URLSearchParams(search || "");
      src.forEach(function (value, key) {
        var k = key.toLowerCase();
        if ((k.indexOf("utm_") === 0 || k === "ref") && SAFE_VALUE.test(value)) {
          kept.push(encodeURIComponent(key) + "=" + encodeURIComponent(value));
        }
      });
    } catch (e) {}
    return kept.length ? "?" + kept.join("&") : "";
  }
  function safeLocation() {
    return location.origin + location.pathname + safeQuery(location.search);
  }
  function safeReferrer() {
    if (!document.referrer) return "";
    try {
      var r = new URL(document.referrer);
      return r.origin + r.pathname;
    } catch (e) { return ""; }
  }
  function safePath() {
    return location.pathname + safeQuery(location.search);
  }


  // ---- Collect guard (sites where this file owns the tag) ----
  // The GA4 stream also sends its own automatic page_view built from the raw address (query string included),
  // and page code cannot switch that off. Drop that automatic page_view (this file sends the sanitized one),
  // and strip every other collect request's page address / referrer down to utm_* and ref.
  var COLLECT = /^https:\/\/([a-z0-9-]+\.)*(google-analytics\.com|analytics\.google\.com)\/g\/collect(\?|$)/i;
  function cleanUrl(raw, keepQuery) {
    try {
      var u = new URL(raw, location.href);
      return u.origin + u.pathname + (keepQuery ? safeQuery(u.search) : "");
    } catch (e) { return raw; }
  }
  /** Returns false for the stream's automatic page_view, which is dropped. */
  function cleanParams(p) {
    if (p.get("en") === "page_view" && !p.has("ep.site_name")) return false;
    if (p.has("dl")) p.set("dl", cleanUrl(p.get("dl"), true));
    if (p.has("dr") && p.get("dr")) p.set("dr", cleanUrl(p.get("dr"), false));
    return true;
  }
  /** Returns {url, body} sanitized, or null to drop the request. */
  function sanitizeCollect(rawUrl, body) {
    var u;
    try { u = new URL(rawUrl); } catch (e) { return { url: rawUrl, body: body }; }
    var lines = typeof body === "string" && body.length ? body.split(/\r?\n/).filter(Boolean) : [];
    var kept = [];
    for (var i = 0; i < lines.length; i++) {
      var lp = new URLSearchParams(lines[i]);
      if ((QUERY_ONLY ? cleanParamsQueryOnly(lp) : cleanParams(lp))) kept.push(lp.toString());
    }
    var queryDropped = false;
    if (u.searchParams.has("en")) {
      if (!(QUERY_ONLY ? cleanParamsQueryOnly(u.searchParams) : cleanParams(u.searchParams))) queryDropped = true;
      u.search = u.searchParams.toString();
    }
    if (queryDropped && !kept.length) return null;
    if (lines.length && !kept.length && !u.searchParams.has("en")) return null;
    return { url: u.toString(), body: lines.length ? kept.join("\r\n") : body };
  }
  // Sites that already run their own GA4 tag: keep that tag and its page views exactly as they are,
  // and only strip query values other than utm_* and ref from page addresses and referrers.
  var QUERY_ONLY = false;
  function cleanParamsQueryOnly(p) {
    if (p.has("dl")) p.set("dl", cleanUrl(p.get("dl"), true));
    if (p.has("dr") && p.get("dr")) p.set("dr", cleanUrl(p.get("dr"), false));
    return true;
  }
  function installGuard() {
    var nativeFetch = window.fetch;
    if (typeof nativeFetch === "function") {
      window.fetch = function (input, init) {
        var url = typeof input === "string" ? input : input instanceof URL ? input.href : input && input.url;
        if (!url || !COLLECT.test(url)) return nativeFetch.apply(this, arguments);
        var self = this;
        var send = function (body) {
          var res = sanitizeCollect(url, typeof body === "string" ? body : undefined);
          if (!res) return Promise.resolve(new Response(null, { status: 204 }));
          if (typeof input === "string" || input instanceof URL) {
            return nativeFetch.call(self, res.url, res.body === undefined ? init : Object.assign({}, init, { body: res.body }));
          }
          return nativeFetch.call(self, new Request(res.url, input), res.body === undefined ? init : Object.assign({}, init, { body: res.body }));
        };
        var body = init && init.body;
        if (body === undefined && typeof Request !== "undefined" && input instanceof Request) {
          return input.clone().text().then(send, function () { return nativeFetch.call(self, input, init); });
        }
        if (body instanceof Blob) return body.text().then(send);
        if (body !== undefined && body !== null && typeof body !== "string") return nativeFetch.apply(this, arguments);
        return send(body);
      };
    }
    var nativeBeacon = navigator.sendBeacon;
    if (typeof nativeBeacon === "function") {
      navigator.sendBeacon = function (url, data) {
        var text = String(url);
        if (!COLLECT.test(text)) return nativeBeacon.apply(this, arguments);
        var forward = function (body) {
          var res = sanitizeCollect(text, body);
          if (!res) return;
          nativeBeacon.call(navigator, res.url, res.body);
        };
        if (data instanceof Blob) { data.text().then(forward); return true; }
        if (data !== undefined && data !== null && typeof data !== "string") return nativeBeacon.apply(this, arguments);
        var res = sanitizeCollect(text, data == null ? undefined : data);
        if (!res) return true;
        return nativeBeacon.call(navigator, res.url, res.body);
      };
    }
  }

  // ---- Load gtag only on sites that have no GA4 tag yet ----
  if (OWNS_TAG) {
    installGuard();
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== "function") {
      window.gtag = function () { window.dataLayer.push(arguments); };
    }
    window.gtag("js", new Date());
    window.gtag("config", GA_ID, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      page_location: safeLocation(),
      page_referrer: safeReferrer()
    });
    var g = document.createElement("script");
    g.async = true;
    g.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(GA_ID);
    document.head.appendChild(g);
  }

  var lastPath = null;
  function pageView() {
    if (!OWNS_TAG || typeof window.gtag !== "function") return;
    if (excluded(location.pathname)) return;
    var key = location.pathname + location.search;
    if (key === lastPath) return;
    lastPath = key;
    window.gtag("event", "page_view", {
      page_location: safeLocation(),
      page_referrer: safeReferrer(),
      page_path: safePath(),
      page_title: document.title,
      site_name: SITE
    });
  }
  pageView();

  // Sites with their own tag that do not report route changes themselves (DigitalDisplays) opt in with data-spa="routes".
  var SPA_ROUTES_ONLY = !!(script && script.getAttribute("data-spa") === "routes");
  if (SPA_ROUTES_ONLY && !OWNS_TAG) {
    lastPath = location.pathname + location.search;
    var routeView = function () {
      setTimeout(function () {
        try {
          var key = location.pathname + location.search;
          if (key === lastPath) return;
          lastPath = key;
          if (excluded(location.pathname) || typeof window.gtag !== "function") return;
          window.gtag("event", "page_view", {
            page_location: safeLocation(),
            page_path: safePath(),
            page_title: document.title,
            site_name: SITE
          });
        } catch (e) {}
      }, 120);
    };
    ["pushState", "replaceState"].forEach(function (name) {
      var orig = history[name];
      if (typeof orig !== "function") return;
      history[name] = function () {
        var ret = orig.apply(this, arguments);
        routeView();
        return ret;
      };
    });
    window.addEventListener("popstate", routeView);
  }

  if (OWNS_TAG && SPA) {
    var fire = function () { setTimeout(pageView, 80); };
    ["pushState", "replaceState"].forEach(function (name) {
      var orig = history[name];
      if (typeof orig !== "function") return;
      history[name] = function () {
        var ret = orig.apply(this, arguments);
        fire();
        return ret;
      };
    });
    window.addEventListener("popstate", fire);
  }

  if (!OWNS_TAG && (SITE === "cbi" || SITE === "accel_digitaldisplays")) {
    QUERY_ONLY = true;
    installGuard();
  }

  // ---- Engagement events ----
  function send(name, params) {
    try {
      if (excluded(location.pathname)) return;
      params.source_site = SITE;
      if (typeof window.gtag === "function") {
        window.gtag("event", name, params);
      } else if (OWNS_TAG) {
        window.dataLayer.push(["event", name, params]);
      }
      // Existing-tag sites where gtag never loaded (opt-out, non-live host): send nothing.
    } catch (e) {}
  }

  function ctaName(el, href) {
    var explicit = el.getAttribute("data-cta");
    if (explicit && /^[a-z0-9_\-]{1,40}$/i.test(explicit)) return explicit.toLowerCase();
    var h = (href || "").toLowerCase();
    if (h.indexOf("bookings.cloud.microsoft") !== -1 || /\btour\b/.test(h)) return "tour";
    if (/checkout\.stripe\.com|buy\.stripe\.com/.test(h)) return "checkout";
    var path = h;
    try { path = new URL(href, location.href).pathname.toLowerCase(); } catch (e) {}
    if (/^\/(book|booking|reserve|reservations?)(\/|$)/.test(path)) return "book";
    if (/^\/(contact|contact-us)(\/|$)/.test(path)) return "contact";
    if (/^\/(sign-up|signup|register|get-started|start)(\/|$)/.test(path)) return "sign_up";
    if (/^\/(pricing|plans|memberships)(\/|$)/.test(path)) return "pricing";
    if (h.indexOf("mailto:") === 0) return "email_contact";
    if (h.indexOf("tel:") === 0) return "phone_contact";
    var text = (el.textContent || "").trim().toLowerCase();
    if (el.tagName === "BUTTON" || el.getAttribute("role") === "button" || /btn|button|cta/.test(el.className || "")) {
      if (/check ?out|buy now|purchase|pre-?order|order now/.test(text)) return "checkout";
      if (/book/.test(text)) return "book";
      if (/tour/.test(text)) return "tour";
      if (/preview|look inside|read sample/.test(text)) return "preview";
      if (/contact|get in touch|inquir/.test(text)) return "contact";
    }
    if (/preview|look inside/.test(text) && text.length < 30) return "preview";
    return "";
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var a = t.closest("a[href]");
    if (a) {
      var href = a.getAttribute("href") || "";
      var url = null;
      try { url = new URL(href, location.href); } catch (err) {}
      if (url && /^https?:$/.test(url.protocol)) {
        var target = FAMILY[url.hostname.toLowerCase()];
        if (target && target !== SITE) {
          send("brand_family_click", {
            target_site: target,
            link_url: url.origin + url.pathname,
            link_area: a.closest("footer, [role=contentinfo]") ? "footer" : "page"
          });
          return;
        }
      }
    }
    var el = a || t.closest("button, [role=button], [data-cta]");
    if (!el) return;
    var name = ctaName(el, a ? a.getAttribute("href") : "");
    if (!name) return;
    var params = { cta_name: name, page_path: safePath() };
    if (a) {
      try {
        var u = new URL(a.getAttribute("href") || "", location.href);
        if (/^https?:$/.test(u.protocol)) params.link_url = u.origin + u.pathname;
      } catch (err) {}
    }
    send("cta_click", params);
  }, true);
})();
