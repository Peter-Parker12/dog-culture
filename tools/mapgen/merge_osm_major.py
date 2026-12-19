#!/usr/bin/env python3
"""
Merges a Leaflet/GeoJSON export of OpenStreetMap (roads with h = motorway|trunk|primary|secondary, name n, in lon/lat)
into tools/mapgen/osm_streets.json: those streets replace the old main roads (everything else keeps what is there),
and the file is switched to true metres (x east, z south from lat 10.78485, lon 106.71125) instead of metres / 3.

  python3 tools/mapgen/merge_osm_major.py HCMC_OSM_map.html
"""
import json, math, os, sys

here = os.path.dirname(os.path.abspath(__file__))
dst = os.path.join(here, 'osm_streets.json')
s = open(sys.argv[1], encoding='utf8').read()
D, _ = json.JSONDecoder().raw_decode(s[s.index('const D=') + 8:])  # data only: the page's script is never run
cur = json.load(open(dst))
LAT0, LON0 = 10.78485, 106.71125
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110574


def proj(lon, lat): return ((lon - LON0) * KX, -(lat - LAT0) * KZ)


roads = []
scale = 1 if cur.get('frame') == 'metres' else 3
MAJOR_OLD = ('primary', 'secondary', 'trunk', 'primary_link', 'secondary_link', 'trunk_link')
for r in cur['roads']:
    if r['c'] in MAJOR_OLD: continue  # replaced by the new data
    roads.append({**r, 'p': [round(v * scale, 1) for v in r['p']]})
CLS = {'motorway': ('trunk', 20), 'trunk': ('trunk', 18), 'primary': ('primary', 15), 'secondary': ('secondary', 12)}
LIM = 4200  # metres from the origin: the model's built-up area, with a margin
nnew = 0
for f in D['roads']:
    h = f['properties']['h']
    if h not in CLS or f['geometry']['type'] != 'LineString': continue
    pts = [proj(*c) for c in f['geometry']['coordinates']]
    if not any(abs(x) < LIM and abs(z) < LIM for x, z in pts): continue
    c, w = CLS[h]
    roads.append({'c': c, 'w': w, 'n': f['properties'].get('n', ''), 'b': 0, 'o': 0, 'p': [round(v, 1) for pt in pts for v in pt]})
    nnew += 1
KEEP = {'Bitexco': 'bitexco', 'Landmark 81': 'landmark81', 'Bưu điện Trung tâm': 'post_office', 'Dinh Độc Lập': 'palace', 'Chợ Bến Thành': 'ben_thanh', 'Nhà hát Thành phố': 'opera', 'Nhà thờ Đức Bà': 'cathedral'}
lms = {KEEP[f['properties']['name']]: [round(v, 1) for v in proj(*f['geometry']['coordinates'])] for f in D['landmarks'] if f['properties']['name'] in KEEP}
out = {'note': 'Street plan of Ho Chi Minh City from OpenStreetMap (c) OpenStreetMap contributors, ODbL. p is x, z in metres (x east, z south) from lat 10.78485, lon 106.71125. c class, w width in game metres, n name, b bridge, o oneway. Fitted onto the city model by build_glb.py.',
       'frame': 'metres', 'landmarks': lms, 'roads': roads}
json.dump(out, open(dst, 'w'), ensure_ascii=False, separators=(',', ':'))
print('new main roads', nnew, 'kept small streets', len(roads) - nnew, 'landmarks', len(lms))
