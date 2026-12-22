/* =============================================================================
   Le cep : une coupe de tronc où chaque cerne est une saison.
   De la première année au cœur à la dernière sous l'écorce ; sur chaque cerne, les 183 jours du
   1er avril au 30 septembre, dans le sens des aiguilles d'une montre. La couleur est l'écart de
   température à la normale (/api/appellations/{id}/cernes), avec la palette du reste du site.

   Contrat HTML :
     <section data-cep data-app="bandol" data-nom="Bandol" data-annee="2026">
       <canvas></canvas>
       <p data-cep-lecture></p>  <a data-cep-lien hidden></a>
       <button data-cep-pousser>…</button>  <button data-cep-affiche>…</button>
     </section>
   La coupe est calculée pixel par pixel une seule fois ; la croissance n'est qu'un masque.
   ========================================================================== */
(function () {
  "use strict";
  const racine = document.querySelector("[data-cep]");
  if (!racine) return;

  const canvas = racine.querySelector("canvas"), g = canvas.getContext("2d");
  const lecture = racine.querySelector("[data-cep-lecture]"), lien = racine.querySelector("[data-cep-lien]");
  const { app, nom } = racine.dataset, ANNEE = Number(racine.dataset.annee);
  const calme = window.matchMedia("(prefers-reduced-motion: reduce)");

  const JOURS = 183, TAU = 2 * Math.PI, FENTE = 0.05, MOELLE = 0.05;
  const MOIS = [["avril", 0], ["mai", 30], ["juin", 61], ["juillet", 91], ["août", 122], ["septembre", 153]];
  const FRAIS = 8, FORT = 30;                        // seuils des couleurs, en dixièmes de degré
  const CLAIR = { m2: "#47722a", m1: "#a9c474", z: "#ece8da", p1: "#d58aaa", p2: "#7a1442", bois: "#6d4c3a", encre: "#2a1622", encre2: "#6e5f68", papier: "#f7f6f9" };

  let D = null, N = 0, coupe = null, taille = 0, ech = 2, pousse = 0, anim = 0;
  let vise = null, fixe = null;                      // cerne lu sous le pointeur, cerne choisi au clic

  /* --- Forme : un tronc n'est jamais rond. L'irrégularité grandit vers l'écorce --------- */
  const bosse = (a) => 0.034 * Math.sin(2 * a + 1.1) + 0.026 * Math.sin(3 * a + 0.4) + 0.012 * Math.sin(5 * a + 2.3) + 0.006 * Math.sin(9 * a);
  const rayon = (u, a) => u * (1 + u * bosse(a));    // u : 0 au cœur, 1 sous l'écorce
  const inverse = (r, a) => { const b = bosse(a); return Math.abs(b) < 1e-4 ? r : (Math.sqrt(1 + 4 * b * r) - 1) / (2 * b); };
  const uCerne = (i) => MOELLE + ((1 - MOELLE) * i) / N;
  /* Angle depuis le haut, sens horaire ; la fente sépare le 30 septembre du 1er avril */
  const angleJour = (j) => FENTE / 2 + (j / JOURS) * (TAU - FENTE);

  const rvb = (c) => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  function couleurs() {
    const st = getComputedStyle(racine), v = (n) => st.getPropertyValue(n).trim();
    return { m2: v("--d-m3"), m1: v("--d-m1"), z: v("--d-0"), p1: v("--d-1"), p2: v("--d-3"), bois: v("--cep-bois"), encre: v("--ink"), encre2: v("--ink-2"), papier: v("--paper") };
  }

  /* --- La coupe, pixel par pixel --- */
  function peindre(cote, R, c) {
    const toile = document.createElement("canvas"); toile.width = toile.height = cote;
    const p = toile.getContext("2d"), image = p.createImageData(cote, cote), px = image.data;
    const teintes = [c.m2, c.m1, c.z, c.p1, c.p2].map(rvb), bois = rvb(c.bois), vide = rvb(c.papier), o = cote / 2;
    const larg = ((1 - MOELLE) * R) / N;             // épaisseur d'un cerne, en pixels
    const trait = Math.min(0.34, 1.5 / larg);
    for (let y = 0; y < cote; y++) {
      for (let x = 0; x < cote; x++) {
        const dx = x + 0.5 - o, dy = y + 0.5 - o, r = Math.hypot(dx, dy) / R;
        if (r > 1.12) continue;
        let a = Math.atan2(dx, -dy); if (a < 0) a += TAU;
        const u = inverse(r, a);
        if (u > 1.002) continue;
        const k = (y * cote + x) * 4;
        let coul = bois, ombre = 1;
        if (u >= MOELLE) {
          const v = ((u - MOELLE) / (1 - MOELLE)) * N, i = Math.min(N - 1, Math.floor(v)), f = v - i;
          const j = Math.floor(((a - FENTE / 2) / (TAU - FENTE)) * JOURS);
          if (j < 0 || j >= JOURS) { coul = vide; ombre = 1; if (u < 0.12) coul = bois; }
          else {
            const e = D.ecarts[i][j];
            coul = e === null ? vide : teintes[e <= -FORT ? 0 : e <= -FRAIS ? 1 : e < FRAIS ? 2 : e < FORT ? 3 : 4];
            if (f > 1 - trait) ombre = 0.74;         // le bois d'hiver, plus sombre, sépare les saisons
          }
        }
        px[k] = coul[0] * ombre; px[k + 1] = coul[1] * ombre; px[k + 2] = coul[2] * ombre; px[k + 3] = 255;
      }
    }
    p.putImageData(image, 0, 0);
    return toile;
  }

  function contour(t, o, R, u, relief) {
    t.beginPath();
    for (let k = 0; k <= 360; k++) {
      const a = (k / 360) * TAU;
      const e = relief ? relief * (Math.sin(a * 23) * 0.5 + Math.sin(a * 41 + 1.3) * 0.35 + Math.sin(a * 67 + 0.4) * 0.3) : 0;
      const r = rayon(u, a) * R + e;
      const x = o + Math.sin(a) * r, y = o - Math.cos(a) * r;
      if (k) t.lineTo(x, y); else t.moveTo(x, y);
    }
    t.closePath();
  }

  /* Tronc complet jusqu'au rayon u : écorce, cernes, mois. t est réglé en pixels de la coupe */
  function dessinerTronc(t, image, o, R, u, c, etiquettes) {
    const ecorce = R * 0.03;
    contour(t, o, R, u, R * 0.012); t.lineJoin = "round"; t.lineWidth = ecorce * 2; t.strokeStyle = c.bois; t.stroke(); t.fillStyle = c.bois; t.fill();
    t.save(); contour(t, o, R, u, 0); t.clip(); t.drawImage(image, o - image.width / 2, o - image.height / 2); t.restore();
    if (!etiquettes) return;
    t.textAlign = "center"; t.textBaseline = "middle"; t.fillStyle = c.encre2;
    t.font = `500 ${etiquettes}px "Hanken Grotesk", system-ui, sans-serif`;
    MOIS.forEach(([texte, j], i) => {
      const fin = i < 5 ? MOIS[i + 1][1] : JOURS, a = angleJour((j + fin) / 2), r = rayon(1, a) * R * 1.055 + etiquettes * 0.95;
      const bas = a > Math.PI / 2 && a < 1.5 * Math.PI;
      t.save(); t.translate(o + Math.sin(a) * r, o - Math.cos(a) * r); t.rotate(bas ? a + Math.PI : a); t.fillText(texte, 0, 0); t.restore();
      const d = angleJour(j), bord = rayon(1, d) * R; t.strokeStyle = c.encre2; t.lineWidth = Math.max(1, R / 420);
      t.beginPath(); t.moveTo(o + Math.sin(d) * bord * 1.05, o - Math.cos(d) * bord * 1.05); t.lineTo(o + Math.sin(d) * bord * 1.1, o - Math.cos(d) * bord * 1.1); t.stroke();
    });
  }

  /* --- À l'écran --- */
  let teintes = null;
  const R = () => (taille * ech * 0.5) / 1.17;
  function dessiner() {
    if (!coupe) return;
    const o = (taille * ech) / 2, r = R(), u = Math.max(MOELLE, pousse);
    g.clearRect(0, 0, canvas.width, canvas.height);
    dessinerTronc(g, coupe, o, r, u, teintes, 13 * ech);
    const choix = vise || fixe;
    if (choix && uCerne(choix.i + 1) <= u + 0.001) {
      const m = (uCerne(choix.i) + uCerne(choix.i + 1)) / 2, e = ((1 - MOELLE) * r) / N;
      contour(g, o, r, m, 0);
      [[e + 5 * ech, teintes.papier], [e + 1.6 * ech, teintes.encre]].forEach(([l, coul]) => { g.lineWidth = l; g.strokeStyle = coul; g.stroke(); });
      g.save();                                      // le cerne lui-même est redessiné entre les deux filets g.beginPath();
      cheminAnneau(g, o, r, uCerne(choix.i), uCerne(choix.i + 1)); g.clip("evenodd");
      g.drawImage(coupe, o - coupe.width / 2, o - coupe.height / 2); g.restore();
      if (choix.j !== null) {
        const a = angleJour(choix.j + 0.5), rr = rayon(m, a) * r;
        g.beginPath(); g.arc(o + Math.sin(a) * rr, o - Math.cos(a) * rr, 5.5 * ech, 0, TAU);
        g.fillStyle = teintes.papier; g.fill(); g.lineWidth = 2.5 * ech; g.strokeStyle = teintes.encre; g.stroke();
      }
    }
  }
  function cheminAnneau(t, o, r, u0, u1) {
    [u1, u0].forEach((u) => {
      for (let k = 0; k <= 240; k++) {
        const a = (k / 240) * TAU, d = rayon(u, a) * r, x = o + Math.sin(a) * d, y = o - Math.cos(a) * d;
        if (k) t.lineTo(x, y); else t.moveTo(x, y);
      }
      t.closePath();
    });
  }

  function dimensionner() {
    const l = Math.round(canvas.parentElement.clientWidth);
    if (!l || !D || (l === taille && coupe)) return;
    taille = l; ech = 2;                             // toujours en double définition : les filets restent nets
    canvas.width = canvas.height = taille * ech;
    teintes = couleurs(); coupe = peindre(taille * ech, R(), teintes);
    dessiner();
  }

  /* --- Croissance : un cerne après l'autre --- */
  function grandir(duree) {
    cancelAnimationFrame(anim); fixe = vise = null;
    if (calme.matches) { pousse = 1; dessiner(); lire(); return; }
    const debut = performance.now();
    const pas = (t) => {
      const p = Math.min(1, (t - debut) / duree), i = Math.min(N, Math.floor(p * N) + 1);
      pousse = uCerne(i);
      dessiner();
      if (p < 1) { afficher(String(D.annees[i - 1]), "un cerne de plus"); anim = requestAnimationFrame(pas); }
      else { anim = 0; lire(); }
    };
    anim = requestAnimationFrame(pas);
  }

  /* --- Lecture --- */
  const format = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
  function afficher(fort, suite) {
    const b = document.createElement("strong"); b.textContent = fort;
    lecture.replaceChildren(b, ` ${suite}`);
  }
  function lire() {
    const c = vise || fixe;
    if (!c) {
      const i = D.annees.indexOf(ANNEE), e = i < 0 ? [] : D.ecarts[i].filter((x) => x !== null);
      const m = e.reduce((s, x) => s + x, 0) / e.length / 10, abs = Math.abs(m).toFixed(1).replace(".", ",");
      if (e.length) afficher(String(ANNEE), `en moyenne ${abs} °C ${m >= 0 ? "au-dessus" : "au-dessous"} de la normale`);
      lien.hidden = true;
      return;
    }
    const annee = D.annees[c.i], e = c.j === null ? null : D.ecarts[c.i][c.j];
    const jour = format.format(new Date(Date.UTC(annee, 3, 1 + (c.j || 0)))).replace(/^1 /, "1er ");
    const d = Math.round(Math.abs(e) / 10);
    afficher(String(annee), e === null ? "" : `autour du ${jour}, ${d === 0 ? "proche de la normale" : `${d} °C ${e > 0 ? "au-dessus" : "au-dessous"} de la normale`}`);
    if (fixe) { lien.href = `/appellation/${app}?annee=${D.annees[fixe.i]}`; lien.textContent = `Ouvrir la fiche ${D.annees[fixe.i]}`; }
    lien.hidden = !fixe;
  }
  function trouver(e) {
    const b = canvas.getBoundingClientRect(), k = (taille * ech) / b.width, o = (taille * ech) / 2;
    const dx = (e.clientX - b.left) * k - o, dy = (e.clientY - b.top) * k - o;
    let a = Math.atan2(dx, -dy); if (a < 0) a += TAU;
    const u = inverse(Math.hypot(dx, dy) / R(), a);
    if (u < MOELLE || u > 1) return null;
    const i = Math.min(N - 1, Math.floor(((u - MOELLE) / (1 - MOELLE)) * N));
    const j = Math.floor(((a - FENTE / 2) / (TAU - FENTE)) * JOURS);
    return { i, j: Math.min(JOURS - 1, Math.max(0, j)) };
  }
  canvas.addEventListener("pointermove", (e) => {
    if (!D || anim) return;
    const c = trouver(e);
    canvas.style.cursor = c ? "pointer" : "";
    if ((c && vise && c.i === vise.i && c.j === vise.j) || (!c && !vise)) return;
    vise = c; dessiner(); lire();
  });
  canvas.addEventListener("pointerleave", () => { if (vise) { vise = null; dessiner(); lire(); } });
  canvas.addEventListener("click", (e) => { if (!D || anim) return; fixe = trouver(e); vise = null; dessiner(); lire(); });

  /* --- L'affiche : la même coupe, en grand, sur papier clair --- */
  async function affiche(bouton) {
    const avant = bouton.textContent;
    bouton.disabled = true; bouton.textContent = "Tirage de l'affiche…";
    await new Promise((ok) => setTimeout(ok, 30));    // laisse le bouton se redessiner avant le calcul
    try {
      if (document.fonts) await Promise.all([document.fonts.load('500 100px "Bodoni Moda"', nom), document.fonts.load('500 30px "Hanken Grotesk"', nom)]);
      const L = 2000, H = 2828, marge = 130, c = document.createElement("canvas"), t = c.getContext("2d");
      c.width = L; c.height = H;
      t.fillStyle = CLAIR.papier; t.fillRect(0, 0, L, H);
      const cote = L - 2 * 90, r = cote / 2 / 1.17, grande = peindre(cote, r, CLAIR);
      t.save(); t.translate(90, 110); dessinerTronc(t, grande, cote / 2, r, 1, CLAIR, 32); t.restore();
      t.textAlign = "left"; t.textBaseline = "alphabetic"; t.fillStyle = CLAIR.encre;
      let corps = 330;
      do { corps -= 6; t.font = `500 ${corps}px "Bodoni Moda", Didot, Georgia, serif`; } while (t.measureText(nom).width > L - 2 * marge && corps > 60);
      t.fillText(nom, marge - corps * 0.03, 2380);
      t.font = '500 46px "Hanken Grotesk", system-ui, sans-serif';
      t.fillText(`${N} saisons, de ${D.annees[0]} au cœur à ${D.annees[N - 1]} sous l'écorce`, marge, 2480);
      t.font = '400 32px "Hanken Grotesk", system-ui, sans-serif'; t.fillStyle = CLAIR.encre2;
      const y = 2590, l = 84;
      [CLAIR.m2, CLAIR.m1, CLAIR.z, CLAIR.p1, CLAIR.p2].forEach((coul, i) => { t.fillStyle = coul; t.fillRect(marge + i * (l + 6), y - 34, l, 38); });
      t.fillStyle = CLAIR.encre2;
      t.fillText("De 3 °C sous la normale 1991-2020 à 3 °C au-dessus, du 1er avril au 30 septembre", marge + 5 * (l + 6) + 24, y - 3);
      t.font = '400 26px "Hanken Grotesk", system-ui, sans-serif';
      t.fillText("Millésime. Données météo : Open-Meteo.com, réanalyse ERA5 (CC BY 4.0).", marge, 2700);
      const image = await new Promise((ok) => c.toBlob(ok, "image/png"));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(image); a.download = `cep-${app}-${D.annees[0]}-${D.annees[N - 1]}.png`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      bouton.textContent = "Affiche téléchargée";
    } catch { bouton.textContent = "Tirage impossible, réessayez"; }
    setTimeout(() => { bouton.textContent = avant; bouton.disabled = false; }, 2200);
  }

  racine.querySelector("[data-cep-pousser]").addEventListener("click", () => { if (D) grandir(9000); });
  racine.querySelector("[data-cep-affiche]").addEventListener("click", (e) => { if (D) affiche(e.currentTarget); });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (!D) return; teintes = couleurs(); coupe = peindre(taille * ech, R(), teintes); dessiner(); });

  /* Les données ne sont demandées que lorsque la section approche de l'écran */
  let demande = false;
  new IntersectionObserver(async (l, obs) => {
    if (!l.some((e) => e.isIntersecting) || demande) return;
    demande = true; obs.disconnect();
    try {
      const rep = await fetch(`/api/appellations/${app}/cernes`);
      if (!rep.ok) throw new Error(rep.status);
      D = await rep.json(); N = D.annees.length;
    } catch { lecture.textContent = "Les cernes n'ont pas pu être chargés. Rechargez la page."; return; }
    pousse = calme.matches ? 1 : MOELLE;
    dimensionner(); lire();
    new ResizeObserver(dimensionner).observe(canvas.parentElement);
    new IntersectionObserver((v, o2) => {
      if (!v.some((e) => e.isIntersecting)) return;
      o2.disconnect(); grandir(3200);
    }, { threshold: 0.35 }).observe(canvas);
  }, { rootMargin: "500px" }).observe(racine);
})();
