#!/usr/bin/env python3
"""
Procedural High-Detail Cartographic SVG Generator for the Six-Continent World Atlas.
Generates two label-free 2440x1100 vector maps:
  - assets/world_map_atlas.svg      (Colored topographic relief)
  - assets/world_map_parchment.svg  (Paper and blue-water relief)
"""

from __future__ import annotations

import json
import math
import random
import xml.etree.ElementTree as ET
from pathlib import Path

ATLAS_DIR = Path(__file__).resolve().parent
ASSETS_DIR = ATLAS_DIR / "assets"
FEATURES_PATH = ATLAS_DIR / "data" / "map-features.json"
W, H = 2440, 1100

PALETTES = {
    "atlas": {
        "ocean_bg": ("#325c72", "#2c5266", "#254655"),
        "shelf_1": "#294e66",
        "shelf_2": "#3a6b88",
        "shelf_3": "#5b92ad",
        "graticule": "#36566e",
        "sea_ink": "#a6c3c3",
        "coast_stroke": "#344449",
        "coast_inner": "#cbd2ac",
        "land_temperate": "#9d9d76",
        "land_steppe": "#abb086",
        "land_forest": "#5f795b",
        "land_snow": "#b8c4cf",
        "land_desert": "#9e7c50",
        "land_red_desert": "#965e40",
        "land_chalk": "#8c8265",
        "land_volcanic": "#4f4340",
        "river_bank": "#283e4a",
        "river_water": "#3c7ea1",
        "lake_deep": "#214b66",
        "mtn_light": "#c1b296",
        "mtn_dark": "#515648",
        "mtn_snow": "#dce4eb",
        "tree_conifer": "#263b28",
        "tree_leaf": "#3f5c37",
        "dune": "#6e4c2e",
        "wall_base": "#171412",
        "wall_top": "#d9ccb4",
        "greattree_glow": "#f0c85a",
        "volcano": "#d95638",
    },
    "parchment": {
        "ocean_bg": ("#91b8c8", "#80aabc", "#729aab"),
        "shelf_1": "#679aa7",
        "shelf_2": "#b1d3d6",
        "shelf_3": "#d3e4d8",
        "graticule": "#7d99ab",
        "sea_ink": "#e1e6d9",
        "coast_stroke": "#766d56",
        "coast_inner": "#f2e7d0",
        "land_temperate": "#e3d7af",
        "land_steppe": "#d6cba0",
        "land_forest": "#83916a",
        "land_snow": "#e9e9d9",
        "land_desert": "#ddbc86",
        "land_red_desert": "#b68052",
        "land_chalk": "#d5c7a1",
        "land_volcanic": "#978b76",
        "river_bank": "#eef0cf",
        "river_water": "#648e9d",
        "lake_deep": "#679aad",
        "mtn_light": "#f1e3bc",
        "mtn_dark": "#857359",
        "mtn_snow": "#faf4df",
        "tree_conifer": "#4b643f",
        "tree_leaf": "#6b8054",
        "dune": "#a87949",
        "wall_base": "#2e241d",
        "wall_top": "#ede3ce",
        "greattree_glow": "#e6b43c",
        "volcano": "#c44b2d",
    },
}


def subdivide_polygon(pts: list[tuple[float, float]], rng: random.Random, iterations: int = 3, roughness: float = 0.22) -> list[tuple[float, float]]:
    """Deterministic midpoint-displacement subdivision for natural jagged coastlines."""
    curr = list(pts)
    for _ in range(iterations):
        nxt: list[tuple[float, float]] = []
        n = len(curr)
        for i in range(n):
            x1, y1 = curr[i]
            x2, y2 = curr[(i + 1) % n]
            nxt.append((x1, y1))
            dx = x2 - x1
            dy = y2 - y1
            dist = math.hypot(dx, dy)
            if dist > 6.0:
                nx, ny = -dy / dist, dx / dist
                offset = rng.uniform(-1.0, 1.0) * dist * roughness
                mx = (x1 + x2) * 0.5 + nx * offset
                my = (y1 + y2) * 0.5 + ny * offset
                nxt.append((round(mx, 1), round(my, 1)))
        curr = nxt
    return curr


def poly_to_path(pts: list[tuple[float, float]], close: bool = True) -> str:
    if not pts:
        return ""
    parts = [f"M {pts[0][0]:.1f} {pts[0][1]:.1f}"]
    for x, y in pts[1:]:
        parts.append(f"L {x:.1f} {y:.1f}")
    if close:
        parts.append("Z")
    return " ".join(parts)


def draw_mountain_range(
    out: list[str],
    spine: list[tuple[float, float]],
    pal: dict[str, str],
    rng: random.Random,
    base_h: float = 14.0,
    step: float = 16.0,
    snow_prob: float = 0.65,
    rows: int = 3,
) -> None:
    """Shade overlapping ridges from the upper left with irregular secondary spurs."""
    peaks = []
    spread = base_h / 14.0
    for (x1, y1), (x2, y2) in zip(spine, spine[1:]):
        count = max(1, round(math.hypot(x2 - x1, y2 - y1) / step))
        for row in ((0,) if rows == 1 else (-1, 0, 1)):
            for k in range(count):
                t = (k + rng.uniform(0, .95)) / count
                x = x1 + (x2 - x1) * t + (rng.uniform(-10, 10) + row * 13) * spread
                y = y1 + (y2 - y1) * t + (rng.uniform(-8, 8) + row * 12) * spread
                height = base_h * rng.uniform(.72, 1.65) * (1 if row == 0 else .64)
                peaks.append((x, y, height, rng.uniform(.95, 1.65)))
    peaks.sort(key=lambda peak: peak[1])
    for x, y, h, slope in peaks:
        w = h * slope
        # Coordinates are local to each summit so the ridge and spur share their crest.
        out.append(f'<g transform="translate({x:.2f} {y:.2f}) scale({w:.2f} {h:.2f})">')
        out.append(
            '<path d="M-1.48 .26 Q-.98 .13 -.76 -.28 L-.39 -.41 -.23 -.73 '
            '0 -1 .26 -.73 .38 -.52 .59 -.42 .88 -.02 1.42 .42 '
            'Q.69 .24 .46 .43 L-.02 .28 -.25 .45 Q-.65 .32 -1.48 .26Z" fill="url(#ridge-light)"/>'
        )
        out.append(
            '<path d="M0 -1 .26 -.73 .38 -.52 .59 -.42 .88 -.02 1.42 .42 '
            'Q.79 .17 .67 .25 L.46 .43 .28 .15 .12 .19 -.02 .28 '
            'L.10 -.12 -.09 -.28 .07 -.57Z" fill="url(#ridge-shadow)"/>'
        )
        out.append(
            '<path d="M-.22 -.71 -.32 -.34 -.17 -.31 -.56 .08 -.25 .02 -.44 .37 '
            '-.11 -.12 -.23 -.19Z" fill="url(#ridge-shadow)" opacity=".44"/>'
        )
        if rng.random() < snow_prob and h >= base_h * .96:
            out.append(
                '<path d="M-.31 -.51 -.22 -.73 0 -1 .26 -.73 .32 -.64 '
                f'.15 -.69 .09 -.50 -.09 -.67Z" fill="{pal["mtn_snow"]}" opacity=".86"/>'
            )
        out.append('</g>')


def draw_forest_cluster(
    out: list[str],
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    count: int,
    pal: dict[str, str],
    rng: random.Random,
    conifer: bool = True,
) -> None:
    # A crisp forest floor that follows the same broken margin as the trees.
    floor = []
    edge_rng = random.Random(round(cx * 7919 + cy))  # separate stream keeps later art stable
    for k in range(72):
        angle = math.tau * k / 72
        edge = .98 + .10 * math.sin(angle * 5) + .09 * math.cos(angle * 9) + edge_rng.uniform(-.05, .05)
        floor.append((cx + math.cos(angle) * rx * edge * 1.08, cy + math.sin(angle) * ry * edge * 1.12))
    out.append(f'<path d="{poly_to_path(floor)}" fill="{pal["land_forest"]}" opacity=".58" filter="url(#forest-edge)"/>')
    points = []
    for _ in range(count):
        angle = rng.uniform(0, math.tau)
        radius = math.sqrt(rng.random())
        # Broken forest margins instead of a continuous oval edge.
        edge = .88 + .10 * math.sin(angle * 5) + .09 * math.cos(angle * 9)
        x = cx + math.cos(angle) * rx * radius * edge
        y = cy + math.sin(angle) * ry * radius * edge
        points.append((x, y, rng.uniform(1.3, 3.7)))
    points.sort(key=lambda point: point[1])
    tree = "fir" if conifer else "canopy"
    for x, y, size in points:
        out.append(f'<use href="#{tree}" transform="translate({x:.1f} {y:.1f}) scale({size:.2f})"/>')


def draw_dunes(out: list[str], cx: float, cy: float, rx: float, ry: float, count: int, pal: dict[str, str], rng: random.Random) -> None:
    for _ in range(count):
        ang = rng.uniform(0, math.tau)
        rad = math.sqrt(rng.uniform(0.05, 0.95))
        dx = cx + math.cos(ang) * rx * rad
        dy = cy + math.sin(ang) * ry * rad
        w = rng.uniform(12, 24)
        out.append(
            f'<path d="M {dx - w:.1f} {dy:.1f} Q {dx - w * 0.25:.1f} {dy - 5.5:.1f} {dx + w * 0.25:.1f} {dy - 1.5:.1f} '
            f'T {dx + w:.1f} {dy + 1.5:.1f}" fill="none" stroke="{pal["dune"]}" stroke-width="1.2" opacity="0.55" stroke-linecap="round"/>'
        )


# ---------------------------------------------------------------------------
# Feature-driven physical geography (data/map-features.json)
# ---------------------------------------------------------------------------

Point = tuple[float, float]

# Dry country where the procedural stream network stays out: (cx, cy, rx, ry).
STREAM_EXCLUSIONS = [
    (1065, 752, 122, 78),   # Miska red desert
    (1495, 540, 170, 24),   # Nornis southern gravel desert
]


def point_in_polygon(x: float, y: float, pts: list[Point]) -> bool:
    inside = False
    j = len(pts) - 1
    for i, (xi, yi) in enumerate(pts):
        xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def meander(pts: list[Point], rng: random.Random, amp: float = .16, iterations: int = 2) -> list[Point]:
    """Midpoint displacement for an open line, so rivers wander between their authored bends."""
    curr = list(pts)
    for _ in range(iterations):
        nxt = [curr[0]]
        for (x1, y1), (x2, y2) in zip(curr, curr[1:]):
            dx, dy = x2 - x1, y2 - y1
            dist = math.hypot(dx, dy)
            if dist > .8:
                off = rng.uniform(-1, 1) * dist * amp
                nxt.append(((x1 + x2) / 2 - dy / dist * off, (y1 + y2) / 2 + dx / dist * off))
            nxt.append((x2, y2))
        curr = nxt
    return curr


def smooth_path(pts: list[Point]) -> str:
    """Catmull-Rom spline through the points, written as cubic Beziers."""
    if len(pts) < 3:
        return poly_to_path(pts, close=False)
    parts = [f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"]
    for i in range(len(pts) - 1):
        p0 = pts[i - 1] if i else pts[i]
        p1, p2 = pts[i], pts[i + 1]
        p3 = pts[i + 2] if i + 2 < len(pts) else p2
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        parts.append(f"C{c1[0]:.1f} {c1[1]:.1f} {c2[0]:.1f} {c2[1]:.1f} {p2[0]:.1f} {p2[1]:.1f}")
    return "".join(parts)


def resample(pts: list[Point], step: float) -> list[Point]:
    out = [pts[0]]
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(x2 - x1, y2 - y1) / step))
        out.extend((x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n) for k in range(1, n + 1))
    return out


def blob_outline(cx: float, cy: float, rx: float, ry: float, rng: random.Random, wobble: float = 1.0) -> list[Point]:
    a, b = rng.uniform(0, math.tau), rng.uniform(0, math.tau)
    pts = []
    for k in range(48):
        t = math.tau * k / 48
        edge = 1 + wobble * (.09 * math.sin(5 * t + a) + .06 * math.cos(9 * t + b) + rng.uniform(-.03, .03))
        pts.append((cx + math.cos(t) * rx * edge, cy + math.sin(t) * ry * edge))
    return pts


def in_blobs(x: float, y: float, blobs: list[list[float]], shrink: float = 1.0) -> bool:
    return any(((x - cx) / (rx * shrink)) ** 2 + ((y - cy) / (ry * shrink)) ** 2 <= 1 for cx, cy, rx, ry in blobs)


def canopy_pattern(pid: str, glyph: str, count: int, size: tuple[float, float], pal: dict[str, str], seed: int, tile: float = 7.0) -> str:
    """An irregular tile of small trees; copies across the tile edges keep the seams invisible."""
    rng = random.Random(seed)
    trees = sorted(((rng.uniform(0, tile), rng.uniform(0, tile), rng.uniform(*size)) for _ in range(count)), key=lambda t: t[1])
    body = []
    for x, y, r in trees:
        for ox in (-tile, 0, tile):
            for oy in (-tile, 0, tile):
                px, py = x + ox, y + oy
                if -r * 1.6 < px < tile + r * 1.6 and -r * 1.6 < py < tile + r * 1.6:
                    body.append(glyph.format(x=px, y=py, r=r, r2=r * .55, dx=px - r * .25, dy=py - r * .3,
                                             top=py - r * 1.5, base=py + r * .5, left=px - r * .75, right=px + r * .75))
    return f'<pattern id="{pid}" width="{tile}" height="{tile}" patternUnits="userSpaceOnUse">{"".join(body)}</pattern>'


def feature_defs(pal: dict[str, str]) -> str:
    """Tiled canopy and reed textures; userSpace tiles line up wherever blobs overlap."""
    dark, leaf, water = pal["tree_conifer"], pal["tree_leaf"], pal["river_water"]
    fir = (f'<path d="M{{x:.2f}} {{top:.2f}}L{{right:.2f}} {{base:.2f}}H{{left:.2f}}Z" fill="{dark}" opacity=".82"/>'
           f'<path d="M{{x:.2f}} {{top:.2f}}V{{base:.2f}}H{{left:.2f}}Z" fill="{leaf}" opacity=".75"/>')
    crown = (f'<circle cx="{{x:.2f}}" cy="{{y:.2f}}" r="{{r:.2f}}" fill="{dark}" opacity=".8"/>'
             f'<circle cx="{{dx:.2f}}" cy="{{dy:.2f}}" r="{{r2:.2f}}" fill="{leaf}" opacity=".9"/>')
    mangrove = (f'<circle cx="{{x:.2f}}" cy="{{y:.2f}}" r="{{r:.2f}}" fill="{dark}" opacity=".78"/>'
                f'<path d="M{{left:.2f}} {{base:.2f}}h{{r:.2f}}" stroke="{water}" stroke-width=".16"/>')
    bamboo = (f'<path d="M{{x:.2f}} {{top:.2f}}V{{base:.2f}}" stroke="{dark}" stroke-width=".26" opacity=".85"/>'
              f'<path d="M{{x:.2f}} {{y:.2f}}l{{r2:.2f}} -{{r2:.2f}}" stroke="{leaf}" stroke-width=".2"/>')
    reeds = (f'<path d="M{{left:.2f}} {{y:.2f}}h{{r:.2f}}" stroke="{water}" stroke-width=".18" opacity=".85"/>'
             f'<path d="M{{x:.2f}} {{y:.2f}}v-{{r2:.2f}}m-.2 .2l-.15 -.3" stroke="{leaf}" stroke-width=".14"/>')
    return (
        '<defs>'
        + canopy_pattern("pat-conifer", fir, 15, (.75, 1.05), pal, 11)
        + canopy_pattern("pat-broadleaf", crown, 17, (.62, .9), pal, 12)
        + canopy_pattern("pat-jungle", crown, 24, (.7, 1.0), pal, 13)
        + canopy_pattern("pat-mangrove", mangrove, 16, (.5, .75), pal, 14)
        + canopy_pattern("pat-bamboo", bamboo, 22, (.7, 1.1), pal, 15)
        + canopy_pattern("pat-marsh", reeds, 12, (.8, 1.3), pal, 16)
        + '</defs>'
    )


class PointGrid:
    """Bucketed points, each with a drainage level (distance to the sea or a river)."""

    def __init__(self, cell: float) -> None:
        self.cell = cell
        self.cells: dict[tuple[int, int], list[tuple[float, float, float, int]]] = {}

    def add(self, x: float, y: float, level: float, owner: int = -1) -> None:
        self.cells.setdefault((int(x // self.cell), int(y // self.cell)), []).append((x, y, level, owner))

    def nearest_below(self, x: float, y: float, level: float) -> tuple[float, tuple[float, float, float, int] | None]:
        cx, cy = int(x // self.cell), int(y // self.cell)
        best: tuple[float, tuple[float, float, float, int] | None] = (1e9, None)
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for pt in self.cells.get((gx, gy), ()):
                    if pt[2] < level:
                        d = math.hypot(x - pt[0], y - pt[1])
                        if d < best[0]:
                            best = (d, pt)
        return best


def build_stream_network(continents: dict[str, list[Point]], river_lines: list[list[Point]], rng: random.Random) -> list[tuple[list[Point], float]]:
    """A branching web of small unnamed streams.

    Every source gets a drainage level: its distance to the nearest sea or named river. A source
    may only join water with a lower level, so each stream runs "downhill" into a river, the
    coast or a stream nearer to them, and the network forks like a real basin without loops.
    """
    streams: list[tuple[list[Point], float]] = []
    river_samples = [pt for line in river_lines for pt in resample(line, 1.5)]
    for cid, poly in continents.items():
        detailed = cid == "westness"
        spacing, width = (5.5, .42) if detailed else (14.0, .6)
        reach = spacing * 2.4
        coast = resample(poly + poly[:1], spacing * .5)
        rivers_here = [pt for pt in river_samples if point_in_polygon(pt[0], pt[1], poly)]
        base = coast[::2] + rivers_here[::2]
        grid = PointGrid(reach)
        for x, y in coast + rivers_here:
            grid.add(x, y, 0.0)
        xs, ys = [q[0] for q in poly], [q[1] for q in poly]
        sources: list[tuple[float, float, float]] = []
        y = min(ys)
        while y < max(ys):
            x = min(xs)
            while x < max(xs):
                sx, sy = x + rng.uniform(-.48, .48) * spacing, y + rng.uniform(-.48, .48) * spacing
                x += spacing
                if rng.random() < .3 or not point_in_polygon(sx, sy, poly):
                    continue
                if any(((sx - ex) / erx) ** 2 + ((sy - ey) / ery) ** 2 < 1 for ex, ey, erx, ery in STREAM_EXCLUSIONS):
                    continue
                level = min(math.hypot(sx - bx, sy - by) for bx, by in base)
                if level > spacing * .5:
                    sources.append((sx, sy, level))
            y += spacing
        sources.sort(key=lambda src: src[2])
        lines: list[list[Point]] = []
        parents: list[int] = []
        for sx, sy, level in sources:
            dist, target = grid.nearest_below(sx, sy, level - spacing * .25)
            if target is None or dist > reach:
                continue
            tx, ty, t_level, owner = target
            if t_level == 0.0:  # reach just past the shore or bank; the land clip trims the sea end
                tx += (tx - sx) / dist * .8
                ty += (ty - sy) / dist * .8
            line = meander([(sx, sy), (tx, ty)], rng, amp=.18, iterations=2)
            lines.append(line)
            parents.append(owner)
            for k, (px, py) in enumerate(resample(line, spacing * .4)[:-1]):
                frac = k * spacing * .4 / max(dist, 1e-6)
                grid.add(px, py, level + (t_level - level) * min(1.0, frac), len(lines) - 1)
        # Flow accumulation: children are always created after the stream they join.
        flow = [1.0] * len(lines)
        for idx in range(len(lines) - 1, -1, -1):
            if parents[idx] >= 0:
                flow[parents[idx]] += flow[idx]
        for line, acc in zip(lines, flow):
            streams.append((line, round(width * min(2.6, .62 + .38 * math.sqrt(acc)), 2)))
    return streams


def draw_peak(out: list[str], x: float, y: float, h: float, pal: dict[str, str], snow: bool, crater: str | None = None) -> None:
    w = h * 1.25
    out.append(f'<g transform="translate({x:.2f} {y:.2f}) scale({w:.2f} {h:.2f})">')
    out.append('<path d="M-1.48 .26 Q-.98 .13 -.76 -.28 L-.39 -.41 -.23 -.73 0 -1 .26 -.73 .38 -.52 .59 -.42 .88 -.02 1.42 .42 '
               'Q.69 .24 .46 .43 L-.02 .28 -.25 .45 Q-.65 .32 -1.48 .26Z" fill="url(#ridge-light)"/>')
    out.append('<path d="M0 -1 .26 -.73 .38 -.52 .59 -.42 .88 -.02 1.42 .42 Q.79 .17 .67 .25 L.46 .43 .28 .15 .12 .19 -.02 .28 '
               'L.10 -.12 -.09 -.28 .07 -.57Z" fill="url(#ridge-shadow)"/>')
    if snow:
        out.append(f'<path d="M-.31 -.51 -.22 -.73 0 -1 .26 -.73 .32 -.64 .15 -.69 .09 -.50 -.09 -.67Z" fill="{pal["mtn_snow"]}" opacity=".9"/>')
    if crater:
        out.append(f'<ellipse cx="0" cy="-.97" rx=".2" ry=".06" fill="{crater}" stroke="{pal["coast_stroke"]}" stroke-width=".03"/>')
    out.append('</g>')


def draw_features(out: list[str], continents: dict[str, list[Point]], pal: dict[str, str]) -> None:
    features = json.loads(FEATURES_PATH.read_text(encoding="utf-8"))["features"]
    rng = random.Random(20261212)
    by_kind: dict[str, list[dict]] = {}
    for feature in features:
        by_kind.setdefault(feature["kind"], []).append(feature)
    out.append(feature_defs(pal))

    # Forest floors, canopy texture and margin trees.
    for f in by_kind.get("forest", []):
        blobs = f["blobs"]
        outlines = [poly_to_path(blob_outline(*b, rng)) for b in blobs]
        tree = f.get("tree", "conifer")
        out.append(f'<g opacity=".72" filter="url(#forest-edge)">' + "".join(
            f'<path d="{d}" fill="{pal["land_forest"]}"/>' for d in outlines) + '</g>')
        out.append('<g opacity=".95">' + "".join(f'<path d="{d}" fill="url(#pat-{tree})"/>' for d in outlines) + '</g>')
        glyph = "fir" if tree in ("conifer", "bamboo") else "canopy"
        stamps = []
        for cx, cy, rx, ry in blobs:
            size = max(.32, min(1.5, min(rx, ry) / 11))
            perimeter = math.pi * (rx + ry)
            for k in range(int(perimeter / (2.0 * size))):
                t = math.tau * k / max(1, int(perimeter / (2.0 * size))) + rng.uniform(-.04, .04)
                r = rng.uniform(.84, 1.02)
                px, py = cx + math.cos(t) * rx * r, cy + math.sin(t) * ry * r
                others = [b for b in blobs if b != [cx, cy, rx, ry]]
                if others and in_blobs(px, py, others, .9):
                    continue
                stamps.append((px, py, size * rng.uniform(.8, 1.25)))
            for _ in range(int(rx * ry / (size * size * 26))):
                ang, rad = rng.uniform(0, math.tau), math.sqrt(rng.random()) * .85
                stamps.append((cx + math.cos(ang) * rx * rad, cy + math.sin(ang) * ry * rad, size * rng.uniform(.7, 1.15)))
        stamps.sort(key=lambda s: s[1])
        out.extend(f'<use href="#{glyph}" transform="translate({x:.2f} {y:.2f}) scale({sz:.2f})"/>' for x, y, sz in stamps)

    for f in by_kind.get("marsh", []):
        for b in f["blobs"]:
            d = poly_to_path(blob_outline(*b, rng))
            out.append(f'<path d="{d}" fill="{pal["river_water"]}" opacity=".14"/><path d="{d}" fill="url(#pat-marsh)"/>')

    # Rivers: unnamed streams first, then tapered named rivers. Banks go under all water.
    rivers = [(meander([tuple(p) for p in f["points"]], rng, amp=.14), f["width"], f["kind"]) for f in
              by_kind.get("river", []) + by_kind.get("canal", [])]
    streams = build_stream_network(continents, [line for line, _, kind in rivers if kind == "river"], rng)
    banks, waters = [], []
    # One shared outline per stream width keeps the file small: drawn once as bank, once as water.
    by_width: dict[float, list[str]] = {}
    for line, width in streams:
        by_width.setdefault(round(width * 20) / 20, []).append(smooth_path(line))
    for idx, (width, paths) in enumerate(sorted(by_width.items())):
        out.append(f'<defs><path id="streams-{idx}" d="{"".join(paths)}"/></defs>')
        banks.append(f'<use href="#streams-{idx}" stroke-width="{width + .7:.2f}"/>')
        waters.append(f'<use href="#streams-{idx}" stroke-width="{width * .7:.2f}"/>')
    for line, width, kind in rivers:
        steps = 1 if kind == "canal" else 4
        for k in range(steps):
            part = line[int(k * len(line) / steps * .85):]
            if len(part) < 2:
                continue
            w = width * (.42 + .58 * (k + 1) / steps)
            d = smooth_path(part)
            banks.append(f'<path d="{d}" stroke-width="{w + 1.1:.2f}"/>')
            waters.append(f'<path d="{d}" stroke-width="{w * .72:.2f}"/>')
    out.append(f'<g fill="none" stroke="{pal["river_bank"]}" stroke-linecap="round" stroke-linejoin="round" opacity=".3">{"".join(banks)}</g>')
    out.append(f'<g fill="none" stroke="{pal["river_water"]}" stroke-linecap="round" stroke-linejoin="round" opacity=".86">{"".join(waters)}</g>')
    for f in by_kind.get("wadi", []):
        d = smooth_path(meander([tuple(p) for p in f["points"]], rng, amp=.18))
        out.append(f'<path d="{d}" fill="none" stroke="{pal["dune"]}" stroke-width="{f["width"]:.2f}" '
                   'stroke-dasharray="2.4 1.6" stroke-linecap="round" opacity=".75"/>')

    for f in by_kind.get("lake", []):
        shapes = [blob_outline(*b, rng, wobble=.6) for b in f["blobs"]] if "blobs" in f else [[tuple(p) for p in f["points"]]]
        fill, dash = ("#efe8d6", ' stroke-dasharray="1.2 .8"') if f.get("salt") else (pal["lake_deep"], "")
        for pts in shapes:
            d = smooth_path(pts + pts[:1]) + "Z"
            out.append(f'<path d="{d}" fill="{fill}" stroke="{pal["coast_stroke"]}" stroke-width=".7"{dash}/>')

    # Relief: ranges, single peaks and volcanoes.
    for f in by_kind.get("range", []):
        draw_mountain_range(out, [tuple(p) for p in f["points"]], pal, rng, base_h=f["height"], step=f["step"],
                            snow_prob=f["snow"], rows=f.get("rows", 3))
    for f in by_kind.get("peak", []):
        draw_peak(out, f["x"], f["y"], f["height"], pal, snow=True)
    for f in by_kind.get("volcano", []):
        draw_peak(out, f["x"], f["y"], f["height"], pal, snow=False, crater=pal["volcano"])


def build_svg(theme: str) -> str:
    pal = PALETTES[theme]
    rng = random.Random(20261205)
    out: list[str] = []

    out.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">')
    out.append('<title>High-Detail Six-Continent World Atlas</title>')

    # Continent outlines in the same coordinate space as the atlas pins.
    westness_raw = [
        (185, 280), (228, 255), (275, 265), (294, 305), (290, 355),
        (304, 415), (316, 480), (330, 560), (324, 625), (308, 675),
        (265, 712), (210, 718), (174, 706), (170, 665), (196, 626),
        (195, 575), (174, 515), (175, 450), (186, 395), (174, 355), (170, 310),
    ]
    graceland_raw = [
        (485, 185), (555, 152), (635, 155), (692, 188), (690, 240), (665, 282),
        (715, 288), (785, 258), (890, 222), (1010, 214), (1095, 235), (1152, 285),
        (1166, 365), (1150, 460), (1105, 545), (1035, 602), (965, 632), (900, 612),
        (850, 595), (812, 635), (785, 685), (730, 718), (675, 705), (648, 658),
        (650, 610), (610, 598), (565, 638), (520, 672), (475, 665), (472, 615),
        (485, 578), (445, 565), (402, 582), (374, 550), (384, 495), (416, 442),
        (408, 385), (435, 338), (474, 308), (460, 260), (450, 220),
    ]
    miska_raw = [
        (995, 618), (1065, 598), (1155, 606), (1235, 634), (1285, 685),
        (1290, 760), (1262, 845), (1205, 918), (1125, 954), (1025, 962),
        (930, 932), (872, 875), (855, 795), (885, 725), (935, 662),
    ]
    nornis_raw = [
        (1155, 245), (1245, 180), (1385, 146), (1565, 138), (1735, 144),
        (1865, 182), (1925, 238), (1932, 295), (1896, 338), (1918, 415),
        (1936, 488), (1905, 538), (1868, 520), (1848, 445), (1822, 405),
        (1782, 450), (1735, 522), (1655, 558), (1545, 572), (1385, 570),
        (1245, 540), (1165, 485), (1130, 365),
    ]
    iswa_raw = [
        (1365, 585), (1475, 574), (1615, 578), (1725, 598), (1795, 635),
        (1816, 695), (1775, 752), (1715, 808), (1665, 875), (1612, 945),
        (1555, 972), (1495, 955), (1448, 895), (1402, 815), (1362, 735),
        (1335, 655),
    ]
    donglan_raw = [
        (1735, 512), (1778, 502), (1824, 540), (1895, 536), (1955, 568),
        (2035, 586), (2098, 585), (2152, 548), (2194, 522), (2204, 555),
        (2184, 602), (2205, 646), (2170, 650), (2134, 642), (2158, 688),
        (2132, 728), (2142, 774), (2086, 802), (2042, 824), (2004, 792),
        (1962, 810), (1925, 772), (1884, 745), (1884, 695), (1842, 668),
        (1850, 615), (1802, 594), (1722, 570),
    ]

    islands_raw = [
        # Medis Sea (Rosce)
        [(614, 705), (628, 698), (644, 705), (628, 712)],
        [(768, 722), (776, 716), (783, 723), (774, 729)],
        [(820, 688), (836, 681), (852, 689), (835, 695)],
        # Naga Sea islets
        [(352, 512), (360, 506), (366, 514), (357, 520)],
        [(366, 574), (376, 568), (382, 577), (370, 582)],
        # Strait Islands Miska-Iswa
        [(1310, 735), (1320, 728), (1326, 736), (1316, 743)],
        [(1328, 785), (1345, 778), (1356, 786), (1340, 793)],
        [(1305, 825), (1314, 819), (1320, 827), (1310, 832)],
        # Arctic North of Nornis
        [(1415, 95), (1448, 82), (1478, 94), (1446, 108)],
        [(1668, 98), (1698, 86), (1724, 98), (1695, 110)],
        # Iswa Southern & Coral Archipelago
        [(1600, 976), (1618, 955), (1638, 978), (1618, 1002)],
        [(1498, 995), (1507, 989), (1513, 997), (1504, 1003)],
        [(1536, 1008), (1550, 1001), (1561, 1009), (1547, 1015)],
        # Donglan Asahi Volcanic Island Arc
        [(2262, 615), (2282, 574), (2304, 595), (2294, 626), (2268, 628)],
        [(2305, 650), (2324, 628), (2348, 665), (2338, 704), (2316, 694)],
        [(2296, 756), (2318, 720), (2336, 726), (2318, 764), (2298, 768)],
        [(2252, 804), (2274, 768), (2292, 774), (2272, 808), (2254, 812)],
        [(2224, 836), (2238, 822), (2248, 834), (2234, 846)],
    ]

    continents = {
        "westness": subdivide_polygon(westness_raw, rng, iterations=3, roughness=0.20),
        "graceland": subdivide_polygon(graceland_raw, rng, iterations=3, roughness=0.19),
        "miska": subdivide_polygon(miska_raw, rng, iterations=3, roughness=0.20),
        "nornis": subdivide_polygon(nornis_raw, rng, iterations=3, roughness=0.19),
        "iswa": subdivide_polygon(iswa_raw, rng, iterations=3, roughness=0.19),
        "donglan": subdivide_polygon(donglan_raw, rng, iterations=2, roughness=0.16),
    }
    islands = [subdivide_polygon(isl, rng, iterations=2, roughness=0.18) for isl in islands_raw]
    land_shapes = {cid: poly_to_path(pts) for cid, pts in continents.items()}
    # Continue the coast around the two ends of the Nornis–Iswa highlands.
    land_shapes["highlands"] = (
        "M 1378 533 Q 1480 543 1575 546 Q 1646 540 1707 537 "
        "C 1699 552 1707 567 1720 577 Q 1735 584 1738 603 "
        "Q 1660 633 1552 630 L 1360 625 "
        "Q 1362 601 1375 587 Q 1388 571 1374 561 Q 1363 551 1378 533 Z"
    )
    for idx, pts in enumerate(islands):
        land_shapes[f"island-{idx}"] = poly_to_path(pts)

    # Defs: gradients, filters, continent clipPaths
    out.append("<defs>")
    for axis, direction in (("x", 'x2="100%" y2="0%"'), ("y", 'x2="0%" y2="100%"')):
        out.append(
            f'<linearGradient id="edge-gradient-{axis}" {direction}>'
            '<stop stop-color="white" stop-opacity="0"/><stop offset=".12" stop-color="white"/>'
            '<stop offset=".88" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/>'
            '</linearGradient>'
            f'<mask id="edge-{axis}" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}">'
            f'<rect width="{W}" height="{H}" fill="url(#edge-gradient-{axis})"/>'
            '</mask>'
        )
    out.append(
        f'<radialGradient id="oceanGrad" cx="48%" cy="46%" r="59%">'
        f'<stop offset="0%" stop-color="{pal["ocean_bg"][0]}"/>'
        f'<stop offset="66%" stop-color="{pal["ocean_bg"][1]}"/>'
        f'<stop offset="96%" stop-color="{pal["ocean_bg"][2]}"/>'
        f"</radialGradient>"
    )
    out.append(
        '<filter id="paper-noise" x="0%" y="0%" width="100%" height="100%">'
        '<feTurbulence type="fractalNoise" baseFrequency=".085" numOctaves="4" seed="19" result="grain"/>'
        '<feColorMatrix in="grain" type="saturate" values="0"/>'
        '</filter>'
        '<filter id="biome-edge" x="-12%" y="-25%" width="125%" height="150%">'
        '<feTurbulence type="fractalNoise" baseFrequency=".018" numOctaves="3" seed="22" result="roughness"/>'
        '<feDisplacementMap in="SourceGraphic" in2="roughness" scale="28" xChannelSelector="R" yChannelSelector="G"/>'
        '<feGaussianBlur stdDeviation="3.2"/>'
        '</filter>'
        f'<filter id="relief" filterUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}">'
        '<feTurbulence type="fractalNoise" baseFrequency=".011 .014" numOctaves="5" seed="7" result="height"/>'
        '<feDiffuseLighting in="height" surfaceScale="5.5" diffuseConstant="1.05" lighting-color="#ffffff" result="lit">'
        '<feDistantLight azimuth="225" elevation="38"/></feDiffuseLighting>'
        '<feColorMatrix in="lit" type="matrix" values="0 0 0 0 .30  0 0 0 0 .24  0 0 0 0 .15  -1.15 0 0 0 1.02"/>'
        '</filter>'
        f'<filter id="water-ink" filterUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}">'
        '<feTurbulence type="fractalNoise" baseFrequency=".004 .022" numOctaves="2" seed="31"/>'
        '<feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -2.4 1.25"/>'
        '</filter>'
        '<filter id="forest-edge" x="-10%" y="-10%" width="120%" height="120%">'
        '<feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2" seed="5" result="n"/>'
        '<feDisplacementMap in="SourceGraphic" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G"/>'
        '</filter>'
        f'<filter id="shelf-soft" filterUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}">'
        '<feGaussianBlur stdDeviation="3.8"/>'
        '</filter>'
    )
    out.append(
        '<linearGradient id="highlands-biome" gradientUnits="userSpaceOnUse" '
        'x1="1540" y1="496" x2="1529" y2="645">'
        f'<stop stop-color="{pal["land_desert"]}" stop-opacity="0"/>'
        f'<stop offset=".27" stop-color="{pal["land_desert"]}" stop-opacity=".83"/>'
        f'<stop offset=".52" stop-color="{pal["land_desert"]}" stop-opacity=".71"/>'
        f'<stop offset=".78" stop-color="{pal["land_chalk"]}" stop-opacity=".46"/>'
        f'<stop offset="1" stop-color="{pal["land_chalk"]}" stop-opacity="0"/>'
        '</linearGradient>'
        '<linearGradient id="donglan-lowlands" gradientUnits="userSpaceOnUse" '
        'x1="1845" y1="550" x2="1980" y2="615">'
        f'<stop stop-color="{pal["land_temperate"]}"/>'
        f'<stop offset="1" stop-color="{pal["land_steppe"]}"/>'
        '</linearGradient>'
    )
    for name, color, opacity in (
        ("ridge-light", pal["mtn_light"], ".94"), ("ridge-shadow", pal["mtn_dark"], ".76"),
    ):
        out.append(
            f'<linearGradient id="{name}" x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox">'
            f'<stop stop-color="{color}" stop-opacity="{opacity}"/>'
            f'<stop offset=".52" stop-color="{color}" stop-opacity=".57"/>'
            f'<stop offset="1" stop-color="{color}" stop-opacity="0"/>'
            '</linearGradient>'
        )
    out.append(
        f'<g id="fir" fill="{pal["tree_conifer"]}">'
        '<path d="M-.94 .3 -.53 -.35 -.72 -.26 0 -1.57 .67 -.26 .43 -.34 .87 .3Z" opacity=".80"/>'
        f'<path d="M0 -1.57 0 .30 -.94 .30Z" fill="{pal["tree_leaf"]}" opacity=".71"/>'
        '</g>'
        f'<g id="canopy" fill="{pal["tree_conifer"]}">'
        '<path d="M-1 .05Q-1.26 -.56 -.64 -.68Q-.54 -1.29 .12 -1Q.79 -1.16 .81 -.62Q1.23 -.40 .95 .07Q.2 .61 -1 .05Z" opacity=".70"/>'
        f'<path d="M-.9 -.12Q-.97 -.67 -.51 -.68Q-.39 -1.13 .11 -.93Q.46 -.73 .19 -.42Q-.42 .13 -.9 -.12Z" fill="{pal["tree_leaf"]}"/>'
        '</g>'
    )
    for lid, path in land_shapes.items():
        out.append(f'<path id="land-{lid}" d="{path}"/>')
    land_uses = ''.join(f'<use href="#land-{lid}"/>' for lid in land_shapes)
    out.append(f'<g id="land-shapes">{land_uses}</g>')
    out.append(f'<clipPath id="land-clip">{land_uses}</clipPath>')
    for cid in continents:
        out.append(f'<clipPath id="clip-{cid}"><use href="#land-{cid}"/></clipPath>')
    out.append(
        '<clipPath id="highlands-clip"><use href="#land-nornis"/>'
        '<use href="#land-highlands"/><use href="#land-iswa"/></clipPath>'
    )
    out.append("</defs>")

    # Sea field and navigation lines.
    out.append(f'<rect width="{W}" height="{H}" fill="{pal["ocean_bg"][2]}"/>')
    out.append(
        f'<g mask="url(#edge-x)"><rect width="{W}" height="{H}" '
        'fill="url(#oceanGrad)" mask="url(#edge-y)"/></g>'
    )

    # Faint horizontal wave texture on open water.
    out.append(f'<rect width="{W}" height="{H}" filter="url(#water-ink)" opacity=".06"/>')

    # Lat/Lon Graticule
    out.append(f'<g stroke="{pal["graticule"]}" stroke-width="0.6" stroke-dasharray="4,5" opacity="0.26">')
    for gx in range(200, W, 200):
        out.append(f'<line x1="{gx}" y1="24" x2="{gx}" y2="{H - 24}"/>')
    for gy in range(180, H, 180):
        out.append(f'<line x1="24" y1="{gy}" x2="{W - 24}" y2="{gy}"/>')
    out.append("</g>")

    # Engraved shelf lines follow the shoreline and sit behind the land fill.
    out.append(f'<g fill="none" stroke="{pal["sea_ink"]}" stroke-linejoin="round">')
    for width, opacity in ((46, .16), (34, .24), (23, .32)):
        out.append(f'<use href="#land-shapes" stroke-width="{width}" opacity="{opacity}"/>')
        out.append(f'<use href="#land-shapes" stroke="{pal["ocean_bg"][1]}" stroke-width="{width - 1.2}" opacity=".9"/>')
    out.append('</g>')

    # Paint the shelves and shore first. The opaque land above them covers every
    # interior edge where two land shapes meet or overlap.
    out.append('<g filter="url(#shelf-soft)" fill="none" stroke-linejoin="round">')
    for width, color, opacity in (
        (30, pal["shelf_1"], ".18"), (17, pal["shelf_2"], ".34"), (6, pal["shelf_3"], ".58"),
    ):
        out.append(f'<use href="#land-shapes" stroke="{color}" stroke-width="{width}" opacity="{opacity}"/>')
    out.append('</g>')
    out.append(f'<use href="#land-shapes" fill="none" stroke="{pal["sea_ink"]}" '
               'stroke-width="7" stroke-linejoin="round" opacity=".5"/>')
    out.append(
        f'<use href="#land-shapes" fill="none" stroke="{pal["coast_inner"]}" stroke-width="4.8" '
        'stroke-linejoin="round" opacity=".54"/>'
        f'<use href="#land-shapes" fill="{pal["land_temperate"]}" stroke="{pal["coast_stroke"]}" '
        'stroke-width="1.8" stroke-linejoin="round"/>'
        f'<use href="#land-shapes" fill="{pal["land_temperate"]}"/>'
    )

    # Blended terrain overlays above the continuous land surface.
    biome_layers = {
        "westness": [
            ("M 140 240 L 350 240 L 350 356 L 140 356 Z", pal["land_snow"], "0.92"),
            ("M 150 640 Q 240 622 340 645 L 340 730 L 150 730 Z", pal["land_chalk"], "0.85"),
        ],
        "graceland": [
            ("M 420 140 L 720 140 L 720 242 L 420 242 Z", pal["land_snow"], "0.88"),
            ("M 535 500 Q 550 459 610 450 Q 690 464 710 431 Q 751 413 794 448 Q 853 451 880 425 Q 925 430 961 475 Q 978 530 905 532 Q 850 502 815 537 Q 705 555 642 519 Q 599 546 535 500 Z", pal["land_forest"], "0.30"),
            ("M 370 565 Q 680 560 1050 595 L 1050 740 L 370 740 Z", pal["land_steppe"], "0.78"),
        ],
        "miska": [
            ("M 950 675 Q 1085 655 1205 735 Q 1235 800 1120 830 Q 985 840 920 790 Z", pal["land_red_desert"], "0.62"),
        ],
        "nornis": [
            ("M 1180 130 L 1940 130 L 1940 232 L 1180 225 Z", pal["land_snow"], "0.90"),
            ("M 1318 399 Q 1320 297 1390 271 Q 1442 280 1490 247 Q 1518 223 1582 263 Q 1610 283 1667 270 Q 1787 273 1765 390 Q 1760 429 1690 448 Q 1630 494 1570 456 Q 1490 482 1433 442 Q 1359 455 1318 399 Z", pal["land_forest"], "0.34"),
            ("M 1835 345 L 1955 345 L 1955 555 L 1835 555 Z", pal["land_volcanic"], "0.85"),
        ],
        "iswa": [
            ("M 1385 676 Q 1400 638 1490 644 Q 1540 664 1584 644 Q 1720 646 1775 680 Q 1780 737 1700 742 Q 1649 727 1610 754 Q 1540 746 1490 765 Q 1420 746 1385 676 Z", pal["land_forest"], "0.30"),
            ("M 1410 760 Q 1565 745 1705 795 L 1665 980 L 1410 980 Z", pal["land_steppe"], "0.78"),
        ],
        "donglan": [
            ("M 1826 517 Q 1885 511 1922 559 Q 1894 581 1902 627 Q 1865 660 1828 622 Q 1815 572 1826 517 Z", pal["land_chalk"], "0.65"),
            ("M 1885 555 Q 2045 565 2155 625 L 2145 775 L 1885 775 Z", pal["land_forest"], "0.28"),
        ],
    }

    out.append(f'<use href="#land-miska" fill="{pal["land_desert"]}"/>')
    out.append('<use href="#land-donglan" fill="url(#donglan-lowlands)"/>')
    for cid, layers in biome_layers.items():
        out.append(f'<g clip-path="url(#clip-{cid})">')
        for bd, bcol, bop in layers:
            out.append(f'<path d="{bd}" fill="{bcol}" opacity="{bop}" filter="url(#biome-edge)"/>')
        out.append("</g>")
    out.append(
        '<g clip-path="url(#highlands-clip)">'
        '<path d="M 1220 489 Q 1380 465 1540 478 Q 1670 477 1745 505 '
        'Q 1761 552 1739 600 Q 1690 650 1520 649 Q 1330 650 1250 570 Z" '
        'fill="url(#highlands-biome)" filter="url(#biome-edge)"/>'
        '</g>'
    )

    # Islands
    for idx in range(len(islands)):
        fill = pal["land_snow"] if idx in (8, 9) else (pal["land_volcanic"] if idx >= 13 else pal["land_steppe"])
        out.append(f'<use href="#land-island-{idx}" fill="{fill}"/>')

    out.append('<g clip-path="url(#land-clip)">')
    out.append(f'<rect width="{W}" height="{H}" filter="url(#relief)" opacity="{".62" if theme == "parchment" else ".48"}"/>')

    # 4. Named physical geography from data/map-features.json, then the unnamed stream network.
    draw_features(out, continents, pal)
    draw_dunes(out, 1065, 760, 100, 55, 28, pal, rng)  # Miska Red Desert
    draw_dunes(out, 1495, 530, 140, 28, 18, pal, rng)  # Nornis Southern Desert
    for vx, vy in ((1898, 482), (2282, 591), (2270, 777)):  # unnamed volcanic vents
        out.append(f'<circle cx="{vx}" cy="{vy}" r="3.2" fill="{pal["volcano"]}" stroke="{pal["coast_stroke"]}" stroke-width="0.9"/>')

    # 7. Iconic Features: The Great Wall & The Great Tree
    out.append(f'<line x1="174" y1="355" x2="292" y2="355" stroke="{pal["wall_base"]}" stroke-width="5.5" stroke-linecap="round"/>')
    out.append(f'<line x1="174" y1="355" x2="292" y2="355" stroke="{pal["wall_top"]}" stroke-width="2.0" stroke-dasharray="5,3"/>')
    out.append(f'<circle cx="224" cy="536" r="10" fill="{pal["greattree_glow"]}" opacity="0.28"/>')
    out.append(f'<circle cx="224" cy="536" r="4.5" fill="{pal["greattree_glow"]}" stroke="{pal["coast_stroke"]}" stroke-width="1"/>')
    out.append('</g>')

    # Printed texture across both the sea and land, fading into the map background.
    out.append(
        f'<g mask="url(#edge-x)" style="mix-blend-mode:soft-light"><g mask="url(#edge-y)">'
        f'<rect width="{W}" height="{H}" filter="url(#paper-noise)" opacity=".28"/></g></g>'
    )

    out.append("</svg>")
    return "\n".join(out)


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    targets = {
        "atlas": ASSETS_DIR / "world_map_atlas.svg",
        "parchment": ASSETS_DIR / "world_map_parchment.svg",
    }
    for theme, out_path in targets.items():
        svg_text = build_svg(theme)
        out_path.write_text(svg_text, encoding="utf-8")
        # Validate XML strictly
        ET.parse(out_path)
        size_kb = out_path.stat().st_size / 1024.0
        print(f"Generated & validated {out_path.name} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
