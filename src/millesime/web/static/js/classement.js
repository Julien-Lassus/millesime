/* Classement : filtre par région et tri. Les lignes glissent vers leur nouvelle place.
   Sans JavaScript, la liste complète reste affichée, du meilleur score au moins bon. */
(function () {
  "use strict";
  const section = document.getElementById("classement");
  if (!section) return;
  const liste = section.querySelector(".meter-list");
  const lignes = [...liste.children];
  const outils = section.querySelector(".ranking-outils");
  const region = section.querySelector("#classement-region");
  const tris = [...section.querySelectorAll("button[data-tri]")];
  const etat = section.querySelector(".ranking-etat");
  const calme = window.matchMedia("(prefers-reduced-motion: reduce)");

  const ORDRES = {
    score: (a, b) => a.dataset.rang - b.dataset.rang,
    nom: (a, b) => a.dataset.nomTri.localeCompare(b.dataset.nomTri, "fr"),
    nord: (a, b) => b.dataset.lat - a.dataset.lat,
  };

  function appliquer() {
    const avant = new Map(lignes.filter((l) => !l.hidden).map((l) => [l, l.getBoundingClientRect().top]));
    const tri = liste.dataset.tri;
    lignes.forEach((l) => {
      l.getAnimations().forEach((a) => a.cancel());
      l.hidden = Boolean(region.value) && l.dataset.region !== region.value;
    });
    liste.append(...[...lignes].sort(ORDRES[tri]));
    const visibles = lignes.filter((l) => !l.hidden);
    const n = visibles.length;
    etat.textContent = `${n} appellation${n > 1 ? "s" : ""}`;
    if (calme.matches) return;
    // Toutes les mesures d'abord, puis les animations : le défilement n'est pas recalculé à chaque ligne
    const ecarts = visibles.map((l) => (avant.has(l) ? avant.get(l) - l.getBoundingClientRect().top : null));
    visibles.forEach((l, i) => {
      if (ecarts[i] === 0) return;
      const images = ecarts[i] === null
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [{ transform: `translateY(${ecarts[i]}px)` }, { transform: "none" }];
      l.animate(images, { duration: 650, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    });
  }

  region.addEventListener("change", appliquer);
  tris.forEach((bouton) => bouton.addEventListener("click", () => {
    liste.dataset.tri = bouton.dataset.tri;
    tris.forEach((b) => b.setAttribute("aria-pressed", String(b === bouton)));
    appliquer();
  }));
  etat.textContent = `${lignes.length} appellations`;
  outils.hidden = false;
})();
