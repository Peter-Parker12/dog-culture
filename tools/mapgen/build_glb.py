#!/usr/bin/env python3
"""
Reads the city model (HCM_Map_Full.glb, 1 unit = 1 metre) and writes packages/shared/src/data/hcm.json:
road centre lines, water, parks, districts, landmarks and one oriented box per building, in the model's own
coordinates (the game shifts them so that the spawn is (0, 0)). Needs numpy and Pillow.

  python3 tools/mapgen/build_glb.py apps/client/public/map/hcm.glb packages/shared/src/data/hcm.json
"""
import json, struct, sys, math
import numpy as np
from PIL import Image, ImageDraw

src, dst = sys.argv[1], sys.argv[2]
f = open(src, 'rb').read()
cl, _ = struct.unpack('<II', f[12:20])
J = json.loads(f[20:20 + cl])
BIN = 20 + cl + 8
A, BV, N, M = J['accessors'], J['bufferViews'], J['nodes'], J['meshes']


def acc(i):
    a = A[i]; bv = BV[a['bufferView']]
    n = {'VEC3': 3, 'VEC2': 2, 'SCALAR': 1}[a['type']]
    dt = {5126: '<f4', 5125: '<u4', 5123: '<u2'}[a['componentType']]
    return np.frombuffer(f, dtype=dt, count=a['count'] * n, offset=BIN + bv.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, n)


def by_name(name):
    return next(i for i, n in enumerate(N) if n.get('name') == name)


def mat_of(i):
    m = N[i].get('matrix')
    return np.array(m).reshape(4, 4).T if m else np.eye(4)


def mesh_arrays(ni):
    p = M[N[ni]['mesh']]['primitives'][0]
    P = acc(p['attributes']['POSITION']).astype(np.float64)
    I = acc(p['indices']).reshape(-1).astype(np.int64) if 'indices' in p else np.arange(len(P))
    return P, I.reshape(-1, 3)


def xf(P, m):
    """Applies a 4x4 matrix without BLAS (matmul warns on some numpy builds)."""
    return P[:, 0:1] * m[:3, 0] + P[:, 1:2] * m[:3, 1] + P[:, 2:3] * m[:3, 2] + m[:3, 3]


def tri_xz(name):
    P, I = mesh_arrays(by_name(name))
    return P[I][:, :, [0, 2]]


def components(P, I, q=0.05):
    key = np.round(P / q).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    parent = np.arange(inv.max() + 1)

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for a, b, c in inv[I]:
        ra, rb = find(a), find(b)
        if ra != rb: parent[rb] = ra
        rc, ra = find(c), find(a)
        if ra != rc: parent[rc] = ra
    lab = np.array([find(v) for v in range(len(parent))])[inv]
    return lab


def hull(pts):
    pts = sorted(set(map(tuple, np.round(pts, 3))))
    if len(pts) <= 2: return pts
    def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo = []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    up = []
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0: up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def min_rect(pts):
    """(cx, cz, hw, hd, rot): smallest-area rectangle; the game's building frame has x along the street (rot = yaw)."""
    h = np.array(hull(pts))
    if len(h) < 3:
        c = pts.mean(0); return c[0], c[1], 0.5, 0.5, 0.0
    best = None
    for k in range(len(h)):
        e = h[(k + 1) % len(h)] - h[k]
        L = math.hypot(*e)
        if L < 1e-6: continue
        ux, uz = e / L
        a = (h[:, 0] * ux + h[:, 1] * uz)
        b = (-h[:, 0] * uz + h[:, 1] * ux)
        area = (a.max() - a.min()) * (b.max() - b.min())
        if best is None or area < best[0]:
            best = (area, ux, uz, a.min(), a.max(), b.min(), b.max())
    _, ux, uz, a0, a1, b0, b1 = best
    ca, cb = (a0 + a1) / 2, (b0 + b1) / 2
    cx = ca * ux - cb * uz
    cz = ca * uz + cb * ux
    # local x axis = (cos r, -sin r) in world (x, z) in the game's frame, so r = atan2(-uz, ux)
    return cx, cz, (a1 - a0) / 2, (b1 - b0) / 2, math.atan2(-uz, ux)


def building_boxes(P, I, kind, minh=1.0, world=None):
    if world is not None:
        P = xf(P, world)
    lab = components(P, I)
    out = []
    order = np.argsort(lab, kind='stable')
    sl = lab[order]
    cuts = np.flatnonzero(np.diff(sl)) + 1
    for g in np.split(order, cuts):
        pts = P[g]
        h = pts[:, 1].max()
        if h < minh: continue
        cx, cz, hw, hd, rot = min_rect(pts[:, [0, 2]])
        if hw < 0.4 or hd < 0.4: continue
        out.append([round(cx, 1), round(cz, 1), round(hw, 1), round(hd, 1), round(rot, 3), round(float(h), 1), kind])
    return out


# ---------------------------------------------------------------- roads
def rect_chains(name, gap=120):
    """Overlapping rectangles emitted in order along a road: centres form the centre line, a-c is the width."""
    T = tri_xz(name).reshape(-1, 6, 2)
    chains, cur, lastc = [], [], None
    widths = []
    for q in T:
        a, b, c = q[0], q[1], q[2]
        d = q[5] if not np.allclose(q[5], b) else q[4]
        for cand in q:
            if not any(np.allclose(cand, r, atol=1e-3) for r in (a, b, c)): d = cand; break
        cen = (a + b + c + d) / 4
        w = float(np.hypot(*(a - c)))
        if cur and np.hypot(*(cen - lastc)) > gap:
            chains.append((cur, widths)); cur, widths = [], []
        cur.append(cen); widths.append(w); lastc = cen
    if cur: chains.append((cur, widths))
    return chains


glb_roads = []
nroad = 0
for cen, ws in rect_chains('Flat_575b62'):
    if len(cen) < 2: continue
    nroad += 1
    glb_roads.append({'c': 'primary', 'w': round(float(np.median(ws))), 'n': f'Đại lộ số {nroad}', 'b': 0, 'o': 0, 'p': [round(float(v), 1) for pt in cen for v in pt]})

# side streets: axis-aligned 10 x 30 m quads, merged into straight lines
S = tri_xz('SideStreets_575b62').reshape(-1, 6, 2)
quads = [(q[:, 0].min(), q[:, 0].max(), q[:, 1].min(), q[:, 1].max()) for q in S]
lines = {}
for x0, x1, z0, z1 in quads:
    if (z1 - z0) >= (x1 - x0):
        lines.setdefault(('v', round((x0 + x1) / 2, 1)), []).append((z0, z1))
    else:
        lines.setdefault(('h', round((z0 + z1) / 2, 1)), []).append((x0, x1))
nside = 0
for (ax, c), spans in sorted(lines.items(), key=lambda kv: (kv[0][0], kv[0][1])):
    spans.sort()
    runs = []
    for s0, s1 in spans:
        if runs and s0 <= runs[-1][1] + 0.6: runs[-1][1] = max(runs[-1][1], s1)
        else: runs.append([s0, s1])
    for s0, s1 in runs:
        if s1 - s0 < 25: continue
        nside += 1
        p = [c, s0, c, s1] if ax == 'v' else [s0, c, s1, c]
        glb_roads.append({'c': 'tertiary', 'w': 10, 'n': f'Đường số {nside}', 'b': 0, 'o': 0, 'p': [round(float(v), 1) for v in p]})

# ---------------------------------------------------------------- water, canals, parks
def raster(tris, cs, x0, z0, w, h):
    im = Image.new('L', (int(w / cs), int(h / cs)), 0)
    d = ImageDraw.Draw(im)
    for t in tris: d.polygon([((x - x0) / cs, (z - z0) / cs) for x, z in t], fill=1)
    return np.array(im, dtype=bool)


river = tri_xz('River_Saigon')
canal_q = rect_chains('Flat_4d93b8')
canals = []
for cen, ws in canal_q:
    if len(cen) >= 2: canals.append({'w': round(float(np.median(ws))), 'p': [round(float(v), 1) for pt in cen for v in pt]})
# the canal rectangles are 6 vertices per quad too; fall back to its own triangles as water if width is unknown
water = [[[round(float(v), 1) for pt in t for v in pt]] for t in river]

# bridges: main roads whose centre line is in the river
WX0, WZ0 = -3600.0, -2900.0
rr = raster(river, 4, WX0, WZ0, 7200, 5800)
def in_river(x, z):
    c, r = int((x - WX0) / 4), int((z - WZ0) / 4)
    return 0 <= r < rr.shape[0] and 0 <= c < rr.shape[1] and rr[r, c]
# parks: connected groups of the green triangles, outlined by their boundary
def boundary_polys(tris):
    P = {}
    def vid(p): return P.setdefault((round(float(p[0]), 1), round(float(p[1]), 1)), len(P))
    edges = {}
    groups = []
    tri_ids = [[vid(p) for p in t] for t in tris]
    parent = list(range(len(tri_ids)))
    def find(a):
        while parent[a] != a: parent[a] = parent[parent[a]]; a = parent[a]
        return a
    vt = {}
    for ti, ids in enumerate(tri_ids):
        for v in ids:
            if v in vt: parent[find(ti)] = find(vt[v])
            else: vt[v] = ti
    coords = {v: k for k, v in P.items()}
    comp = {}
    for ti, ids in enumerate(tri_ids): comp.setdefault(find(ti), []).append(ids)
    polys = []
    for ids_list in comp.values():
        cnt = {}
        for ids in ids_list:
            for k in range(3):
                e = (ids[k], ids[(k + 1) % 3])
                cnt[e] = cnt.get(e, 0) + 1
        nxt = {}
        for (a, b) in cnt:
            if (b, a) not in cnt: nxt[a] = b
        if not nxt: continue
        start = next(iter(nxt)); ring = [start]; cur = nxt.get(start)
        while cur is not None and cur != start and len(ring) < 5000:
            ring.append(cur); cur = nxt.get(cur)
        polys.append([c for v in ring for c in coords[v]])
    return polys

green = tri_xz('Flat_7fa66a')
parks = []
for k, p in enumerate(boundary_polys(green)):
    parks.append({'n': f'Park {k + 1}', 'p': p})

# ---------------------------------------------------------------- landmarks (node -> footprint boxes) and buildings
LM = [
    ('landmark81', 'Landmark81', 'Landmark 81', 'tower'),
    ('bitexco', 'BitexcoFinancialTower', 'Bitexco Financial Tower', 'tower'),
    ('cathedral', 'SaigonNotreDameBasilica', 'Notre-Dame Cathedral', 'cathedral'),
    ('ben_thanh', 'BenThanhMarket', 'Bến Thành Market', 'market'),
    ('palace', 'IndependencePalace', 'Independence Palace', 'palace'),
]
D1 = [('vietcombank', 'VietcombankTower', 'Vietcombank Tower', 'tower'), ('city_hall', 'HCMCityHall', 'Ho Chi Minh City Hall', 'cityhall'), ('opera', 'SaigonOperaHouse', 'Saigon Opera House', 'opera'), ('post_office', 'SaigonCentralPostOffice', 'Saigon Central Post Office', 'colonial')]
buildings = []
landmarks = []
LM_BOXES = {}  # landmark id -> its collider boxes (the same lists that are in `buildings`)
LM_NODE = {}  # landmark id -> glTF node name


def collect(ni, parent_m):
    """All mesh vertices below node ni, in world space."""
    m = parent_m @ mat_of(ni)  # 4x4 only
    out = []
    if 'mesh' in N[ni]:
        P, I = mesh_arrays(ni)
        out.append((P, I, m))
    for c in N[ni].get('children', []):
        out += collect(c, m)
    return out


def landmark(lid, node_name, name, kind, parent_m=np.eye(4)):
    ni = by_name(node_name)
    parts = collect(ni, parent_m)
    allp = []
    boxes = []
    for P, I, m in parts:
        W = xf(P, m)
        allp.append(W)
        boxes += building_boxes(W, I, 2, minh=1.5)
    W = np.vstack(allp)
    cx, cz, hw, hd, rot = min_rect(W[:, [0, 2]])
    # collision: the biggest parts only (towers, halls), not every column and spire
    boxes.sort(key=lambda b: -b[2] * b[3])
    sel = boxes[:6]
    buildings.extend(sel)
    LM_BOXES[lid] = sel
    LM_NODE[lid] = node_name
    landmarks.append({'id': lid, 'name': name, 'kind': kind, 'x': round(cx, 1), 'z': round(cz, 1), 'hx': round(min(hw, hd) if kind == 'tower' else hw, 1), 'hz': round(hd, 1), 'h': round(float(W[:, 1].max()), 1), 'tint': 0, 'rot': round(rot, 3)})


for lid, nn, name, kind in LM: landmark(lid, nn, name, kind)
d1m = mat_of(by_name('District1_Landmarks'))
for lid, nn, name, kind in D1: landmark(lid, nn, name, kind, d1m)
cp = collect(by_name('VinhomesCentralPark'), np.eye(4))
cpw = np.vstack([xf(P, m) for P, I, m in cp])
landmarks.append({'id': 'central_park', 'name': 'Vinhomes Central Park', 'kind': 'none', 'x': round(float((cpw[:, 0].min() + cpw[:, 0].max()) / 2), 1), 'z': round(float((cpw[:, 2].min() + cpw[:, 2].max()) / 2), 1), 'hx': 0, 'hz': 0, 'h': 0, 'tint': 0, 'rot': 0})
for lid, nn, name in (('ba_son_bridge', 'BaSonBridge', 'Ba Son Bridge'), ('thu_thiem_bridge', 'ThuThiemBridge', 'Thủ Thiêm Bridge'), ('saigon_bridge', 'SaigonBridge', 'Saigon Bridge')):
    m = mat_of(by_name(nn))
    landmarks.append({'id': lid, 'name': name, 'kind': 'none', 'x': round(float(m[0, 3]), 1), 'z': round(float(m[2, 3]), 1), 'hx': 0, 'hz': 0, 'h': 0, 'tint': 0, 'rot': 0})

# ---------------------------------------------------------------- the street plan: OpenStreetMap fitted onto the model
# The model's own streets are a stylised grid, so the streets come from OpenStreetMap instead (osm_streets.json). They are
# fitted onto the model by landmark positions: an affine fit, then each landmark's leftover error is spread over its
# surroundings, so the streets meet the landmarks the model draws.
import os
osm = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'osm_streets.json')))
SC = 1 if osm.get('frame') == 'metres' else 3  # file units: metres, or metres / 3
lm = {l['id']: l for l in landmarks}
ids = [k for k in osm['landmarks'] if k in lm and k not in ('nguyen_hue', 'central_park')]
FA = np.array([[osm['landmarks'][k][0] * SC, osm['landmarks'][k][1] * SC, 1] for k in ids])
FB = np.array([[lm[k]['x'], lm[k]['z']] for k in ids])
FM = np.linalg.lstsq(FA, FB, rcond=None)[0]
FR = FB - (FA[:, 0:1] * FM[0] + FA[:, 1:2] * FM[1] + FM[2])  # leftover error at each landmark


def to_model(q):
    """OSM points -> model coordinates."""
    q = np.asarray(q, dtype=float).reshape(-1, 2) * SC
    a = q[:, 0:1] * FM[0] + q[:, 1:2] * FM[1] + FM[2]
    dx = a[:, None, 0] - FB[None, :, 0]; dz = a[:, None, 1] - FB[None, :, 1]
    w = np.exp(-(dx * dx + dz * dz) / (700.0 ** 2))
    corr = (w[:, :, None] * FR[None, :, :]).sum(1) / (w.sum(1)[:, None] + 0.25)
    return a + corr


roads = []
BOX = (-3700, 3300, -3000, 2700)  # the model's built-up area (x0, x1, z0, z1), streets outside it lead nowhere


def clip_runs(q):
    ins = (q[:, 0] > BOX[0]) & (q[:, 0] < BOX[1]) & (q[:, 1] > BOX[2]) & (q[:, 1] < BOX[3])
    runs, cur = [], []
    for i in range(len(q)):
        if ins[i]: cur.append(i)
        else:
            if cur: runs.append(cur)
            cur = []
    if cur: runs.append(cur)
    return [q[r] for r in runs if len(r) >= 2]


for r in osm['roads']:
  for q in clip_runs(to_model(r['p'])):
    roads.append({'c': r['c'], 'w': r['w'], 'n': r['n'] or ('Hẻm' if r['c'] == 'residential' else 'Đường'), 'b': r['b'], 'o': r['o'], 'p': [round(float(v), 1) for v in q.ravel()]})
# bridges: streets whose centre line crosses the river
for r in roads:
    p = r['p']
    for i in range(0, len(p) - 3, 2):
        if any(in_river(p[i] + (p[i + 2] - p[i]) * t, p[i + 1] + (p[i + 3] - p[i + 1]) * t) for t in np.linspace(0, 1, 9)):
            r['b'] = 1; break
print('OSM streets', len(roads), 'bridges', sum(r['b'] for r in roads))

# ---------------------------------------------------------------- landmarks turn to face their street
# Each landmark (box colliders and the model's own mesh) is turned about its centre so that its local x runs along the
# nearest street and its front (local +z) looks at it. `turn` is that turn in radians (the client turns the mesh by it).
SEG = [(r['p'][i], r['p'][i + 1], r['p'][i + 2], r['p'][i + 3]) for r in roads if not r['b'] and r['c'] not in ('pedestrian', 'living_street') for i in range(0, len(r['p']) - 3, 2)]
SEG = np.array(SEG)


def nearest_street(x, z):
    ax, az, bx, bz = SEG[:, 0], SEG[:, 1], SEG[:, 2], SEG[:, 3]
    ex, ez = bx - ax, bz - az
    l2 = np.maximum(ex * ex + ez * ez, 1e-6)
    t = np.clip(((x - ax) * ex + (z - az) * ez) / l2, 0, 1)
    px, pz = ax + ex * t, az + ez * t
    d = np.hypot(px - x, pz - z)
    i = int(np.argmin(d))
    return math.atan2(-ez[i], ex[i]), float(px[i]), float(pz[i]), float(d[i])


LM_RESERVE = []  # whole footprints plus a forecourt in front: nothing else is built there
for l in landmarks:
    if l['id'] not in LM_BOXES or l['hx'] <= 0: continue
    ang, px, pz, dist = nearest_street(l['x'], l['z'])
    best_r, best_s = None, -9
    for r_ in (ang, ang + math.pi):
        sc = (math.sin(r_) * (px - l['x']) + math.cos(r_) * (pz - l['z'])) / (dist or 1)
        if sc > best_s: best_s, best_r = sc, r_
    th = math.remainder(best_r - l['rot'], 2 * math.pi)
    c_, s_ = math.cos(th), math.sin(th)
    for b_ in LM_BOXES[l['id']]:
        dx, dz = b_[0] - l['x'], b_[1] - l['z']
        b_[0] = round(l['x'] + dx * c_ + dz * s_, 1)
        b_[1] = round(l['z'] - dx * s_ + dz * c_, 1)
        b_[4] = round(b_[4] + th, 3)
    l['rot'] = round(l['rot'] + th, 3)
    l['turn'] = round(th, 3)
    l['node'] = LM_NODE[l['id']]
    fw, fd = (max(l['hx'], l['hz']),) * 2 if l['kind'] == 'tower' else (l['hx'], l['hz'])
    LM_RESERVE.append([l['x'], l['z'], fw + 4, fd + 4, l['rot']])  # the whole footprint with a margin (gen adds 4 m more)
    LM_RESERVE.append([l['x'] + math.sin(l['rot']) * (fd + 4 + 12), l['z'] + math.cos(l['rot']) * (fd + 4 + 12), fw, 8, l['rot']])  # forecourt, 20 m deep in all
    print('landmark', l['id'], 'turned', round(math.degrees(th)), 'deg, street', round(dist), 'm away')

for nm, kind in (('Buildings_win', 0), ('Buildings_glass', 1)):
    P, I = mesh_arrays(by_name(nm))
    buildings += building_boxes(P, I, kind, minh=2.0)
# port containers and other loose boxes
for n in N[by_name('CityBlocks')]['children']:
    if N[n].get('name', '').startswith('Misc_') and 'mesh' in N[n]:
        P, I = mesh_arrays(n)
        if P[:, 1].max() < 12: buildings += building_boxes(P, I, 3, minh=1.0)

# ---------------------------------------------------------------- buildings follow the street plan
# Landmark parts stay where the model has them. Every other building is turned to run along its street and dropped if it
# would sit on a street (carriageway + pavement), in the river or on another building.
FIT_CS = 2.0
def fit_buildings(blds, fixed=()):
    W_, H_ = 7200, 5800
    road_im = Image.new('L', (int(W_ / FIT_CS), int(H_ / FIT_CS)), 0); rd = ImageDraw.Draw(road_im)
    for r in roads:
        if r['b']: continue
        rd.line([((r['p'][i] - WX0) / FIT_CS, (r['p'][i + 1] - WZ0) / FIT_CS) for i in range(0, len(r['p']), 2)], fill=1, width=int((r['w'] + 6) / FIT_CS) + 1)
    for cn in canals:
        rd.line([((cn['p'][i] - WX0) / FIT_CS, (cn['p'][i + 1] - WZ0) / FIT_CS) for i in range(0, len(cn['p']), 2)], fill=1, width=int((cn['w'] + 8) / FIT_CS) + 1)
        for ex_, ez_ in ((cn['p'][0], cn['p'][1]), (cn['p'][-2], cn['p'][-1])):  # round ends
            rad_ = (cn['w'] + 8) / 2 / FIT_CS
            rd.ellipse([(ex_ - WX0) / FIT_CS - rad_, (ez_ - WZ0) / FIT_CS - rad_, (ex_ - WX0) / FIT_CS + rad_, (ez_ - WZ0) / FIT_CS + rad_], fill=1)
    block = np.array(road_im, dtype=bool) | rr.repeat(2, 0).repeat(2, 1)[:road_im.size[1], :road_im.size[0]]
    taken = np.zeros_like(block)
    # street segments (bucketed) for the nearest-street direction
    cell = 60.0; grid = {}
    for r in roads:
        if r['b'] or r['c'] in ('pedestrian', 'living_street'): continue
        p = r['p']
        for i in range(0, len(p) - 3, 2):
            a_, b_ = (p[i], p[i + 1]), (p[i + 2], p[i + 3])
            for t in np.linspace(0, 1, max(2, int(math.hypot(b_[0] - a_[0], b_[1] - a_[1]) / 30) + 1)):
                gx, gz = int((a_[0] + (b_[0] - a_[0]) * t) // cell), int((a_[1] + (b_[1] - a_[1]) * t) // cell)
                grid.setdefault((gx, gz), []).append((a_, b_))
    def street_angle(x, z):
        best_, ang = 45.0, None
        gx, gz = int(x // cell), int(z // cell)
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for a_, b_ in grid.get((gx + dx, gz + dz), ()):
                    ex, ez = b_[0] - a_[0], b_[1] - a_[1]; l2 = ex * ex + ez * ez
                    if l2 < 1: continue
                    t = max(0, min(1, ((x - a_[0]) * ex + (z - a_[1]) * ez) / l2))
                    d_ = math.hypot(x - (a_[0] + ex * t), z - (a_[1] + ez * t))
                    if d_ < best_: best_, ang = d_, math.atan2(-ez, ex)  # rot r: local x -> (cos r, -sin r)
        return ang
    def poly(cx, cz, hw, hd, rot, grow=0.0):
        c, s_ = math.cos(rot), math.sin(rot)
        return [((cx + lx * c + lz * s_ - WX0) / FIT_CS, (cz - lx * s_ + lz * c - WZ0) / FIT_CS) for lx, lz in ((-hw - grow, -hd - grow), (hw + grow, -hd - grow), (hw + grow, hd + grow), (-hw - grow, hd + grow))]
    def crop(pts):
        xs = [p_[0] for p_ in pts]; zs = [p_[1] for p_ in pts]
        x0, z0 = max(0, int(min(xs)) - 1), max(0, int(min(zs)) - 1)
        x1, z1 = min(block.shape[1], int(max(xs)) + 2), min(block.shape[0], int(max(zs)) + 2)
        if x1 <= x0 or z1 <= z0: return None
        t = Image.new('L', (x1 - x0, z1 - z0), 0); ImageDraw.Draw(t).polygon([(px - x0, pz - z0) for px, pz in pts], fill=1)
        return x0, x1, z0, z1, np.array(t, dtype=bool)
    def fraction(mask, c):
        if c is None: return 1.0
        x0, x1, z0, z1, t = c
        n_ = t.sum()
        return float((mask[z0:z1, x0:x1] & t).sum() / n_) if n_ else 1.0
    for f_ in fixed:
        c = crop(poly(f_[0], f_[1], f_[2], f_[3], f_[4]))
        if c is not None:
            x0, x1, z0, z1, t = c
            taken[z0:z1, x0:x1] |= t
    keep, dropped, turned = [], 0, 0
    for b_ in sorted(blds, key=lambda q: -q[2] * q[3]):
        cx, cz, hw, hd, rot = b_[:5]
        if b_[6] == 2:  # landmark part
            keep.append(b_); continue
        ang = street_angle(cx, cz)
        if ang is not None:
            delta = math.remainder(ang - rot, math.pi / 2)  # smallest turn that makes it parallel (or square) to the street
            if abs(delta) > 0.01: turned += 1
            rot += delta
        c = crop(poly(cx, cz, hw, hd, rot))
        if c is None or fraction(block, c) > 0.12 or fraction(taken, c) > 0.3:
            dropped += 1; continue
        x0, x1, z0, z1, t = c
        taken[z0:z1, x0:x1] |= t
        keep.append([cx, cz, hw, hd, round(rot, 3), *b_[5:]])
    print('buildings: kept', len(keep), 'dropped', dropped, 'turned', turned)
    return keep


# ---------------------------------------------------------------- buildings generated from the street plan
# Lots are laid along both sides of every street, behind the pavement, turned so that their local x runs along the street
# and local +z faces it. Heights and density come from the model's own buildings (so the skyline and the empty
# areas stay where the model has them); footprints are varied: plain lots, L-shapes, and tall buildings on a wider base.
import random
GEN_CS = 2.0


def gen_buildings(src, fixed, seed=20260901):
    rng = random.Random(seed)
    W_, H_ = 7200, 5800
    gw, gh = int(W_ / GEN_CS), int(H_ / GEN_CS)
    blk = Image.new('L', (gw, gh), 0); bd_ = ImageDraw.Draw(blk)
    for r in roads:
        if r['b']: continue
        bd_.line([((r['p'][i] - WX0) / GEN_CS, (r['p'][i + 1] - WZ0) / GEN_CS) for i in range(0, len(r['p']), 2)], fill=1, width=int((r['w'] + 6) / GEN_CS) + 1)
    for cn in canals:
        bd_.line([((cn['p'][i] - WX0) / GEN_CS, (cn['p'][i + 1] - WZ0) / GEN_CS) for i in range(0, len(cn['p']), 2)], fill=1, width=int((cn['w'] + 8) / GEN_CS) + 1)
        for ex_, ez_ in ((cn['p'][0], cn['p'][1]), (cn['p'][-2], cn['p'][-1])):  # round ends
            rad_ = (cn['w'] + 8) / 2 / GEN_CS
            bd_.ellipse([(ex_ - WX0) / GEN_CS - rad_, (ez_ - WZ0) / GEN_CS - rad_, (ex_ - WX0) / GEN_CS + rad_, (ez_ - WZ0) / GEN_CS + rad_], fill=1)
    for pk in parks:
        bd_.polygon([((pk['p'][i] - WX0) / GEN_CS, (pk['p'][i + 1] - WZ0) / GEN_CS) for i in range(0, len(pk['p']), 2)], fill=1)
    wat = rr.repeat(2, 0).repeat(2, 1)[:gh, :gw]
    wet = wat.copy()
    for dy in range(-3, 4):  # keep 6 m back from the water's edge
        for dx in range(-3, 4):
            wet |= np.roll(np.roll(wat, dy, 0), dx, 1)
    block = np.array(blk, dtype=bool) | wet
    taken = np.zeros_like(block)

    def poly(cx, cz, hw, hd, rot, grow=0.0):
        c, s_ = math.cos(rot), math.sin(rot)
        return [((cx + lx * c + lz * s_ - WX0) / GEN_CS, (cz - lx * s_ + lz * c - WZ0) / GEN_CS) for lx, lz in ((-hw - grow, -hd - grow), (hw + grow, -hd - grow), (hw + grow, hd + grow), (-hw - grow, hd + grow))]

    def crop(pts):
        xs = [q[0] for q in pts]; zs = [q[1] for q in pts]
        x0, z0 = max(0, int(min(xs)) - 1), max(0, int(min(zs)) - 1)
        x1, z1 = min(gw, int(max(xs)) + 2), min(gh, int(max(zs)) + 2)
        if x1 <= x0 or z1 <= z0: return None
        t = Image.new('L', (x1 - x0, z1 - z0), 0); ImageDraw.Draw(t).polygon([(px - x0, pz - z0) for px, pz in pts], fill=1)
        return x0, x1, z0, z1, np.array(t, dtype=bool)

    def frac(mask, c):
        if c is None: return 1.0
        x0, x1, z0, z1, t = c
        n_ = t.sum()
        return float((mask[z0:z1, x0:x1] & t).sum() / n_) if n_ else 1.0

    def stamp(c):
        x0, x1, z0, z1, t = c
        taken[z0:z1, x0:x1] |= t

    for b_ in fixed:  # landmark parts and loose boxes are already there
        c = crop(poly(b_[0], b_[1], b_[2] + 4, b_[3] + 4, b_[4]))
        if c: stamp(c)
    # density and height of the model's buildings, per 120 m cell
    DC = 120.0
    cells = {}
    for b_ in src:
        cells.setdefault((int(b_[0] // DC), int(b_[1] // DC)), []).append(b_)
    def near_src(x, z):
        gx, gz = int(x // DC), int(z // DC)
        n_, hs = 0, []
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for q in cells.get((gx + dx, gz + dz), ()):
                    n_ += 1; hs.append(q[5])
        return n_ / 9.0, hs
    out = []
    order = {'trunk': 0, 'primary': 1, 'secondary': 2, 'tertiary': 3, 'tertiary_link': 4, 'residential': 5, 'living_street': 6, 'pedestrian': 7}
    for r in sorted(roads, key=lambda r: order.get(r['c'], 9)):
        if r['b'] or r['c'] in ('pedestrian',): continue
        P = np.array(r['p']).reshape(-1, 2)
        seg = np.hypot(*(P[1:] - P[:-1]).T); L = float(seg.sum())
        if L < 12: continue
        cum = np.r_[0, np.cumsum(seg)]
        ss = np.arange(0, L, 1.0)
        X = np.interp(ss, cum, P[:, 0]); Z = np.interp(ss, cum, P[:, 1])
        major = r['c'] in ('trunk', 'primary', 'secondary')
        for side in (1, -1):
            s = rng.uniform(0, 6)
            while s < L - 6:
                wl = rng.choice((6, 7, 8, 9, 10, 12, 14, 18)) if not major else rng.choice((8, 10, 12, 14, 18, 24))
                i0, i1 = int(s), min(int(s + wl), len(ss) - 1)
                if i1 - i0 < 4: break
                ex, ez = X[i1] - X[i0], Z[i1] - Z[i0]; el = math.hypot(ex, ez) or 1
                ex, ez = ex / el, ez / el
                mx, mz = (X[i0] + X[i1]) / 2, (Z[i0] + Z[i1]) / 2
                s += wl
                dens, hs = near_src(mx, mz)
                if not hs or rng.random() > min(1.0, dens / 16.0) * 0.95: continue
                dep = rng.uniform(13, 26) if major else rng.uniform(10, 18)
                off = r['w'] / 2 + 2.6 + 0.8 + dep / 2
                nx, nz = -ez * side, ex * side  # unit normal pointing away from the street on this side
                cx, cz = mx + nx * off, mz + nz * off
                # local +z must face the street: local +z -> world (sin rot, cos rot); local x -> (cos rot, -sin rot)
                rot = math.atan2(-ez, ex)
                if (math.sin(rot) * nx + math.cos(rot) * nz) > 0: rot += math.pi
                hm = hs[rng.randrange(len(hs))]
                h = max(5.5, min(150.0, hm * rng.uniform(0.75, 1.3)))
                if h > 30 and not major and rng.random() < 0.6: h = max(9.0, h * 0.45)
                kind = 1 if (h > 40 and rng.random() < 0.55) else 0
                hw, hd = wl / 2 - 0.15, dep / 2
                c = crop(poly(cx, cz, hw, hd, rot))
                if c is None or frac(block, c) > 0.1 or frac(taken, c) > 0.25: continue
                stamp(c)
                boxes = []
                shape = rng.random()
                if h > 45 and hw > 5 and hd > 7:  # tall building: a low base the size of the lot and a narrower tower
                    boxes.append([cx, cz, hw, hd, rot, min(h, 12.0), 0])
                    boxes.append([cx, cz, hw * 0.72, hd * 0.7, rot, h, kind])
                elif shape < 0.22 and hw > 4.5 and hd > 7.5:  # L-shape: front block along the street plus a back wing at one end
                    fd = hd * 2 * rng.uniform(0.5, 0.65)  # depth of the front block; the wing fills the rest at one end
                    ca, sa = math.cos(rot), math.sin(rot)
                    def at(lx, lz): return (cx + lx * ca + lz * sa, cz - lx * sa + lz * ca)
                    fx, fz = at(0, hd - fd / 2)
                    boxes.append([fx, fz, hw, fd / 2, rot, h, kind])
                    ww = hw * 0.5
                    wx_, wz_ = at((hw - ww) * rng.choice((1, -1)), -hd + (hd * 2 - fd) / 2)
                    boxes.append([wx_, wz_, ww, (hd * 2 - fd) / 2, rot, h * rng.uniform(0.7, 1.0), kind])
                else:
                    boxes.append([cx, cz, hw, hd, rot, h, kind])
                for q in boxes: out.append([round(q[0], 1), round(q[1], 1), round(q[2], 1), round(q[3], 1), round(q[4], 3), round(float(q[5]), 1), q[6]])
    print('generated buildings', len(out))
    return out


src_boxes = [b_ for b_ in buildings if b_[6] in (0, 1)]
fixed_boxes = [b_ for b_ in buildings if b_[6] == 2]
loose_boxes = fit_buildings([b_ for b_ in buildings if b_[6] == 3])
buildings = fixed_boxes + loose_boxes  # the spawn is found among these; the rest of the city is built around it

# ---------------------------------------------------------------- spawn: the nearest clear square to Notre-Dame
def poly_mask(boxes, cs, x0, z0, w, h):
    im = Image.new('L', (int(w / cs), int(h / cs)), 0)
    d = ImageDraw.Draw(im)
    for cx, cz, hw, hd, rot, *_ in boxes:
        c, s = math.cos(rot), math.sin(rot)
        pts = []
        for lx, lz in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)):
            pts.append(((cx + lx * c + lz * s - x0) / cs, (cz - lx * s + lz * c - z0) / cs))
        d.polygon(pts, fill=1)
    for r in roads:
        if r['w'] <= 10: continue  # alleys and small streets may run under the plaza
        d.line([((r['p'][i] - x0) / cs, (r['p'][i + 1] - z0) / cs) for i in range(0, len(r['p']), 2)], fill=1, width=int(r['w'] / cs) + 2)
    return np.array(im, dtype=bool)

cs = 2.0
occ = poly_mask(buildings, cs, WX0, WZ0, 7200, 5800)
occ |= rr.repeat(2, 0).repeat(2, 1)[:occ.shape[0], :occ.shape[1]]
integ = np.zeros((occ.shape[0] + 1, occ.shape[1] + 1), np.int32)
integ[1:, 1:] = occ.cumsum(0).cumsum(1)
def free(x, z, rad):
    k = int(rad / cs); c0, r0 = int((x - WX0) / cs), int((z - WZ0) / cs)
    a, b, c, e = r0 - k, r0 + k + 1, c0 - k, c0 + k + 1
    if a < 0 or c < 0 or b > occ.shape[0] or e > occ.shape[1]: return False
    return integ[b, e] - integ[a, e] - integ[b, c] + integ[a, c] == 0
nd = next(l for l in landmarks if l['id'] == 'cathedral')
best = None
for dz in range(-1200, 1200, 4):
    for dx in range(-1200, 1200, 4):
        dd = math.hypot(dx, dz)
        if (best is None or dd < best[0]) and free(nd['x'] + dx, nd['z'] + dz, 26):
            best = (dd, nd['x'] + dx, nd['z'] + dz)
if not best: raise SystemExit('no clear spawn found')
best = (best[1], best[2])
landmarks.append({'id': 'nguyen_hue', 'name': 'Spawn Plaza', 'kind': 'none', 'x': round(best[0]), 'z': round(best[1]), 'hx': 0, 'hz': 0, 'h': 0, 'tint': 0, 'rot': 0})

# the plaza (and its safe zone) stays clear: the rest of the city is generated around it
plaza = [best[0], best[1], 38, 38, 0]
front_boxes = gen_buildings(src_boxes, fixed_boxes + loose_boxes + [plaza] + LM_RESERVE)
# behind the frontage: the model's remaining buildings, turned to the street, where there is room
back_boxes = fit_buildings(src_boxes, fixed_boxes + loose_boxes + [plaza] + [[r_[0], r_[1], r_[2] + 4, r_[3] + 4, r_[4]] for r_ in LM_RESERVE] + front_boxes)
buildings = fixed_boxes + loose_boxes + front_boxes + back_boxes
print('buildings total', len(buildings))

# ---------------------------------------------------------------- districts (rough polygons round the landmark clusters)
def rect(x0, z0, x1, z1): return [x0, z0, x1, z0, x1, z1, x0, z1]
districts = {
    'd1': rect(-2500, -250, -650, 1500),
    'd3': rect(-3300, -1150, -1500, -250),
    'binh_thanh': rect(-1500, -2500, 900, -800),
}
allx = [r['p'][i] for r in roads for i in range(0, len(r['p']), 2)]
allz = [r['p'][i] for r in roads for i in range(1, len(r['p']), 2)]
allx += [b_[0] - 80 for b_ in buildings] + [b_[0] + 80 for b_ in buildings]
allz += [b_[1] - 80 for b_ in buildings] + [b_[1] + 80 for b_ in buildings]
bounds = {'minX': int(min(allx)) - 40, 'maxX': int(max(allx)) + 40, 'minZ': int(min(allz)) - 40, 'maxZ': int(max(allz)) + 40}

out = {
    'origin': {'lat': 10.78485, 'lon': 106.71125},
    'scale': 1.0,
    'bounds': bounds,
    'roads': roads,
    'water': water,
    'canals': canals,
    'parks': parks,
    'districts': districts,
    'landmarks': landmarks,
    'buildings': buildings,
    'attribution': 'Map: HCM_Map_Full city model',
}
json.dump(out, open(dst, 'w'), ensure_ascii=False, separators=(',', ':'))
print('roads', len(roads), 'main', nroad, 'side', nside, 'water tris', len(water), 'canals', len(canals), 'parks', len(parks), 'landmarks', len(landmarks), 'buildings', len(buildings), 'spawn', best, bounds)
