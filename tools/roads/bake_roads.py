#!/usr/bin/env python3
# =============================================================================
# bake_roads.py: turns OpenStreetMap's roads round Wailua into Mow & Grow's small road file.
#
# Runs on GitHub's servers (.github/workflows/fetch-roads.yml), because they can reach OpenStreetMap and Claude's
# workspace can't. Only Python's own library is used (nothing to install).
#
#   python tools/roads/bake_roads.py                      fetch from OpenStreetMap (Overpass API), then bake
#   python tools/roads/bake_roads.py --input FILE.json    bake a file fetched before (or the hand-made sample)
#         [--out OUT.json] [--report REPORT.md]
#
# THE DATA: OpenStreetMap, (c) OpenStreetMap contributors, under the Open Database Licence (ODbL). The game must say
# so where the roads show (the credits). Asked through the Overpass API: every way whose "highway" tag is one of the
# kinds in request.json, inside its box, with its points ("nodes").
#
# WHAT IT MAKES:
#   public/roads/<area>.json   the game's road file (src/world/roads/format.ts says what is in it): the roads' names,
#                              kinds, lanes, speed limits, and their lines cut into EDGES from junction to junction,
#                              in the island's world metres, to 0.1 m
#   data/roads/<area>.osm.json what OpenStreetMap sent (kept, so it can be baked again without fetching)
#   tools/roads/report.md      what was found: how many km of each kind, the names
#
# THE WORLD MAPPING (the same as the terrain's: tools/lidar/fetch_lidar.py, from GDM's island manifest): the 56 km
# island square is straight lines of longitude/latitude, so lon/lat turn into world x and z with simple proportions.
# src/world/roads/format.ts has the same numbers, and the game's check (roadsCheck.ts) proves the two agree.
# =============================================================================
import json, math, os, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone

# GDM's island square (manifest.json "bbox"): the same numbers as fetch_lidar.py and format.ts
LONMIN, LONMAX, LATMIN, LATMAX = -159.81139, -159.26861, 21.80252, 22.30748
TOTAL_M = 56000.0

def world_of(lon, lat):
    """Longitude/latitude to world metres: x east, z south of the island grid's centre."""
    return (((lon - LONMIN) / (LONMAX - LONMIN) - 0.5) * TOTAL_M,
            ((LATMAX - lat) / (LATMAX - LATMIN) - 0.5) * TOTAL_M)

# Overpass servers, tried in turn (the main one is often busy)
SERVERS = ['https://overpass-api.de/api/interpreter',
           'https://overpass.kumi.systems/api/interpreter',
           'https://overpass.private.coffee/api/interpreter']

# Each kind's usual lanes and speed (km/h) when OpenStreetMap doesn't say (the game's network.ts KIND has the same)
DEFAULTS = {'primary': (2, 56), 'secondary': (2, 48), 'tertiary': (2, 40), 'link': (1, 40),
            'residential': (2, 40), 'unclassified': (2, 40)}

# Names as road signs shorten them ("Kūhiō Highway" -> "Kūhiō Hwy"): the last word only
SHORT = {'Highway': 'Hwy', 'Road': 'Rd', 'Street': 'St', 'Avenue': 'Ave', 'Drive': 'Dr', 'Place': 'Pl',
         'Lane': 'Ln', 'Boulevard': 'Blvd', 'Circle': 'Cir', 'Court': 'Ct', 'Parkway': 'Pkwy', 'Terrace': 'Ter'}

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def arg(name, default=None):
    if name in sys.argv:
        i = sys.argv.index(name)
        return sys.argv[i + 1] if i + 1 < len(sys.argv) else default
    return default


def fetch(req):
    """Ask Overpass for the roads in the box (each server in turn, a few tries each)."""
    b = req['bbox']
    kinds = '|'.join(sorted(req['kinds'].keys()))
    query = (f'[out:json][timeout:180];'
             f'way["highway"~"^({kinds})$"]({b["south"]},{b["west"]},{b["north"]},{b["east"]});'
             f'(._;>;);out body;')
    data = urllib.parse.urlencode({'data': query}).encode()
    last = None
    for attempt in range(3):
        for url in SERVERS:
            try:
                print(f'asking {url} (try {attempt + 1})', flush=True)
                r = urllib.request.Request(url, data=data, headers={'User-Agent': 'mow-grow-roads-baker/1 (GitHub Actions)'})
                with urllib.request.urlopen(r, timeout=240) as resp:
                    return json.loads(resp.read().decode('utf-8'))
            except Exception as e:  # (busy, too many requests, cut off: try the next)
                last = e
                print(f'  failed: {e}', flush=True)
        time.sleep(20 * (attempt + 1))
    sys.exit(f'Could not fetch from any Overpass server: {last}')


def short_name(name):
    if not name:
        return ''
    parts = name.split(' ')
    if parts[-1] in SHORT:
        parts[-1] = SHORT[parts[-1]]
    return ' '.join(parts)


def speed_kmh(tag, fallback):
    """OpenStreetMap's maxspeed ("35 mph", "50") as km/h."""
    if not tag:
        return fallback
    t = tag.strip().lower()
    try:
        if t.endswith('mph'):
            return round(float(t[:-3].strip()) * 1.609344)
        return round(float(t.split()[0]))
    except ValueError:
        return fallback


def simplify(pts, tol):
    """Douglas-Peucker: drop points that lie within `tol` metres of the line between those kept either side."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        (ax, az), (bx, bz) = pts[i], pts[j]
        dx, dz = bx - ax, bz - az
        L = math.hypot(dx, dz)
        far, k = -1.0, -1
        for m in range(i + 1, j):
            px, pz = pts[m]
            d = abs((px - ax) * dz - (pz - az) * dx) / L if L > 0 else math.hypot(px - ax, pz - az)
            if d > far:
                far, k = d, m
        if far > tol:
            keep[k] = True
            stack += [(i, k), (k, j)]
    return [p for p, k in zip(pts, keep) if k]


def bake(osm, req):
    b = req['bbox']
    kinds = req['kinds']
    tol = float(req.get('simplify_m', 0.3))
    margin = float(req.get('margin_m', 400))
    # the box in world metres, with the margin round it
    wx0, wz0 = world_of(b['west'], b['north'])
    wx1, wz1 = world_of(b['east'], b['south'])
    wx0, wz0, wx1, wz1 = wx0 - margin, wz0 - margin, wx1 + margin, wz1 + margin

    nodes = {}
    ways = []
    for el in osm.get('elements', []):
        if el.get('type') == 'node':
            nodes[el['id']] = world_of(el['lon'], el['lat'])
        elif el.get('type') == 'way':
            ways.append(el)

    # ---- 1. each kept way, as runs of its points inside the box (a way leaving the box is cut there) ----
    runs = []  # (road description, [node ids], bridge)
    skipped = 0
    for w in ways:
        tags = w.get('tags', {})
        hw = tags.get('highway')
        if hw not in kinds:
            skipped += 1
            continue
        kind = kinds[hw]
        lanes0, kmh0 = DEFAULTS[kind]
        try:
            lanes = max(1, int(str(tags.get('lanes', lanes0)).split(';')[0]))
        except ValueError:
            lanes = lanes0
        ow = tags.get('oneway', 'no')
        ids = [n for n in w.get('nodes', []) if n in nodes]
        if ow == '-1':
            ids.reverse()
        road = {'n': short_name(tags.get('name', '')), 'k': kind, 'l': lanes, 's': speed_kmh(tags.get('maxspeed'), kmh0)}
        if ow in ('yes', '1', 'true', '-1') or (tags.get('junction') == 'roundabout' and ow != 'no'):
            road['o'] = 1
        if tags.get('ref'):
            road['ref'] = tags['ref'].replace('HI ', '').replace('HI-', '')
        bridge = 1 if tags.get('bridge', 'no') not in ('no', '') else 0
        run = []
        for n in ids:
            x, z = nodes[n]
            if wx0 <= x <= wx1 and wz0 <= z <= wz1:
                run.append(n)
            else:
                if len(run) >= 2:
                    runs.append((road, run, bridge))
                run = []
        if len(run) >= 2:
            runs.append((road, run, bridge))

    # ---- 2. the junctions: every run's two ends, and any point two runs share (or a run passes twice) ----
    uses = {}
    for _, run, _ in runs:
        for n in run:
            uses[n] = uses.get(n, 0) + 1
    is_junction = set(n for n, c in uses.items() if c >= 2)
    for _, run, _ in runs:
        is_junction.add(run[0])
        is_junction.add(run[-1])
        if run[0] == run[-1] and len(run) > 3:   # (a closed loop: a junction half-way round too, so no edge
            is_junction.add(run[len(run) // 2])  #  runs from a junction back to itself)

    # ---- 3. cut each run at its junctions: the edges ----
    road_index, roads = {}, []
    junction_index, junctions = {}, []
    edges = []
    def jid(n):
        if n not in junction_index:
            junction_index[n] = len(junctions) // 2
            x, z = nodes[n]
            junctions.extend([round(x, 1), round(z, 1)])
        return junction_index[n]
    for road, run, bridge in runs:
        key = json.dumps(road, sort_keys=True)
        if key not in road_index:
            road_index[key] = len(roads)
            roads.append(road)
        ri = road_index[key]
        start = 0
        for i in range(1, len(run)):
            if run[i] in is_junction:
                piece = run[start:i + 1]
                pts = simplify([nodes[n] for n in piece], tol)
                flat = []
                for x, z in pts:
                    flat.extend([round(x, 1), round(z, 1)])
                e = [ri, jid(piece[0]), jid(piece[-1]), flat]
                if bridge:
                    e.append(1)
                edges.append(e)
                start = i

    out = {
        'format': 'mg-roads-1',
        'source': 'OpenStreetMap (Overpass API), highway = ' + ', '.join(sorted(kinds.keys())),
        'license': '(c) OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright)',
        'fetched': osm.get('osm3s', {}).get('timestamp_osm_base') or datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'bbox': b,
        'roads': roads,
        'junctions': junctions,
        'edges': edges,
    }

    # ---- the report ----
    km = {}
    for e in edges:
        p = e[3]
        L = sum(math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) for i in range(2, len(p), 2))
        k = roads[e[0]]['k']
        km[k] = km.get(k, 0) + L / 1000
    names = sorted(set(r['n'] for r in roads if r['n']))
    report = ['# Roads bake report', '',
              f'Box: lat {b["south"]}..{b["north"]}, lon {b["west"]}..{b["east"]} '
              f'(world x {wx0 + margin:.0f}..{wx1 - margin:.0f}, z {wz0 + margin:.0f}..{wz1 - margin:.0f}).', '',
              f'From OpenStreetMap: {len(ways)} ways ({skipped} of other kinds left out), {len(nodes)} points.', '',
              f'Baked: **{len(edges)} edges**, {len(junctions) // 2} junctions, {len(roads)} road descriptions, '
              f'{sum(km.values()):.1f} km in all.', '',
              '| Kind | km |', '|---|---|'] + [f'| {k} | {v:.1f} |' for k, v in sorted(km.items(), key=lambda kv: -kv[1])] + \
             ['', f'{len(names)} names: ' + ', '.join(names), '']
    return out, report


def main():
    req = json.load(open(os.path.join(ROOT, 'tools/roads/request.json'), encoding='utf-8'))
    area = req.get('area', 'wailua')
    src = arg('--input')
    if src:
        osm = json.load(open(src, encoding='utf-8'))
    else:
        osm = fetch(req)
        raw = os.path.join(ROOT, 'data/roads', f'{area}.osm.json')
        os.makedirs(os.path.dirname(raw), exist_ok=True)
        json.dump(osm, open(raw, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    out, report = bake(osm, req)
    dst = arg('--out', os.path.join(ROOT, 'public/roads', f'{area}.json'))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    text = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    open(dst, 'w', encoding='utf-8').write(text)
    report.append(f'Wrote `{os.path.relpath(dst, ROOT)}`: {len(text.encode("utf-8")) / 1024:.1f} KB.')
    rep = arg('--report', os.path.join(ROOT, 'tools/roads/report.md'))
    open(rep, 'w', encoding='utf-8').write('\n'.join(report) + '\n')
    print('\n'.join(report))


if __name__ == '__main__':
    main()
