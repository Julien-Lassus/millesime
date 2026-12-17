/* Millésime : « Le vignoble en relief », carte 3D animée (MapLibre GL JS, servi localement).
   Fond de carte et relief sans clé d'API : OpenFreeMap (OpenStreetMap) et AWS Terrain Tiles.
   Sans connexion, la carte se contente des contours des régions servis par l'application. */
(function () {
  "use strict";

  const root = document.getElementById("carte-vignoble");
  if (!root) return;

  // --- Constantes ------------------------------------------------------------------------
  const DEM_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
  const FRANCE = [[-4.9, 42.2], [8.4, 51.15]];
  const RAYON_KM = 8;              // rayon d'une colonne
  const M_PAR_HUGLIN = 34;         // hauteur : 2 500 °C·j → 85 km (lisible à l'échelle de la France)
  const M_PAR_POINT = 950;         // hauteur en mode score : 100 → 95 km
  const PAS_LECTURE_MS = 190;      // durée d'une saison pendant la lecture
  const VERDICTS = [[70, "Grand potentiel", 4], [55, "Bon", 3], [40, "Moyen", 2], [0, "Difficile", 1]];

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });

  const ui = {
    canvas: root.querySelector(".map-canvas"),
    year: root.querySelector(".map-year-value"),
    slider: root.querySelector("#map-annee"),
    play: root.querySelector(".map-play"),
    playLabel: root.querySelector(".map-play-label"),
    metrics: root.querySelectorAll("[data-metric]"),
    reset: root.querySelector(".map-reset"),
    panel: root.querySelector(".map-panel"),
    tooltip: root.querySelector(".map-tooltip"),
    offline: root.querySelector(".map-offline"),
    legendHeat: root.querySelector(".map-legend-heat"),
    legendScore: root.querySelector(".map-legend-score"),
  };

  const raw = document.getElementById("data-tapisserie");
  if (!raw || typeof maplibregl === "undefined") return;
  const data = JSON.parse(raw.textContent);
  const years = data.annees;
  const rows = data.appellations;

  const state = {
    idx: years.length - 1,
    metric: "chaleur",
    playing: false,
    timer: null,
    anim: null,
    current: null,      // valeurs affichées : [{h, c:[r,g,b]}]
    selected: null,     // index de l'appellation sélectionnée
    hovered: null,
  };

  // --- Couleurs --------------------------------------------------------------------------
  const hexToRgb = (hex) => {
    const h = hex.replace("#", "");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const rgb = (c) => `rgb(${c.map(Math.round).join(",")})`;
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const bucket = (z) => Math.max(-4, Math.min(4, Math.round(z / 0.625)));
  const heatColor = (z) => {
    const b = bucket(z);
    return hexToRgb(css(b < 0 ? `--d-m${-b}` : `--d-${b}`));
  };
  const verdictOf = (score) => VERDICTS.find(([min]) => score >= min);
  const scoreColor = (score) => hexToRgb(css(`--score-${verdictOf(score)[2]}`));
  const ecart = (z) => {
    if (z === null || z === undefined) return "écart non disponible";
    const a = Math.abs(z);
    if (a < 0.5) return "proche de la normale";
    const sens = z > 0 ? "au-dessus" : "au-dessous";
    if (a < 1.5) return `${sens} de la normale`;
    if (a < 3) return `nettement ${sens} de la normale`;
    return "hors normes";
  };

  // --- Géométrie : un polygone circulaire par appellation -----------------------------------
  function circle(lon, lat, km, n = 48) {
    const ring = [];
    const dLat = km / 110.574;
    const dLon = km / (111.32 * Math.cos((lat * Math.PI) / 180));
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 2 * Math.PI;
      ring.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
    }
    return [ring];
  }
  const shapes = rows.map((r) => circle(r.lon, r.lat, RAYON_KM));

  function target(i, idx) {
    const r = rows[i];
    if (state.metric === "score") {
      const s = r.score[idx];
      return s === null ? { h: 0, c: hexToRgb(css("--grid")) } : { h: s * M_PAR_POINT, c: scoreColor(s) };
    }
    const h = r.huglin[idx];
    const z = r.z[idx];
    if (h === null) return { h: 0, c: hexToRgb(css("--grid")) };
    return { h: h * M_PAR_HUGLIN, c: z === null ? hexToRgb(css("--d-0")) : heatColor(z) };
  }

  // La géométrie est envoyée une seule fois ; hauteur et couleur passent par l'état de chaque
  // entité (setFeatureState) : l'animation ne recalcule aucune tuile, seulement 21 valeurs.
  const collection = {
    type: "FeatureCollection",
    features: rows.map((r, i) => ({
      type: "Feature",
      id: i,
      properties: { i },
      geometry: { type: "Polygon", coordinates: shapes[i] },
    })),
  };

  // --- Style de la carte (couleurs tirées des variables CSS du thème) ----------------------
  function palette() {
    return {
      paper: css("--paper"), ink: css("--ink"), ink2: css("--ink-2"), rule: css("--rule"),
      axis: css("--axis"), surface: css("--surface"), wine: css("--wine"),
      water: css("--map-water"), waterLine: css("--map-water-line"),
      shadow: css("--map-shadow"), highlight: css("--map-highlight"),
    };
  }

  function extrusionColor(p) {
    return [
      "case",
      ["boolean", ["feature-state", "survol"], false], p.ink,
      ["boolean", ["feature-state", "choisi"], false], p.wine,
      ["to-color", ["coalesce", ["feature-state", "couleur"], p.axis]],
    ];
  }

  function buildStyle(p) {
    return {
      version: 8,
      glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      sources: {
        omt: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
        "relief-ombrage": {
          type: "raster-dem", tiles: [DEM_TILES], encoding: "terrarium", tileSize: 256, maxzoom: 12,
          attribution: '<a href="https://registry.opendata.aws/terrain-tiles/">Relief : AWS Terrain Tiles</a>',
        },
        "relief-3d": { type: "raster-dem", tiles: [DEM_TILES], encoding: "terrarium", tileSize: 256, maxzoom: 12 },
        regions: { type: "geojson", data: "/static/vendor/france-regions.json" },
        masque: { type: "geojson", data: "/static/vendor/france-metropole.json" },
        vignobles: { type: "geojson", data: collection },
      },
      layers: [
        { id: "fond", type: "background", paint: { "background-color": p.paper } },
        { id: "eau", type: "fill", source: "omt", "source-layer": "water",
          paint: { "fill-color": p.water } },
        { id: "relief", type: "hillshade", source: "relief-ombrage",
          paint: {
            "hillshade-shadow-color": p.shadow, "hillshade-highlight-color": p.highlight,
            "hillshade-accent-color": p.shadow, "hillshade-exaggeration": 0.5,
          } },
        { id: "fleuves", type: "line", source: "omt", "source-layer": "waterway",
          filter: ["==", ["get", "class"], "river"],
          paint: {
            "line-color": p.waterLine,
            "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.4, 8, 1.4, 11, 2.4],
          } },
        { id: "voile", type: "fill", source: "masque",
          paint: { "fill-color": p.paper, "fill-opacity": 0.62 } },
        { id: "regions", type: "line", source: "regions",
          paint: { "line-color": p.axis, "line-width": 0.7, "line-opacity": 0.8 } },
        { id: "frontieres", type: "line", source: "omt", "source-layer": "boundary",
          filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
          paint: { "line-color": p.ink2, "line-width": 1, "line-opacity": 0.6 } },
        { id: "villes", type: "symbol", source: "omt", "source-layer": "place", minzoom: 6.5,
          filter: ["in", ["get", "class"], ["literal", ["city", "town"]]],
          layout: {
            "text-field": ["coalesce", ["get", "name:fr"], ["get", "name"]],
            "text-font": ["Noto Sans Regular"], "text-size": 11,
          },
          paint: { "text-color": p.ink2, "text-halo-color": p.paper, "text-halo-width": 1.2 } },
        { id: "vignobles-3d", type: "fill-extrusion", source: "vignobles",
          paint: {
            "fill-extrusion-color": extrusionColor(p),
            "fill-extrusion-height": ["coalesce", ["feature-state", "h"], 0],
            "fill-extrusion-base": 0,
            "fill-extrusion-opacity": 0.96,
            "fill-extrusion-vertical-gradient": true,
          } },
      ],
    };
  }

  // --- Carte ----------------------------------------------------------------------------
  // Vue d'ensemble inclinée, centrée sur l'Hexagone ; le zoom suit la largeur de l'écran.
  function overviewCamera() {
    const w = ui.canvas.clientWidth;
    const zoom = Math.max(4.3, Math.min(5.75, 5.75 + Math.log2(w / 1440)));
    return { center: [2.45, 46.35], zoom, pitch: 52, bearing: -12 };
  }

  const map = new maplibregl.Map({
    container: ui.canvas,
    style: buildStyle(palette()),
    bounds: FRANCE,
    fitBoundsOptions: { padding: 24 },
    pitch: 0,
    bearing: 0,
    maxPitch: 75,
    attributionControl: false,
    cooperativeGestures: false,
    dragRotate: true,
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  // Les attributions OpenFreeMap / OpenStreetMap viennent du TileJSON, celle du relief de sa source
  map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
  map.scrollZoom.disable(); // la molette sert à faire défiler la page ; zoom par boutons, pincement ou double-clic
  ui.canvas.addEventListener("dblclick", () => map.scrollZoom.enable(), { once: true });

  // Hors connexion : les tuiles distantes échouent, le reste de la carte fonctionne.
  let offlineShown = false;
  map.on("error", (e) => {
    const src = e && e.sourceId;
    if (!offlineShown && (src === "omt" || src === "relief-ombrage" || src === "relief-3d")) {
      offlineShown = true;
      ui.offline.hidden = false;
    }
  });

  function render(values) {
    if (!map.getSource("vignobles")) return;
    values.forEach((v, i) => {
      map.setFeatureState({ source: "vignobles", id: i }, { h: v.h, couleur: rgb(v.c) });
    });
  }

  function setYear(idx, { animate = true, duration = null } = {}) {
    state.idx = idx;
    ui.slider.value = String(idx);
    ui.slider.setAttribute("aria-valuetext", String(years[idx]));
    ui.year.textContent = String(years[idx]);

    const targets = rows.map((_, i) => target(i, idx));
    cancelAnimationFrame(state.anim);
    if (!animate || reduceMotion || !state.current) {
      state.current = targets;
      render(targets);
      updatePanel();
      return;
    }
    const from = state.current;
    const t0 = performance.now();
    const dur = duration || (state.playing ? PAS_LECTURE_MS : 480);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      state.current = targets.map((t, i) => ({ h: from[i].h + (t.h - from[i].h) * e, c: mix(from[i].c, t.c, e) }));
      render(state.current);
      if (k < 1) state.anim = requestAnimationFrame(step);
    };
    state.anim = requestAnimationFrame(step);
    updatePanel();
  }

  // --- Lecture ----------------------------------------------------------------------------
  function setPlaying(on) {
    state.playing = on;
    ui.play.setAttribute("aria-pressed", String(on));
    ui.playLabel.textContent = on ? "Pause" : "Lecture";
    clearInterval(state.timer);
    if (!on) return;
    if (state.idx >= years.length - 1) setYear(0, { animate: false });
    state.timer = setInterval(() => {
      if (state.idx >= years.length - 1) { setPlaying(false); return; }
      setYear(state.idx + 1);
    }, PAS_LECTURE_MS);
  }
  ui.play.addEventListener("click", () => setPlaying(!state.playing));
  ui.slider.addEventListener("input", () => {
    setPlaying(false);
    setYear(Number(ui.slider.value));
  });

  // --- Mesure affichée -----------------------------------------------------------------------
  ui.metrics.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.metric = btn.dataset.metric;
      ui.metrics.forEach((b) => b.setAttribute("aria-checked", String(b === btn)));
      ui.legendHeat.hidden = state.metric !== "chaleur";
      ui.legendScore.hidden = state.metric !== "score";
      setYear(state.idx);
    });
  });

  // --- Survol et sélection ------------------------------------------------------------------
  function setFeatureState(i, key, value) {
    if (i === null || i === undefined) return;
    map.setFeatureState({ source: "vignobles", id: i }, { [key]: value });
  }

  function facts(i) {
    const r = rows[i];
    const idx = state.idx;
    const s = r.score[idx];
    const v = s === null ? null : verdictOf(s);
    return [
      ["Indice de Huglin", r.huglin[idx] === null ? "non disponible" : `${nf0.format(r.huglin[idx])} °C·j, ${ecart(r.z[idx])}`],
      ["Score", s === null ? "non disponible" : `${s} sur 100, ${v[1]}`],
    ];
  }

  function showTooltip(i, point) {
    const r = rows[i];
    ui.tooltip.replaceChildren();
    const strong = document.createElement("strong");
    strong.textContent = r.nom;
    const line = document.createElement("span");
    const [, valeur] = facts(i)[state.metric === "score" ? 1 : 0];
    line.textContent = `${years[state.idx]} : ${valeur}`;
    ui.tooltip.append(strong, line);
    ui.tooltip.hidden = false;
    const x = Math.min(point.x + 14, ui.canvas.clientWidth - ui.tooltip.offsetWidth - 8);
    ui.tooltip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, point.y - 12 - ui.tooltip.offsetHeight)}px)`;
  }

  map.on("mousemove", "vignobles-3d", (e) => {
    const i = e.features[0].id;
    if (state.hovered !== i) {
      setFeatureState(state.hovered, "survol", false);
      state.hovered = i;
      setFeatureState(i, "survol", true);
    }
    map.getCanvas().style.cursor = "pointer";
    showTooltip(i, e.point);
  });
  map.on("mouseleave", "vignobles-3d", () => {
    setFeatureState(state.hovered, "survol", false);
    state.hovered = null;
    map.getCanvas().style.cursor = "";
    ui.tooltip.hidden = true;
  });

  function updatePanel() {
    const i = state.selected;
    if (i === null) return;
    const r = rows[i];
    ui.panel.querySelector(".map-panel-region").textContent = `${r.region}, saison ${years[state.idx]}`;
    ui.panel.querySelector(".map-panel-title").textContent = r.nom;
    const dl = ui.panel.querySelector(".map-panel-facts");
    dl.replaceChildren();
    facts(i).forEach(([k, v]) => {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      dl.append(dt, dd);
    });
    const link = ui.panel.querySelector(".map-panel-link");
    link.href = `/appellation/${encodeURIComponent(r.id)}?annee=${years[state.idx]}`;
    link.textContent = `Ouvrir la fiche ${r.nom} ${years[state.idx]}`;
  }

  function select(i) {
    setFeatureState(state.selected, "choisi", false);
    state.selected = i;
    setFeatureState(i, "choisi", true);
    updatePanel();
    ui.panel.hidden = false;
    const r = rows[i];
    map.flyTo({
      center: [r.lon, r.lat], zoom: 7.3, pitch: 60, bearing: map.getBearing() - 25,
      duration: reduceMotion ? 0 : 2600, essential: true,
    });
  }

  function overview() {
    setFeatureState(state.selected, "choisi", false);
    state.selected = null;
    ui.panel.hidden = true;
    map.flyTo({ ...overviewCamera(), duration: reduceMotion ? 0 : 2200, essential: true });
  }

  map.on("click", "vignobles-3d", (e) => select(e.features[0].id));
  ui.panel.querySelector(".map-panel-close").addEventListener("click", overview);
  ui.reset.addEventListener("click", overview);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.selected !== null) overview();
  });

  // --- Démarrage : les colonnes poussent pendant que la caméra s'incline -----------------------
  // « load » n'arrive qu'une fois toutes les sources chargées : hors connexion, les sources
  // distantes échouent et il ne vient jamais. On démarre donc aussi peu après « style.load ».
  let ready = false;
  function onReady() {
    if (ready) return;
    ready = true;
    try {
      map.setTerrain({ source: "relief-3d", exaggeration: 1.8 });
    } catch (err) {
      /* relief indisponible : carte à plat */
    }
    state.current = rows.map((_, i) => ({ h: 0, c: target(i, state.idx).c }));
    render(state.current);

    const start = () => {
      setYear(state.idx, { duration: 1600 });
      map.easeTo({ ...overviewCamera(), duration: reduceMotion ? 0 : 2800, easing: (t) => 1 - Math.pow(1 - t, 3) });
    };
    if (!("IntersectionObserver" in window)) { start(); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting)) { io.disconnect(); start(); }
    }, { threshold: 0.35 });
    io.observe(ui.canvas);
  }
  map.on("load", onReady);
  map.once("style.load", () => setTimeout(onReady, 2500));

  // --- Thème clair / sombre : on recolore sans recharger la carte ---------------------------
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    const p = palette();
    map.setPaintProperty("fond", "background-color", p.paper);
    map.setPaintProperty("eau", "fill-color", p.water);
    map.setPaintProperty("relief", "hillshade-shadow-color", p.shadow);
    map.setPaintProperty("relief", "hillshade-highlight-color", p.highlight);
    map.setPaintProperty("relief", "hillshade-accent-color", p.shadow);
    map.setPaintProperty("fleuves", "line-color", p.waterLine);
    map.setPaintProperty("voile", "fill-color", p.paper);
    map.setPaintProperty("regions", "line-color", p.axis);
    map.setPaintProperty("frontieres", "line-color", p.ink2);
    map.setPaintProperty("villes", "text-color", p.ink2);
    map.setPaintProperty("villes", "text-halo-color", p.paper);
    map.setPaintProperty("vignobles-3d", "fill-extrusion-color", extrusionColor(p));
    setYear(state.idx, { animate: false });
  });
})();
