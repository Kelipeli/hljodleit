#!/usr/bin/env python3
"""
Fetch and compact real OpenStreetMap walking paths within a given radius around
an origin coordinate, writing a zero-dependency UMD module that registers into
window.HljodleitOfflineMaps for 100% offline path-guided creature spawning.
"""
import argparse
import json
import math
import os
import time
import urllib.request

METERS_PER_DEG_LAT = 111320.0
WALK_HIGHWAYS = {"footway", "path", "pedestrian", "cycleway", "track"}
FORBIDDEN_ACCESS = {"private", "no"}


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
        if depth < 3:
            mid_lon = (west + east) / 2.0
            mid_lat = (south + north) / 2.0
            print(f"  Subdividing tile ({west:.4f},{south:.4f}) d={depth+1} due to: {exc}")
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
    p = argparse.ArgumentParser()
    p.add_argument("--id", required=True)
    p.add_argument("--label", required=True)
    p.add_argument("--lat", type=float, required=True)
    p.add_argument("--lon", type=float, required=True)
    p.add_argument("--radius", type=float, default=3000.0)
    p.add_argument("--eps", type=float, default=4.0)
    p.add_argument("--grid", type=int, default=6)
    p.add_argument("--out", required=True)
    args = p.parse_args()

    meters_per_deg_lon = METERS_PER_DEG_LAT * math.cos(math.radians(args.lat))
    d_lat = (args.radius + 100.0) / METERS_PER_DEG_LAT
    d_lon = (args.radius + 100.0) / meters_per_deg_lon
    min_lat, max_lat = args.lat - d_lat, args.lat + d_lat
    min_lon, max_lon = args.lon - d_lon, args.lon + d_lon

    nodes = {}
    ways = {}
    rows = cols = args.grid

    print(f"Fetching OSM walking paths in {args.radius:.0f}m radius around {args.label} ({args.lat}, {args.lon})...")
    for r in range(rows):
        s = min_lat + (max_lat - min_lat) * r / rows
        n = min_lat + (max_lat - min_lat) * (r + 1) / rows
        for c in range(cols):
            w = min_lon + (max_lon - min_lon) * c / cols
            e = min_lon + (max_lon - min_lon) * (c + 1) / cols
            # Skip tiles completely outside the 3 km circle (saves API calls over the sea/corners!)
            cx_m = ((w + e) / 2.0 - args.lon) * meters_per_deg_lon
            cy_m = ((s + n) / 2.0 - args.lat) * METERS_PER_DEG_LAT
            tile_half_diag = math.hypot(((e - w) / 2.0) * meters_per_deg_lon, ((n - s) / 2.0) * METERS_PER_DEG_LAT)
            if math.hypot(cx_m, cy_m) - tile_half_diag > args.radius + 100.0:
                continue
            els = fetch_tile(w, s, e, n)
            for el in els:
                if el.get("type") == "node":
                    nodes[el["id"]] = (el["lat"], el["lon"])
                elif el.get("type") == "way":
                    tags = el.get("tags") or {}
                    if is_walkable_way(tags):
                        ways[el["id"]] = el.get("nodes") or []
            print(f"  Tile ({r + 1},{c + 1})/{rows}x{cols}: total walkable ways={len(ways)}")
            time.sleep(0.25)

    packed_paths = []
    total_len_m = 0.0
    total_pts = 0

    for wid in sorted(ways.keys()):
        raw_pts = []
        for nid in ways[wid]:
            if nid in nodes:
                lat, lon = nodes[nid]
                raw_pts.append(((lon - args.lon) * meters_per_deg_lon, (lat - args.lat) * METERS_PER_DEG_LAT))
        if len(raw_pts) < 2:
            continue
        inside = [pt for pt in raw_pts if math.hypot(pt[0], pt[1]) <= args.radius + 50.0]
        if len(inside) < 2:
            continue
        simp = rdp_simplify(inside, args.eps)
        if polyline_length(simp) < 6.0:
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

    payload = {
        args.id: {
            "id": args.id,
            "name": args.label,
            "origin": {"lat": args.lat, "lon": args.lon},
            "radiusM": int(args.radius),
            "pathCount": len(packed_paths),
            "totalLengthKm": round(total_len_m / 1000.0, 1),
            "paths": packed_paths,
        }
    }
    js = (
        "// =========================================================================\n"
        f"// HljodleitOfflineMaps — Pre-recorded offline OpenStreetMap walking paths\n"
        f"// Area: {args.label} — {int(args.radius / 1000)} km radius ({args.lat}, {args.lon})\n"
        "// Data © OpenStreetMap contributors (ODbL). Generated by scripts/fetch_offline_paths.py\n"
        "// =========================================================================\n"
        "(function (root) {\n"
        "  'use strict';\n"
        "  var PACK = "
        + json.dumps(payload, separators=(",", ":"))
        + ";\n"
        "  if (typeof module !== 'undefined' && module.exports) {\n"
        "    module.exports = PACK;\n"
        "  } else {\n"
        "    root.HljodleitOfflineMaps = Object.assign(root.HljodleitOfflineMaps || {}, PACK);\n"
        "  }\n"
        "})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));\n"
    )
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(js)
    size_kb = os.path.getsize(args.out) / 1024.0
    print(
        f"Wrote {args.out} ({size_kb:.1f} KB): {len(packed_paths)} walking paths, "
        f"{total_pts} vertices, {total_len_m / 1000.0:.1f} km total trail network."
    )


if __name__ == "__main__":
    main()
