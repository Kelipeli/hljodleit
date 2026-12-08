#!/usr/bin/env python3
"""
Fetch and compact real OpenStreetMap walking paths within a 3 km radius of
Paradísardalur / Paradísarskál (Skálinn) near Rauðavatn, Reykjavík.

Outputs a standalone zero-dependency UMD module at game/raudavatn-paths.js
for 100% offline path-guided creature spawning in Hljóðleit / SoundSeekers.
"""
import json
import math
import os
import time
import urllib.request

ORIGIN_LAT = 64.1145
ORIGIN_LON = -21.7636
RADIUS_M = 3000.0
RDP_EPSILON_M = 3.5

COS_LAT = math.cos(math.radians(ORIGIN_LAT))
METERS_PER_DEG_LAT = 111320.0
METERS_PER_DEG_LON = METERS_PER_DEG_LAT * COS_LAT

WALK_HIGHWAYS = {"footway", "path", "pedestrian", "cycleway", "track"}
FORBIDDEN_ACCESS = {"private", "no"}


def latlon_to_meters(lat, lon):
    x = (lon - ORIGIN_LON) * METERS_PER_DEG_LON
    y = (lat - ORIGIN_LAT) * METERS_PER_DEG_LAT
    return (x, y)


def pt_seg_dist(px, py, ax, ay, bx, by):
    dx = bx - ax
    dy = by - ay
    len2 = dx * dx + dy * dy
    if len2 <= 1e-9:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / len2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def rdp_simplify(pts, eps):
    if len(pts) <= 2:
        return pts
    ax, ay = pts[0]
    bx, by = pts[-1]
    max_d = -1.0
    max_i = 0
    for i in range(1, len(pts) - 1):
        d = pt_seg_dist(pts[i][0], pts[i][1], ax, ay, bx, by)
        if d > max_d:
            max_d = d
            max_i = i
    if max_d > eps:
        left = rdp_simplify(pts[: max_i + 1], eps)
        right = rdp_simplify(pts[max_i:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def polyline_length(pts):
    total = 0.0
    for i in range(1, len(pts)):
        total += math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    return total


def is_walkable_way(tags):
    if not tags:
        return False
    hw = tags.get("highway", "")
    if hw == "steps":
        return False
    if tags.get("indoor") == "yes" or tags.get("area") == "yes":
        return False
    if tags.get("foot") in FORBIDDEN_ACCESS or tags.get("access") in FORBIDDEN_ACCESS:
        return False
    if hw in WALK_HIGHWAYS:
        return True
    if hw == "bridleway" and tags.get("foot") in ("yes", "designated", "permissive"):
        return True
    return False


def fetch_tile(west, south, east, north, depth=0):
    url = f"https://api.openstreetmap.org/api/0.6/map.json?bbox={west:.5f},{south:.5f},{east:.5f},{north:.5f}"
    req = urllib.request.Request(url, headers={"User-Agent": "Hljodleit-SoundSeekers-OfflineMap/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return json.loads(resp.read().decode("utf-8")).get("elements", [])
    except Exception as exc:
        if depth < 2:
            # Subdivide tile into 4 quadrants if a dense urban tile exceeded OSM's 50k node limit
            mid_lon = (west + east) / 2.0
            mid_lat = (south + north) / 2.0
            print(f"  Subdividing tile ({west:.4f},{south:.4f}) due to: {exc}")
            out = []
            for w, s, e, n in [
                (west, south, mid_lon, mid_lat),
                (mid_lon, south, east, mid_lat),
                (west, mid_lat, mid_lon, north),
                (mid_lon, mid_lat, east, north),
            ]:
                time.sleep(0.35)
                out.extend(fetch_tile(w, s, e, n, depth + 1))
            return out
        raise


def main():
    d_lat = (RADIUS_M + 100.0) / METERS_PER_DEG_LAT
    d_lon = (RADIUS_M + 100.0) / METERS_PER_DEG_LON
    min_lat, max_lat = ORIGIN_LAT - d_lat, ORIGIN_LAT + d_lat
    min_lon, max_lon = ORIGIN_LON - d_lon, ORIGIN_LON + d_lon

    rows, cols = 4, 4
    nodes = {}
    ways = {}

    print(f"Fetching OSM walking paths in {RADIUS_M:.0f}m radius around Paradisardalur/Skalinn ({ORIGIN_LAT}, {ORIGIN_LON})...")
    for r in range(rows):
        s = min_lat + (max_lat - min_lat) * r / rows
        n = min_lat + (max_lat - min_lat) * (r + 1) / rows
        for c in range(cols):
            w = min_lon + (max_lon - min_lon) * c / cols
            e = min_lon + (max_lon - min_lon) * (c + 1) / cols
            els = fetch_tile(w, s, e, n)
            for el in els:
                if el.get("type") == "node":
                    nodes[el["id"]] = (el["lat"], el["lon"])
                elif el.get("type") == "way":
                    tags = el.get("tags") or {}
                    if is_walkable_way(tags):
                        ways[el["id"]] = el.get("nodes") or []
            print(f"  Tile ({r + 1},{c + 1})/{rows}x{cols}: total walkable ways={len(ways)}")
            time.sleep(0.3)

    packed_paths = []
    total_len_m = 0.0
    total_pts = 0

    for wid in sorted(ways.keys()):
        nids = ways[wid]
        raw_pts = []
        for nid in nids:
            if nid in nodes:
                lat, lon = nodes[nid]
                raw_pts.append(latlon_to_meters(lat, lon))
        if len(raw_pts) < 2:
            continue
        # Keep only segments/paths that enter the 3000m radius around Skálinn
        inside = [p for p in raw_pts if math.hypot(p[0], p[1]) <= RADIUS_M + 50.0]
        if len(inside) < 2:
            continue
        simp = rdp_simplify(inside, RDP_EPSILON_M)
        if polyline_length(simp) < 5.0:
            continue
        flat = []
        for x, y in simp:
            ix, iy = int(round(x)), int(round(y))
            if len(flat) >= 2 and flat[-2] == ix and flat[-1] == iy:
                continue
            flat.extend([ix, iy])
        if len(flat) >= 4:
            packed_paths.append(flat)
            total_len_m += polyline_length(simp)
            total_pts += len(flat) // 2

    out_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "game", "raudavatn-paths.js")
    payload = {
        "raudavatn": {
            "id": "raudavatn",
            "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
            "radiusM": int(RADIUS_M),
            "pathCount": len(packed_paths),
            "totalLengthKm": round(total_len_m / 1000.0, 1),
            "paths": packed_paths,
        }
    }
    js = (
        "// =========================================================================\n"
        "// HljodleitOfflineMaps — Pre-recorded offline OpenStreetMap walking paths\n"
        "// Area: Raudavatn — 3 km radius from Paradisardalur / Skalinn (64.1145, -21.7636)\n"
        "// Data © OpenStreetMap contributors (ODbL). Generated by scripts/fetch_raudavatn_paths.py\n"
        "// =========================================================================\n"
        "(function (root) {\n"
        "  'use strict';\n"
        "  var OFFLINE_PRESET_MAPS = "
        + json.dumps(payload, separators=(",", ":"))
        + ";\n"
        "  if (typeof module !== 'undefined' && module.exports) {\n"
        "    module.exports = OFFLINE_PRESET_MAPS;\n"
        "  } else {\n"
        "    root.HljodleitOfflineMaps = OFFLINE_PRESET_MAPS;\n"
        "  }\n"
        "})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));\n"
    )
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(js)
    size_kb = os.path.getsize(out_path) / 1024.0
    print(
        f"Wrote {out_path} ({size_kb:.1f} KB): {len(packed_paths)} walking paths, "
        f"{total_pts} vertices, {total_len_m / 1000.0:.1f} km total trail network."
    )


if __name__ == "__main__":
    main()
