"""Petite carte de situation : la France et un point, en SVG, sans service en ligne."""

from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path

OUTLINE = Path(__file__).parent / "static" / "vendor" / "france-regions.json"
_KX = math.cos(math.radians(46.5))  # resserre les longitudes à la latitude de la France
_SIZE = 200.0


@lru_cache(maxsize=1)
def _outline() -> tuple[str, float, float, float]:
    """Tracé SVG des régions de métropole et paramètres de projection (origine et échelle)."""
    rings = []
    for feature in json.loads(OUTLINE.read_text(encoding="utf-8"))["features"]:
        geometry = feature["geometry"]
        polygons = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            polygons = [polygons]
        rings.extend(polygon[0] for polygon in polygons)
    xs = [lon * _KX for ring in rings for lon, _ in ring]
    ys = [lat for ring in rings for _, lat in ring]
    left, top = min(xs), max(ys)
    scale = _SIZE / max(max(xs) - left, top - min(ys))
    path = "".join(
        "M"
        + "L".join(f"{(x * _KX - left) * scale:.1f} {(top - y) * scale:.1f}" for x, y in ring)
        + "Z"
        for ring in rings
    )
    return path, left, top, scale


def locator(lat: float, lon: float) -> dict:
    path, left, top, scale = _outline()
    return {
        "path": path,
        "x": round((lon * _KX - left) * scale, 1),
        "y": round((top - lat) * scale, 1),
        "size": int(_SIZE),
    }
