/* Millésime : « Ma cave en primeur », un panier fictif gardé dans le navigateur (localStorage).
   Aucune commande ni paiement. Les scores sont relus depuis l'API à l'ouverture de la page.
   Le texte est toujours inséré avec textContent : rien n'est interprété comme du HTML. */
(function () {
  "use strict";

  const KEY = "millesime.cave.v1";
  const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const pct = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });

  // --- Stockage (peut être refusé en navigation privée : la cave vit alors le temps de la page)
  let memory = { budget: 3000, lines: [] };
  const load = () => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(KEY));
      if (saved && Array.isArray(saved.lines)) memory = saved;
    } catch (e) { /* stockage indisponible ou illisible */ }
    return memory;
  };
  const save = (cave) => {
    memory = cave;
    try { window.localStorage.setItem(KEY, JSON.stringify(cave)); } catch (e) { /* idem */ }
    badge();
  };
  const badge = () => {
    const n = memory.lines.length;
    document.querySelectorAll("[data-cave-count]").forEach((el) => { el.textContent = n ? ` (${n})` : ""; });
  };
  const same = (a, id, annee) => a.id === id && a.annee === annee;

  const fetchLine = async (id, annee) => {
    const r = await fetch(`/api/appellations/${encodeURIComponent(id)}/saisons/${annee}`);
    if (!r.ok) throw new Error("saison introuvable");
    const s = await r.json();
    return { id, annee, nom: s.appellation.nom, region: s.appellation.region, score: s.score, verdict: s.verdict };
  };
  const add = async (id, annee) => {
    const cave = load();
    if (cave.lines.some((l) => same(l, id, annee))) return false;
    const line = await fetchLine(id, annee);
    // Poids moyen des lignes déjà là : la nouvelle venue n'est pas écrasée par les autres
    const poids = cave.lines.length ? Math.round(cave.lines.reduce((s, l) => s + l.poids, 0) / cave.lines.length) : 5;
    cave.lines.push({ ...line, poids, prix: null });
    save(cave);
    return true;
  };

  // --- Bouton « Ajouter à ma cave » des fiches --------------------------------------
  function initButton(button) {
    const id = button.dataset.app;
    const annee = Number(button.dataset.annee);
    const done = () => {
      button.textContent = "Dans votre cave";
      button.disabled = true;
    };
    if (load().lines.some((l) => same(l, id, annee))) done();
    button.addEventListener("click", async () => {
      try { await add(id, annee); done(); } catch (e) { button.textContent = "Ajout impossible, réessayez"; }
    });
  }

  // --- Page de la cave --------------------------------------------------------------
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  // Montants et indicateurs calculés à partir des poids
  function compute(cave) {
    const total = cave.lines.reduce((s, l) => s + l.poids, 0);
    const lines = cave.lines.map((l) => {
      const part = total ? l.poids / total : 0;
      const montant = cave.budget * part;
      return { ...l, part, montant, bouteilles: l.prix > 0 ? Math.floor(montant / l.prix) : null };
    });
    const score = total ? Math.round(lines.reduce((s, l) => s + l.score * l.part, 0)) : null;
    const regions = {};
    lines.forEach((l) => { regions[l.region] = (regions[l.region] || 0) + l.part; });
    const alerts = [];
    const [region, share] = Object.entries(regions).sort((a, b) => b[1] - a[1])[0] || ["", 0];
    if (lines.length === 1) alerts.push("Tout le budget repose sur une seule appellation.");
    else if (share > 0.6) alerts.push(`${pct.format(share)} du budget est en ${region} : un accident climatique local pèserait lourd.`);
    const weak = lines.filter((l) => l.verdict === "Difficile").reduce((s, l) => s + l.part, 0);
    if (weak > 0.3) alerts.push(`${pct.format(weak)} du budget porte sur des saisons jugées « Difficile ».`);
    return { lines, score, regions, alerts };
  }

  function initPage(root) {
    const $ = (sel) => document.querySelector(sel);
    const budget = $("#cave-budget");
    const body = $("#cave-lines");
    const vin = document.querySelector("[data-vin]");
    let undo = null; // dernière suppression : { lines, budget } pour pouvoir l'annuler

    const setUndo = (text, snapshot) => {
      undo = snapshot;
      $("#cave-undo").hidden = !snapshot;
      $("#cave-undo-text").textContent = text || "";
    };

    // Le vin monte au niveau du score moyen ; cave vide : presque vide
    const niveau = (score) => (score === null ? 0.06 : Math.max(0.06, Math.min(1, score / 100)));
    const pushLevel = (score) => {
      if (!vin) return;
      const n = niveau(score);
      vin.dataset.niveau = String(n);
      vin.dispatchEvent(new CustomEvent("vin:niveau", { detail: { niveau: n } }));
    };


    const refresh = () => {
      const cave = load();
      const c = compute(cave);
      $("#cave-empty").hidden = c.lines.length > 0;
      $("#cave-content").hidden = c.lines.length === 0;
      let bouteilles = 0;
      let connues = false;
      c.lines.forEach((l, i) => {
        const row = body.children[i];
        if (!row) return;
        row.querySelector(".cave-amount").textContent = euros.format(l.montant);
        row.querySelector(".cave-part").textContent = `${pct.format(l.part)} du budget`;
        row.querySelector(".cave-bottles").textContent = l.bouteilles === null ? "—" : String(l.bouteilles);
        row.querySelector(".cave-pv").textContent = `${l.poids} sur 10`;
        if (l.bouteilles !== null) { bouteilles += l.bouteilles; connues = true; }
      });
      $("#cave-score").textContent = c.score === null ? "—" : String(c.score);
      $("#cave-score-note").textContent = c.lines.length
        ? "Pondéré par les montants."
        : "Ajoutez une appellation pour faire monter le vin.";
      $("#cave-total-budget").textContent = euros.format(cave.budget);
      $("#cave-total-btl").textContent = connues ? String(bouteilles) : "—";
      pushLevel(c.score);
      $("#cave-alerts").replaceChildren(...c.alerts.map((a) => el("li", a)));

      // Barre segmentée : un segment par appellation, avec son nom et sa part
      $("#cave-bar").replaceChildren(...c.lines.map((l) => {
        const li = el("li");
        li.style.flexGrow = String(Math.max(l.part, 0.0001));
        li.style.flexBasis = "0";
        li.title = `${l.nom} ${l.annee} : ${pct.format(l.part)}`;
        const seg = el("span", undefined, "cave-seg");
        const nom = el("span", l.nom, "cave-seg-nom");
        nom.prepend(el("b", pct.format(l.part)));
        li.append(seg, nom);
        li.hidden = l.part === 0;
        return li;
      }));
      $("#cave-regions").replaceChildren(
        ...Object.entries(c.regions).sort((a, b) => b[1] - a[1]).map(([name, share]) => {
          const li = el("li");
          const bar = el("span", undefined, "cave-bar-fin");
          const fill = el("span");
          fill.style.width = `${share * 100}%`;
          bar.append(fill);
          li.append(el("span", name), el("span", pct.format(share), "cave-share"), bar);
          return li;
        }),
      );
    };

    const update = (index, field, value) => {
      const cave = load();
      cave.lines[index][field] = value;
      save(cave);
      setUndo("", null);
      refresh();
    };

    const field = (label, ...children) => {
      const d = el("div");
      d.append(el("span", label), ...children);
      return d;
    };

    const render = () => {
      const cave = load();
      body.replaceChildren(...cave.lines.map((l, i) => {
        const li = el("li", undefined, "cave-ligne");

        const etiq = el("div", undefined, "cave-etiq");
        etiq.append(el("span", String(l.annee), "cave-etiq-an"));
        const sc = el("span", "sur 100", "cave-etiq-sc");
        sc.prepend(el("b", String(l.score)));
        etiq.append(sc);

        const id = el("div");
        const h = el("h3", undefined, "cave-nom");
        const link = el("a", `${l.nom} ${l.annee}`);
        link.href = `/appellation/${encodeURIComponent(l.id)}?annee=${l.annee}`;
        h.append(link);
        id.append(h, el("span", `${l.region}, ${l.verdict}`, "cave-sub"));

        const remove = el("button", "Retirer", "button button-quiet");
        remove.type = "button";
        remove.setAttribute("aria-label", `Retirer ${l.nom} ${l.annee}`);
        remove.addEventListener("click", () => {
          const current = load();
          const snapshot = { lines: current.lines.map((x) => ({ ...x })) };
          current.lines.splice(i, 1);
          save(current);
          render();
          setUndo(`${l.nom} ${l.annee} retiré de la cave.`, snapshot);
          $("#cave-undo-btn").focus();
        });

        const weight = el("input");
        Object.assign(weight, { type: "range", name: `poids-${i}`, min: 0, max: 10, step: 1, value: l.poids });
        weight.setAttribute("aria-label", `Poids de ${l.nom} ${l.annee}`);
        weight.addEventListener("input", () => update(i, "poids", Number(weight.value)));
        const poids = el("div", undefined, "cave-poids");
        const tete = el("div", undefined, "cave-poids-tete");
        tete.append(el("span", "Poids"), el("output", "", "cave-pv"));
        poids.append(tete, weight);

        const price = el("input");
        Object.assign(price, { type: "number", name: `prix-${i}`, min: 0, step: 1, placeholder: "Prix (€)", value: l.prix ?? "", inputMode: "decimal" });
        price.setAttribute("aria-label", `Prix par bouteille de ${l.nom} ${l.annee}`);
        price.addEventListener("input", () => update(i, "prix", price.value === "" ? null : Number(price.value)));

        const montant = el("div");
        montant.append(el("span", "Montant"), el("strong", "", "grand cave-amount"), el("span", "", "discret cave-part"));
        const btl = el("div");
        btl.append(el("span", "Bouteilles"), el("strong", "", "grand cave-bottles"));
        const prix = el("div");
        prix.append(el("span", "Prix par bouteille (€)"), price);

        const regler = el("div", undefined, "cave-regler");
        regler.append(poids, montant, btl, prix);
        li.append(etiq, id, remove, regler);
        return li;
      }));
      refresh();
    };

    budget.value = load().budget;
    budget.addEventListener("input", () => {
      const cave = load();
      cave.budget = Math.max(0, Number(budget.value) || 0);
      save(cave);
      refresh();
    });
    $("#cave-add").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("#cave-app").value;
      try { await add(id, Number(root.dataset.annee)); setUndo("", null); render(); } catch (err) { /* API injoignable */ }
    });
    document.querySelectorAll("[data-split]").forEach((b) => b.addEventListener("click", () => {
      const cave = load();
      const best = Math.max(1, ...cave.lines.map((l) => l.score));
      cave.lines.forEach((l) => { l.poids = b.dataset.split === "score" ? Math.round((10 * l.score) / best) : 5; });
      save(cave);
      setUndo("", null);
      render();
    }));
    $("#cave-clear").addEventListener("click", () => {
      const current = load();
      if (!current.lines.length) return;
      const snapshot = { lines: current.lines.map((x) => ({ ...x })) };
      save({ budget: current.budget, lines: [] });
      render();
      setUndo("La cave a été vidée.", snapshot);
      $("#cave-undo-btn").focus();
    });
    $("#cave-undo-btn").addEventListener("click", () => {
      if (!undo) return;
      const cave = load();
      cave.lines = undo.lines;
      save(cave);
      setUndo("", null);
      render();
      $("#cave-lines").querySelector("button, input")?.focus();
    });
    $("#cave-export").addEventListener("click", () => {
      // Format français : point-virgule, virgule décimale, BOM pour Excel
      const num = (v) => (v === null || v === undefined ? "" : String(Math.round(v * 100) / 100).replace(".", ","));
      const rows = [["appellation", "region", "millesime", "score", "verdict", "montant_eur", "prix_bouteille_eur", "bouteilles"],
        ...compute(load()).lines.map((l) => [l.nom, l.region, l.annee, l.score, l.verdict, num(l.montant), num(l.prix), num(l.bouteilles)])];
      const csv = "\ufeff" + rows.map((r) => r.join(";")).join("\r\n");
      const a = el("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      a.download = "millesime-ma-cave.csv";
      a.click();
      URL.revokeObjectURL(a.href);
    });

    render();
    // Les scores enregistrés peuvent dater : on les relit, sans bloquer l'affichage
    Promise.allSettled(load().lines.map((l) => fetchLine(l.id, l.annee))).then((results) => {
      const cave = load();
      results.forEach((r) => {
        if (r.status !== "fulfilled") return;
        const line = cave.lines.find((l) => same(l, r.value.id, r.value.annee));
        if (line) Object.assign(line, r.value);
      });
      save(cave);
      render();
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    load();
    badge();
    document.querySelectorAll("[data-cave-add]").forEach(initButton);
    const page = document.querySelector(".cave");
    if (page) initPage(page);
  });
})();
