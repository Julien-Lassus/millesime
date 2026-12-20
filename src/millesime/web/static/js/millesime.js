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
  // Les couleurs sont lues sur l'élément, pas sur :root.
  const REPERES = ["1976", "2003", "2022"]; // années nommées au-dessus, en plus de la dernière
  const tactile = window.matchMedia("(hover: none)");

  function renderTapestry(el, data) {
    const chart = echarts.init(el, null, { renderer: "canvas" });
    const local = (name) => getComputedStyle(el).getPropertyValue(name).trim();
    const c = {
      ink: local("--ink"), ink2: local("--ink-2"), fond: local("--vin-fond"), clair: local("--sur-vin"), papier: local("--paper"),
      texte: local("--font-text"), titre: local("--font-display"),
    };
    const teintes = {};
    for (let b = -4; b <= 4; b++) teintes[b] = local(b < 0 ? `--d-m${-b}` : `--d-${b}`);

    const years = data.annees.map(String);
    const rows = data.appellations;
    const last = years.length - 1;
    const points = [];
    rows.forEach((row, i) => {
      years.forEach((year, j) => {
        const z = row.z[j];
        if (z === null) return;
        points.push({ value: [j, i], z, huglin: row.huglin[j], row: i, itemStyle: { color: teintes[bucket(z)] } });
      });
    });
    const lien = (d) => `/appellation/${encodeURIComponent(rows[d.row].id)}?annee=${years[d.value[0]]}`;
    const petit = el.clientWidth < 640;
    const texte = { fontFamily: c.texte, color: c.ink2, fontSize: petit ? 11 : 13 };

    chart.setOption({
      animation: false,
      textStyle: texte,
      grid: { left: 0, right: petit ? 4 : 12, top: petit ? 34 : 52, bottom: 30, containLabel: true },
      tooltip: {
        trigger: "item",
        confine: true,
        enterable: tactile.matches,
        backgroundColor: c.clair,
        borderWidth: 0,
        padding: [12, 16],
        textStyle: { fontFamily: c.texte, color: c.fond, fontSize: 14 },
        extraCssText: "box-shadow:none;border-radius:8px;",
        formatter: (p) => {
          const d = p.data;
          return `<strong style="font:600 20px/1.3 ${esc(c.titre)}">${esc(rows[d.row].nom)} ${years[d.value[0]]}</strong><br>`
            + `Indice de Huglin : ${nf0.format(d.huglin)}<br>${ecart(d.z)}`
            + (tactile.matches ? `<br><a href="${esc(lien(d))}" style="display:inline-block;padding:12px 0;color:inherit;font-weight:600">Ouvrir la saison</a>` : "");
        },
      },
      xAxis: {
        type: "category",
        data: years,
        axisTick: { show: false },
        axisLine: { show: false },
        splitLine: { show: false },
        axisLabel: {
          ...texte,
          interval: 0,
          formatter: (v) => (+v % (petit ? 20 : 10) === 0 ? v : ""),
        },
      },
      yAxis: {
        type: "category",
        data: rows.map((r) => r.nom),
        inverse: true,
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: { ...texte, color: c.ink, fontSize: petit ? 11 : 15, margin: petit ? 8 : 16, width: petit ? 112 : undefined, overflow: "truncate" },
      },
      series: [{
        // Cases plates, jointives en largeur : chaque appellation se lit d'un trait
        type: "custom",
        data: points,
        renderItem: (params, api) => {
          const [x, y] = api.coord([api.value(0), api.value(1)]);
          const [w, h] = api.size([1, 1]);
          return {
            type: "rect",
            shape: { x: x - w / 2, y: y - h / 2 + 1, width: w + 0.6, height: h - 2 },
            style: { fill: api.visual("color") },
          };
        },
      }],
    });

    // Repères : années au-dessus des colonnes ; au survol, seules la ligne et la colonne restent vives.
    // Dessinés directement dans le canvas, sans redessiner les cases.
    const { Group, Rect, Text } = echarts.graphic;
    const calque = new Group({ silent: true });
    chart.getZr().add(calque);
    const corps = petit ? 15 : 28;
    let survol = null;
    const rect = (x, y, width, height, style) => calque.add(
      new Rect({ silent: true, z: 100, shape: { x, y, width, height }, style }));
    const dessiner = () => {
      calque.removeAll();
      const p0 = chart.convertToPixel({ seriesIndex: 0 }, [0, 0]);
      const pl = chart.convertToPixel({ seriesIndex: 0 }, [last, rows.length - 1]);
      if (!p0 || !pl) return;
      const w = (pl[0] - p0[0]) / Math.max(1, last);
      const h = (pl[1] - p0[1]) / Math.max(1, rows.length - 1);
      const x0 = p0[0] - w / 2, x1 = pl[0] + w / 2, y0 = p0[1] - h / 2, y1 = pl[1] + h / 2;
      // Un repère trop proche de la dernière année est retiré : les deux se chevaucheraient
      const assezLoin = (y) => (last - years.indexOf(y) + 1) * w > corps * 2.3;
      const noms = survol ? [years[survol[0]]] : [...REPERES.filter((y) => years.includes(y) && assezLoin(y)), years[last]];
      noms.forEach((annee) => {
        const i = years.indexOf(annee);
        const x = p0[0] + i * w;
        const bord = !survol && i !== last && i > last - 8; // près de la dernière année, le texte passe à gauche
        const droite = bord || x + corps * 1.2 > x1;
        calque.add(new Text({ silent: true, z: 100, x: bord ? x - w / 2 : droite ? x1 : x, y: petit ? 4 : 8,
          style: { text: annee, fill: c.ink, align: droite ? "right" : "center", font: `500 ${corps}px ${c.titre}` } }));
        rect(x - w / 2, y0 - 8, Math.max(w, 2), 4, { fill: c.ink });
      });
      if (!survol) return;
      const sx = p0[0] + (survol[0] - 0.5) * w, sy = p0[1] + (survol[1] - 0.5) * h;
      const voile = { fill: c.papier, opacity: 0.66 };
      rect(x0, y0, sx - x0, sy - y0, voile);
      rect(sx + w, y0, x1 - sx - w + 1, sy - y0, voile);
      rect(x0, sy + h, sx - x0, y1 - sy - h, voile);
      rect(sx + w, sy + h, x1 - sx - w + 1, y1 - sy - h, voile);
      rect(sx, sy, w, h, { fill: "none", stroke: c.ink, lineWidth: 2 });
    };
    dessiner();
    // La police Bodoni peut arriver après le premier dessin
    if (document.fonts) document.fonts.load(`500 ${corps}px "Bodoni Moda"`).then(() => { if (!chart.isDisposed()) dessiner(); });
    chart.on("mouseover", (p) => {
      if (!p.data) return;
      survol = p.data.value;
      dessiner();
    });
    chart.on("globalout", () => { survol = null; dessiner(); });
    chart.on("click", (p) => { if (p.data && !tactile.matches) go(lien(p.data)); });
    return { chart, after: dessiner };
  }

  // --- Chaleur cumulée (fiche appellation) ----------------------------------------------
  // Étiquettes directes au bout des lignes, pas de légende : `ecarter` décale celles qui se touchent.
  function renderCurve(el, data) {
    const chart = echarts.init(el, null, { renderer: "canvas" });
    const selected = String(data.annee);
    const petit = el.clientWidth < 640;
    const nDays = Math.max(...Object.values(data.courbes).map((c) => c.length), 183);
    const days = Array.from({ length: nDays }, (_, i) => i + 1);
    const series = [];
    const n = data.normale;
    const taille = petit ? 12 : 14;
    const bout = (texte, style) => ({
      endLabel: { show: true, formatter: texte, distance: 10, ...baseText(), fontSize: taille, ...style },
    });
    if (n) {
      series.push(
        { name: "p10", type: "line", data: n.p10, stack: "env", symbol: "none",
          lineStyle: { opacity: 0 }, silent: true, tooltip: { show: false } },
        { name: "80 % des saisons 1991-2020", type: "line", stack: "env", symbol: "none",
          data: n.p90.map((v, i) => v - n.p10[i]), lineStyle: { opacity: 0 },
          areaStyle: { color: css("--ink-2"), opacity: 0.14 }, itemStyle: { color: css("--axis") }, silent: true },
        { name: "Médiane 1991-2020", id: "mediane", type: "line", data: n.p50, symbol: "none",
          lineStyle: { width: 1.5, type: [5, 5], color: css("--ink-2") }, itemStyle: { color: css("--ink-2") },
          ...bout(petit ? "Médiane" : "Médiane 1991-2020") },
      );
    }
    data.voisins.forEach((y) => {
      const c = data.courbes[String(y)];
      if (!c) return;
      series.push({
        name: String(y), id: `voisin-${y}`, type: "line", data: c, symbol: "none", z: 4,
        lineStyle: { width: 1.5, color: css("--ink-2") },
        itemStyle: { color: css("--ink-2") },
        ...bout(String(y), { color: css("--ink") }),
      });
    });
    if (data.courbes[selected]) {
      series.push({
        name: selected, id: "courante", type: "line", data: data.courbes[selected], symbol: "none", z: 5,
        lineStyle: { width: 4, color: css("--wine") },
        itemStyle: { color: css("--wine") },
        ...bout(selected, {
          fontFamily: css("--font-display"), fontSize: petit ? 24 : 40, fontWeight: 600, color: css("--wine"),
        }),
      });
    }

    chart.setOption({
      animation: false,
      textStyle: baseText(),
      grid: { left: 0, right: petit ? 70 : 150, top: 28, bottom: 8, containLabel: true },
      tooltip: {
        ...tooltipStyle(),
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: css("--ink"), width: 1 } },
        formatter: (items) => {
          const rows = items
            .filter((it) => it.seriesName !== "p10" && it.value !== undefined)
            .sort((a, b) => (b.seriesId === "courante") - (a.seriesId === "courante"))
            .map((it) => {
              const bande = it.seriesName.startsWith("80 %");
              const v = bande ? n.p90[it.dataIndex] : it.value;
              return `<span style="display:inline-block;width:12px;height:2px;background:${it.color};vertical-align:middle;margin-right:8px"></span>`
                + `<strong>${nf0.format(v)}</strong> <span style="color:${css("--ink-2")}">${esc(bande ? "Haut de la bande" : it.seriesName)}</span>`;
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
          fontSize: taille,
          align: "left",
          interval: 0,
          formatter: (d) => ({
            1: "avril", 31: "mai", 62: "juin", 92: petit ? "juil." : "juillet", 123: "août", 154: petit ? "sept." : "septembre",
          }[d] || ""),
        },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: css("--grid") } },
        axisLabel: { ...baseText(), fontSize: taille, formatter: (v) => nf0.format(v) },
      },
      series,
    });

    // L'ordre vertical des lignes est gardé, puis le groupe est recentré sur ses positions d'origine
    const ecarter = () => {
      const lots = series.filter((s) => s.endLabel)
        .map((s) => {
          const y = chart.convertToPixel({ yAxisIndex: 0 }, s.data[s.data.length - 1]);
          return { ids: [s.id], y: [y], h: [s.endLabel.fontSize * 1.15], centre: y };
        })
        .sort((a, b) => a.centre - b.centre);
      const total = (l) => l.h.reduce((x, v) => x + v, 0);
      for (let i = 1; i < lots.length;) {
        const a = lots[i - 1], b = lots[i];
        if (b.centre - a.centre >= (total(a) + total(b)) / 2) { i += 1; continue; }
        const lot = { ids: [...a.ids, ...b.ids], y: [...a.y, ...b.y], h: [...a.h, ...b.h] };
        lot.centre = lot.y.reduce((x, v) => x + v, 0) / lot.y.length;
        lots.splice(i - 1, 2, lot);
        i = Math.max(1, i - 1);
      }
      const decalages = [];
      lots.forEach((l) => {
        let haut = l.centre - total(l) / 2;
        l.ids.forEach((id, k) => {
          decalages.push({ id, endLabel: { offset: [0, haut + l.h[k] / 2 - l.y[k]] } });
          haut += l.h[k];
        });
      });
      chart.setOption({ series: decalages });
    };
    ecarter();
    return { chart, after: ecarter };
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
    renderAll();
  });
})();
