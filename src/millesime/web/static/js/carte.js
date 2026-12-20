/* Millésime : « Le vignoble en relief », carte animée (MapLibre GL JS, servi localement).
   Chaque appellation est une « rosace de saison » : six pétales d'avril à septembre, posés sur le
   cercle de la normale. Ils sortent du cercle quand le mois a été plus chaud, ils rentrent quand
   il a été plus froid ; le centre donne la moyenne. Les rosaces sont en SVG au-dessus de la carte
   et s'écartent quand les vignobles se touchent.
*/
(function () {
  "use strict";

  const root = document.getElementById("carte-vignoble");
  if (!root) return;

  // Sans WebGL, MapLibre échoue : on le dit simplement, le classement donne les mêmes informations
  const webgl = (() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (e) { return false; } })();
  if (!webgl) {
    root.querySelectorAll(".map-cadre").forEach((el) => { el.hidden = true; });
    const note = document.createElement("div");
    note.className = "section-head";
    note.innerHTML = "<p>La carte en relief demande WebGL, que ce navigateur n'offre pas. Le classement plus haut donne les mêmes informations.</p>";
    root.append(note);
    return;
  }

  // --- Constantes ------------------------------------------------------------------------
  const DEM_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
  const FRANCE = [[-4.9, 42.2], [8.4, 51.15]];
  const PAS_LECTURE_MS = 260;      // durée d'une saison pendant la lecture
  const MOIS = ["avril", "mai", "juin", "juillet", "août", "septembre"];
  const VERDICTS = [[70, "Grand potentiel", 4], [55, "Bon", 3], [40, "Moyen", 2], [0, "Difficile", 1]];

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
  const nfEcart = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, signDisplay: "exceptZero" });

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
    current: null,      // valeurs affichées : [[six écarts mensuels]]
    selected: null,     // index de l'appellation sélectionnée
    hovered: null,
  };

  // --- Lecture des données ---------------------------------------------------------------
  const verdictOf = (score) => VERDICTS.find(([min]) => score >= min);
  const ecart = (z) => {
    if (z === null || z === undefined) return "écart non disponible";
    const a = Math.abs(z);
    if (a < 0.5) return "proche de la normale";
    const sens = z > 0 ? "au-dessus" : "au-dessous";
    if (a < 1.5) return `${sens} de la normale`;
    if (a < 3) return `nettement ${sens} de la normale`;
    return "hors normes";
  };

  const monthsOf = (i, idx) => rows[i].mois[idx] || [null, null, null, null, null, null];

  // --- Style de la carte (couleurs tirées des variables CSS du thème) ----------------------
  function palette() {
    return {
      paper: css("--paper"), ink: css("--ink"), ink2: css("--ink-2"), rule: css("--rule"),
      axis: css("--axis"), surface: css("--surface"), wine: css("--wine"),
      water: css("--map-water"), waterLine: css("--map-water-line"),
      shadow: css("--map-shadow"), highlight: css("--map-highlight"),
    };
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
      ],
    };
  }

  // --- Carte ----------------------------------------------------------------------------
  // Vue d'ensemble inclinée, centrée sur l'Hexagone ; le zoom suit la largeur de l'écran.
  function overviewCamera() {
    const w = ui.canvas.clientWidth;
    const zoom = Math.max(4.3, Math.min(5.75, 5.75 + Math.log2(w / 1440)));
    // Les commandes flottent sur le bas de la carte : l'Hexagone se centre au-dessus d'elles
    const bas = ui.canvas.clientWidth > 820 ? 96 : 0;
    return { center: [2.45, 45.9], zoom: zoom - 0.14, pitch: 52, bearing: -12, padding: { top: 0, right: 0, bottom: bas, left: 0 } };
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
    locale: {
      "Map.Title": "Carte des appellations",
      "NavigationControl.ZoomIn": "Agrandir",
      "NavigationControl.ZoomOut": "Réduire",
      "NavigationControl.ResetBearing": "Tourner la carte, ou cliquer pour remettre le nord en haut",
      "AttributionControl.ToggleAttribution": "Afficher les sources de la carte",
    },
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

  // --- Rosaces (SVG au-dessus de la carte) ---------------------------------------------------
  const NS = "http://www.w3.org/2000/svg";
  const make = (tag, attrs = {}, parent = null) => {
    const node = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    if (parent) parent.append(node);
    return node;
  };
  const overlay = make("svg", { class: "rose-layer" });
  const leaders = make("g", { class: "rose-leaders" }, overlay);
  const roses = make("g", {}, overlay);
  const names = make("g", {}, overlay);

  const glyphs = rows.map((r, i) => {
    const leader = make("line", {}, leaders);
    const anchor = make("circle", { r: 2.2 }, leaders);
    const g = make("g", { class: "rose", tabindex: "0", role: "button" }, roses);
    const body = make("g", { class: "rose-body" }, g); // grossit au survol
    const disc = make("circle", { class: "rose-paper" }, body);
    const petals = MOIS.map(() => make("path", { class: "rose-petal" }, body));
    const normal = make("circle", { class: "rose-normal" }, body);
    const score = make("circle", { class: "rose-score" }, body);
    const value = make("text", { class: "rose-value", "aria-hidden": "true" }, body);
    const label = make("text", { class: "rose-label" }, names); // au-dessus de toutes les rosaces
    label.addEventListener("click", () => select(i)); // le nom est cliquable aussi
    label.textContent = r.nom;
    g.addEventListener("click", () => select(i));
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(i); }
    });
    ["pointerenter", "focus"].forEach((ev) => g.addEventListener(ev, () => hover(i)));
    ["pointerleave", "blur"].forEach((ev) => g.addEventListener(ev, () => hover(null)));
    return { g, leader, anchor, disc, petals, normal, score, value, label, x: 0, y: 0 };
  });

  function drawKey() {
    const key = document.querySelector(".rose-key");
    if (!key) return;
    const R = 30;
    make("circle", { class: "rose-paper", r: R + 2 }, key);
    [-1.5, 0.6, 1.8, 3.6, 2.2, -3].forEach((a, m) => {
      make("path", { class: `rose-petal p${teinte(a)}`, d: petal(m, a, R) }, key);
      const angle = ((m * 60 - 60) * Math.PI) / 180;
      const letter = make("text", { x: (R + 9) * Math.cos(angle), y: (R + 9) * Math.sin(angle) }, key);
      letter.textContent = MOIS[m][0].toUpperCase();
    });
    make("circle", { class: "rose-normal", r: NORMALE * R }, key);
  }

  const rayon = () => {
    const mobile = ui.canvas.clientWidth < 640;
    const base = mobile ? 14 : 29;
    return Math.max(mobile ? base : base - 3, Math.min(base * 1.4, base + (map.getZoom() - 5.5) * 6));
  };
  const xy = (radius, angle) => `${(radius * Math.cos(angle)).toFixed(1)} ${(radius * Math.sin(angle)).toFixed(1)}`;

  // Géométrie d'une rosace de rayon R : moyenne au centre (HUB), normale (NORMALE), bord (R)
  const HUB = 0.42;
  const NORMALE = 0.74;
  const ECART_MAX = 4; // °C : au-delà, le pétale touche le bord

  // Un pétale part du centre et s'arrête à la valeur du mois : avant le cercle s'il a fait froid,
  // au-delà s'il a fait chaud. Avril en haut.
  function petal(month, a, R) {
    const rad = (deg) => (deg * Math.PI) / 180;
    const k = Math.max(-1, Math.min(1, a / ECART_MAX));
    const inner = HUB * R;
    const outer = (NORMALE + k * (k > 0 ? 1 - NORMALE : 0.22)) * R;
    const a0 = rad(month * 60 - 90 + 2);
    const a1 = rad(month * 60 - 30 - 2);
    return `M${xy(inner, a0)}L${xy(outer, a0)}A${outer} ${outer} 0 0 1 ${xy(outer, a1)}`
      + `L${xy(inner, a1)}A${inner} ${inner} 0 0 0 ${xy(inner, a0)}Z`;
  }

  // Trois intensités par côté : les teintes les plus pâles ne se voient pas sur une carte
  const teinte = (a) => {
    const force = Math.abs(a) < 1.2 ? 2 : Math.abs(a) < 2.6 ? 3 : 4;
    return a < 0 ? `m${force}` : String(force);
  };

  const moyenne = (values) => {
    const known = values.filter((v) => v !== null);
    return known.length ? known.reduce((s, v) => s + v, 0) / known.length : null;
  };

  function draw(i, R) {
    const q = glyphs[i];
    const s = rows[i].score[state.idx];
    const chaleur = state.metric === "chaleur";
    state.current[i].forEach((a, m) => {
      const p = q.petals[m];
      p.style.display = chaleur && a !== null ? "" : "none";
      if (a === null) return;
      p.setAttribute("d", petal(m, a, R));
      p.setAttribute("class", `rose-petal p${teinte(a)}`);
    });
    q.disc.setAttribute("r", R + 2);
    q.disc.style.display = chaleur ? "" : "none";
    q.normal.setAttribute("r", NORMALE * R);
    q.normal.style.display = chaleur ? "" : "none";
    q.score.style.display = chaleur || s === null ? "none" : "";
    const mean = moyenne(state.current[i]);
    q.value.setAttribute("class", "rose-value");
    q.value.style.fontSize = `${Math.max(10, Math.min(15, R * 0.37)).toFixed(1)}px`;
    // Sur les petites rosaces, la moyenne au centre serait illisible
    q.value.style.display = (chaleur ? mean !== null && R >= 22 : s !== null) ? "" : "none";
    if (chaleur && mean !== null) q.value.textContent = nfEcart.format(mean);
    if (!chaleur && s !== null) {
      const rank = verdictOf(s)[2];
      q.score.setAttribute("r", R * 0.72);
      q.score.setAttribute("class", `rose-score s${rank}`);
      q.value.setAttribute("class", `rose-value s${rank}`);
      q.value.textContent = String(s);
    }
    q.g.setAttribute("aria-label", `${rows[i].nom}, ${years[state.idx]} : ${summary(i)}`);
  }

  function summary(i) {
    if (state.metric === "score") return facts(i)[1][1];
    const known = monthsOf(i, state.idx).filter((a) => a !== null);
    if (!known.length) return "données non disponibles";
    const mean = known.reduce((s, a) => s + a, 0) / known.length;
    return `maximales ${nfEcart.format(mean)} °C par rapport à la normale`;
  }

  // Positions : on part du lieu exact, puis on écarte les rosaces qui se chevauchent
  function layout() {
    const R = rayon();
    const anchors = rows.map((r) => map.project([r.lon, r.lat]));
    const pos = anchors.map((p) => ({ x: p.x, y: p.y }));
    const min = R * 2 + 8;
    for (let pass = 0; pass < 90; pass++) {
      let moved = false;
      for (let i = 0; i < pos.length; i++) {
        for (let j = i + 1; j < pos.length; j++) {
          let dx = pos[j].x - pos[i].x;
          let dy = pos[j].y - pos[i].y;
          let d = Math.hypot(dx, dy);
          if (d >= min) continue;
          if (d < 0.01) { dx = 1; dy = 0; d = 1; }
          const push = (min - d) / 2;
          pos[i].x -= (dx / d) * push; pos[i].y -= (dy / d) * push;
          pos[j].x += (dx / d) * push; pos[j].y += (dy / d) * push;
          moved = true;
        }
      }
      if (!moved) break;
    }
    glyphs.forEach((q, i) => {
      q.x = pos[i].x; q.y = pos[i].y;
      q.g.setAttribute("transform", `translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})`);
      q.anchor.setAttribute("cx", anchors[i].x);
      q.anchor.setAttribute("cy", anchors[i].y);
      const shifted = Math.hypot(q.x - anchors[i].x, q.y - anchors[i].y) > 3;
      q.leader.style.display = q.anchor.style.display = shifted ? "" : "none";
      q.leader.setAttribute("x1", anchors[i].x);
      q.leader.setAttribute("y1", anchors[i].y);
      q.leader.setAttribute("x2", q.x);
      q.leader.setAttribute("y2", q.y);
      draw(i, R);
    });
    placeLabels(R);
  }

  // Chaque nom essaie quatre places autour de sa rosace ; sans place libre, il attend le survol
  function placeLabels(R) {
    const d = R + 3;
    const boxes = glyphs.map((q) => ({ x0: q.x - d, x1: q.x + d, y0: q.y - d, y1: q.y + d }));
    const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    glyphs.forEach((q, i) => {
      const w = rows[i].nom.length * 6.3;
      const places = [
        { anchor: "middle", x: q.x, y: q.y + d + 9, x0: q.x - w / 2 },
        { anchor: "start", x: q.x + d + 3, y: q.y, x0: q.x + d + 3 },
        { anchor: "end", x: q.x - d - 3, y: q.y, x0: q.x - d - 3 - w },
        { anchor: "middle", x: q.x, y: q.y - d - 8, x0: q.x - w / 2 },
      ].map((p) => ({ ...p, box: { x0: p.x0, x1: p.x0 + w, y0: p.y - 7, y1: p.y + 7 } }));
      // Un nom qui sortirait de la carte n'est pas une place libre
      const inside = (box) => box.x0 >= 4 && box.x1 <= ui.canvas.clientWidth - 4;
      const free = places.find((p) => inside(p.box) && !boxes.some((b) => hit(b, p.box)));
      const place = free || places[0];
      if (free) boxes.push(free.box);
      q.label.setAttribute("x", place.x);
      q.label.setAttribute("y", place.y);
      q.label.setAttribute("text-anchor", place.anchor);
      q.label.classList.toggle("is-labelled", Boolean(free));
    });
  }

  function render() {
    if (state.current) layout();
  }

  function setYear(idx, { animate = true, duration = null } = {}) {
    state.idx = idx;
    ui.slider.value = String(idx);
    ui.slider.setAttribute("aria-valuetext", String(years[idx]));
    ui.year.textContent = String(years[idx]);

    const targets = rows.map((_, i) => monthsOf(i, idx));
    cancelAnimationFrame(state.anim);
    if (!animate || reduceMotion || !state.current) {
      state.current = targets;
      render();
      updatePanel();
      return;
    }
    const from = state.current;
    const t0 = performance.now();
    const dur = duration || (state.playing ? PAS_LECTURE_MS : 520);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      state.current = targets.map((months, i) => months.map((v, m) => {
        const start = from[i][m] === null ? 0 : from[i][m];
        return v === null ? null : start + (v - start) * e;
      }));
      const R = rayon();
      glyphs.forEach((_, i) => draw(i, R));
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

  function showTooltip(i) {
    const q = glyphs[i];
    ui.tooltip.replaceChildren();
    const strong = document.createElement("strong");
    strong.textContent = `${rows[i].nom} ${years[state.idx]}`;
    const line = document.createElement("span");
    line.textContent = summary(i);
    ui.tooltip.append(strong, line);
    if (state.metric === "chaleur") {
      const list = document.createElement("span");
      list.className = "rose-months";
      monthsOf(i, state.idx).forEach((a, m) => {
        const name = document.createElement("span");
        name.textContent = MOIS[m];
        const track = document.createElement("span");
        track.className = "rose-track";
        if (a !== null) {
          const bar = document.createElement("span");
          const width = Math.min(1, Math.abs(a) / 6) * 50;
          bar.className = `rose-bar d${teinte(a)}`;
          bar.style.width = `${width}%`;
          bar.style.left = `${a < 0 ? 50 - width : 50}%`;
          track.append(bar);
        }
        const amount = document.createElement("span");
        amount.textContent = a === null ? "—" : `${nfEcart.format(a)} °C`;
        list.append(name, track, amount);
      });
      ui.tooltip.append(list);
    }
    ui.tooltip.hidden = false;
    const gap = rayon() * 1.3 + 10;
    const width = ui.tooltip.offsetWidth;
    const x = q.x + gap + width < ui.canvas.clientWidth - 8 ? q.x + gap : q.x - gap - width;
    const y = Math.max(8, Math.min(q.y - 30, ui.canvas.clientHeight - ui.tooltip.offsetHeight - 8));
    ui.tooltip.style.transform = `translate(${Math.max(8, x)}px, ${y}px)`;
  }

  const mark = (i, name, on) => {
    glyphs[i].g.classList.toggle(name, on);
    glyphs[i].label.classList.toggle(name, on);
  };

  function hover(i) {
    if (state.hovered !== null) mark(state.hovered, "is-hovered", false);
    state.hovered = i;
    if (i === null) { ui.tooltip.hidden = true; return; }
    // La rosace n'est pas déplacée dans le document : le navigateur annulerait le clic en cours
    mark(i, "is-hovered", true);
    names.append(glyphs[i].label);
    showTooltip(i);
  }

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
    link.textContent = `Découvrir ${r.nom} ${years[state.idx]}`;
  }

  function select(i) {
    if (state.selected !== null) mark(state.selected, "is-selected", false);
    state.selected = i;
    mark(i, "is-selected", true);
    updatePanel();
    ui.panel.hidden = false;
    const r = rows[i];
    map.flyTo({
      center: [r.lon, r.lat], zoom: 7.6, pitch: 52, bearing: map.getBearing() - 25,
      duration: reduceMotion ? 0 : 2600, essential: true,
    });
  }

  function overview() {
    if (state.selected !== null) mark(state.selected, "is-selected", false);
    state.selected = null;
    ui.panel.hidden = true;
    map.flyTo({ ...overviewCamera(), duration: reduceMotion ? 0 : 2200, essential: true });
  }

  ui.panel.querySelector(".map-panel-close").addEventListener("click", overview);
  ui.reset.addEventListener("click", overview);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.selected !== null) overview();
  });

  // --- Démarrage : les rosaces s'ouvrent pendant que la caméra s'incline -----------------------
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
    ui.canvas.append(overlay);
    drawKey();
    state.current = rows.map(() => MOIS.map(() => -4)); // pétales repliés avant l'ouverture
    map.on("render", render);
    render();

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
  });
})();
