/* Fiche d'appellation : lecture du calendrier (souris, doigt, clavier) et navigateur de millésimes. */
(function () {
  "use strict";

  // --- Calendrier : une infobulle commune à tous les jours --------------------------
  const cal = document.querySelector(".cal");
  if (cal) {
    const bulle = cal.querySelector(".cal-bulle");
    const jours = [...cal.querySelectorAll(".cal-day")];
    let actif = -1;
    // Le title reste la solution sans JavaScript ; ici il ferait double emploi.
    jours.forEach((j) => { j.dataset.texte = j.title; j.removeAttribute("title"); });

    const montrer = (i) => {
      if (i === actif) return;
      if (jours[actif]) jours[actif].classList.remove("est-lu");
      actif = i;
      const jour = jours[i];
      bulle.hidden = !jour;
      if (!jour) return;
      jour.classList.add("est-lu");
      const [date, reste] = jour.dataset.texte.split(" : ");
      const fort = document.createElement("strong");
      fort.textContent = date;
      bulle.replaceChildren(fort, ...reste.split(" ; ").map((t) => {
        const ligne = document.createElement("span");
        ligne.textContent = t;
        return ligne;
      }));
      const c = cal.getBoundingClientRect();
      const r = jour.getBoundingClientRect();
      const demi = bulle.offsetWidth / 2;
      const x = Math.max(demi, Math.min(c.width - demi, r.left - c.left + r.width / 2));
      const auDessus = r.top - bulle.offsetHeight - 10 > 84; // 84 px : sous l'en-tête fixe
      bulle.style.left = `${x}px`;
      bulle.style.top = `${auDessus ? r.top - c.top - bulle.offsetHeight - 10 : r.bottom - c.top + 10}px`;
    };
    const sous = (e) => {
      const cible = document.elementFromPoint(e.clientX, e.clientY);
      const jour = cible && cible.closest(".cal .cal-day");
      return jour ? jours.indexOf(jour) : -1;
    };
    cal.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") montrer(sous(e)); });
    cal.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") montrer(-1); });
    document.addEventListener("click", (e) => montrer(sous(e)));
    cal.addEventListener("blur", () => montrer(-1));
    cal.addEventListener("keydown", (e) => {
      const ligne = getComputedStyle(cal.querySelector(".cal-days")).gridTemplateColumns.split(" ").length;
      const pas = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: ligne, ArrowUp: -ligne }[e.key];
      if (e.key === "Escape") montrer(-1);
      if (!pas) return;
      e.preventDefault();
      montrer(actif < 0 ? 0 : Math.max(0, Math.min(jours.length - 1, actif + pas)));
      jours[actif].scrollIntoView({ block: "nearest" });
    });
  }

  // --- Navigateur : survol pour lire, clic pour ouvrir. Au doigt, les barres sont trop
  // fines pour ouvrir directement : on choisit d'abord, puis le bouton ouvre la fiche. ---
  const nav = document.querySelector(".stripes[data-annees]");
  if (nav) {
    const annees = nav.dataset.annees.split(",");
    const barres = [...nav.querySelectorAll(".stripe")];
    const depart = barres.findIndex((b) => b.classList.contains("is-current"));
    const annee = document.querySelector("[data-nav-annee]");
    const texte = document.querySelector("[data-nav-texte]");
    const lien = document.querySelector("[data-nav-lien]");
    const url = (i) => `/appellation/${encodeURIComponent(nav.dataset.app)}?annee=${annees[i]}`;
    const sous = (e) => {
      const r = nav.getBoundingClientRect();
      return Math.min(annees.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * annees.length)));
    };
    const lire = (i) => {
      barres.forEach((b, k) => b.classList.toggle("est-lu", k === i && i !== depart));
      annee.textContent = annees[i];
      texte.textContent = barres[i].dataset.texte;
    };
    const choisir = (e) => {
      const i = sous(e);
      lire(i);
      lien.href = url(i);
      lien.hidden = i === depart;
    };
    let doigt = false;
    nav.addEventListener("pointerdown", (e) => { doigt = e.pointerType !== "mouse"; if (doigt) choisir(e); });
    nav.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") lire(sous(e)); else choisir(e); });
    nav.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") lire(depart); });
    nav.addEventListener("click", (e) => { if (!doigt) window.location.href = url(sous(e)); });
  }
})();
