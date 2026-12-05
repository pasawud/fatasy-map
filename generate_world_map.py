#!/usr/bin/env python3
"""
Procedural High-Detail Cartographic SVG Generator for the Six-Continent World Atlas.
Generates two label-free 2440x1100 vector maps:
  - assets/world_map_atlas.svg      (Dark-Fantasy Illuminated Cartography)
  - assets/world_map_parchment.svg  (Classic Aged Parchment)
"""

from __future__ import annotations

import math
import random
import xml.etree.ElementTree as ET
from pathlib import Path

ATLAS_DIR = Path(__file__).resolve().parent
ASSETS_DIR = ATLAS_DIR / "assets"
W, H = 2440, 1100

PALETTES = {
    "atlas": {
        "ocean_bg": ("#0d1924", "#152838", "#0a131c"),
        "shelf_1": "#294e66",
        "shelf_2": "#3a6b88",
        "shelf_3": "#5b92ad",
        "graticule": "#36566e",
        "rhumb": "#8a7040",
        "trade_lane": "#b89652",
        "coast_stroke": "#1e1a16",
        "coast_inner": "#d8c398",
        "land_temperate": "#4d6346",
        "land_steppe": "#6b6e49",
        "land_forest": "#364d36",
        "land_snow": "#b8c4cf",
        "land_desert": "#9e7c50",
        "land_red_desert": "#965e40",
        "land_chalk": "#8c8265",
        "land_volcanic": "#4f4340",
        "river_bank": "#283e4a",
        "river_water": "#3c7ea1",
        "lake_deep": "#214b66",
        "mtn_light": "#7a7062",
        "mtn_dark": "#3d352e",
        "mtn_snow": "#dce4eb",
        "tree_conifer": "#263b28",
        "tree_leaf": "#3f5c37",
        "dune": "#6e4c2e",
        "wall_base": "#171412",
        "wall_top": "#d9ccb4",
        "greattree_glow": "#f0c85a",
        "volcano": "#d95638",
        "border_bg": "#11161d",
        "border_gold": "#c7a356",
        "compass_fill": "#d4af37",
        "compass_dark": "#524121",
    },
    "parchment": {
        "ocean_bg": ("#c5d7e0", "#aec4d1", "#93aebf"),
        "shelf_1": "#a2bfd0",
        "shelf_2": "#b9d3e0",
        "shelf_3": "#e2eff5",
        "graticule": "#7d99ab",
        "rhumb": "#786242",
        "trade_lane": "#6b4f32",
        "coast_stroke": "#4a3b2a",
        "coast_inner": "#f2e7d0",
        "land_temperate": "#b8cc9d",
        "land_steppe": "#c9c491",
        "land_forest": "#8ca679",
        "land_snow": "#d8dde6",
        "land_desert": "#dfc490",
        "land_red_desert": "#d19864",
        "land_chalk": "#d6c89c",
        "land_volcanic": "#8d7c73",
        "river_bank": "#8fb376",
        "river_water": "#447e9e",
        "lake_deep": "#2c638a",
        "mtn_light": "#9c8b78",
        "mtn_dark": "#615143",
        "mtn_snow": "#f5f7fa",
        "tree_conifer": "#4c6b47",
        "tree_leaf": "#658551",
        "dune": "#a87949",
        "wall_base": "#2e241d",
        "wall_top": "#ede3ce",
        "greattree_glow": "#e6b43c",
        "volcano": "#c44b2d",
        "border_bg": "#efe3ca",
        "border_gold": "#5c4529",
        "compass_fill": "#5c4529",
        "compass_dark": "#b59667",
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
) -> None:
    """Draw dual-tone shaded vector mountain peaks along a spine polyline."""
    peaks: list[tuple[float, float, float]] = []
    for i in range(len(spine) - 1):
        x1, y1 = spine[i]
        x2, y2 = spine[i + 1]
        seg_len = math.hypot(x2 - x1, y2 - y1)
        count = max(1, int(seg_len / step))
        for k in range(count):
            t = k / count
            px = x1 + (x2 - x1) * t + rng.uniform(-5, 5)
            py = y1 + (y2 - y1) * t + rng.uniform(-4, 4)
            ph = base_h * rng.uniform(0.75, 1.35)
            peaks.append((px, py, ph))
    # Sort top-to-bottom for clean painter's overlap
    peaks.sort(key=lambda p: p[1])
    for px, py, ph in peaks:
        pw = ph * rng.uniform(1.05, 1.35)
        # Lit left slope + shadowed right slope
        out.append(
            f'<polygon points="{px - pw:.1f},{py:.1f} {px:.1f},{py - ph:.1f} {px + pw * 0.12:.1f},{py + 1.5:.1f}" '
            f'fill="{pal["mtn_light"]}" stroke="{pal["coast_stroke"]}" stroke-width="0.6" stroke-linejoin="round"/>'
        )
        out.append(
            f'<polygon points="{px:.1f},{py - ph:.1f} {px + pw:.1f},{py:.1f} {px + pw * 0.12:.1f},{py + 1.5:.1f}" '
            f'fill="{pal["mtn_dark"]}" stroke="{pal["coast_stroke"]}" stroke-width="0.6" stroke-linejoin="round"/>'
        )
        if rng.random() < snow_prob and ph > base_h * 0.85:
            sh = ph * 0.36
            sw = pw * 0.36
            out.append(
                f'<polygon points="{px - sw:.1f},{py - ph + sh:.1f} {px:.1f},{py - ph:.1f} {px + sw:.1f},{py - ph + sh:.1f} '
                f'{px + sw * 0.3:.1f},{py - ph + sh * 1.12:.1f} {px - sw * 0.25:.1f},{py - ph + sh * 0.88:.1f}" '
                f'fill="{pal["mtn_snow"]}" opacity="0.9"/>'
            )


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
    pts = []
    for _ in range(count):
        ang = rng.uniform(0, math.tau)
        rad = math.sqrt(rng.uniform(0.05, 1.0))
        tx = cx + math.cos(ang) * rx * rad
        ty = cy + math.sin(ang) * ry * rad
        pts.append((tx, ty))
    pts.sort(key=lambda p: p[1])
    for tx, ty in pts:
        s = rng.uniform(4.2, 6.8)
        if conifer:
            out.append(
                f'<polygon points="{tx - s * 0.55:.1f},{ty:.1f} {tx:.1f},{ty - s * 1.55:.1f} {tx + s * 0.55:.1f},{ty:.1f}" '
                f'fill="{pal["tree_conifer"]}" opacity="0.82"/>'
            )
        else:
            out.append(
                f'<circle cx="{tx:.1f}" cy="{ty - s * 0.5:.1f}" r="{s * 0.55:.1f}" '
                f'fill="{pal["tree_leaf"]}" opacity="0.72"/>'
            )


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


def draw_compass_rose(out: list[str], cx: float, cy: float, r: float, pal: dict[str, str]) -> None:
    out.append(f'<g transform="translate({cx},{cy})" opacity="0.88">')
    out.append(f'<circle cx="0" cy="0" r="{r * 0.85:.1f}" fill="none" stroke="{pal["compass_fill"]}" stroke-width="1.2"/>')
    out.append(f'<circle cx="0" cy="0" r="{r * 0.76:.1f}" fill="none" stroke="{pal["compass_fill"]}" stroke-width="0.6" stroke-dasharray="3,3"/>')
    # Minor 4 diagonal points
    for deg in (45, 135, 225, 315):
        out.append(
            f'<g transform="rotate({deg})">'
            f'<polygon points="0,{-r * 0.72:.1f} {r * 0.11:.1f},0 0,0" fill="{pal["compass_dark"]}"/>'
            f'<polygon points="0,{-r * 0.72:.1f} {-r * 0.11:.1f},0 0,0" fill="{pal["compass_fill"]}"/>'
            f'</g>'
        )
    # Major 4 cardinal points
    for deg in (0, 90, 180, 270):
        scale = 1.15 if deg == 0 else 1.0
        out.append(
            f'<g transform="rotate({deg})">'
            f'<polygon points="0,{-r * scale:.1f} {r * 0.16:.1f},0 0,0" fill="{pal["compass_fill"]}"/>'
            f'<polygon points="0,{-r * scale:.1f} {-r * 0.16:.1f},0 0,0" fill="{pal["compass_dark"]}"/>'
            f'</g>'
        )
    out.append(f'<circle cx="0" cy="0" r="{r * 0.12:.1f}" fill="{pal["compass_fill"]}" stroke="{pal["coast_stroke"]}" stroke-width="1"/>')
    out.append('</g>')


def build_svg(theme: str) -> str:
    pal = PALETTES[theme]
    rng = random.Random(20261205)
    out: list[str] = []

    out.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">')
    out.append('<title>High-Detail Six-Continent World Atlas</title>')

    # Base polygons tracing exact Canon continent bounds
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
        # Narrow Sea islets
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

    # Defs: gradients, filters, continent clipPaths
    out.append("<defs>")
    out.append(
        f'<radialGradient id="oceanGrad" cx="48%" cy="46%" r="68%">'
        f'<stop offset="0%" stop-color="{pal["ocean_bg"][0]}"/>'
        f'<stop offset="55%" stop-color="{pal["ocean_bg"][1]}"/>'
        f'<stop offset="100%" stop-color="{pal["ocean_bg"][2]}"/>'
        f"</radialGradient>"
    )
    out.append(
        '<filter id="paperNoise" x="0%" y="0%" width="100%" height="100%">'
        '<feTurbulence type="fractalNoise" baseFrequency="0.025" numOctaves="3" seed="7" result="n"/>'
        '<feColorMatrix type="matrix" values="0 0 0 0 0.5  0 0 0 0 0.45  0 0 0 0 0.35  0 0 0 0.06 0"/>'
        "</filter>"
    )
    for cid, pts in continents.items():
        out.append(f'<clipPath id="clip-{cid}"><path d="{poly_to_path(pts)}"/></clipPath>')
    out.append("</defs>")

    # 1. Ocean & Graticule & Rhumb Lines
    out.append(f'<rect x="0" y="0" width="{W}" height="{H}" fill="url(#oceanGrad)"/>')
    out.append(f'<rect x="0" y="0" width="{W}" height="{H}" filter="url(#paperNoise)" opacity="0.7"/>')

    # Rhumb lines from compass rose (120, 960) and secondary node (1315, 390)
    out.append(f'<g stroke="{pal["rhumb"]}" stroke-width="0.65" opacity="0.22">')
    for ox, oy in ((120, 960), (1315, 390)):
        for k in range(16):
            ang = k * (math.tau / 16)
            ex = ox + math.cos(ang) * 2800
            ey = oy + math.sin(ang) * 2800
            out.append(f'<line x1="{ox}" y1="{oy}" x2="{ex:.1f}" y2="{ey:.1f}"/>')
    out.append("</g>")

    # Lat/Lon Graticule
    out.append(f'<g stroke="{pal["graticule"]}" stroke-width="0.6" stroke-dasharray="4,5" opacity="0.4">')
    for gx in range(200, W, 200):
        out.append(f'<line x1="{gx}" y1="24" x2="{gx}" y2="{H - 24}"/>')
    for gy in range(180, H, 180):
        out.append(f'<line x1="24" y1="{gy}" x2="{W - 24}" y2="{gy}"/>')
    out.append("</g>")

    # Maritime Trade Lanes
    out.append(f'<g fill="none" stroke="{pal["trade_lane"]}" stroke-width="1.3" stroke-dasharray="4,6" opacity="0.55">')
    out.append('<path d="M 310 515 Q 375 495 465 445"/>')  # Narrow Sea: East Port -> Westharbor
    out.append('<path d="M 310 615 Q 405 645 505 655"/>')  # Southern Narrow Sea
    out.append('<path d="M 650 695 Q 785 735 905 715"/>')  # Medis Sea: Rosce -> Amard
    out.append('<path d="M 1270 765 Q 1335 765 1385 745"/>')  # Miska-Iswa Strait
    out.append('<path d="M 2165 650 Q 2225 655 2275 635"/>')  # Donglan -> Asahi
    out.append("</g>")

    # 2. Concentric Bathymetric Coastal Shelves
    all_land_paths = [poly_to_path(pts) for pts in continents.values()] + [poly_to_path(pts) for pts in islands]
    for sw, col, op in ((26, pal["shelf_1"], "0.22"), (13, pal["shelf_2"], "0.28"), (5, pal["shelf_3"], "0.35")):
        out.append(f'<g fill="none" stroke="{col}" stroke-width="{sw}" stroke-linejoin="round" opacity="{op}">')
        for d in all_land_paths:
            out.append(f'<path d="{d}"/>')
        out.append("</g>")

    # 3. Landmass Base & Clipped Biomes
    # Continuous land bridge Nornis <-> Iswa beneath coastlines
    out.append(f'<path d="M 1365 552 L 1712 554 L 1715 604 L 1362 598 Z" fill="{pal["land_desert"]}"/>')

    biome_layers = {
        "westness": [
            ("M 140 240 L 350 240 L 350 356 L 140 356 Z", pal["land_snow"], "0.92"),
            ("M 150 640 Q 240 622 340 645 L 340 730 L 150 730 Z", pal["land_chalk"], "0.85"),
        ],
        "graceland": [
            ("M 420 140 L 720 140 L 720 242 L 420 242 Z", pal["land_snow"], "0.88"),
            ("M 510 420 Q 750 390 1030 435 Q 1050 530 960 555 Q 720 575 510 540 Z", pal["land_forest"], "0.65"),
            ("M 370 565 Q 680 560 1050 595 L 1050 740 L 370 740 Z", pal["land_steppe"], "0.78"),
        ],
        "miska": [
            ("M 950 675 Q 1085 655 1205 735 Q 1235 815 1120 875 Q 985 895 920 795 Z", pal["land_red_desert"], "0.62"),
        ],
        "nornis": [
            ("M 1180 130 L 1940 130 L 1940 232 L 1180 225 Z", pal["land_snow"], "0.90"),
            ("M 1320 230 Q 1560 220 1775 270 Q 1795 415 1685 490 Q 1465 505 1315 475 Z", pal["land_forest"], "0.72"),
            ("M 1220 480 Q 1480 462 1745 500 L 1745 590 L 1220 590 Z", pal["land_desert"], "0.88"),
            ("M 1835 345 L 1955 345 L 1955 555 L 1835 555 Z", pal["land_volcanic"], "0.85"),
        ],
        "iswa": [
            ("M 1385 625 Q 1585 615 1785 655 Q 1805 735 1720 760 Q 1525 775 1385 745 Z", pal["land_forest"], "0.65"),
            ("M 1410 760 Q 1565 745 1705 795 L 1665 980 L 1410 980 Z", pal["land_steppe"], "0.78"),
        ],
        "donglan": [
            ("M 1715 495 L 1900 495 L 1900 660 L 1715 660 Z", pal["land_chalk"], "0.75"),
            ("M 1885 555 Q 2045 565 2155 625 L 2145 775 L 1885 775 Z", pal["land_forest"], "0.52"),
        ],
    }

    base_colors = {
        "westness": pal["land_temperate"],
        "graceland": pal["land_temperate"],
        "miska": pal["land_desert"],
        "nornis": pal["land_temperate"],
        "iswa": pal["land_temperate"],
        "donglan": pal["land_steppe"],
    }

    for cid, pts in continents.items():
        d = poly_to_path(pts)
        out.append(f'<g clip-path="url(#clip-{cid})">')
        out.append(f'<path d="{d}" fill="{base_colors[cid]}"/>')
        for bd, bcol, bop in biome_layers.get(cid, []):
            out.append(f'<path d="{bd}" fill="{bcol}" opacity="{bop}"/>')
        # Subtle inner coastline highlight
        out.append(f'<path d="{d}" fill="none" stroke="{pal["coast_inner"]}" stroke-width="2.2" opacity="0.32"/>')
        out.append("</g>")
        # Crisp outer coastline stroke
        out.append(f'<path d="{d}" fill="none" stroke="{pal["coast_stroke"]}" stroke-width="2.0" stroke-linejoin="round"/>')

    # Islands
    for idx, pts in enumerate(islands):
        d = poly_to_path(pts)
        fill = pal["land_snow"] if idx in (8, 9) else (pal["land_volcanic"] if idx >= 13 else pal["land_steppe"])
        out.append(f'<path d="{d}" fill="{fill}" stroke="{pal["coast_stroke"]}" stroke-width="1.4" stroke-linejoin="round"/>')

    # 4. Rivers & Lakes
    out.append(f'<g fill="none" stroke-linecap="round" stroke-linejoin="round">')
    rivers = [
        # Westness Greywater & Sunken Lakes outflow
        ("M 218 395 Q 232 455 235 535 Q 252 575 292 592", 2.6),
        ("M 235 535 Q 248 615 268 672", 2.0),
        ("M 205 475 Q 214 525 235 535", 1.8),
        # Graceland major rivers
        ("M 665 340 Q 725 405 742 485 Q 748 545 735 598", 2.8),
        ("M 865 305 Q 925 385 955 475 Q 975 545 960 612", 2.8),
        ("M 580 390 Q 525 445 480 485", 2.2),
        # Miska central valley river
        ("M 1035 625 Q 1110 670 1165 725 Q 1210 760 1255 765", 2.8),
        # Nornis northern rivers
        ("M 1480 285 Q 1465 215 1445 152", 2.5),
        ("M 1645 315 Q 1685 235 1705 155", 2.5),
        # Iswa monsoon rivers & delta
        ("M 1455 625 Q 1545 665 1635 685 Q 1715 700 1795 705", 3.0),
        ("M 1555 668 Q 1595 745 1625 835", 2.2),
        # Donglan Twin Rivers + Grand Canal
        ("M 1865 595 C 1920 585 1925 630 1978 622 S 2055 645 2132 652", 3.0),
        ("M 1882 642 C 1930 658 1945 702 1985 708 S 2065 730 2132 732", 3.0),
        ("M 1998 624 Q 1995 662 2012 714", 1.8),
    ]
    for rd, rw in rivers:
        out.append(f'<path d="{rd}" stroke="{pal["river_bank"]}" stroke-width="{rw + 2.2:.1f}" opacity="0.55"/>')
        out.append(f'<path d="{rd}" stroke="{pal["river_water"]}" stroke-width="{rw:.1f}"/>')
    out.append("</g>")

    # Lakes: Nornis Crescent Lake + Westness Sunken Lakes
    out.append(
        f'<path d="M 1675 412 C 1695 404, 1712 422, 1705 452 C 1698 478, 1675 492, 1658 485 '
        f'C 1648 478, 1660 458, 1670 442 C 1678 428, 1665 418, 1675 412 Z" '
        f'fill="{pal["lake_deep"]}" stroke="{pal["coast_stroke"]}" stroke-width="1.4"/>'
    )
    out.append(f'<ellipse cx="204" cy="542" rx="11" ry="6" fill="{pal["river_water"]}" stroke="{pal["coast_stroke"]}" stroke-width="1"/>')
    out.append(f'<circle cx="215" cy="560" r="5" fill="{pal["river_water"]}" stroke="{pal["coast_stroke"]}" stroke-width="0.9"/>')

    # 5. Forests & Sand Dunes
    draw_forest_cluster(out, 232, 392, 34, 24, 24, pal, rng, conifer=True)   # Frost Forest
    draw_forest_cluster(out, 248, 520, 26, 30, 18, pal, rng, conifer=False)  # Great Tree Woods
    draw_forest_cluster(out, 745, 480, 145, 45, 48, pal, rng, conifer=False) # Graceland Central
    draw_forest_cluster(out, 1545, 345, 165, 75, 65, pal, rng, conifer=True) # Nornis Taiga
    draw_forest_cluster(out, 1565, 695, 110, 38, 32, pal, rng, conifer=False)# Iswa Monsoon
    draw_forest_cluster(out, 2005, 675, 70, 32, 22, pal, rng, conifer=False) # Donglan Plains

    draw_dunes(out, 1065, 785, 105, 65, 28, pal, rng)  # Miska Red Desert
    draw_dunes(out, 1495, 530, 140, 28, 18, pal, rng)  # Nornis Southern Desert

    # 6. Shaded Vector Mountain Ranges
    mountain_spines = [
        ([(200, 395), (195, 485), (202, 595)], 11, 14, 0.45),                  # Westness Western Spine
        ([(520, 250), (630, 275), (760, 285), (890, 265)], 14, 17, 0.75),      # Graceland North Ridge
        ([(550, 415), (675, 410), (815, 425)], 12, 16, 0.4),                   # Graceland Central
        ([(1220, 250), (1210, 355), (1235, 445)], 14, 16, 0.75),               # Nornis West Ridge
        ([(1855, 365), (1882, 435), (1898, 505)], 15, 16, 0.6),                # Nornis Volcanic Chain
        ([(1385, 600), (1535, 596), (1695, 615)], 18, 15, 0.95),               # Iswa Roof of the World
        ([(1838, 575), (1862, 625)], 13, 14, 0.6),                             # Donglan West Plateau
        ([(2152, 578), (2170, 610)], 11, 14, 0.3),                             # Haesan Ridge
    ]
    for spine, bh, st, sp in mountain_spines:
        draw_mountain_range(out, spine, pal, rng, base_h=bh, step=st, snow_prob=sp)

    # Volcanic craters (Nornis & Asahi)
    for vx, vy in ((1882, 410), (1898, 482), (2282, 591), (2329, 654), (2270, 777)):
        out.append(f'<circle cx="{vx}" cy="{vy}" r="3.2" fill="{pal["volcano"]}" stroke="{pal["coast_stroke"]}" stroke-width="0.9"/>')

    # 7. Iconic Features: The Great Wall & The Great Tree
    out.append(f'<line x1="174" y1="355" x2="292" y2="355" stroke="{pal["wall_base"]}" stroke-width="5.5" stroke-linecap="round"/>')
    out.append(f'<line x1="174" y1="355" x2="292" y2="355" stroke="{pal["wall_top"]}" stroke-width="2.0" stroke-dasharray="5,3"/>')
    out.append(f'<circle cx="224" cy="536" r="10" fill="{pal["greattree_glow"]}" opacity="0.28"/>')
    out.append(f'<circle cx="224" cy="536" r="4.5" fill="{pal["greattree_glow"]}" stroke="{pal["coast_stroke"]}" stroke-width="1"/>')

    # 8. Compass Rose & Ornate Cartographic Border
    draw_compass_rose(out, 118, 955, 54, pal)

    out.append(f'<rect x="0" y="0" width="{W}" height="14" fill="{pal["border_bg"]}"/>')
    out.append(f'<rect x="0" y="{H - 14}" width="{W}" height="14" fill="{pal["border_bg"]}"/>')
    out.append(f'<rect x="0" y="0" width="14" height="{H}" fill="{pal["border_bg"]}"/>')
    out.append(f'<rect x="{W - 14}" y="0" width="14" height="{H}" fill="{pal["border_bg"]}"/>')
    out.append(f'<rect x="14" y="14" width="{W - 28}" height="{H - 28}" fill="none" stroke="{pal["border_gold"]}" stroke-width="2"/>')
    out.append(f'<rect x="20" y="20" width="{W - 40}" height="{H - 40}" fill="none" stroke="{pal["border_gold"]}" stroke-width="0.8"/>')

    # Alternating degree ticks on frame
    for x in range(14, W - 14, 80):
        out.append(f'<rect x="{x}" y="6" width="40" height="6" fill="{pal["border_gold"]}" opacity="0.65"/>')
        out.append(f'<rect x="{x}" y="{H - 12}" width="40" height="6" fill="{pal["border_gold"]}" opacity="0.65"/>')
    for y in range(14, H - 14, 80):
        out.append(f'<rect x="6" y="{y}" width="6" height="40" fill="{pal["border_gold"]}" opacity="0.65"/>')
        out.append(f'<rect x="{W - 12}" y="{y}" width="6" height="40" fill="{pal["border_gold"]}" opacity="0.65"/>')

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
