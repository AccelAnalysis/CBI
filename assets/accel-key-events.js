/* Accel ecosystem — unified GA4 key events (G.2).
   <script src=".../accel-key-events.js" data-site="accel_workspace" defer></script>
   Sends only the unified key events below, through the page's existing window.gtag / dataLayer.
   Never sends form text, names, emails, phone numbers, tokens or claim codes.
     bubble_open          support / help bubble opened
     demo_request         demo request completed (Workspace demo form; DigitalDisplays "Start free")
     publish_inquiry      publishing inquiry prepared on /publish/
     book_preorder        pre-order placed in the bag, or pre-order checkout started
     partner_claim        EDO partner account claimed (dispatched by the claim page as "accel:partner_claim")
     early_access_signup  Hi Coworking membership inquiry completed
   Also reports qr_scan once per landing when utm_medium is print_qr or partner_qr. */
(function () {
  "use strict";
  if (window.__accelKeyEvents) return;
  window.__accelKeyEvents = true;

  var script = document.currentScript || (function () {
    var all = document.querySelectorAll('script[src*="accel-key-events"]');
    return all[all.length - 1] || null;
  })();
  var SITE = (script && script.getAttribute("data-site")) || "unknown";

  function send(name, params) {
    try {
      params = params || {};
      params.source_site = SITE;
      params.page_path = location.pathname;
      if (typeof window.gtag === "function") {
        window.gtag("event", name, params);
      } else {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push(["event", name, params]);
      }
    } catch (e) {}
  }
  window.accelKeyEvent = send;

  // ---- QR landings ----
  try {
    var q = new URLSearchParams(location.search);
    var medium = (q.get("utm_medium") || "").toLowerCase();
    if (medium === "print_qr" || medium === "partner_qr") {
      var key = "accel_qr_scan:" + location.pathname + location.search;
      var seen = false;
      try { seen = sessionStorage.getItem(key) === "1"; sessionStorage.setItem(key, "1"); } catch (e) {}
      if (!seen) {
        var src = (q.get("utm_source") || "").slice(0, 100);
        var content = (q.get("utm_content") || "").slice(0, 100);
        var safe = /^[a-z0-9_.+\-]*$/i;
        send("qr_scan", {
          qr_medium: medium,
          qr_source: safe.test(src) ? src : "",
          qr_content: safe.test(content) ? content : ""
        });
      }
    }
  } catch (e) {}

  // ---- bubble_open ----
  var BUBBLE = '[data-testid="accel-support-bubble"], [data-testid="support-bubble"], button.accel-support-bubble, button.support-bubble';
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var btn = t.closest(BUBBLE);
    if (!btn) return;
    // Fire only when this click opens the bubble (it is closed before the click).
    if (btn.getAttribute("aria-expanded") === "false") send("bubble_open", {});
  }, true);

  // ---- demo_request: Accel Workspace demo form (prepares the request after validation) ----
  if (SITE === "accel_workspace") {
    document.addEventListener("submit", function (e) {
      var form = e.target;
      if (!form || form.id !== "b2b-demo-form") return;
      setTimeout(function () {
        var status = document.getElementById("b2b-demo-status");
        if (status && /Request prepared/i.test(status.textContent || "")) {
          send("demo_request", { form_id: "b2b_demo_form" });
        }
      }, 0);
    }, true);
  }

  // ---- demo_request: DigitalDisplays "Start free" (goes to onboarding) ----
  if (SITE === "accel_digitaldisplays") {
    document.addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var a = t.closest('a[href="/onboarding"], a[href^="/onboarding?"]');
      if (a) send("demo_request", { cta_name: "start_free" });
    }, true);
  }

  // ---- publish_inquiry: /publish/ inquiry form shows its confirmation after validation ----
  if (SITE === "accel_publishing") {
    document.addEventListener("submit", function (e) {
      var form = e.target;
      if (!form || !form.closest || !form.closest("#inquiry")) return;
      setTimeout(function () {
        if (form.hidden) send("publish_inquiry", { form_id: "publish-inquiry" });
      }, 0);
    }, true);

    // ---- book_preorder ----
    var BAG_KEY = "accelPublishingBag.v1";
    function bagHasPreorder() {
      try {
        var bag = JSON.parse(localStorage.getItem(BAG_KEY) || "[]");
        return Array.isArray(bag) && bag.some(function (l) { return l && l.kind === "preorder"; });
      } catch (e) { return false; }
    }
    document.addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var add = t.closest("[data-preorder], [data-preorder-add]");
      if (add) {
        send("book_preorder", { preorder_step: "add_to_bag", book_id: String(add.getAttribute("data-preorder") || add.getAttribute("data-preorder-add") || "").slice(0, 60) });
        return;
      }
      var checkout = t.closest('[data-bag-action="checkout"]');
      if (checkout && !checkout.disabled && bagHasPreorder()) {
        send("book_preorder", { preorder_step: "checkout_started" });
      }
    }, true);
    try {
      if (new URLSearchParams(location.search).get("preorder") === "success") {
        send("book_preorder", { preorder_step: "confirmed" });
      }
    } catch (e) {}
  }

  // ---- early_access_signup: Hi Coworking membership inquiry confirmation ----
  if (SITE === "hi_coworking") {
    document.addEventListener("submit", function (e) {
      var form = e.target;
      if (!form || !form.getAttribute || form.getAttribute("data-confirm") !== "membership-confirm") return;
      setTimeout(function () {
        var panel = document.getElementById("membership-confirm");
        if (panel && !panel.hidden) send("early_access_signup", { form_id: "membership-inquiry" });
      }, 0);
    }, true);
  }

  // ---- partner_claim: dispatched by the Marketplace claim page after a successful claim ----
  window.addEventListener("accel:partner_claim", function () {
    send("partner_claim", {});
  });
})();
