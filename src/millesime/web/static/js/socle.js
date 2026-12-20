/* Comportements communs : en-tête au défilement, nom d'appellation qui se déplace vers la fiche. */
(function () {
  "use strict";
  const barre = document.querySelector(".topbar");
  const maj = () => barre.classList.toggle("est-defile", window.scrollY > 24);
  window.addEventListener("scroll", maj, { passive: true });
  maj();

  // Un lien [data-vers-fiche] contient un [data-nom] : au clic, ce nom devient le titre de la fiche.
  document.addEventListener("click", (e) => {
    const lien = e.target.closest("[data-vers-fiche]");
    if (!lien || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const nom = lien.querySelector("[data-nom]");
    if (nom) nom.style.viewTransitionName = "nom-appellation";
  });
  window.addEventListener("pageshow", () => {
    document.querySelectorAll("[data-nom]").forEach((n) => { n.style.viewTransitionName = ""; });
  });
})();
