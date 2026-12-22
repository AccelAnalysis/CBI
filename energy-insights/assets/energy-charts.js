/* Accel Analysis — Energy Insights Charts (Chart.js 4)
   Pure energy data + published 2027.1 CBI relationships (zero 2027.2 ranking shifts). */
(function () {
  "use strict";

  const NAVY = "#00072E";
  const BLUE = "#0163FD";
  const WEB = "#2F5597";
  const CYAN = "#03C9FF";
  const GOLD = "#C89B2B";
  const SLATE = "#5E5E5E";
  const LINE = "#D5DCEA";

  let scatterF04Chart = null;
  let spreadChart = null;
  let corrChart = null;
  let compScatterChart = null;

  function init() {
    const D = window.CBI_ENERGY_DATA;
    if (!D || typeof Chart === "undefined") return;
    Chart.defaults.font.family = "'Open Sans', -apple-system, BlinkMacSystemFont, sans-serif";
    Chart.defaults.color = SLATE;

    // 1. F04 vs F13 Scatter (Markets vs Metros toggle)
    function renderF04Scatter(mode) {
      const ctx = document.getElementById("chartF04vsF13");
      if (!ctx) return;
      if (scatterF04Chart) scatterF04Chart.destroy();
      const datasets = [];
      if (mode === "markets") {
        const groups = [
          { key: "metro", label: "Metro Markets (n=342)", color: "rgba(1, 99, 253, 0.58)", border: BLUE },
          { key: "micropolitan", label: "Micropolitan Markets (n=201)", color: "rgba(47, 85, 151, 0.52)", border: WEB },
          { key: "rural/noncore", label: "Rural / Noncore Markets (n=173)", color: "rgba(0, 7, 46, 0.58)", border: NAVY }
        ];
        groups.forEach(g => {
          datasets.push({
            label: g.label,
            data: D.markets.filter(m => m.type === g.key && m.f04 != null && m.f13 != null && m.f13 <= 12).map(m => ({ x: m.f04, y: m.f13, name: m.name, state: m.state, cbi: m.cbi })),
            backgroundColor: g.color, borderColor: g.border, borderWidth: 0.7, pointRadius: 3.4, pointHoverRadius: 5.5
          });
        });
      } else {
        const regs = [
          { key: "West", color: "rgba(1, 99, 253, 0.62)", border: BLUE },
          { key: "Northeast", color: "rgba(0, 7, 46, 0.68)", border: NAVY },
          { key: "Midwest", color: "rgba(47, 85, 151, 0.58)", border: WEB },
          { key: "South", color: "rgba(200, 155, 43, 0.62)", border: GOLD }
        ];
        regs.forEach(rg => {
          datasets.push({
            label: rg.key + " Metros",
            data: D.metros.filter(m => m.region === rg.key && m.f04 != null && m.f13 != null).map(m => ({ x: m.f04, y: m.f13, name: m.name, cbi: m.cbi })),
            backgroundColor: rg.color, borderColor: rg.border, borderWidth: 0.7, pointRadius: 4, pointHoverRadius: 6
          });
        });
      }
      scatterF04Chart = new Chart(ctx, {
        type: "scatter",
        data: { datasets },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, padding: 12, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                label: c => {
                  const p = c.raw;
                  return p.name + ": " + p.x.toFixed(2) + "¢/kWh industrial, " + p.y.toFixed(2) + "% household burden" + (p.cbi != null ? " (2027.1 CBI " + p.cbi + ")" : "");
                }
              }
            }
          },
          scales: {
            x: { title: { display: true, text: "State Industrial Electricity Price (¢/kWh, EIA 2024)", color: NAVY, font: { weight: "600", size: 11 } }, grid: { color: "#EEF2FA" } },
            y: { title: { display: true, text: "Household Energy Burden (% Income, DOE LEAD 2022)", color: NAVY, font: { weight: "600", size: 11 } }, grid: { color: "#EEF2FA" }, min: 0 }
          }
        }
      });
    }

    // 2. Within-State Spread Bar Chart (Top 12 states by Market F13 spread)
    function renderSpreadChart() {
      const ctx = document.getElementById("chartWithinStateSpread");
      if (!ctx) return;
      const top12 = Object.values(D.states)
        .filter(s => s.abbr !== "PR" && s.marketCount >= 5 && s.spread > 0)
        .sort((a, b) => b.spread - a.spread)
        .slice(0, 12);
      spreadChart = new Chart(ctx, {
        type: "bar",
        data: {
          labels: top12.map(s => s.abbr + " (" + s.marketCount + " mkts)"),
          datasets: [
            { label: "Lowest-Burden Market (%)", data: top12.map(s => s.minF13), backgroundColor: "#9DBBE6", borderRadius: 3 },
            { label: "State Weighted Avg (%)", data: top12.map(s => s.f13), backgroundColor: BLUE, borderRadius: 3 },
            { label: "Highest-Burden Market (%)", data: top12.map(s => s.maxF13), backgroundColor: NAVY, borderRadius: 3 }
          ]
        },
        options: {
          indexAxis: "y",
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, padding: 12, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                afterBody: items => {
                  const s = top12[items[0].dataIndex];
                  return "Range: " + s.minName + " (" + s.minF13 + "%) to " + s.maxName + " (" + s.maxF13 + "%)\nSpread: " + s.spread.toFixed(2) + " pp | Anchor: " + s.anchorName + " (" + s.anchorShare + "% pop)";
                }
              }
            }
          },
          scales: {
            x: { title: { display: true, text: "Household Energy Burden (% of Household Income)", color: NAVY, font: { weight: "600", size: 11 } }, grid: { color: "#EEF2FA" } },
            y: { grid: { display: false }, ticks: { color: NAVY, font: { weight: "600", size: 11 } } }
          }
        }
      });
    }

    // 3. Competitiveness Correlations Chart (F13 vs F04 against published 2027.1 CBI)
    function renderCorrChart(mode) {
      const ctx = document.getElementById("chartCompetitivenessCorr");
      if (!ctx) return;
      if (corrChart) corrChart.destroy();
      const rows = D.corrTable;
      corrChart = new Chart(ctx, {
        type: "bar",
        data: {
          labels: rows.map(r => r.label),
          datasets: [
            {
              label: "Household Energy Burden (F13) vs. 2027.1 Score",
              data: rows.map(r => mode === "metros" ? r.metroF13 : r.mktF13),
              backgroundColor: BLUE, borderRadius: 3
            },
            {
              label: "Industrial Electricity Price (F04) vs. 2027.1 Score",
              data: rows.map(r => mode === "metros" ? r.metroF04 : r.mktF04),
              backgroundColor: "#9DBBE6", borderRadius: 3
            }
          ]
        },
        options: {
          indexAxis: "y",
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, padding: 12, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                label: c => c.dataset.label + ": r = " + (c.raw < 0 ? "−" : "+") + Math.abs(c.raw).toFixed(3)
              }
            }
          },
          scales: {
            x: {
              min: -0.9, max: 0.5,
              title: { display: true, text: "Pearson Correlation (r) with Published 2027.1 Score (negative = lower energy cost aligns with higher CBI)", color: NAVY, font: { weight: "600", size: 11 } },
              grid: { color: "#EEF2FA" }
            },
            y: { grid: { display: false }, ticks: { color: NAVY, font: { weight: "600", size: 11 } } }
          }
        }
      });
    }

    // 4. Household Energy Burden vs Published 2027.1 Composite CBI Scatter
    function renderCompScatter(mode) {
      const ctx = document.getElementById("chartBurdenVsCbi");
      if (!ctx) return;
      if (compScatterChart) compScatterChart.destroy();
      const pts = mode === "metros"
        ? D.metros.filter(m => m.f13 != null && m.cbi != null).map(m => ({ x: m.f13, y: m.cbi, name: m.name, f04: m.f04 }))
        : D.markets.filter(m => m.f13 != null && m.cbi != null && m.f13 <= 12).map(m => ({ x: m.f13, y: m.cbi, name: m.name, f04: m.f04, type: m.type }));
      compScatterChart = new Chart(ctx, {
        type: "scatter",
        data: {
          datasets: [{
            label: mode === "metros" ? "387 U.S. Metros (r = −0.532)" : "Scored U.S. Markets (r = −0.439)",
            data: pts,
            backgroundColor: "rgba(1, 99, 253, 0.52)", borderColor: NAVY, borderWidth: 0.6, pointRadius: mode === "metros" ? 3.8 : 3.1, pointHoverRadius: 5.5
          }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom", labels: { boxWidth: 10, padding: 12, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                label: c => {
                  const p = c.raw;
                  return p.name + ": " + p.x.toFixed(2) + "% energy burden, 2027.1 CBI " + p.y.toFixed(1) + (p.f04 != null ? " (Ind. rate " + p.f04.toFixed(2) + "¢)" : "");
                }
              }
            }
          },
          scales: {
            x: { title: { display: true, text: "Household Energy Burden (% Income, DOE LEAD 2022)", color: NAVY, font: { weight: "600", size: 11 } }, grid: { color: "#EEF2FA" }, min: 0.8 },
            y: { title: { display: true, text: "Published 2027.1 Composite CBI Score", color: NAVY, font: { weight: "600", size: 11 } }, grid: { color: "#EEF2FA" }, min: 20, max: 85 }
          }
        }
      });
    }

    // Bind toggles
    document.querySelectorAll("[data-scatter-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        const m = btn.getAttribute("data-scatter-mode");
        document.querySelectorAll("[data-scatter-mode]").forEach(b => {
          const on = b === btn;
          b.classList.toggle("bg-accel-navy", on); b.classList.toggle("text-white", on);
          b.classList.toggle("text-accel-ink", !on); b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        renderF04Scatter(m);
      });
    });

    document.querySelectorAll("[data-comp-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        const m = btn.getAttribute("data-comp-mode");
        document.querySelectorAll("[data-comp-mode]").forEach(b => {
          const on = b === btn;
          b.classList.toggle("bg-accel-navy", on); b.classList.toggle("text-white", on);
          b.classList.toggle("text-accel-ink", !on); b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        renderCorrChart(m);
        renderCompScatter(m);
      });
    });

    renderF04Scatter("markets");
    renderSpreadChart();
    renderCorrChart("metros");
    renderCompScatter("metros");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
