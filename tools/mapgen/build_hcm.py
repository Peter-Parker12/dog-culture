#!/usr/bin/env python3
"""Turns raw OpenStreetMap extracts (Overpass JSON + Nominatim boundaries) into packages/shared/src/data/hcm.json.

Map data (c) OpenStreetMap contributors, ODbL. Usage: build_hcm.py <raw dir> <output json>
Game metres: x east, z south, origin at the centre of the window, 1 game metre = SCALE real metres.
"""
import json, math, sys, glob, os

RAW, OUT = sys.argv[1], sys.argv[2]
LAT0, LON0, SCALE = 10.78485, 106.71125, 3.0
BB = dict(s=10.7600, w=106.6840, n=10.8097, e=106.7385)
MLAT, MLON = 110574.0, 111320.0 * math.cos(math.radians(LAT0))

def proj(lat, lon):
    return ((lon - LON0) * MLON / SCALE, -(lat - LAT0) * MLAT / SCALE)

HX = (BB['e'] - LON0) * MLON / SCALE
HXW = (LON0 - BB['w']) * MLON / SCALE
HZ = (BB['n'] - LAT0) * MLAT / SCALE
BOUNDS = dict(minX=-round(HXW), maxX=round(HX), minZ=-round(HZ), maxZ=round(HZ))

def load(name):
    return json.load(open(os.path.join(RAW, name)))['elements']

def dp(pts, eps):
    if len(pts) < 3: return pts
    (x0, z0), (x1, z1) = pts[0], pts[-1]
    dx, dz = x1 - x0, z1 - z0
    L = math.hypot(dx, dz) or 1e-9
    best, bi = -1, 0
    for i in range(1, len(pts) - 1):
        d = abs((pts[i][0] - x0) * dz - (pts[i][1] - z0) * dx) / L
        if d > best: best, bi = d, i
    if best <= eps: return [pts[0], pts[-1]]
    return dp(pts[:bi + 1], eps)[:-1] + dp(pts[bi:], eps)

def dp_ring(pts, eps):
    """Simplifies a closed ring (first == last) without collapsing it."""
    if pts[0] == pts[-1]: pts = pts[:-1]
    if len(pts) < 5: return pts
    far = max(range(len(pts)), key=lambda i: math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]))
    a = dp(pts[:far + 1], eps)
    b = dp(pts[far:] + [pts[0]], eps)
    return a[:-1] + b[:-1]

def geom_pts(g):
    return [proj(p['lat'], p['lon']) for p in g if p]

def flat(pts):
    out = []
    for x, z in pts:
        out += [round(x * 2) / 2, round(z * 2) / 2]
    return out

def seg_len(pts):
    return sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))

def inb(p, m=40):
    return BOUNDS['minX'] - m <= p[0] <= BOUNDS['maxX'] + m and BOUNDS['minZ'] - m <= p[1] <= BOUNDS['maxZ'] + m

# ---------------------------------------------------------------- roads
WIDTH = {'trunk': 18, 'primary': 15, 'secondary': 12, 'tertiary': 9.5, 'residential': 7, 'living_street': 7, 'pedestrian': 14,
         'trunk_link': 10, 'primary_link': 10, 'secondary_link': 9, 'tertiary_link': 8}
roads = []
dropped = 0
for e in load('roads.json'):
    t = e.get('tags', {})
    h = t.get('highway')
    if h not in WIDTH or not e.get('geometry'): continue
    pts = geom_pts(e['geometry'])
    # clip to the window: keep the longest run of in-bounds points
    run, best = [], []
    for p in pts:
        if inb(p): run.append(p)
        else:
            if len(run) > len(best): best = run
            run = []
    if len(run) > len(best): best = run
    pts = best
    if len(pts) < 2: continue
    pts = dp(pts, 1.4)
    L = seg_len(pts)
    name = t.get('name', '')
    w = WIDTH[h]
    if 'Nguyễn Huệ' in name and h == 'pedestrian': w = 26
    if h == 'residential':
        # alleys (hẻm) are too narrow for the game scale; keep real streets only
        if L < 30 and not name: dropped += 1; continue
        if not name and L < 55: dropped += 1; continue
    roads.append(dict(c=h, w=w, n=name if h in ('trunk', 'primary', 'secondary', 'pedestrian') else '', b=1 if t.get('bridge') in ('yes', 'viaduct') else 0,
                      o=1 if t.get('oneway') == 'yes' else 0, p=flat(pts)))
print('roads kept', len(roads), 'dropped', dropped, 'pts', sum(len(r['p']) // 2 for r in roads))

# ---------------------------------------------------------------- water polygons
def join_rings(ways):
    """Joins member ways (lists of points) into closed rings."""
    segs = [list(w) for w in ways if len(w) > 1]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while changed and cur[0] != cur[-1]:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]: cur += s[1:]; segs.pop(i); changed = True; break
                if s[-1] == cur[-1]: cur += s[::-1][1:]; segs.pop(i); changed = True; break
                if s[-1] == cur[0]: cur = s[:-1] + cur; segs.pop(i); changed = True; break
                if s[0] == cur[0]: cur = s[::-1][:-1] + cur; segs.pop(i); changed = True; break
        if cur[0] == cur[-1] and len(cur) > 3: rings.append(cur)
    return rings

water = []   # each: list of rings (even-odd)
for e in load('waterpoly.json'):
    if e.get('geometry') and e['geometry'][0] == e['geometry'][-1]:
        pts = geom_pts(e['geometry'])
        if len(pts) > 3: water.append([pts])
for e in load('waterrel.json'):
    outer, inner = [], []
    for m in e.get('members', []):
        if m.get('type') != 'way' or not m.get('geometry'): continue
        g = [(p['lat'], p['lon']) for p in m['geometry'] if p]
        (inner if m.get('role') == 'inner' else outer).append(g)
    rings = [[proj(*p) for p in r] for r in join_rings(outer) + join_rings(inner)]
    if rings: water.append(rings)
water_out = []
for rings in water:
    rr = []
    for r in rings:
        r = dp_ring(r, 1.5)
        xs = [p[0] for p in r]; zs = [p[1] for p in r]
        if max(xs) < BOUNDS['minX'] - 50 or min(xs) > BOUNDS['maxX'] + 50 or max(zs) < BOUNDS['minZ'] - 50 or min(zs) > BOUNDS['maxZ'] + 50: continue
        # clip huge rings to the window by clamping (the river runs off the map edge)
        r = [(max(BOUNDS['minX'] - 30, min(BOUNDS['maxX'] + 30, x)), max(BOUNDS['minZ'] - 30, min(BOUNDS['maxZ'] + 30, z))) for x, z in r]
        a = abs(sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r)))) / 2
        if a < 120: continue
        rr.append(flat(r))
    if rr: water_out.append(rr)
canals = []
for e in load('waterlines.json'):
    t = e.get('tags', {})
    if t.get('waterway') in ('canal', 'river') and t.get('name', '') != 'Sông Sài Gòn' and e.get('geometry'):
        pts = [p for p in geom_pts(e['geometry']) if inb(p, 20)]
        if len(pts) > 1: canals.append(dict(w=8, p=flat(dp(pts, 1.5))))
print('water polygons', len(water_out), 'canals', len(canals))

# ---------------------------------------------------------------- parks
parks = []
for e in load('parks.json'):
    if not e.get('geometry') or e['geometry'][0] != e['geometry'][-1]: continue
    pts = geom_pts(e['geometry'])
    if len(pts) < 4: continue
    a = abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 2
    if a < 500 or not inb(pts[0], 0): continue
    parks.append(dict(n=e.get('tags', {}).get('name', ''), p=flat(dp_ring(pts, 1.2))))
print('parks', len(parks))

# ---------------------------------------------------------------- districts (Nominatim polygons)
districts = {}
for key, f in [('d1', 'adm_District_1.json'), ('d3', 'adm_District_3.json'), ('binh_thanh', 'adm_Binh_Thanh_District.json'),
               ('phu_nhuan', 'adm_Phu_Nhuan_District.json'), ('d4', 'adm_District_4.json'), ('d10', 'adm_District_10.json')]:
    d = json.load(open(os.path.join(RAW, f)))
    g = d[0]['geojson']
    ring = g['coordinates'][0]
    pts = [proj(lat, lon) for lon, lat in ring]
    districts[key] = flat(dp_ring(pts, 2.0))
print({k: len(v) // 2 for k, v in districts.items()})

# ---------------------------------------------------------------- landmarks (real positions)
LM = [
    # id, name, kind, lat, lon, hx, hz, height, tint, district
    ('ben_thanh', 'Bến Thành Market', 'market', 10.77255, 106.69800, 13, 7, 9, 0),
    ('cathedral', 'Notre-Dame Cathedral', 'cathedral', 10.77975, 106.69905, 7, 10, 16, 0),
    ('post_office', 'Saigon Central Post Office', 'colonial', 10.77995, 106.70010, 9, 5, 12, 0),
    ('palace', 'Independence Palace', 'palace', 10.77700, 106.69540, 14, 6, 11, 0),
    ('opera', 'Saigon Opera House', 'opera', 10.77675, 106.70325, 9, 6, 16, 0),
    ('city_hall', 'Ho Chi Minh City Hall', 'cityhall', 10.77645, 106.70115, 10, 6, 20, 0),
    ('bitexco', 'Bitexco Financial Tower', 'tower', 10.77190, 106.70440, 6, 6, 66, 0),
    ('landmark81', 'Landmark 81', 'tower', 10.79510, 106.72190, 6, 6, 110, 2),
    ('saigon_pearl', 'Saigon Pearl', 'tower', 10.79050, 106.71990, 7, 7, 72, 0),
    ('war_museum', 'War Remnants Museum', 'museum', 10.77940, 106.69220, 13, 8, 13, 0),
    ('turtle_lake', 'Turtle Lake (Hồ Con Rùa)', 'monument', 10.78260, 106.69590, 2, 2, 14, 0),
    ('jade_emperor', 'Jade Emperor Pagoda', 'temple', 10.79150, 106.69770, 7, 6, 12, 0),
    ('sri_mariamman', 'Sri Mariamman Hindu Temple', 'temple', 10.77230, 106.69560, 5, 5, 14, 2),
    ('thien_hau', 'Thiên Hậu Temple', 'temple', 10.77340, 106.68890, 8, 6, 10, 0),
    ('cham_tower', 'Chăm Tower (Tháp Chăm)', 'monument', 10.77430, 106.69210, 3, 3, 12, 0),
    ('mosque_muslimin', 'Jamia Al-Muslimin Mosque', 'temple', 10.77620, 106.70430, 5, 6, 14, 3),
    ('fine_arts', 'Ho Chi Minh City Fine Arts Museum', 'museum', 10.76960, 106.69920, 11, 7, 14, 0),
    ('hcmc_museum', 'Museum of Ho Chi Minh City', 'museum', 10.77590, 106.69970, 11, 7, 15, 0),
    ('campaign_museum', 'Ho Chi Minh Campaign Museum', 'museum', 10.78700, 106.70420, 9, 6, 12, 0),
    ('history_museum', 'History Museum of Ho Chi Minh City', 'museum', 10.78800, 106.70490, 10, 7, 14, 0),
    ('ton_duc_thang', 'Tôn Đức Thắng Museum', 'museum', 10.77740, 106.70640, 8, 6, 11, 0),
    ('hcm_statue', 'Ho Chi Minh Statue', 'monument', 10.77600, 106.70150, 2, 2, 7, 0),
    ('quang_duc', 'Thích Quảng Đức Memorial', 'monument', 10.77500, 106.68660, 2, 2, 6, 0),
    ('water_puppet', 'Golden Dragon Water Puppet Theater', 'museum', 10.77620, 106.69250, 8, 6, 12, 0),
    ('da_kao_clock', 'Đa Kao Clock Tower', 'monument', 10.79240, 106.69950, 2, 2, 16, 0),
    ('huyen_sy_church', 'Huyện Sỹ Church', 'church', 10.76860, 106.68900, 6, 9, 18, 0),
    ('park_hyatt', 'Park Hyatt Saigon', 'tower', 10.77760, 106.70330, 8, 6, 36, 0),
    ('sciences_library', 'General Sciences Library', 'museum', 10.77500, 106.69890, 9, 6, 12, 0),
    ('southern_women', 'Southern Women Museum', 'museum', 10.78420, 106.68740, 8, 6, 14, 0),
    ('tan_dinh_church', 'Tân Định Church', 'church', 10.78830, 106.69070, 6, 10, 20, 1),
    ('xa_loi', 'Xá Lợi Pagoda', 'pagoda', 10.77808, 106.68649, 8, 8, 26, 0),
    ('vinh_nghiem', 'Vĩnh Nghiêm Pagoda', 'pagoda', 10.78900, 106.68560, 9, 9, 32, 1),
    ('ba_chieu_market', 'Bà Chiểu Market', 'market', 10.80170, 106.69880, 12, 7, 9, 0),
    ('lang_ong', 'Lăng Ông Bà Chiểu', 'temple', 10.80160, 106.69700, 9, 7, 10, 0),
    ('van_thanh_park', 'Văn Thánh Park', 'none', 10.79760, 106.71560, 0, 0, 0, 0),
    ('saigon_zoo', 'Saigon Zoo & Botanical Garden', 'gate', 10.78770, 106.70530, 9, 2, 8, 0),
    ('central_park', 'Vinhomes Central Park', 'none', 10.79350, 106.72420, 0, 0, 0, 0),
    ('nha_rong', 'Dragon House Wharf (Bến Nhà Rồng)', 'wharf', 10.76820, 106.70660, 12, 7, 11, 0),
    ('ba_son', 'Ba Son Shipyard', 'none', 10.78300, 106.70870, 0, 0, 0, 0),
    ('metropole_tt', 'Metropole Thủ Thiêm', 'tower', 10.77820, 106.71330, 6, 6, 62, 0),
    ('sala', 'Sala Towers', 'tower', 10.77130, 106.72340, 7, 7, 92, 2),
    ('sala_park', 'Sala Park', 'none', 10.77130, 106.72500, 0, 0, 0, 0),
    ('thu_thiem_bridge', 'Thủ Thiêm Bridge', 'none', 10.78520, 106.71880, 0, 0, 0, 0),
    ('ba_son_bridge', 'Ba Son Bridge', 'none', 10.78080, 106.70880, 0, 0, 0, 0),
    ('nguyen_hue', 'Nguyễn Huệ Walking Street', 'none', 10.77450, 106.70350, 0, 0, 0, 0),
    ('bui_vien', 'Bùi Viện Walking Street', 'none', 10.76730, 106.69390, 0, 0, 0, 0),
    ('tao_dan', 'Tao Đàn Park', 'none', 10.77450, 106.69270, 0, 0, 0, 0),
]
lms = []
for i, n, k, lat, lon, hx, hz, h, tint in LM:
    x, z = proj(lat, lon)
    lms.append(dict(id=i, name=n, kind=k, x=round(x, 1), z=round(z, 1), hx=hx, hz=hz, h=h, tint=tint))

out = dict(origin=dict(lat=LAT0, lon=LON0), scale=SCALE, bounds=BOUNDS, roads=roads, water=water_out, canals=canals, parks=parks, districts=districts, landmarks=lms,
           attribution='Map data (c) OpenStreetMap contributors, ODbL')
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(out, open(OUT, 'w'), separators=(',', ':'), ensure_ascii=False)
print('bounds', BOUNDS, 'size', os.path.getsize(OUT))
