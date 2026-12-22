"""Pages HTML (rendu serveur Jinja2 ; les graphiques sont dessinés en JS avec ECharts)."""

from __future__ import annotations

import hashlib
from datetime import date, datetime, timedelta
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates

from millesime import __version__
from millesime.analytics.score import PARAMS, VERDICTS
from millesime.etl.transform import INDICATEURS
from millesime.web.data import DataStore, NotFoundError
from millesime.web.locator import locator

TEMPLATES_DIR = Path(__file__).parent / "templates"
templates = Jinja2Templates(directory=TEMPLATES_DIR)
router = APIRouter(include_in_schema=False)

MOIS = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
]  # fmt: skip
NBSP = " "  # espace fine insécable, séparateur de milliers en français

# Rang de chaque verdict dans la rampe de couleur ordinale (1 = moins bon)
VERDICT_RANK = {label: len(VERDICTS) - i for i, (_, label) in enumerate(VERDICTS)}


# --------------------------------------------------------------------------- filtres
def fr_num(value: float | int | None, digits: int = 0) -> str:
    if value is None:
        return "—"
    text = f"{value:,.{digits}f}".replace(",", NBSP).replace(".", ",")
    return text.replace("-", "−")


def fr_signed(value: float | int | None, digits: int = 0) -> str:
    if value is None:
        return "—"
    text = fr_num(abs(value), digits)
    if round(value, digits) == 0:
        return text
    return ("+" if value > 0 else "−") + text


def fr_date(value: str | date | None) -> str:
    if not value:
        return "—"
    d = value if isinstance(value, date) else datetime.fromisoformat(str(value)).date()
    day = "1er" if d.day == 1 else str(d.day)
    return f"{day} {MOIS[d.month - 1]} {d.year}"


def stripe_class(z: float | None) -> str:
    """Classe de couleur divergente (9 pas de 0,625 écart-type), partagée avec le JS."""
    if z is None:
        return "d-na"
    step = max(-4, min(4, round(z / 0.625)))
    return f"d{step}".replace("-", "m")


def day_class(ecart: float | None) -> str:
    """Couleur d'un jour du calendrier : 9 pas de 2 °C autour de la normale du mois."""
    if ecart is None:
        return "d-na"
    step = max(-4, min(4, round(ecart / 2)))
    return f"d{step}".replace("-", "m")


def mois_nom(numero: int) -> str:
    return MOIS[numero - 1]


def jour_mois(jour: int, annee: int = 2001) -> str:
    """Jour de l'année en toutes lettres : 271 -> « 28 septembre » (année non bissextile)."""
    d = date(annee, 1, 1) + timedelta(days=jour - 1)
    return f"{'1er' if d.day == 1 else d.day} {MOIS[d.month - 1]}"


def ecart_texte(z: float | None) -> str:
    if z is None:
        return "non disponible"
    a = abs(z)
    if a < 0.5:
        return "proche de la normale"
    sens = "au-dessus" if z > 0 else "au-dessous"
    if a < 1.5:
        return f"{sens} de la normale"
    if a < 3:
        return f"nettement {sens} de la normale"
    return "hors normes"


templates.env.filters.update(
    num=fr_num,
    signed=fr_signed,
    fr_date=fr_date,
    stripe=stripe_class,
    ecart=ecart_texte,
    jour=day_class,
    mois=mois_nom,
    jour_mois=jour_mois,
)


def empreinte_statique() -> str:
    """Empreinte du CSS et du JS du site : leur URL change dès que leur contenu change,
    sans quoi le navigateur garderait un jour l'ancienne version en cache."""
    racine = Path(__file__).parent / "static"
    condense = hashlib.sha256()
    for fichier in sorted([*racine.glob("css/*.css"), *racine.glob("js/*.js")]):
        condense.update(fichier.read_bytes())
    return condense.hexdigest()[:10]


templates.env.globals.update(
    empreinte=empreinte_statique(),
    version=__version__,
    verdict_rank=VERDICT_RANK,
    verdicts_ordre=VERDICTS,
)


# --------------------------------------------------------------------------- textes
def hero_sentences(summary: dict) -> list[str]:
    """Deux phrases qui résument le millésime, calculées à partir des données."""
    n, rec, annee = summary["n_appellations"], summary["n_records_chaleur"], summary["annee"]
    depuis = summary["annee_min"]
    if not summary["complete"]:
        first = f"La saison {annee} est en cours : les chiffres évoluent chaque semaine."
    elif rec == n:
        first = f"La saison {annee} est la plus chaude depuis {depuis} dans les {n} appellations."
    elif rec > 0:
        first = (
            f"La saison {annee} est la plus chaude depuis {depuis} dans {rec} appellations sur {n}."
        )
    else:
        first = f"Score moyen de la saison {annee} : {summary['score_moyen']} sur 100."
    second = ""
    if summary.get("analogue_principal"):
        k = summary["n_analogue_principal"]
        second = (
            f"Elle ressemble d'abord à {summary['analogue_principal']} "
            f"({k} appellation{'s' if k > 1 else ''} sur {n})."
        )
    return [s for s in (first, second) if s]


COMPOSANTE_PHRASES = {
    ("chaleur", True): "la chaleur de la saison apporte",
    ("chaleur", False): "l'excès ou le manque de chaleur coûte",
    ("canicule", False): "les jours de canicule coûtent",
    ("vendanges", True): "un septembre sec apporte",
    ("vendanges", False): "la pluie aux vendanges coûte",
    ("pluie_saison", True): "une saison sèche apporte",
    ("pluie_saison", False): "une saison pluvieuse coûte",
    ("gel", False): "le gel de printemps coûte",
    ("secheresse", True): "un été sec, qui concentre les raisins, apporte",
    ("secheresse", False): "la sécheresse extrême coûte",
}


def score_explanation(composantes: list[dict]) -> str:
    """Phrase qui nomme le facteur qui a le plus pesé sur le score."""
    main = max(composantes, key=lambda c: abs(c["points"] or 0))
    pts = main["points"] or 0
    if abs(pts) < 2:
        return "Aucun facteur ne s'écarte nettement de la normale."
    phrase = COMPOSANTE_PHRASES.get((main["code"], pts > 0), main["libelle"])
    return f"Le facteur principal : {phrase} {fr_num(abs(pts))} points."


def vin_national(tapisserie: dict) -> dict:
    """Surface du vin : écart de chaleur moyen des appellations, saison par saison."""
    serie = []
    for i in range(len(tapisserie["annees"])):
        zs = [r["z"][i] for r in tapisserie["appellations"] if r["z"][i] is not None]
        serie.append(round(sum(zs) / len(zs), 2) if zs else None)
    return {"annees": tapisserie["annees"], "serie": serie}


SIECLES = ["XIVe", "XVe", "XVIe", "XVIIe", "XVIIIe", "XIXe", "XXe", "XXIe"]


def par_siecle(harvests: dict) -> list[dict]:
    """La série de Beaune résumée par siècle : l'équivalent en tableau de la page animée."""
    lignes = []
    for k, nom in enumerate(SIECLES):
        debut = 1301 + 100 * k
        points = [
            (a, j)
            for a, j in zip(harvests["annees"], harvests["jours"], strict=True)
            if debut <= a < debut + 100
        ]
        if not points:
            continue
        tot, tard = min(points, key=lambda p: p[1]), max(points, key=lambda p: p[1])
        lignes.append(
            {
                "nom": nom,
                "annees": (points[0][0], points[-1][0]),
                "n": len(points),
                "moyenne": round(sum(j for _, j in points) / len(points)),
                "plus_tot": tot,
                "plus_tard": tard,
            }
        )
    return lignes


def _store(request: Request) -> DataStore:
    return request.app.state.store


def _context(request: Request, **kwargs) -> dict:
    store = _store(request)
    return {"request": request, "statut": store.status, "latest_year": store.latest_year, **kwargs}


# --------------------------------------------------------------------------- pages
@router.get("/", response_class=HTMLResponse)
def accueil(request: Request) -> HTMLResponse:
    store = _store(request)
    annee = store.latest_year
    summary = store.summary(annee)
    tapisserie = store.tapestry()
    ctx = _context(
        request,
        annee=annee,
        resume=summary,
        phrases=hero_sentences(summary),
        classement=store.ranking(annee),
        tapisserie=tapisserie,
        vin=vin_national(tapisserie),
        vendanges=store.harvests,
    )
    return templates.TemplateResponse(request, "index.html", ctx)


@router.get("/vendanges", response_class=HTMLResponse)
def vendanges(request: Request) -> HTMLResponse:
    harvests = _store(request).harvests
    if harvests is None:
        raise HTTPException(
            status_code=404, detail="Les dates de vendange de Beaune sont indisponibles."
        )
    estimations = harvests["estimations"]
    ctx = _context(
        request,
        vendanges=harvests,
        v=harvests["resume"],
        modele=harvests["modele"],
        derniere=estimations[-1] if estimations else None,
        siecles=par_siecle(harvests),
    )
    return templates.TemplateResponse(request, "vendanges.html", ctx)


@router.get("/appellation/{app_id}", response_class=HTMLResponse)
def fiche(request: Request, app_id: str, annee: int | None = None) -> HTMLResponse:
    store = _store(request)
    try:
        annees = store.appellation_years(app_id)
        annee = annee if annee in annees else annees[-1]
        saison = store.season(app_id, annee)
        rang = [r["id"] for r in store.ranking(annee)].index(app_id) + 1
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc.args[0])) from exc
    voisins = [v["annee"] for v in saison["voisins"]]
    bandes = store.stripes(app_id)
    ctx = _context(
        request,
        annee=annee,
        annees=annees,
        saison=saison,
        rang=rang,
        n_appellations=len(store.appellation_ids()),
        explication=score_explanation(saison["composantes"]),
        bandes=bandes,
        vin={"annees": [b["annee"] for b in bandes], "serie": [b["z"] for b in bandes]},
        courbes=store.heat_curves(app_id, [annee, *voisins]),
        voisins=voisins,
        calendrier=store.calendar(app_id, annee),
        portrait=store.portrait(app_id),
        situation=locator(saison["appellation"]["lat"], saison["appellation"]["lon"]),
    )
    return templates.TemplateResponse(request, "appellation.html", ctx)


@router.get("/cave", response_class=HTMLResponse)
def cave(request: Request) -> HTMLResponse:
    store = _store(request)
    ctx = _context(request, classement=store.ranking(store.latest_year))
    return templates.TemplateResponse(request, "cave.html", ctx)


@router.get("/methode", response_class=HTMLResponse)
def methode(request: Request) -> HTMLResponse:
    ctx = _context(
        request,
        indicateurs=INDICATEURS,
        params=PARAMS,
        verdicts=VERDICTS,
        validation=_store(request).validation(),
        vendanges=_store(request).harvests,
        vin=vin_national(_store(request).tapestry()),
    )
    return templates.TemplateResponse(request, "methode.html", ctx)
