/* =============================================================================
   Le vin des ouvertures : sa surface est la courbe du climat.
   La surface suit la tendance (moyenne glissante pondérée, environ 5 ans) et chaque goutte est
   une saison, placée à sa valeur exacte. Tracée année par année, la surface devenait une dent
   de scie qui ne se lisait plus comme un liquide.

   Contrat HTML (dans une section .ouverture) :
     <div class="vin" data-vin data-annees="[1950,…]" data-serie="[-0.3,…]" aria-hidden="true"></div>
   Attributs, relus quand ils changent :
     data-annees, data-serie  années et écarts à la normale, en écarts-types (null : interpolé)
     data-annee               année repérée par un point sur la surface
     data-mot                 mot géant, à demi immergé et réfracté
     data-niveau              sans série : surface plane, de 0 (vide) à 1 (plein)
   Variables CSS facultatives, lues sur l'élément (toute longueur ou % du cadre) :
     --mot-x       centre du mot depuis la gauche (70 % par défaut)
     --mot-y       centre du mot depuis le haut (par défaut : calé sur la surface)
     --mot-taille  taille de police (px, vw, clamp()… mais pas de %)
   Couleurs : --vin-clair, --vin, --vin-fond, --vin-ecume, --sur-vin, --ink, --wine (gouttes).
   Événements reçus :
     « vin:niveau », detail: {niveau: 0..1}
     « vin:profil », detail: {hauteur: f}   une page pilote la surface : f(0..1, de gauche à droite)
                                            rend la hauteur du vin, de 0 à 1, relue à chaque trame
     « vin:onde »,   detail: {x, force, largeur}   impulsion en x px (force en px par trame)
   Posé par le script : data-vin-rendu (« webgl » ou « svg »).

   Échelle, la même sur toutes les pages et linéaire : hauteur = 40 % + 8 % par écart-type.
   Les vaguelettes ajoutées restent sous 1 % de la hauteur. Sans WebGL, la même image est
   dessinée en SVG ; avec prefers-reduced-motion, une seule trame est rendue.
   ========================================================================== */
(function () {
  "use strict";

  const NORMALE = 0.4, PAS = 0.08;         // échelle : hauteur de la normale, hauteur d'un écart-type
  const N = 1024;                          // colonnes du profil envoyé au GPU
  const BAS = -0.25, ETENDUE = 1.5;        // plage codée sur 16 bits dans la texture du profil
  const DPR_MAX = 1.75;
  const LISSAGE = 2;                       // écart-type du lissage de la surface, en années
  const VITESSE = 420;                     // propagation des ondes, px/s
  const CLE_SESSION = "millesime-vin-verse";

  const calme = window.matchMedia("(prefers-reduced-motion: reduce)");
  const borne = (v, a, b) => Math.min(b, Math.max(a, v));
  const lisse = (t) => { t = borne(t, 0, 1); return t * t * (3 - 2 * t); };
  const amorti = (t) => 1 - Math.pow(1 - borne(t, 0, 1), 3);

  /* --- Série ------------------------------------------------------------------- */
  function lireJSON(texte) {
    try { const v = JSON.parse(texte); return Array.isArray(v) ? v : null; } catch { return null; }
  }

  function combler(serie) {
    const v = serie.slice();
    const connus = v.map((z, i) => (z === null ? -1 : i)).filter((i) => i >= 0);
    if (!connus.length) return null;
    return v.map((z, i) => {
      if (z !== null) return z;
      const a = connus.filter((k) => k < i).pop(), b = connus.find((k) => k > i);
      if (a === undefined) return v[b];
      if (b === undefined) return v[a];
      return v[a] + ((v[b] - v[a]) * (i - a)) / (b - a);
    });
  }

  /* Tendance : moyenne pondérée par une gaussienne, renormalisée aux deux bouts de la série */
  function tendance(y, sigma) {
    return (u) => {
      let s = 0, p = 0;
      const a = borne(Math.ceil(u - 4 * sigma), 0, y.length - 1), b = Math.min(y.length - 1, Math.floor(u + 4 * sigma));
      for (let i = a; i <= b; i++) { const g = Math.exp(-((i - u) * (i - u)) / (2 * sigma * sigma)); s += g * y[i]; p += g; }
      return s / p;
    };
  }

  function enMots(z) {
    if (z === null || z === undefined) return "donnée absente";
    const a = Math.abs(z), genre = z > 0 ? "chaude" : "fraîche";
    if (a < 0.5) return "proche de la normale";
    if (a < 1.5) return `un peu plus ${genre}`;
    if (a < 3) return `bien plus ${genre}`;
    return `${genre}, hors normes`;
  }

  /* --- Nuanceurs ----------------------------------------------------------------- */
  const SOMMET = "attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }";

  const MATIERE = `
precision highp float;
uniform vec2 uCadre;      // px CSS
uniform float uEch;       // px réels par px CSS
uniform float uT;
uniform sampler2D uProfil, uBruit, uMot;
uniform vec4 uMotCadre;   // centre x, centre y (depuis le bas), largeur, hauteur
uniform vec3 uClair, uVin, uFond, uEcume, uSur, uInk;
uniform vec3 uLampe;      // x, y, force : lueur du pointeur dans le vin

vec2 lire(float i){
  vec4 c = texture2D(uProfil, vec2((i + .5) / ${N}., .5)) * 255.;
  return (vec2(c.r * 256. + c.g, c.b * 256. + c.a) / 65535. * ${ETENDUE.toFixed(2)} + (${BAS.toFixed(2)})) * uCadre.y;
}
vec2 profil(float x){
  float u = clamp(x / uCadre.x, 0., 1.) * ${N - 1}., i = min(floor(u), ${N - 2}.);
  return mix(lire(i), lire(i + 1.), u - i);
}
float mot(vec2 p){
  vec2 q = (p - uMotCadre.xy) / max(uMotCadre.zw, 1.) + .5;
  vec2 d = step(vec2(0.), q) * step(q, vec2(1.));
  return texture2D(uMot, q).a * d.x * d.y;
}
void main(){
  vec2 p = gl_FragCoord.xy / uEch;
  vec2 s = profil(p.x);
  if (p.y > s.x + 60.) {                       // loin au-dessus : papier nu, ou mot à l'encre
    float a = mot(p);
    gl_FragColor = vec4(uInk * a, a);
    return;
  }
  float pente = (profil(p.x + 1.5).x - profil(p.x - 1.5).x) / 3.;
  float dist = (s.x - p.y) / sqrt(1. + pente * pente);   // > 0 sous la surface
  float couv = clamp(dist * uEch + .5, 0., 1.);
  float sec = mot(p);
  vec4 haut = vec4(uInk * sec, sec);
  if (couv <= 0.) { gl_FragColor = haut; return; }

  float d = max(dist, 0.);
  float prof = max(d, mix(d, max(s.y - p.y, 0.), smoothstep(0., 90., d))) / uCadre.y;

  // Volutes : bruit déformé par lui-même, étiré et lent
  vec2 q = p / vec2(900., 620.);
  vec4 n1 = texture2D(uBruit, q + vec2(uT * .006, -uT * .004));
  vec4 n2 = texture2D(uBruit, q * 1.9 + (n1.rg - .5) * .75 + vec2(-uT * .005, uT * .007));
  float volute = n2.r * .65 + n1.b * .35 - .5;

  // Absorption : rubis près de la surface, presque noir au fond
  float k = 1. - exp(-max(prof * 5.4 + .16 + volute * 1.15 * smoothstep(0., .16, prof), 0.));
  vec3 col = mix(uClair, uVin, smoothstep(0., .5, k));
  col = mix(col, uFond, smoothstep(.42, .96, k));

  // Lumière qui descend en biais depuis la surface
  float r = texture2D(uBruit, vec2((p.x + (s.y - p.y) * .42) / 900. + uT * .003, uT * .005)).g;
  col = mix(col, uClair, smoothstep(.42, .9, r) * .5 * exp(-prof * 3.2) * smoothstep(0., .05, prof));

  // Caustiques : filaments là où deux nappes de bruit se croisent
  vec2 c = p / vec2(300., 190.);
  float f1 = texture2D(uBruit, c + (n1.gb - .5) * .5 + vec2(uT * .016, uT * .009)).b;
  float f2 = texture2D(uBruit, c * 1.35 - (n1.rg - .5) * .4 + vec2(-uT * .013, uT * .011)).a;
  float fil = 1. - abs(f1 - f2) * 3.;
  fil = fil > 0. ? fil * fil * (.35 + .65 * fil * fil) : 0.;
  col = mix(col, mix(uClair, uEcume, .3), fil * .3 * exp(-prof * 8.) * smoothstep(6., 46., d) * (.35 + n1.a));

  // Dessous de la surface : une lame claire, vue en transparence
  float lame = 9. + 12. * n1.r + 5. * n2.b;
  float b = 1. - smoothstep(lame - 5., lame + 1., d);
  col = mix(col, mix(uClair, uEcume, .34 * (1. - d / lame) + .06), b * .62);
  col = mix(col, uEcume, .16 * exp(-abs(d - lame) * .6) * n2.g);

  // Mot immergé : brisé à la surface, agrandi, teinté par le vin
  vec2 pr = uMotCadre.xy + (p - uMotCadre.xy) * .965;
  float houle = smoothstep(0., 80., d);
  pr += vec2(-9., 3.) + houle * vec2(sin(p.y * .031 + uT * .8 + p.x * .006) * 5., sin(p.x * .024 - uT * .65) * 3.5);
  float im = mot(pr);
  vec3 teinte = mix(uSur, uEcume, .35) * (1. - .28 * smoothstep(0., .5, prof)) + volute * .12;
  col = mix(col, teinte, im * mix(.9, .66, smoothstep(0., .45, prof)));

  // Lueur du pointeur
  vec2 l = (p - uLampe.xy) / 230.;
  col = mix(col, uClair * 1.12, uLampe.z * .55 * exp(-dot(l, l) * 2.2) * (1. - im));

  // Ménisque : filet de lumière, puis ombre fine
  col *= 1. - .22 * exp(-(d - 4.2) * (d - 4.2) / 2.9);
  col = mix(col, uEcume, .92 * exp(-(d - .9) * (d - .9) / 1.1) * (.62 + .38 * n1.a));

  // Tramage : évite les bandes dans les tons sombres
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 170.;
  col = clamp(col, 0., 1.);
  gl_FragColor = mix(haut, vec4(col, 1.), couv);
}`;

  const SOMMET_BULLE = `
attribute vec4 a; uniform vec2 uCadre; uniform float uEch; varying float v;
void main(){ gl_Position = vec4(a.xy / uCadre * 2. - 1., 0., 1.); gl_PointSize = a.z * uEch; v = a.w; }`;
  const BULLE = `
precision mediump float; uniform vec3 uEcume; varying float v;
void main(){
  vec2 p = gl_PointCoord * 2. - 1.; float r = length(p);
  float bord = smoothstep(.5, .86, r) * (1. - smoothstep(.86, 1., r));
  float eclat = 1. - smoothstep(.0, .32, length(p - vec2(-.32, -.36)));
  float a = (bord * .55 + eclat * .8) * v;
  gl_FragColor = vec4(uEcume * a, a);
}`;

  /* Gouttes : une par saison. v.x : 1 sous la surface (perle claire), 0 au-dessus (goutte de vin) */
  const SOMMET_GOUTTE = `
attribute vec4 a; uniform vec2 uCadre; uniform float uEch; varying float v; varying float t;
void main(){ gl_Position = vec4(a.xy / uCadre * 2. - 1., 0., 1.); t = a.z * uEch; gl_PointSize = t; v = a.w; }`;
  const GOUTTE = `
precision mediump float; uniform vec3 uEcume, uGoutte; varying float v; varying float t;
void main(){
  vec2 p = gl_PointCoord * 2. - 1.; float r = length(p);
  float a = clamp((1. - r) * t * .5, 0., 1.);
  vec3 vin = mix(uGoutte, uEcume, .22 * (1. - smoothstep(-.7, .4, p.y + p.x * .4)));
  vin = mix(vin, uEcume, (1. - smoothstep(.08, .34, length(p - vec2(-.3, -.36)))) * .9);
  a *= mix(1., .62, v);
  gl_FragColor = vec4(mix(vin, uEcume, v) * a, a);
}`;

  /* --- Composant ------------------------------------------------------------------ */
  function creer(el) {
    const cadre = el.closest(".ouverture") || el.parentElement;
    let annees = [], brut = [], forme = null;
    let w = 0, h = 0, marge = 0;
    const base = new Float32Array(N), profil = new Float32Array(N), doux = new Float32Array(N);
    const octets = new Uint8Array(N * 4);

    // Niveau (mode sans série) : ressort amorti
    let niveau = 0.4, cible = 0.4, vNiveau = 0, plat = false;
    let externe = null;                    // surface pilotée par la page (« vin:profil »)
    // Ondes : équation des ondes amortie sur une grille grossière
    let M = 64, onde = new Float32Array(M), vOnde = new Float32Array(M);
    // Horloge
    let temps = 40 + Math.random() * 60, entree = 0, duree = 0, longue = false, dernier = 0, anim = 0;
    let visible = true, pret = false;
    // Pointeur
    const lampe = { x: 0, y: 0, f: 0, cible: 0 };
    let pointeur = null, finTactile = 0;
    // Zones cliquables de l'ouverture, en px du cadre : les étiquettes les évitent
    const ACTIFS = "a, button, input, select, textarea, summary, label, [role=button], [tabindex]";
    let obstacles = [], lu = -1e9;
    function releverObstacles() {
      const r = el.getBoundingClientRect();
      lu = performance.now();
      obstacles = Array.from(cadre.querySelectorAll(ACTIFS), (n) => n.getBoundingClientRect()).filter((b) => b.width)
        .map((b) => ({ left: b.left - r.left, right: b.right - r.left, top: b.top - r.top, bottom: b.bottom - r.top }));
    }
    const gene = (x, y, l, hh) => obstacles.some((o) =>
      x < o.right + 6 && x + l > o.left - 6 && y < o.bottom + 6 && y + hh > o.top - 6);

    /* Sonde (résout les variables CSS en px) et étiquettes HTML */
    const sonde = document.createElement("i");
    sonde.style.cssText = "position:absolute;visibility:hidden;width:0;height:0;left:var(--mot-x,70%);top:var(--mot-y,-1px);font-size:var(--mot-taille,0px)";
    const repere = document.createElement("div");
    repere.className = "vin-repere"; repere.hidden = true;
    repere.innerHTML = "<i></i><b></b>";
    const bulle = document.createElement("div");
    bulle.className = "vin-bulle"; bulle.setAttribute("aria-hidden", "true");
    bulle.innerHTML = "<i></i><span><b></b> <em></em></span>";
    el.append(sonde, repere);
    cadre.append(bulle);

    function lire() {
      const a = lireJSON(el.dataset.annees), s = lireJSON(el.dataset.serie);
      const pleine = a && s && a.length === s.length && a.length > 1 ? combler(s) : null;
      plat = !pleine || el.dataset.niveau !== undefined;
      if (el.dataset.niveau !== undefined) cible = borne(parseFloat(el.dataset.niveau) || 0, 0, 1);
      if (pleine) { annees = a; brut = s; forme = pleine; } else { annees = []; brut = []; forme = null; }
    }

    /* Position d'une année (indice dans la série) en px, et l'inverse */
    const xAnnee = (i) => (i / (forme.length - 1)) * (w - marge);
    const indice = (x) => borne(x / (w - marge), 0, 1) * (forme.length - 1);

    function poserForme() {
      if (plat) { base.fill(0); return; }
      marge = borne(w * 0.032, 18, 60);
      const pas = (w - marge) / (forme.length - 1), f = tendance(forme, Math.max(LISSAGE, 13 / pas));
      for (let j = 0; j < N; j++) base[j] = NORMALE + PAS * f(((j / (N - 1)) * w) / pas);   // après 2026, la courbe se prolonge sans cassure
    }

    /* Avancement du jaillissement d'une goutte pendant l'entrée, de 0 à 1 */
    function jaillir(i) {
      const p = duree ? entree / duree : 1;
      if (p >= 1) return 1;
      return longue ? borne((p - 0.42 - (i / forme.length) * 0.3) / 0.28, 0, 1) : amorti(p);
    }

    /* Ordonnée CSS de la goutte d'une saison ; à l'entrée, elle jaillit de la surface */
    function yGoutte(i) {
      const y = h * (1 - NORMALE - PAS * forme[i]), q = jaillir(i);
      if (q >= 1) return y;
      const s = surface(xAnnee(i));
      return s + (y - s) * (1 - Math.pow(1 - q, 3) * Math.cos(q * 3.6));
    }

    /* --- Simulation --------------------------------------------------------------- */
    function avancer(dt) {
      temps += dt;
      if (entree < duree) {
        const p = entree / duree;
        entree = Math.min(duree, entree + dt);
        if (longue && p > 0.12 && p < 0.85) pousser(lisse((p - 0.1) / 0.75) * w, 2.5, 46);
      }
      let reste = dt;
      const dx = w / (M - 1), c2 = (VITESSE / dx) * (VITESSE / dx);
      while (reste > 1e-5) {
        const pas = Math.min(reste, 1 / 120); reste -= pas;
        vNiveau += ((cible - niveau) * 30 - vNiveau * 6.2) * pas; niveau += vNiveau * pas;
        for (let i = 0; i < M; i++) {
          const g = onde[i ? i - 1 : 1], d = onde[i < M - 1 ? i + 1 : M - 2];
          vOnde[i] += ((g + d - 2 * onde[i]) * c2 - onde[i] * 14) * pas;
        }
        const perte = Math.exp(-2.1 * pas);
        for (let i = 0; i < M; i++) { vOnde[i] *= perte; onde[i] += vOnde[i] * pas; }
      }
      lampe.f += (lampe.cible - lampe.f) * Math.min(1, dt * 4);
    }

    /* Impulsion verticale autour de x ; force en px par trame */
    function pousser(x, force, largeur) {
      const dx = w / (M - 1);
      for (let i = 0; i < M; i++) {
        const e = (i * dx - x) / largeur;
        if (e > -3 && e < 3) vOnde[i] += force * 60 * Math.exp(-e * e) * (1 - e * e);
      }
    }

    function calculer() {
      const t = temps, max = 0.035 * h, fixe = calme.matches || !gl;
      const p = duree ? entree / duree : 1, calmeRides = Math.min(1, h / 700);
      for (let j = 0; j < N; j++) {
        const part = j / (N - 1), x = part * w;
        let y = externe ? externe(part) : plat ? niveau : base[j];
        if (p < 1 && !externe) {
          if (longue) {       // le vin monte à plat, puis prend la forme de gauche à droite
            const fond = -0.04 + 0.2 * amorti(p / 0.42);
            const q = borne((p - 0.16 - part * 0.4) / 0.44, 0, 1);
            y = fond + (y - fond) * (1 - Math.pow(1 - q, 3) * Math.cos(q * 4.4));
          } else y += (0.3 - y) * 0.35 * (1 - amorti(p));
        }
        if (!fixe) {
          const k = part * (M - 1), i = Math.min(M - 2, Math.floor(k)), o = onde[i] + (onde[i + 1] - onde[i]) * (k - i);
          const rides = Math.sin(x * 0.011 + t * 0.9) * 1.5 + Math.sin(x * 0.023 - t * 1.3) * 0.9 + Math.sin(x * 0.047 + t * 1.9) * 0.4;
          y += (max * Math.tanh(o / max) + rides * calmeRides) / h;
        }
        profil[j] = borne(y, -0.2, 1.2);
      }
      // Version adoucie : la lumière suit la masse du vin, pas chaque pointe
      const R = 26; let somme = 0;
      for (let j = -R; j <= R; j++) somme += profil[borne(j, 0, N - 1)];
      for (let j = 0; j < N; j++) {
        doux[j] = somme / (2 * R + 1);
        somme += profil[Math.min(N - 1, j + R + 1)] - profil[Math.max(0, j - R)];
      }
    }

    const surface = (x) => {          // ordonnée CSS de la surface, depuis le haut
      const k = borne(x / w, 0, 1) * (N - 1), i = Math.min(N - 2, Math.floor(k));
      return h * (1 - (profil[i] + (profil[i + 1] - profil[i]) * (k - i)));
    };
    const crete = (x, l) => {         // point le plus haut de la surface autour de x
      let y = h;
      for (let a = -l; a <= l; a += 4) if (x + a >= 0 && x + a <= w) y = Math.min(y, surface(x + a));
      return y;
    };

    /* --- Étiquettes --------------------------------------------------------------- */
    function placerRepere() {
      const i = plat ? -1 : annees.indexOf(Number(el.dataset.annee));
      repere.hidden = i < 0;
      if (repere.hidden) return;
      const x = xAnnee(i), y = yGoutte(i), b = repere.lastChild;
      if (b.textContent !== String(annees[i])) b.textContent = annees[i];
      const dx = borne(x, 30, w - 30) - x;
      repere.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      let dy = Math.min(y, crete(x + dx, 22)) - y - 36;
      const dessous = gene(x + dx - 20, y + dy, 40, 24);        // un bouton au-dessus : l'année passe dessous
      if (dessous) dy = 13;
      b.style.color = dessous && y + 25 > surface(x) ? "var(--sur-vin)" : "";
      b.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px),${dy.toFixed(1)}px)`;
      repere.style.opacity = duree && longue ? lisse((entree / duree - 0.8) / 0.2) : 1;
    }

    function survoler() {
      let ok = !!pointeur && !plat && entree >= duree;
      if (ok && finTactile && performance.now() > finTactile) { pointeur = null; ok = false; }
      let i, x, y;
      if (ok) {
        i = Math.round(indice(pointeur.x)); x = xAnnee(i); y = yGoutte(i);
        ok = Math.min(Math.abs(pointeur.y - y), Math.abs(pointeur.y - surface(x))) < 130;
      }
      if (ok) {
        const [pt, txt] = bulle.children;
        if (bulle.dataset.i !== String(i)) {
          bulle.dataset.i = i;
          txt.children[0].textContent = `${annees[i]} :`;
          txt.children[1].textContent = enMots(brut[i]);
          bulle.larg = txt.offsetWidth; bulle.haut = txt.offsetHeight;
        }
        const l = bulle.larg, hh = bulle.haut, gx = borne(x - l / 2, 8, w - l - 8);
        const oy = el.offsetTop, ox = el.offsetLeft;
        const libre = (yy) => yy > 4 && yy + hh < h - 4 && !gene(gx, yy, l, hh);
        let gy = y - hh - 16;
        if (!libre(gy)) gy = y + 22;
        ok = libre(gy);
        if (ok) {
          pt.style.transform = `translate(${(x + ox).toFixed(1)}px,${(y + oy).toFixed(1)}px)`;
          txt.style.transform = `translate(${(gx + ox).toFixed(1)}px,${(gy + oy).toFixed(1)}px)`;
        }
      }
      bulle.classList.toggle("est-visible", ok);
    }

    /* --- Mot géant ------------------------------------------------------------------ */
    const geo = { mot: "", x: 0, y: 0, taille: 0, l: 0, h: 0, haut: 0 };
    const police = (t) => `500 ${t}px "Bodoni Moda", "Bodoni 72", Didot, Georgia, serif`;
    const toile = document.createElement("canvas"), pinceau = toile.getContext("2d");

    function mesurerMot() {
      geo.mot = el.dataset.mot || "";
      if (!geo.mot) return;
      const st = getComputedStyle(sonde), voulue = parseFloat(st.fontSize);
      geo.taille = voulue > 1 ? voulue : Math.min(w * 0.27, h * 0.6);
      pinceau.setTransform(1, 0, 0, 1, 0, 0);
      pinceau.font = police(geo.taille);
      const m = pinceau.measureText(geo.mot);
      geo.haut = m.actualBoundingBoxAscent;
      geo.l = m.width; geo.h = geo.haut + m.actualBoundingBoxDescent;
      geo.x = parseFloat(st.left) || 0;
      geo.y = parseFloat(st.top);
      if (!(geo.y >= 0)) {               // centre du mot sur la hauteur moyenne finale de la surface
        let s = 0, n = 0;
        for (let x = geo.x - geo.l / 2; x <= geo.x + geo.l / 2; x += 8) {
          s += plat ? cible : base[Math.round(borne(x / w, 0, 1) * (N - 1))]; n++;
        }
        geo.y = borne(h * (1 - s / n), geo.h / 2 + 8, Math.max(geo.h / 2 + 8, h - geo.h / 2 - 8));
      }
    }

    /* --- Rendu WebGL ------------------------------------------------------------------ */
    let gl = null, canvas = null, prog, progB, progG, u = {}, ub = {}, ug = {}, tProfil, tMot, tampon, tamponB;
    let ech = 1, qualite = 1, lentes = 0, mesures = 0;
    const bulles = Array.from({ length: 16 }, (_, i) => ({
      x: Math.random(), y: Math.random(), r: 2.5 + Math.random() * 4.5, v: 9 + Math.random() * 16, p: i * 1.7,
    }));
    const donneesB = new Float32Array(16 * 4);

    function programme(vs, fs) {
      const p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([type, src]) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      });
      gl.bindAttribLocation(p, 0, "a");
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("nuanceur refusé");
      return p;
    }
    function texture(unite, filtre, bord) {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unite); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filtre);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filtre);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, bord);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, bord);
      return t;
    }

    /* Bruit répétable : quatre champs indépendants, lissés, calculés une fois */
    function bruit(T) {
      const px = new Uint8Array(T * T * 4), q = (t) => t * t * t * (t * (t * 6 - 15) + 10);
      for (let c = 0; c < 4; c++) {
        const som = new Float32Array(T * T);
        [[4, 1], [8, 0.5], [16, 0.22], [32, 0.09]].forEach(([g, a]) => {
          const v = Float32Array.from({ length: g * g }, Math.random);
          for (let y = 0; y < T; y++) {
            const fy = (y / T) * g, j = Math.floor(fy), j1 = (j + 1) % g, sy = q(fy - j);
            for (let x = 0; x < T; x++) {
              const fx = (x / T) * g, i = Math.floor(fx), i1 = (i + 1) % g, sx = q(fx - i);
              som[y * T + x] += a * ((v[j * g + i] * (1 - sx) + v[j * g + i1] * sx) * (1 - sy)
                + (v[j1 * g + i] * (1 - sx) + v[j1 * g + i1] * sx) * sy);
            }
          }
        });
        let mn = 9, mx = 0;
        for (const s of som) { if (s < mn) mn = s; if (s > mx) mx = s; }
        for (let i = 0; i < som.length; i++) px[i * 4 + c] = ((som[i] - mn) / (mx - mn)) * 255;
      }
      return px;
    }

    function initGL() {
      canvas = document.createElement("canvas");
      gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
      if (!gl) return false;
      const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      if (!hp || !hp.precision) { gl = null; return false; }
      canvas.addEventListener("webglcontextlost", (e) => {
        e.preventDefault(); arreter(); gl = null; canvas.remove(); dessinerSVG();
      });
      canvas.addEventListener("webglcontextrestored", () => {
        gl = canvas.getContext("webgl"); demarrerRendu(!!gl && preparerGL());
      });
      return preparerGL();
    }
    function preparerGL() {
      try {
        prog = programme(SOMMET, MATIERE); progB = programme(SOMMET_BULLE, BULLE); progG = programme(SOMMET_GOUTTE, GOUTTE);
      } catch { gl = null; return false; }
      u = {}; ["uCadre", "uEch", "uT", "uProfil", "uBruit", "uMot", "uMotCadre", "uClair", "uVin", "uFond", "uEcume", "uSur", "uInk", "uLampe"]
        .forEach((n) => { u[n] = gl.getUniformLocation(prog, n); });
      ub = {}; ["uCadre", "uEch", "uEcume"].forEach((n) => { ub[n] = gl.getUniformLocation(progB, n); });
      ug = {}; ["uCadre", "uEch", "uEcume", "uGoutte"].forEach((n) => { ug[n] = gl.getUniformLocation(progG, n); });
      tampon = gl.createBuffer(); tamponB = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, tampon);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      tProfil = texture(0, gl.NEAREST, gl.CLAMP_TO_EDGE);
      texture(1, gl.LINEAR, gl.REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 128, 128, 0, gl.RGBA, gl.UNSIGNED_BYTE, bruit(128));
      tMot = texture(2, gl.LINEAR, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      gl.useProgram(prog);
      gl.uniform1i(u.uProfil, 0); gl.uniform1i(u.uBruit, 1); gl.uniform1i(u.uMot, 2);
      el.prepend(canvas);
      return true;
    }

    function couleurs() {
      if (!gl) return;
      const st = getComputedStyle(el), c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const lireC = (nom) => {
        c.fillStyle = "#000"; c.fillStyle = st.getPropertyValue(nom).trim(); c.fillRect(0, 0, 1, 1);
        return Array.from(c.getImageData(0, 0, 1, 1).data.slice(0, 3), (v) => v / 255);
      };
      gl.useProgram(prog);
      [["uClair", "--vin-clair"], ["uVin", "--vin"], ["uFond", "--vin-fond"], ["uEcume", "--vin-ecume"], ["uSur", "--sur-vin"], ["uInk", "--ink"]]
        .forEach(([nom, jeton]) => gl.uniform3fv(u[nom], lireC(jeton)));
      gl.useProgram(progB); gl.uniform3fv(ub.uEcume, lireC("--vin-ecume"));
      gl.useProgram(progG); gl.uniform3fv(ug.uEcume, lireC("--vin-ecume")); gl.uniform3fv(ug.uGoutte, lireC("--wine"));
    }

    function tailleGL() {
      if (!gl) return;
      ech = Math.min(window.devicePixelRatio || 1, DPR_MAX) * qualite;
      canvas.width = Math.max(1, Math.round(w * ech)); canvas.height = Math.max(1, Math.round(h * ech));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog); gl.uniform2f(u.uCadre, w, h); gl.uniform1f(u.uEch, ech);
      gl.useProgram(progB); gl.uniform2f(ub.uCadre, w, h); gl.uniform1f(ub.uEch, ech);
      gl.useProgram(progG); gl.uniform2f(ug.uCadre, w, h); gl.uniform1f(ug.uEch, ech);
    }

    function textureMot() {
      if (!gl) return;
      gl.useProgram(prog);
      if (!geo.mot) { gl.uniform4f(u.uMotCadre, -9999, -9999, 1, 1); return; }
      const bord = 8, l = geo.l + 2 * bord, hh = geo.h + 2 * bord, k = Math.min(ech, 2048 / l, 2048 / hh);
      toile.width = Math.ceil(l * k); toile.height = Math.ceil(hh * k);
      pinceau.setTransform(k, 0, 0, k, 0, 0);
      pinceau.font = police(geo.taille); pinceau.fillStyle = "#fff";
      pinceau.fillText(geo.mot, bord, bord + geo.haut);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tMot);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, toile);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.uniform4f(u.uMotCadre, geo.x, h - geo.y, l, hh);
    }

    const rayon = () => borne((w / (forme.length * 2)) * 0.46, 1.7, 4.2);

    function dessiner(dt) {
      for (let j = 0; j < N; j++) {
        const a = Math.round(((profil[j] - BAS) / ETENDUE) * 65535), b = Math.round(((doux[j] - BAS) / ETENDUE) * 65535);
        octets[j * 4] = a >> 8; octets[j * 4 + 1] = a & 255; octets[j * 4 + 2] = b >> 8; octets[j * 4 + 3] = b & 255;
      }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tProfil);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, octets);
      gl.disable(gl.BLEND);
      gl.useProgram(prog);
      gl.uniform1f(u.uT, temps);
      gl.uniform3f(u.uLampe, lampe.x, h - lampe.y, lampe.f);
      gl.bindBuffer(gl.ARRAY_BUFFER, tampon);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER, tamponB);
      if (!plat) {
        const n = forme.length, g = new Float32Array(n * 4), d = rayon() * 2;
        for (let i = 0; i < n; i++) {
          const x = xAnnee(i), y = yGoutte(i);
          g.set([x, h - y, brut[i] === null ? 0 : d * lisse(jaillir(i) * 3), lisse((y - surface(x)) / 6 + 0.5)], i * 4);
        }
        gl.useProgram(progG);
        gl.bufferData(gl.ARRAY_BUFFER, g, gl.DYNAMIC_DRAW);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.POINTS, 0, n);
      }

      if (calme.matches) return;
      // Fines bulles : elles montent en oscillant et s'effacent sous la surface
      bulles.forEach((b, i) => {
        b.y += (b.v * dt) / h;
        const x = b.x * w + Math.sin(temps * 1.1 + b.p) * 5, haut = 1 - surface(x) / h;
        if (b.y > haut - 0.012) { b.y = -0.02; b.x = Math.random(); }
        donneesB.set([x, b.y * h, b.r, 0.55 * lisse((haut - b.y) / 0.06) * lisse(b.y / 0.1)], i * 4);
      });
      gl.useProgram(progB);
      gl.bufferData(gl.ARRAY_BUFFER, donneesB, gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, w < 600 ? 7 : 16);
    }

    /* --- Repli SVG : même surface, même mot -------------------------------------------- */
    const uid = `vin${Math.random().toString(36).slice(2, 8)}`;
    function dessinerSVG() {
      entree = duree; niveau = cible; onde.fill(0); calculer();
      let svg = el.querySelector("svg");
      if (!svg) {
        svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        el.prepend(svg);
      }
      let d = "";
      for (let j = 0; j < N; j += 2) d += `${j ? "L" : "M"}${((j / (N - 1)) * w).toFixed(1)} ${(h * (1 - profil[j])).toFixed(1)}`;
      d += `L${w} ${(h * (1 - profil[N - 1])).toFixed(1)}`;
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.innerHTML = `<defs><linearGradient id="${uid}g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style="stop-color:var(--vin-clair)"/><stop offset=".35" style="stop-color:var(--vin)"/>
        <stop offset="1" style="stop-color:var(--vin-fond)"/></linearGradient>
        <clipPath id="${uid}c"><path d="${d}L${w} ${h}L0 ${h}Z"/></clipPath></defs>
        <text style="fill:var(--ink)"></text>
        <path d="${d}L${w} ${h}L0 ${h}Z" fill="url(#${uid}g)"/>
        <g clip-path="url(#${uid}c)"><text x="8" style="fill:var(--sur-vin);opacity:.8"></text></g>
        <path d="${d}" fill="none" style="stroke:var(--vin-ecume)" stroke-width="2"/>${plat ? "" : forme.map((z, i) => {
          if (brut[i] === null) return "";
          const x = xAnnee(i), y = yGoutte(i);
          return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rayon().toFixed(1)}" style="fill:var(${y > surface(x) ? "--vin-ecume);opacity:.62" : "--wine)"}"/>`;
        }).join("")}`;
      svg.querySelectorAll("text").forEach((t) => {
        if (!geo.mot) { t.remove(); return; }
        t.textContent = geo.mot;
        t.style.font = police(geo.taille);
        t.setAttribute("text-anchor", "middle");
        t.setAttribute("x", geo.x + (Number(t.getAttribute("x")) || 0));
        t.setAttribute("y", geo.y - geo.h / 2 + geo.haut);
      });
      el.dataset.vinRendu = "svg";
      placerRepere(); survoler();
    }

    /* --- Boucle -------------------------------------------------------------------------- */
    const trame = (t) => {
      anim = requestAnimationFrame(trame);
      const ecoule = t - dernier;
      if (dernier && ecoule < 12) return;               // plafond d'environ 60 images par seconde
      const dt = dernier ? Math.min(ecoule / 1000, 0.05) : 0.016;
      dernier = t;
      avancer(dt); calculer(); dessiner(dt); placerRepere(); survoler();
      if (entree >= duree && ecoule < 250) {            // trames lentes : on baisse la résolution
        mesures++; if (ecoule > 24) lentes++;
        if (mesures >= 60) {
          if (lentes > 30 && qualite > 0.5) { qualite = Math.max(0.5, qualite * 0.8); tailleGL(); textureMot(); }
          mesures = lentes = 0;
        }
      }
    };
    function lancer() {
      if (!pret || anim || !gl || !visible || document.hidden || calme.matches) return;
      dernier = 0; anim = requestAnimationFrame(trame);
    }
    function arreter() { cancelAnimationFrame(anim); anim = 0; }

    /* Image fixe : repli SVG, ou une seule trame WebGL si les animations sont réduites */
    function figer() {
      if (!pret || !w) return;
      if (!gl) { dessinerSVG(); return; }
      if (!calme.matches) return;
      entree = duree; niveau = cible; vNiveau = 0; onde.fill(0); vOnde.fill(0); lampe.f = 0;
      calculer(); dessiner(0); placerRepere(); survoler();
    }

    function dimensionner() {
      if (el.clientWidth < 2 || el.clientHeight < 2) return;
      w = el.clientWidth; h = el.clientHeight;
      const m = borne(Math.round(w / 6), 24, 360);
      if (m !== M) { M = m; onde = new Float32Array(M); vOnde = new Float32Array(M); }
      bulle.dataset.i = "";
      poserForme(); mesurerMot(); tailleGL(); textureMot(); releverObstacles();
      if (!gl || calme.matches) { figer(); return; }
      calculer(); dessiner(0); placerRepere();
    }

    function demarrerRendu(ok) {
      if (ok) {
        const svg = el.querySelector("svg");
        if (svg) svg.remove();
        el.dataset.vinRendu = "webgl"; couleurs();
      }
      dimensionner(); lancer();
    }

    /* --- Écoutes ------------------------------------------------------------------------- */
    function suivre(e) {
      if (!w) return;
      const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, t = performance.now();
      const actif = e.target.closest && e.target.closest(ACTIFS);
      const dx = x - lampe.x, dy = y - lampe.y;
      if (t - lu > 800) releverObstacles();
      pointeur = pointeur || {};
      pointeur.x = x; pointeur.y = y;
      finTactile = e.pointerType === "touch" ? t + 2600 : 0;
      lampe.x = x; lampe.y = y;
      if (anim) {
        const s = surface(x), proche = Math.exp(-Math.pow((y - s) / 110, 2)), vit = Math.min(Math.hypot(dx, dy), 40);
        if (vit > 0.5) pousser(x, (dy > 0 ? -1 : 1) * vit * 0.075 * proche, 34);
        lampe.cible = y > s ? 1 : 0.35 * proche;
      }
      if (actif && cadre.contains(actif)) pointeur = null;
      if (!anim) survoler();
    }
    cadre.addEventListener("pointermove", suivre, { passive: true });
    cadre.addEventListener("pointerdown", (e) => {
      suivre(e);
      if (anim) pousser(lampe.x, -3.2 * Math.exp(-Math.pow((lampe.y - surface(lampe.x)) / 160, 2)), 40);
    }, { passive: true });
    cadre.addEventListener("pointerleave", (e) => {
      lampe.cible = 0;
      if (e.pointerType !== "touch") { pointeur = null; if (!anim) survoler(); }
    });

    function viser(v) {
      const n = borne(Number(v) || 0, 0, 1), ecart = n - cible;
      cible = n;
      if (!plat) { niveau = NORMALE; plat = true; poserForme(); }
      if (calme.matches || !gl) { figer(); return; }
      // Ballottement : le vin bascule d'un bord à l'autre
      const elan = borne(ecart * 900, -260, 260);
      if (Math.abs(ecart) > 0.004) for (let i = 0; i < M; i++) vOnde[i] += elan * Math.cos((Math.PI * i) / (M - 1));
    }
    el.addEventListener("vin:niveau", (e) => viser(e.detail && e.detail.niveau));
    el.addEventListener("vin:profil", (e) => { externe = (e.detail && e.detail.hauteur) || null; if (!anim) figer(); });
    el.addEventListener("vin:onde", (e) => { if (anim) pousser(e.detail.x, e.detail.force, e.detail.largeur || 34); });

    new MutationObserver((l) => {
      if (plat && l.every((m) => m.attributeName === "data-niveau")) { viser(el.dataset.niveau); return; }
      lire(); dimensionner();
    }).observe(el, { attributes: true, attributeFilter: ["data-annees", "data-serie", "data-annee", "data-mot", "data-niveau"] });

    const theme = () => { couleurs(); if (gl && !anim) { calculer(); dessiner(0); } };
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", theme);
    new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    calme.addEventListener("change", () => { arreter(); if (calme.matches) figer(); else lancer(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) arreter(); else lancer(); });
    new IntersectionObserver((l) => {
      visible = l[l.length - 1].isIntersecting;
      if (visible) lancer(); else arreter();
    }).observe(el);

    /* --- Départ --------------------------------------------------------------------------- */
    lire();
    niveau = cible;
    if (!calme.matches) { longue = premiere; duree = premiere ? 1.8 : 0.5; }
    pret = true;
    if (initGL()) demarrerRendu(true); else { gl = null; demarrerRendu(false); }
    new ResizeObserver(() => { if (el.clientWidth !== w || el.clientHeight !== h) dimensionner(); }).observe(el);
    if (document.fonts && document.fonts.load && el.dataset.mot) {
      document.fonts.load(police(100), el.dataset.mot).then(dimensionner, () => {});
    }
  }

  /* Styles propres au composant : repère et étiquette */
  const style = document.createElement("style");
  style.textContent = `
.vin-repere, .vin-bulle > * { position: absolute; left: 0; top: 0; }
.vin-repere i, .vin-bulle i { position: absolute; width: 13px; height: 13px; margin: -6.5px 0 0 -6.5px; border-radius: 50%; background: var(--sur-vin); border: 3px solid var(--vin); box-shadow: 0 0 0 2px var(--sur-vin); }
.vin-repere b { position: absolute; font: 600 var(--fs-ui)/24px var(--font-text); color: var(--ink); white-space: nowrap; }
.vin-bulle { position: absolute; inset: 0; z-index: 3; pointer-events: none; opacity: 0; transition: opacity 0.18s; }
.vin-bulle.est-visible { opacity: 1; }
.vin-bulle span { padding: 6px 12px; border-radius: var(--r-s); background: var(--surface); color: var(--ink); font: 400 var(--fs-ui)/1.35 var(--font-text); white-space: nowrap; box-shadow: 0 0 0 1px var(--rule), 0 6px 20px rgb(44 6 23 / 0.16); }
.vin-bulle b { font-weight: 650; }
.vin-bulle em { font-style: normal; }`;
  document.head.append(style);

  const elements = document.querySelectorAll("[data-vin]");
  if (!elements.length) return;
  // Le versement complet n'est joué qu'à la première page de la session
  let premiere = true;
  try {
    premiere = sessionStorage.getItem(CLE_SESSION) !== "1";
    if (!calme.matches) sessionStorage.setItem(CLE_SESSION, "1");
  } catch { /* stockage refusé */ }
  elements.forEach(creer);
})();
