/* =============================================================================
   Six siècles de vendanges : une grappe de 663 grains, un par année depuis 1354.
   Au défilement, la grappe s'égrène et les mêmes grains deviennent une frise, puis un nuage
   de points, puis un instrument de musique. Un grain garde son année d'un bout à l'autre.

   Contrat HTML :
     <script type="application/json" id="data-vendanges">…</script>   réponse de /api/vendanges
     <section data-recit>                       le récit complet (page /vendanges)
       <div class="recit-scene">
         <div class="vin" data-vin data-niveau="0.07"></div>
         <canvas data-grains></canvas>
         <ol class="recit-etapes"><li data-etape="grappe">…</li>…</ol>
       </div>
     </section>
     <div data-grappe><canvas data-grains></canvas></div>              la grappe seule (accueil)

   Étapes : grappe, frise, tendance, precoces, rupture, degres, estimation, musique.
   Le vin (vin.js) reçoit sa surface par l'événement « vin:profil » : elle suit la tendance des
   dates. Sans JavaScript, les étapes se lisent comme un texte ordinaire. Avec
   prefers-reduced-motion, chaque étape est une image fixe.
   ========================================================================== */
(function () {
  "use strict";

  const source = document.getElementById("data-vendanges");
  if (!source) return;
  const D = JSON.parse(source.textContent);
  const R = D.resume, M = D.modele, EST = D.estimations;
  const DERNIERE = EST.length ? EST[EST.length - 1] : null;
  const AN0 = R.annees[0], AN1 = R.annees[1], AN2 = DERNIERE ? DERNIERE.annee : AN1;

  const calme = window.matchMedia("(prefers-reduced-motion: reduce)");
  const borne = (v, a, b) => Math.min(b, Math.max(a, v));
  const melange = (a, b, t) => a + (b - a) * t;
  const lisse = (t) => { t = borne(t, 0, 1); return t * t * (3 - 2 * t); };

  // Hasard reproductible : la grappe a la même forme à chaque visite
  let graine = 1354;
  const hasard = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };

  /* --- Dates ------------------------------------------------------------------- */
  const format = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
  function enDate(jour, annee) {
    const d = new Date(Date.UTC(annee || 2001, 0, jour));
    return format.format(d).replace(/^1 /, "1er ");
  }

  /* Cinq classes, les mêmes que celles de la chaleur sur le reste du site :
     0 bien plus tardive, 2 proche de la moyenne, 4 bien plus précoce */
  function classe(jour) {
    const avance = R.moyenne_avant - jour;
    return avance >= 12 ? 4 : avance >= 4 ? 3 : avance > -4 ? 2 : avance > -12 ? 1 : 0;
  }

  /* --- Tendance des dates : moyenne pondérée par une gaussienne ------------------- */
  function tendance(annees, jours) {
    const S = 9, t = [];
    const fin = annees[annees.length - 1];
    for (let a = AN0; a <= fin; a++) {
      let s = 0, p = 0;
      for (let i = 0; i < annees.length; i++) {
        const e = annees[i] - a;
        if (e < -4 * S || e > 4 * S) continue;
        const g = Math.exp(-(e * e) / (2 * S * S));
        s += g * jours[i]; p += g;
      }
      t.push(s / p);
    }
    const pente = t[t.length - 1] - t[t.length - 2];
    return (a) => {
      // Au bord droit de l'écran, la courbe se prolonge sans cassure
      if (a > fin) return t[t.length - 1] + pente * 14 * (1 - Math.exp(-(a - fin) / 14));
      const u = borne(a - AN0, 0, t.length - 1), i = Math.min(t.length - 2, Math.floor(u));
      return melange(t[i], t[i + 1], u - i);
    };
  }
  const OBSERVEE = tendance(D.annees, D.jours);
  const COMPLETE = tendance(D.annees.concat(EST.map((e) => e.annee)), D.jours.concat(EST.map((e) => e.jour)));

  /* --- La grappe : des sphères réparties sur une forme de révolution bosselée --------- */
  function formerGrappe(n) {
    const profil = (t) => 0.31 * (1 - Math.exp(-(t + 0.035) * 11)) * Math.pow(1 - Math.pow(t, 1.75), 0.6);
    const bosses = (t, a) => 1 + 0.13 * Math.sin(3 * a + 8 * t) * (1 - t) + 0.07 * Math.sin(5 * a - 13 * t);
    // Autant de grains par unité de surface, du haut vers la pointe
    const PAS = 400, cumul = [0];
    for (let i = 1; i <= PAS; i++) {
      const a = profil((i - 1) / PAS), b = profil(i / PAS);
      cumul.push(cumul[i - 1] + ((a + b) / 2) * Math.hypot(1 / PAS, b - a));
    }
    const aire = 2 * Math.PI * cumul[PAS], r = Math.sqrt((1.3 * aire) / (Math.PI * n));
    const p = [];
    let k = 0;
    for (let i = 0; i < n; i++) {
      const voulu = ((i + 0.5) / n) * cumul[PAS];
      while (cumul[k + 1] < voulu) k++;
      const t = (k + (voulu - cumul[k]) / (cumul[k + 1] - cumul[k])) / PAS;
      const a = i * 2.399963 + (hasard() - 0.5) * 0.5;
      const rayon = profil(t) * bosses(t, a) + (hasard() - 0.5) * r * 0.9;
      p.push([Math.cos(a) * rayon, t, Math.sin(a) * rayon]);
    }
    // Les grains se poussent jusqu'à se toucher sans trop se chevaucher
    const min = r * 1.62;
    for (let tour = 0; tour < 14; tour++) {
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const dy = p[j][1] - p[i][1];
          if (dy > min || dy < -min) continue;
          const dx = p[j][0] - p[i][0], dz = p[j][2] - p[i][2], d = Math.hypot(dx, dy, dz);
          if (d >= min || d === 0) continue;
          const f = ((min - d) / d) * 0.25;
          p[i][0] -= dx * f; p[i][1] -= dy * f * 0.5; p[i][2] -= dz * f;
          p[j][0] += dx * f; p[j][1] += dy * f * 0.5; p[j][2] += dz * f;
        }
      }
    }
    return { r, points: p.map(([x, y, z]) => {
      const l = Math.hypot(x, z) || 1;
      const ny = y > 0.8 ? (y - 0.8) * 3.2 : y < 0.08 ? -0.6 : 0;
      const m = Math.hypot(1, ny);
      return { x, y, z, nx: x / l / m, ny: ny / m, nz: z / l / m };
    }) };
  }

  /* --- Grains peints une fois : cinq couleurs, dix éclairages --------------------------- */
  const PEAUX = [
    { clair: "#d3e58c", moyen: "#7fa437", fond: "#35530f", lueur: "#e6f3a0" },
    { clair: "#eef5bd", moyen: "#b3c766", fond: "#63792a", lueur: "#f8fbd0" },
    { clair: "#fbe6d6", moyen: "#d6a29a", fond: "#7a3f49", lueur: "#ffe6cf" },
    { clair: "#efb0cb", moyen: "#ab4274", fond: "#5b1539", lueur: "#ff9cc4" },
    { clair: "#a5517f", moyen: "#5a1238", fond: "#1d020d", lueur: "#d4407f" },
  ];
  const ECLAIRAGES = 10, COTE = 112;
  let sprites = null;

  function peindreGrain(peau, ombre) {
    const c = document.createElement("canvas"); c.width = c.height = COTE;
    const g = c.getContext("2d"), o = COTE / 2, r = o - 2;
    const rond = (x, y, ray, arrets) => {
      const d = g.createRadialGradient(o + x * r, o + y * r, 0, o + x * r, o + y * r, ray * r);
      arrets.forEach(([p, coul]) => d.addColorStop(p, coul));
      g.fillStyle = d; g.fillRect(0, 0, COTE, COTE);
    };
    g.beginPath(); g.arc(o, o, r, 0, 2 * Math.PI); g.clip();
    rond(-0.3, -0.38, 1.55, [[0, peau.clair], [0.38, peau.moyen], [0.95, peau.fond]]);
    // La lumière traverse la pulpe et ressort à l'opposé
    g.globalCompositeOperation = "screen";
    rond(0.42, 0.5, 0.75, [[0, peau.lueur + "70"], [1, peau.lueur + "00"]]);
    g.globalCompositeOperation = "source-over";
    // La pruine, ce voile mat qui couvre les raisins
    rond(-0.12, -0.32, 0.95, [[0, "rgb(214 216 240 / .3)"], [0.55, "rgb(206 204 236 / .14)"], [1, "rgb(200 200 235 / 0)"]]);
    rond(0, 0, 1, [[0.72, "rgb(20 2 12 / 0)"], [1, "rgb(20 2 12 / .5)"]]);
    rond(-0.36, -0.44, 0.2, [[0, "rgb(255 255 255 / .92)"], [0.35, "rgb(255 255 255 / .5)"], [1, "rgb(255 255 255 / 0)"]]);
    if (ombre > 0) { g.fillStyle = `rgb(24 3 14 / ${ombre})`; g.fillRect(0, 0, COTE, COTE); }
    return c;
  }
  const lesSprites = () => sprites || (sprites = PEAUX.map((peau) =>
    Array.from({ length: ECLAIRAGES }, (_, i) => peindreGrain(peau, 0.86 * Math.pow(1 - i / (ECLAIRAGES - 1), 1.25)))));

  /* Feuille de vigne : cinq lobes dentelés autour du pétiole */
  function peindreFeuille(g, x, y, taille, angle, teinte) {
    g.save(); g.translate(x, y); g.rotate(angle); g.scale(taille, taille);
    const lobes = [[0, 1], [0.98, 0.86], [-0.98, 0.86], [1.95, 0.62], [-1.95, 0.62]];
    const contour = (a) => {
      let r = 0.3;
      lobes.forEach(([c, l]) => { const e = (a - c) / 0.42; r = Math.max(r, l * Math.exp(-e * e * 0.62)); });
      return r * (1 - 0.055 * Math.abs(((a * 7.5) % 1 + 1) % 1 - 0.5) * 2);
    };
    g.beginPath(); g.moveTo(0, 0);
    for (let a = -2.62; a <= 2.62; a += 0.035) { const r = contour(a); g.lineTo(Math.sin(a) * r, -Math.cos(a) * r); }
    g.closePath();
    const d = g.createRadialGradient(-0.2, -0.5, 0.05, 0, -0.3, 1.1);
    d.addColorStop(0, teinte[0]); d.addColorStop(1, teinte[1]);
    g.fillStyle = d; g.fill();
    g.strokeStyle = teinte[2]; g.lineCap = "round";
    lobes.forEach(([a, l]) => {
      const bout = [Math.sin(a) * l * 0.9, -Math.cos(a) * l * 0.9];
      g.lineWidth = 0.022; g.beginPath(); g.moveTo(0, 0); g.lineTo(bout[0], bout[1]); g.stroke();
      g.lineWidth = 0.011;
      [0.4, 0.62].forEach((k) => [-0.55, 0.55].forEach((e) => {
        g.beginPath(); g.moveTo(bout[0] * k, bout[1] * k);
        g.lineTo(bout[0] * k + Math.sin(a + e) * l * 0.26, bout[1] * k - Math.cos(a + e) * l * 0.26); g.stroke();
      }));
    });
    g.restore();
  }

  /* ================================================================================== */
  function creer(racine) {
    const recit = racine.hasAttribute("data-recit");
    const canvas = racine.querySelector("canvas[data-grains]"), g = canvas.getContext("2d");
    const scene = canvas.parentElement;
    const vin = scene.querySelector("[data-vin]");
    const etapes = [...racine.querySelectorAll("[data-etape]")];
    const noms = recit ? etapes.map((e) => e.dataset.etape) : ["grappe"];
    let w = 0, h = 0, ech = 1, etroit = false, bord = 0;
    let etape = 0, visible = true, anim = 0, dernier = 0, temps = 0, angle = 0.4;
    let couleurs = {};
    const pointeur = { x: -1e4, y: -1e4, la: false };

    /* --- Grains --- */
    graine = 1354;
    const grappe = formerGrappe(D.annees.length);
    const grains = D.annees.map((annee, i) => ({
      annee, jour: D.jours[i], c: classe(D.jours[i]), t: D.temperatures[annee], p: grappe.points[i],
      x: 0, y: 0, vx: 0, vy: 0, r: 0, relief: 1, alpha: 1, z: 0, eclat: 0, etape: "grappe", attente: 0, hasard: hasard(),
    }));
    if (recit) {
      EST.forEach((e) => grains.push({
        annee: e.annee, jour: e.jour, c: classe(e.jour), t: e.temperature, estime: true,
        x: 0, y: 0, vx: 0, vy: 0, r: 0, relief: 0, alpha: 0, z: 0, eclat: 0, etape: "grappe", attente: 0, hasard: hasard(),
      }));
    }
    const ordre = grains.map((_, i) => i);

    /* Grandeurs animées, chacune tirée vers sa cible */
    const etat = { x0: AN0, x1: AN1, avecEst: 0, vin: 0, plat: 0.085, frise: 0, degres: 0, jours: 0, precoces: 0, moyennes: 0, droite: 0, futur: 0, tige: 1, t1: 18.6 };
    const cible = { ...etat };

    function viser(nom) {
      const temporel = ["frise", "tendance", "precoces", "rupture", "musique"].includes(nom);
      const nuage = nom === "degres" || nom === "estimation";
      cible.x0 = nom === "rupture" ? 1900 : AN0;
      cible.x1 = nom === "musique" ? AN2 : AN1;
      cible.avecEst = nom === "musique" ? 1 : 0;
      cible.vin = ["tendance", "precoces", "rupture", "musique"].includes(nom) ? 1 : 0;
      cible.plat = nom === "grappe" ? 0.085 : 0.05;
      cible.frise = temporel ? 1 : 0;
      cible.degres = nuage ? 1 : 0;
      cible.jours = temporel || nuage ? 1 : 0;
      cible.precoces = nom === "precoces" ? 1 : 0;
      cible.moyennes = nom === "tendance" || nom === "rupture" ? 1 : 0;
      cible.droite = nuage ? 1 : 0;
      cible.futur = nom === "estimation" ? 1 : 0;
      cible.tige = nom === "grappe" ? 1 : 0;
      cible.t1 = nom === "estimation" && DERNIERE ? Math.max(18.6, DERNIERE.temperature + 0.5) : 18.6;
    }

    /* --- Repère : années ou degrés en x, date en y (tôt = haut) --- */
    const marge = () => (etroit ? 14 : Math.max(24, w * 0.03));
    const gaucheA = () => (etroit ? 16 : marge() + 72), droiteA = () => w - (etroit ? 26 : marge() + 26);
    const xAnnee = (a) => melange(gaucheA(), droiteA(), (a - etat.x0) / (etat.x1 - etat.x0));
    const chaleurs = Object.values(D.temperatures), T0 = Math.min(...chaleurs) - 0.35;
    const gaucheT = () => (etroit ? 70 : Math.max(bord, w * 0.12)), droiteT = () => w - (etroit ? 22 : Math.max(bord, w * 0.08));
    const xDegre = (t) => melange(gaucheT(), droiteT(), (t - T0) / (etat.t1 - T0));
    let pasJour = 0.5 / 74;
    const hauteurJour = (j) => 0.085 + (302 - j) * pasJour;
    /* Bas du texte d'une étape dans la scène, sans tenir compte des transitions en cours */
    const basTexte = (e) => e.parentElement.offsetTop + e.lastElementChild.getBoundingClientRect().bottom - e.getBoundingClientRect().top;
    /* L'échelle se cale sous le texte le plus long : le 15 août ne passe jamais derrière un bouton */
    function calerJours() {
      if (!recit) return;
      const libre = 0.915 - (Math.max(...etapes.slice(1).map(basTexte)) + 26) / h;
      pasJour = borne(libre / (302 - (etroit ? 219 : 227)), 0.3 / 74, 0.5 / 74);
    }
    const yJour = (j) => h * (1 - hauteurJour(j));
    /* La surface du vin, de 0 à 1 : plate, ou calée sur la tendance des dates */
    function hauteurVin(part) {
      if (etat.vin < 0.001) return etat.plat;
      const a = melange(etat.x0, etat.x1, (part * w - gaucheA()) / (droiteA() - gaucheA()));
      return melange(etat.plat, hauteurJour(melange(OBSERVEE(a), COMPLETE(a), etat.avecEst)), etat.vin);
    }
    const ySurface = (x) => h * (1 - hauteurVin(x / w));

    /* --- Où va chaque grain à chaque étape --- */
    let cadreG = { x: 0, y: 0, t: 0 };
    const but = { x: 0, y: 0, r: 0, relief: 0, alpha: 1, z: 0, ombre: 0 };
    const LUM = [-0.5, -0.5, 0.71];
    function placer(n) {
      const nom = n.etape, taille = etroit ? 2.1 : borne(w / 420, 2.6, 4.4);
      but.alpha = 1; but.relief = 0; but.z = 0; but.r = taille;
      if (nom === "grappe") {
        if (n.estime) { but.x = xAnnee(n.annee); but.y = h * 1.1; but.alpha = 0; return; }
        const p = n.p, co = Math.cos(angle), si = Math.sin(angle), T = cadreG.t;
        const x = p.x * co + p.z * si, z = p.z * co - p.x * si, persp = 1 + z * 0.42;
        const balance = Math.sin(temps * 0.7) * 0.018 + borne((pointeur.x - cadreG.x) / w, -1, 1) * (pointeur.la ? 0.03 : 0);
        but.x = cadreG.x + (x * persp + p.y * balance) * T;
        but.y = cadreG.y + (0.5 + (p.y - 0.5) * (1 + z * 0.12)) * T;
        but.r = grappe.r * T * persp * (0.97 + n.hasard * 0.12) * (z < 0 ? 1.28 : 1);   // derrière, ils bouchent les trous
        but.relief = 1; but.z = z;
        const nx = p.nx * co + p.nz * si, nz = p.nz * co - p.nx * si;
        n.ombre = borne(0.5 + 0.62 * (nx * LUM[0] + p.ny * LUM[1] + nz * LUM[2]), 0, 1);
        return;
      }
      if (nom === "degres" || nom === "estimation") {
        const la = n.t !== undefined && (!n.estime || (nom === "estimation" && n.annee === AN2));
        if (!la) { but.x = n.x || xAnnee(n.annee); but.y = h * 1.12; but.alpha = 0.9; return; }
        but.x = xDegre(n.t); but.y = yJour(n.jour);
        but.r = n.estime ? taille * 2.1 : taille * 1.45;
        return;
      }
      but.x = xAnnee(n.annee); but.y = yJour(n.jour);
      if (n.estime && nom !== "musique") { but.y = h * 1.1; but.alpha = 0; return; }
      if (nom === "rupture") { but.r = etroit ? 3 : 5.2; if (n.annee < etat.x0 - 1) but.alpha = 0; }
      if (nom === "precoces") {
        const oui = n.jour <= R.seuil_precoce;
        but.alpha = oui ? 1 : 0.22; but.r = oui ? taille * 1.55 : taille;
      }
      if (n.estime && n.annee === AN2) but.r = taille * 1.8;
    }

    function changer(i, sec) {
      if (i === etape && !sec) return;
      const avant = noms[etape];
      etape = i;
      const nom = noms[i];
      etapes.forEach((e, k) => e.classList.toggle("est-active", k === i));
      racine.dataset.etapeActive = nom;
      viser(nom);
      if (nom !== "musique") musique.arreter();
      grains.forEach((n, k) => {
        const rang = k / grains.length;
        n.attente = calme.matches || sec ? 0
          : avant === "grappe" ? 0.05 + rang * 0.75 + n.hasard * 0.12       // la grappe s'égrène dans l'ordre des années
          : nom === "grappe" ? (1 - rang) * 0.5
          : nom === "degres" ? n.hasard * 0.55
          : n.hasard * 0.2;
        n.suivante = nom;
      });
      if (calme.matches || sec) fixer();
    }

    /* Sans animation : chacun directement à sa place */
    function fixer() {
      Object.assign(etat, cible);
      grains.forEach((n) => {
        if (n.suivante) n.etape = n.suivante;
        placer(n);
        Object.assign(n, { x: but.x, y: but.y, r: but.r, relief: but.relief, alpha: but.alpha, z: but.z, vx: 0, vy: 0, attente: 0 });
      });
      if (vin) vin.dispatchEvent(new CustomEvent("vin:profil", { detail: { hauteur: hauteurVin } }));
      dessiner();
    }

    /* --- Mouvement --- */
    function avancer(dt) {
      temps += dt;
      if (noms[etape] === "grappe" || etat.tige > 0.02) angle += dt * 0.16;
      const f = 1 - Math.exp(-dt * 3.4);
      Object.keys(etat).forEach((k) => { etat[k] += (cible[k] - etat[k]) * f; });
      const fr = 1 - Math.exp(-dt * 7);
      grains.forEach((n) => {
        if (n.attente > 0) { n.attente -= dt; if (n.attente <= 0) n.etape = n.suivante || n.etape; }
        placer(n);
        const enGrappe = n.etape === "grappe";
        const chute = (n.etape === "degres" || n.etape === "estimation") && but.y > h;
        if (chute) {                                       // le grain tombe dans le vin
          const s = ySurface(n.x), dessous = n.y > s;
          n.vy += (dessous ? 260 : 1900) * dt;
          if (dessous) n.vy *= Math.exp(-dt * 5);
          if (!dessous && n.y + n.vy * dt > s && n.hasard < 0.3 && vin) onde(n.x, -2.4, 16);
          n.y = Math.min(n.y + n.vy * dt, h * 1.1);
          if (dessous) n.alpha += (0 - n.alpha) * fr * 0.35;
          n.vx = 0;
        } else {
          const raide = enGrappe ? 90 : 62, frein = enGrappe ? 15 : 12.5;
          n.vx += ((but.x - n.x) * raide - n.vx * frein) * dt;
          n.vy += ((but.y - n.y) * raide - n.vy * frein) * dt;
          if (pointeur.la && enGrappe) {                   // les grains s'écartent sous le doigt
            const dx = n.x - pointeur.x, dy = n.y - pointeur.y, d = Math.hypot(dx, dy) || 1, portee = grappe.r * cadreG.t * 3.4;
            if (d < portee) { const p = (1 - d / portee) * 2600 * dt; n.vx += (dx / d) * p; n.vy += (dy / d) * p; }
          }
          n.x += n.vx * dt; n.y += n.vy * dt;
          n.alpha += (but.alpha - n.alpha) * fr;
        }
        n.r += (but.r - n.r) * fr; n.relief += (but.relief - n.relief) * fr * 0.8; n.z += (but.z - n.z) * fr;
        n.eclat *= Math.exp(-dt * 2.6);
      });
    }
    function onde(x, force, largeur) { if (vin) vin.dispatchEvent(new CustomEvent("vin:onde", { detail: { x, force, largeur } })); }

    /* --- Dessin --- */
    function texte(t, x, y, coul, opt) {
      const o = opt || {};
      g.font = `${o.gras || 500} ${o.taille || 13}px "Hanken Grotesk", system-ui, sans-serif`;
      if (o.affiche) g.font = `500 ${o.taille}px "Bodoni Moda", Didot, Georgia, serif`;
      g.textAlign = o.align || "left"; g.textBaseline = o.base || "alphabetic";
      if (o.halo) { g.lineWidth = o.trait || 5; g.lineJoin = "round"; g.strokeStyle = o.halo; g.strokeText(t, x, y); }
      g.fillStyle = coul; g.fillText(t, x, y);
    }

    function dessinerAxes() {
      if (etat.jours > 0.01) {
        const enNuage = etat.degres > 0.5, ax = enNuage ? gaucheT() - 12 : marge();
        [[227, "15 août"], [244, "1er sept."], [258, "15 sept."], [274, "1er oct."], [288, "15 oct."]].forEach(([j, nom]) => {
          const y = yJour(j), sous = y > ySurface(ax + 20), debut = enNuage || etroit ? ax : ax + 62;
          g.globalAlpha = etat.jours * (sous ? 0.3 : 0.55);
          g.strokeStyle = sous ? couleurs.surVin2 : couleurs.trait; g.lineWidth = 1;
          g.beginPath(); g.moveTo(debut, y); g.lineTo(w - marge(), y); g.stroke();
          g.globalAlpha = etat.jours;
          texte(nom, enNuage ? ax - 6 : ax, enNuage || !etroit ? y + 4 : y - 5, sous ? couleurs.surVin : couleurs.encre2,
            { align: enNuage ? "right" : "left", taille: etroit ? 11 : 13, halo: sous ? couleurs.corps : couleurs.papier });
        });
      }
      if (etat.frise > 0.01) {
        const etendue = etat.x1 - etat.x0, pas = etendue > 400 ? (etroit ? 200 : 100) : etendue > 200 ? 50 : 20;
        g.globalAlpha = etat.frise;
        for (let a = Math.ceil(etat.x0 / pas) * pas; a <= etat.x1; a += pas) {
          texte(String(a), borne(xAnnee(a), 20, w - 20), h - 14, couleurs.surVin, { align: "center", taille: etroit ? 11 : 13 });
        }
      }
      if (etat.degres > 0.01) {
        g.globalAlpha = etat.degres;
        for (let t = 14; t <= etat.t1; t++) texte(`${t} °C`, xDegre(t), h - 12, couleurs.surVin, { align: "center", taille: etroit ? 11 : 13 });
      }
      g.globalAlpha = 1;
    }

    function dessinerDroite() {
      if (etat.droite < 0.01 || !M) return;
      const jour = (t) => M.origine + M.pente * t;
      const a = T0 + 0.35, fin = melange(a, M.temperature_max, etat.droite);
      g.globalAlpha = etat.droite; g.strokeStyle = couleurs.encre; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(xDegre(a), yJour(jour(a))); g.lineTo(xDegre(fin), yJour(jour(fin))); g.stroke();
      if (etat.futur > 0.01 && DERNIERE) {                 // au-delà des années apprises : en pointillé
        const t = melange(M.temperature_max, DERNIERE.temperature, etat.futur);
        g.setLineDash([5, 6]); g.beginPath();
        g.moveTo(xDegre(M.temperature_max), yJour(jour(M.temperature_max))); g.lineTo(xDegre(t), yJour(jour(t))); g.stroke();
        g.setLineDash([]);
        const x = xDegre(DERNIERE.temperature), haut = yJour(DERNIERE.bas), bas = yJour(DERNIERE.haut);
        g.globalAlpha = lisse(etat.futur * 1.5 - 0.5); g.strokeStyle = couleurs.vin; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x, haut); g.lineTo(x, bas); g.moveTo(x - 7, haut); g.lineTo(x + 7, haut); g.moveTo(x - 7, bas); g.lineTo(x + 7, bas); g.stroke();
        texte(String(AN2), x - 18, yJour(DERNIERE.jour) + 9, couleurs.encre, { affiche: true, taille: etroit ? 26 : 38, align: "right", halo: couleurs.papier });
      }
      g.globalAlpha = 1;
    }

    /* Années nommées : assez espacées pour ne jamais se recouvrir */
    const NOMMEES = etroit0() ? [1556, 1719, 1893, 2003] : [1434, 1473, 1556, 1603, 1719, 1822, 1893, 1976, 2003, 2018];
    function etroit0() { return window.innerWidth < 720; }
    function dessinerNoms() {
      if (etat.precoces > 0.01) {
        g.globalAlpha = etat.precoces;
        grains.forEach((n) => {
          if (!NOMMEES.includes(n.annee) || n.jour > R.seuil_precoce) return;
          const droite = n.annee === 2018, gauche = n.annee === 2003;
          texte(String(n.annee), n.x + (droite ? 8 : gauche ? -9 : 0), n.y - (droite || gauche ? -4 : 11), couleurs.encre,
            { align: droite ? "left" : gauche ? "right" : "center", gras: 650, taille: etroit ? 12 : 14, halo: couleurs.papier });
        });
      }
      if (etat.moyennes > 0.01) {
        const zoom = lisse((etat.x0 - AN0) / (1900 - AN0) * 1.4 - 0.4);
        const poser = (a, b, jour, force) => {
          if (force < 0.02) return;
          const x0 = Math.max(xAnnee(a), gaucheA()), x1 = xAnnee(b), y = yJour(jour), xm = etroit ? borne((x0 + x1) / 2, 75, w - 75) : (x0 + x1) / 2;
          g.globalAlpha = etat.moyennes * force; g.strokeStyle = couleurs.surVin; g.lineWidth = 1.5; g.setLineDash([2, 5]); g.lineCap = "round";
          g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.setLineDash([]);
          // La date se lit dans le vin, sous le point le plus bas de la surface à cet endroit
          const l = etroit ? 55 : 110, creux = Math.max(y, ySurface(xm - l), ySurface(xm), ySurface(xm + l));
          texte(enDate(jour), xm, creux + (etroit ? 30 : 48), couleurs.surVin, { affiche: true, taille: etroit ? 22 : 38, align: "center", halo: couleurs.corps, trait: 12 });
        };
        poser(AN0, R.rupture - 1, R.moyenne_avant, 1);
        poser(R.rupture, AN1, R.moyenne_apres, zoom);
      }
      if (etat.avecEst > 0.4 && DERNIERE) {
        const n = grains[grains.length - 1];
        g.globalAlpha = (etat.avecEst - 0.4) / 0.6;
        texte(String(AN2), n.x - n.r - 8, n.y + 5, couleurs.encre, { align: "right", gras: 650, taille: etroit ? 13 : 16, halo: couleurs.papier });
      }
      if (musique.annee && noms[etape] === "musique") {
        g.globalAlpha = 1;
        const x = xAnnee(musique.annee);
        texte(String(musique.annee), borne(x, 60, w - 60), h - 44, couleurs.surVin, { affiche: true, taille: etroit ? 34 : 54, align: "center" });
      }
      g.globalAlpha = 1;
    }

    function dessinerTige() {
      const a = etat.tige;
      if (a < 0.02) return;
      const { x, y, t } = cadreG, u = t / 100, monte = (1 - a) * -80;
      g.save(); g.globalAlpha = lisse(a); g.translate(x, y + monte);
      g.lineCap = "round"; g.strokeStyle = couleurs.bois; g.lineWidth = 2.6 * u;
      g.beginPath(); g.moveTo(-34 * u, -13 * u); g.bezierCurveTo(-16 * u, -17 * u, 6 * u, -9 * u, 36 * u, -14 * u); g.stroke();
      g.strokeStyle = "#8a9a4a"; g.lineWidth = 1.5 * u;
      g.beginPath(); g.moveTo(1 * u, -12.5 * u); g.bezierCurveTo(4 * u, -6 * u, -1 * u, -2 * u, 0, 7 * u); g.stroke();
      g.lineWidth = 0.55 * u; g.beginPath(); g.moveTo(14 * u, -12.5 * u);          // une vrille
      for (let k = 0; k <= 60; k++) { const v = k / 60; g.lineTo((14 + v * 17 + Math.sin(v * 15) * 4.2 * v) * u, (-12.5 + v * 13 - Math.cos(v * 15) * 3.6 * v) * u); }
      g.stroke();
      const vent = Math.sin(temps * 0.9) * 0.03;
      peindreFeuille(g, -7 * u, -12 * u, 25 * u, -1.75 + vent, ["#8fb04a", "#3f6420", "rgb(222 236 170 / .55)"]);
      peindreFeuille(g, 4 * u, -13 * u, 21 * u, 1.35 - vent, ["#7da03c", "#34561a", "rgb(222 236 170 / .5)"]);
      g.restore();
    }

    function dessiner() {
      g.setTransform(ech, 0, 0, ech, 0, 0);
      g.clearRect(0, 0, w, h);
      dessinerAxes(); dessinerDroite(); dessinerTige();
      if (etat.tige > 0.02) ordre.sort((a, b) => grains[a].z - grains[b].z);
      const S = lesSprites();
      ordre.forEach((i) => {
        const n = grains[i];
        if (n.alpha < 0.01 || n.x < -40 || n.x > w + 40) return;
        if (n.relief > 0.02) {
          g.globalAlpha = n.alpha * Math.min(1, n.relief * 1.6);
          const o = Math.round((n.ombre === undefined ? 1 : melange(1, n.ombre, n.relief)) * (ECLAIRAGES - 1));
          g.drawImage(S[n.c][o], n.x - n.r, n.y - n.r, 2 * n.r, 2 * n.r);
        }
        if (n.relief < 0.98) {
          const immerge = n.y > ySurface(n.x);
          g.globalAlpha = n.alpha * (1 - n.relief) * (immerge ? 0.9 : 1);
          const coul = (immerge ? couleurs.sous : couleurs.points)[n.c], r = n.r * (1 + n.eclat * 1.6);
          g.beginPath(); g.arc(n.x, n.y, r, 0, 2 * Math.PI);
          if (n.estime) { g.lineWidth = Math.max(1.6, n.r * 0.5); g.strokeStyle = coul; g.stroke(); }
          else { g.fillStyle = coul; g.fill(); }
          if (n.eclat > 0.04) {
            g.globalAlpha = n.eclat * 0.7; g.lineWidth = 1.5; g.strokeStyle = coul;
            g.beginPath(); g.arc(n.x, n.y, n.r + (1 - n.eclat) * 34, 0, 2 * Math.PI); g.stroke();
          }
        }
      });
      g.globalAlpha = 1;
      dessinerNoms();
      lireSurvol();
    }

    /* --- Lecture d'un grain sous le pointeur --- */
    const bulle = document.createElement("p");
    bulle.className = "grain-bulle"; bulle.hidden = true; bulle.setAttribute("aria-hidden", "true");
    bulle.append(document.createElement("strong"), document.createElement("span"));
    scene.append(bulle);
    let lu = null;
    function lireSurvol() {
      let choix = null, min = 1e9;
      if (pointeur.la) {
        const enGrappe = noms[etape] === "grappe";
        grains.forEach((n) => {
          if (n.alpha < 0.15 || (enGrappe && n.z < 0)) return;
          const d = Math.hypot(n.x - pointeur.x, n.y - pointeur.y), max = enGrappe ? n.r : 26;
          const cout = enGrappe ? d - n.z * 60 : d;
          if (d < max && cout < min) { min = cout; choix = n; }
        });
      }
      if (choix) {
        if (choix !== lu) {
          bulle.children[0].textContent = choix.annee;
          bulle.children[1].textContent = choix.estime
            ? `vers le ${enDate(choix.jour, choix.annee)}, estimation` : `le ${enDate(choix.jour, choix.annee)}`;
        }
        bulle.hidden = false;
        const l = bulle.offsetWidth, dessus = choix.y - choix.r - bulle.offsetHeight - 10;
        bulle.style.transform = `translate(${borne(choix.x - l / 2, 8, w - l - 8).toFixed(1)}px,${(dessus > 80 ? dessus : choix.y + choix.r + 12).toFixed(1)}px)`;
        g.globalAlpha = 1; g.lineWidth = 2; g.strokeStyle = choix.y > ySurface(choix.x) ? couleurs.surVin : couleurs.encre;
        g.beginPath(); g.arc(choix.x, choix.y, choix.r + 2.5, 0, 2 * Math.PI); g.stroke();
      } else bulle.hidden = true;
      lu = choix;
    }
    scene.addEventListener("pointermove", (e) => {
      const r = scene.getBoundingClientRect();
      pointeur.x = e.clientX - r.left; pointeur.y = e.clientY - r.top;
      pointeur.la = !e.target.closest("a, button");
      if (!anim) dessiner();
    }, { passive: true });
    scene.addEventListener("pointerleave", () => { pointeur.la = false; if (!anim) dessiner(); });

    /* --- Musique : un verre par année, la note monte quand la vendange avance --- */
    const musique = (() => {
      const DEBIT = 13.4, GAMME = [0, 3, 5, 7, 10];            // pentatonique mineure, sur trois octaves
      const bouton = racine.querySelector("[data-musique]");
      let ctx = null, sortie = null, debut = 0, prochain = 0, joue = 0, horloge = 0, bourdon = null;
      const api = { annee: 0, actif: false, arreter, avancer: suivre };
      const suite = grains;
      const hauteur = (j) => {
        const k = Math.round(borne((296 - j) / (296 - 228), 0, 1) * 15);
        return 196 * Math.pow(2, (GAMME[k % 5] + 12 * Math.floor(k / 5)) / 12);
      };
      function preparer() {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const compresseur = ctx.createDynamicsCompressor(), salle = ctx.createConvolver(), retour = ctx.createGain();
        const n = Math.round(ctx.sampleRate * 2.4), rep = ctx.createBuffer(2, n, ctx.sampleRate);
        for (let c = 0; c < 2; c++) { const d = rep.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
        salle.buffer = rep; retour.gain.value = 0.5;
        sortie = ctx.createGain(); sortie.gain.value = 0.55;
        sortie.connect(compresseur); sortie.connect(salle); salle.connect(retour); retour.connect(compresseur);
        compresseur.connect(ctx.destination);
      }
      function verre(n, t) {
        const f = hauteur(n.jour), rare = Math.abs(n.c - 2) / 2, duree = 0.9 + rare * 1.1, fort = 0.05 + rare * 0.075;
        const v = ctx.createGain(), place = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(fort, t + 0.018); v.gain.exponentialRampToValueAtTime(0.0004, t + duree);
        [[1, 1], [2.01, 0.22], [3.9, 0.07]].forEach(([k, a]) => {
          const o = ctx.createOscillator(), ga = ctx.createGain();
          o.frequency.value = f * k; ga.gain.value = a; o.connect(ga); ga.connect(v); o.start(t); o.stop(t + duree + 0.05);
        });
        if (place) { place.pan.value = borne((n.annee - AN0) / (AN2 - AN0) * 1.6 - 0.8, -1, 1); v.connect(place); place.connect(sortie); } else v.connect(sortie);
      }
      function lancer() {
        if (!ctx) preparer();
        ctx.resume();
        sortie.gain.cancelScheduledValues(ctx.currentTime); sortie.gain.setValueAtTime(0.55, ctx.currentTime);
        debut = ctx.currentTime + 0.25; prochain = joue = 0; api.actif = true;
        // Bourdon : deux notes graves qui montent avec la tendance
        const ga = ctx.createGain(); ga.gain.setValueAtTime(0, ctx.currentTime); ga.gain.linearRampToValueAtTime(0.055, ctx.currentTime + 3); ga.connect(sortie);
        bourdon = { ga, o: [98, 146.8].map((f) => { const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = f; o.connect(ga); o.start(); return { o, f }; }) };
        horloge = setInterval(programmer, 60);
        marquer();
      }
      function programmer() {
        const t = ctx.currentTime;
        while (prochain < suite.length && debut + prochain / DEBIT < t + 0.25) { verre(suite[prochain], debut + prochain / DEBIT); prochain++; }
        const i = Math.floor((t - debut) * DEBIT);
        if (i >= 0 && i < suite.length) {
          const hausse = Math.pow(2, (R.moyenne_avant - COMPLETE(suite[i].annee)) / 40);
          bourdon.o.forEach(({ o, f }) => o.frequency.setTargetAtTime(f * hausse, t, 0.4));
        }
        if (!anim) suivre();                                    // animations réduites : on suit quand même l'année
        if (i > suite.length + DEBIT * 2.5) arreter();
      }
      function suivre() {                                       // appelé à chaque trame : le grain qui sonne saute
        if (!api.actif) return;
        const i = Math.min(suite.length, Math.floor((ctx.currentTime - debut) * DEBIT) + 1);
        while (joue < i) {
          const n = suite[joue++];
          n.eclat = n.estime || Math.abs(n.c - 2) === 2 ? 1 : 0.6; n.vy -= 90 + Math.abs(n.c - 2) * 55;
          if (joue % 3 === 0) onde(n.x, 1.5 + Math.abs(n.c - 2) * 0.8, 20);
          api.annee = n.annee;
        }
        if (!anim) dessiner();
      }
      function arreter() {
        if (!api.actif) return;
        api.actif = false; api.annee = 0; clearInterval(horloge);
        const t = ctx.currentTime;
        sortie.gain.setTargetAtTime(0, t, 0.12);
        if (bourdon) { bourdon.o.forEach(({ o }) => o.stop(t + 1)); bourdon = null; }
        marquer();
        if (!anim) dessiner();
      }
      function marquer() {
        if (!bouton) return;
        bouton.textContent = api.actif ? "Arrêter la musique" : "Lancer la musique";
        bouton.setAttribute("aria-pressed", String(api.actif));
      }
      if (bouton) {
        if (!(window.AudioContext || window.webkitAudioContext)) bouton.hidden = true;
        bouton.addEventListener("click", () => (api.actif ? arreter() : lancer()));
      }
      document.addEventListener("visibilitychange", () => { if (document.hidden) arreter(); });
      return api;
    })();

    /* --- Boucle, taille, thème --- */
    function trame(t) {
      anim = requestAnimationFrame(trame);
      const ecoule = t - dernier;
      if (dernier && ecoule < 12) return;
      const dt = dernier ? Math.min(ecoule / 1000, 0.04) : 0.016;
      dernier = t;
      musique.avancer(); avancer(dt); dessiner();
      // Repli SVG du vin : il ne se redessine que si on le lui demande
      if (vin && vin.dataset.vinRendu === "svg" && Math.abs(etat.vin - cible.vin) + Math.abs(etat.plat - cible.plat) > 0.002) poserVin();
    }
    const lancer = () => { if (!anim && visible && !document.hidden && !calme.matches && w) { dernier = 0; anim = requestAnimationFrame(trame); } };
    const arreter = () => { cancelAnimationFrame(anim); anim = 0; };
    function poserVin() { if (vin) vin.dispatchEvent(new CustomEvent("vin:profil", { detail: { hauteur: hauteurVin } })); }

    function dimensionner() {
      if (scene.clientWidth < 2) return;
      const premier = !w;
      w = scene.clientWidth; h = scene.clientHeight; etroit = w < 720;
      ech = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * ech); canvas.height = Math.round(h * ech);
      bord = Math.max(16, (w - 1240) / 2);
      calerJours();
      if (recit) {
        // La grappe pend sous le menu, ou sous le texte quand l'écran est étroit
        const place = (h * 0.915 - 4 - (etroit ? basTexte(etapes[0]) : 70)) / 1.26;
        const t = etroit ? borne(place, h * 0.26, h * 0.46) : Math.min(h * 0.65, w * 0.5, place);
        cadreG = { x: etroit ? w * 0.5 : w * 0.735, y: h * 0.915 - t - 4, t };
      } else {
        const t = Math.min(h * 0.71, w * 1.2);
        cadreG = { x: w / 2, y: (h - t) * 0.8, t };
      }
      if (premier || calme.matches) {
        viser(noms[etape]); grains.forEach((n) => { n.etape = n.suivante = noms[etape]; }); fixer();
      } else if (!anim) dessiner();
    }
    function lireCouleurs() {
      const st = getComputedStyle(scene), v = (n) => st.getPropertyValue(n).trim();
      couleurs = {
        encre: v("--ink"), encre2: v("--ink-2"), papier: v("--paper"), trait: v("--axis"), vin: v("--wine"), corps: v("--vin"),
        surVin: v("--sur-vin"), surVin2: v("--sur-vin-2"), bois: v("--bois") || "#7a5a45",
        points: [0, 1, 2, 3, 4].map((i) => v(`--grain-${i}`)), sous: [0, 1, 2, 3, 4].map((i) => v(`--immerge-${i}`)),
      };
    }
    const theme = () => { lireCouleurs(); if (!anim) dessiner(); };
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", theme);
    calme.addEventListener("change", () => { arreter(); if (calme.matches) fixer(); else lancer(); });
    document.addEventListener("visibilitychange", () => (document.hidden ? arreter() : lancer()));
    new IntersectionObserver((l) => {
      visible = l[l.length - 1].isIntersecting;
      if (visible) lancer(); else { arreter(); musique.arreter(); }
    }).observe(scene);

    /* --- Défilement : une étape par écran --- */
    if (recit) {
      racine.classList.add("est-anime");
      racine.style.setProperty("--n", noms.length);
      const course = () => racine.offsetHeight - window.innerHeight;
      const suivre = () => {
        const p = borne(-racine.getBoundingClientRect().top / course(), 0, 1);
        changer(Math.round(p * (noms.length - 1)));
      };
      const aller = (i, direct) => window.scrollTo({
        top: racine.getBoundingClientRect().top + window.scrollY + (course() * i) / (noms.length - 1),
        behavior: direct || calme.matches ? "instant" : "smooth",
      });
      window.addEventListener("scroll", suivre, { passive: true });
      // Les étapes sont superposées : un lien ou le clavier vers l'une d'elles fait défiler la page
      const versAncre = (ancre, direct) => {
        const i = etapes.findIndex((e) => e.id && `#${e.id}` === ancre);
        if (i >= 0) aller(i, direct);
        return i >= 0;
      };
      racine.addEventListener("click", (e) => {
        const lien = e.target.closest('a[href^="#"]');
        if (lien && versAncre(lien.getAttribute("href"))) e.preventDefault();
      });
      racine.addEventListener("focusin", (e) => {
        const li = e.target.closest("[data-etape]"), i = etapes.indexOf(li);
        if (i >= 0 && i !== etape && e.target.matches(":focus-visible")) aller(i);
      });
      lireCouleurs(); dimensionner(); changer(0, true); suivre();
      // Adresse avec ancre : après le défilement que le navigateur fait lui-même au chargement
      if (location.hash) window.addEventListener("load", () => setTimeout(() => versAncre(location.hash, true)));
      window.addEventListener("hashchange", () => versAncre(location.hash, true));
      requestAnimationFrame(() => requestAnimationFrame(() => racine.classList.add("est-pret")));
    } else { lireCouleurs(); dimensionner(); }
    poserVin();
    new ResizeObserver(() => { if (scene.clientWidth !== w || scene.clientHeight !== h) dimensionner(); }).observe(scene);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(dimensionner);
    lancer();
  }

  document.querySelectorAll("[data-recit], [data-grappe]").forEach(creer);
})();
