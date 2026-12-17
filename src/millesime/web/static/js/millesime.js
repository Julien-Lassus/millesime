/* Millésime : graphiques (ECharts, servi localement) et petites améliorations progressives.
   Les données sont injectées par le serveur dans des balises <script type="application/json">,
   les couleurs sont lues dans les variables CSS (thème clair ou sombre). */
(function () {
  "use strict";

  document.documentElement.classList.add("js");

  // --- Utilitaires ------------------------------------------------------------
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const readJSON = (id) => {
    const el = document.getElementById(id);
    return el ? JSON.parse(el.textContent) : null;
  };
  // Les libellés passent dans des infobulles HTML : on échappe systématiquement.
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
  const bucket = (z) => Math.max(-4, Math.min(4, Math.round(z / 0.625)));
  const bucketColor = (b) => css(b < 0 ? `--d-m${-b}` : `--d-${b}`);
  // Un grain de raisin : la couleur, éclaircie en haut à gauche et ombrée au bord
  const shade = (hex, k) => `#${[1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)).toString(16).padStart(2, "0");
  }).join("")}`;
  const grain = (hex) => ({
    type: "radial", x: 0.36, y: 0.32, r: 0.72,
    colorStops: [{ offset: 0, color: shade(hex, 0.38) }, { offset: 0.55, color: hex }, { offset: 1, color: shade(hex, -0.3) }],
  });
  const ecart = (z) => {
    if (z === null || z === undefined) return "non disponible";
    const a = Math.abs(z);
    if (a < 0.5) return "proche de la normale";
    const sens = z > 0 ? "au-dessus" : "au-dessous";
    if (a < 1.5) return `${sens} de la normale`;
    if (a < 3) return `nettement ${sens} de la normale`;
    return "hors normes";
  };
  const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept."];
  const dayLabel = (d) => {
    const date = new Date(2001, 3, d); // 2001 : année non bissextile, jour 1 = 1er avril
    return `${date.getDate() === 1 ? "1er" : date.getDate()} ${MOIS[date.getMonth()]}`;
  };

  const baseText = () => ({ fontFamily: css("--font-text"), color: css("--ink-2"), fontSize: 12 });
  const tooltipStyle = () => ({
    backgroundColor: css("--surface"),
    borderColor: css("--rule"),
    borderWidth: 1,
    padding: [8, 12],
    textStyle: { fontFamily: css("--font-text"), color: css("--ink"), fontSize: 13 },
    extraCssText: "box-shadow:none;border-radius:4px;",
  });

  const charts = [];
  const go = (url) => { window.location.href = url; };

  // --- Tapisserie climatique (accueil) --------------------------------------------------
  function renderTapestry(el, data) {
    const chart = echarts.init(el, null, { renderer: "canvas" });
    const years = data.annees.map(String);
    const rows = data.appellations;
    const points = [];
    rows.forEach((row, i) => {
      years.forEach((year, j) => {
        const z = row.z[j];
        if (z === null) return;
        points.push({ value: [j, i], z, huglin: row.huglin[j], row: i, itemStyle: { color: grain(bucketColor(bucket(z))) } });
      });
    });
    const last = years.length - 1;
    const isMobile = el.clientWidth < 560;

    chart.setOption({
      animation: false,
      textStyle: baseText(),
      grid: { left: 8, right: 12, top: 8, bottom: 28, containLabel: true },
      tooltip: {
        ...tooltipStyle(),
        trigger: "item",
        formatter: (p) => {
          const d = p.data;
          const row = rows[d.row];
          return `<strong style="font-size:15px">${esc(row.nom)}, ${years[d.value[0]]}</strong><br>`
            + `Indice de Huglin : ${nf0.format(d.huglin)}<br>`
            + `<span style="color:${css("--ink-2")}">${ecart(d.z)}</span>`;
        },
      },
      xAxis: {
        type: "category",
        data: years,
        axisTick: { show: false },
        axisLine: { show: false },
        splitLine: { show: false },
        axisLabel: {
          ...baseText(),
          interval: 0,
          formatter: (v, idx) => (idx === last || (+v % 10 === 0 && last - idx > 4) ? v : ""),
        },
      },
      yAxis: {
        type: "category",
        data: rows.map((r) => r.nom),
        inverse: true,
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: { ...baseText(), color: css("--ink"), fontSize: isMobile ? 10 : 12 },
      },
      series: [{
        type: "scatter",
        data: points,
        symbol: "circle",
        emphasis: { scale: 1.6 },
        z: 3,
      }, {
        // Le sarment de chaque appellation, sous ses grains
        type: "custom",
        silent: true,
        z: 2,
        data: rows.map((_, i) => [0, i]),
        renderItem: (params, api) => {
          const from = api.coord([0, api.value(1)]);
          const to = api.coord([last, api.value(1)]);
          return { type: "line", shape: { x1: from[0], y1: from[1], x2: to[0], y2: to[1] }, style: { stroke: css("--wood"), lineWidth: 1.5 } };
        },
      }],
    });
    // La taille des grains suit la place disponible : ils se touchent comme dans une grappe
    const sizeGrains = () => {
      const p0 = chart.convertToPixel({ seriesIndex: 0 }, [0, 0]);
      const p1 = chart.convertToPixel({ seriesIndex: 0 }, [1, 1]);
      if (p0 && p1) chart.setOption({ series: [{ symbolSize: Math.max(3, Math.min((p1[0] - p0[0]) * 1.08, (p1[1] - p0[1]) * 0.86)) }] });
    };

    // Cadre autour de la dernière saison (calculé en pixels après la mise en page)
    const frame = () => {
      sizeGrains();
      const p0 = chart.convertToPixel({ seriesIndex: 0 }, [0, 0]);
      const p1 = chart.convertToPixel({ seriesIndex: 0 }, [1, 1]);
      const pl = chart.convertToPixel({ seriesIndex: 0 }, [last, rows.length - 1]);
      const pt = chart.convertToPixel({ seriesIndex: 0 }, [last, 0]);
      if (!p0 || !p1 || !pl || !pt) return;
      const w = p1[0] - p0[0];
      const h = p1[1] - p0[1];
      chart.setOption({
        graphic: [{
          type: "rect",
          silent: true,
          shape: { x: pt[0] - w / 2 - 2, y: pt[1] - h / 2 - 3, width: w + 4, height: pl[1] - pt[1] + h + 6, r: w / 2 + 2 },
          style: { fill: "none", stroke: css("--gold"), lineWidth: 2 },
        }],
      });
    };
    frame();
    chart.on("click", (p) => {
      const row = rows[p.data.row];
      go(`/appellation/${encodeURIComponent(row.id)}?annee=${years[p.data.value[0]]}`);
    });
    return { chart, after: frame };
  }

  // --- Chaleur cumulée (fiche appellation) ----------------------------------------------
  function renderCurve(el, data) {
    const chart = echarts.init(el, null, { renderer: "canvas" });
    const selected = String(data.annee);
    const nDays = Math.max(...Object.values(data.courbes).map((c) => c.length), 183);
    const days = Array.from({ length: nDays }, (_, i) => i + 1);
    const series = [];
    const n = data.normale;
    if (n) {
      series.push(
        { name: "p10", type: "line", data: n.p10, stack: "env", symbol: "none",
          lineStyle: { opacity: 0 }, silent: true, tooltip: { show: false } },
        { name: "80 % des saisons 1991-2020", type: "line", stack: "env", symbol: "none",
          data: n.p90.map((v, i) => v - n.p10[i]), lineStyle: { opacity: 0 },
          areaStyle: { color: css("--ink-2"), opacity: 0.12 }, itemStyle: { color: css("--rule") }, silent: true },
        { name: "Médiane 1991-2020", type: "line", data: n.p50, symbol: "none",
          lineStyle: { width: 1, color: css("--axis") }, itemStyle: { color: css("--axis") } },
      );
    }
    data.voisins.forEach((y) => {
      const c = data.courbes[String(y)];
      if (!c) return;
      // Les voisins se ressemblent par construction : leurs étiquettes de fin se
      // chevaucheraient. Un seul groupe dans la légende, l'année dans l'infobulle.
      series.push({
        name: "Millésimes voisins", id: `voisin-${y}`, type: "line", data: c, symbol: "none",
        lineStyle: { width: 1.5, color: css("--ink-2"), opacity: 0.75 },
        itemStyle: { color: css("--ink-2") },
      });
    });
    if (data.courbes[selected]) {
      series.push({
        name: selected, type: "line", data: data.courbes[selected], symbol: "none", z: 5,
        lineStyle: { width: 2.5, color: css("--wine") },
        itemStyle: { color: css("--wine") },
        endLabel: { show: true, formatter: selected, ...baseText(), color: css("--ink"), fontWeight: 600 },
      });
    }

    chart.setOption({
      animation: false,
      textStyle: baseText(),
      grid: { left: 8, right: 56, top: 40, bottom: 8, containLabel: true },
      legend: {
        top: 0, left: 0, icon: "roundRect", itemWidth: 14, itemHeight: 3,
        textStyle: baseText(),
        data: [...new Set(series.filter((s) => s.name !== "p10").map((s) => s.name))].reverse(),
      },
      tooltip: {
        ...tooltipStyle(),
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: css("--axis") } },
        formatter: (items) => {
          const rows = items
            .filter((it) => it.seriesName !== "p10" && it.value !== undefined)
            .map((it) => {
              let v = it.value;
              if (it.seriesName.startsWith("80 %") && n) v = n.p90[it.dataIndex];
              let label = it.seriesName.startsWith("80 %") ? "Haut de la bande" : it.seriesName;
              if (String(it.seriesId).startsWith("voisin-")) label = it.seriesId.slice(7);
              return `<span style="display:inline-block;width:12px;height:2px;background:${it.color};vertical-align:middle;margin-right:8px"></span>`
                + `<strong>${nf0.format(v)}</strong> <span style="color:${css("--ink-2")}">${esc(label)}</span>`;
            });
          return `${dayLabel(items[0].dataIndex + 1)}<br>${rows.join("<br>")}`;
        },
      },
      xAxis: {
        type: "category",
        data: days,
        boundaryGap: false,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: css("--axis") } },
        axisLabel: {
          ...baseText(),
          interval: 0,
          formatter: (d) => ({ 1: "avril", 31: "mai", 62: "juin", 92: "juillet", 123: "août", 154: "septembre" }[d] || ""),
        },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: css("--grid") } },
        axisLabel: { ...baseText(), formatter: (v) => nf0.format(v) },
      },
      series,
    });
    return { chart };
  }

  // --- Orchestration ------------------------------------------------------------
  function renderAll() {
    while (charts.length) charts.pop().chart.dispose();
    if (typeof echarts === "undefined") return;
    const t = document.getElementById("tapisserie");
    if (t) charts.push(renderTapestry(t, readJSON("data-tapisserie")));
    const c = document.getElementById("courbe");
    if (c) charts.push(renderCurve(c, readJSON("data-courbe")));
  }

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => charts.forEach((c) => { c.chart.resize(); if (c.after) c.after(); }), 120);
  });
  // Le thème suit le système : on redessine avec les couleurs du nouveau thème.
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", renderAll);

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("select[data-autosubmit]").forEach((s) => {
      s.addEventListener("change", () => s.form.submit());
    });
    // Bandes de chaleur : un clic ouvre l'année sous le pointeur
    document.querySelectorAll(".stripes[data-annees]").forEach((el) => {
      const annees = el.dataset.annees.split(",");
      el.addEventListener("click", (e) => {
        const r = el.getBoundingClientRect();
        const i = Math.min(annees.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * annees.length)));
        go(`/appellation/${encodeURIComponent(el.dataset.app)}?annee=${annees[i]}`);
      });
    });
    renderAll();
  });
})();
