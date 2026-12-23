"""Download the open data the village is built from into BUILD/data (about 1.2 GB). Files that are already there are kept.
All of it is (c) swisstopo open government data: swissALTI3D, swissSURFACE3D raster, SWISSIMAGE, swissBUILDINGS3D, swissTLM3D, DHM25."""
import glob, json, os, pickle, urllib.request as u, zipfile
from concurrent.futures import ThreadPoolExecutor
import fiona, numpy as np
from common import *

STAC = 'https://data.geo.admin.ch/api/stac/v1/collections/'; IDENT = 'https://api3.geo.admin.ch/rest/services/api/MapServer/identify'
NEAR, WIDE = '8.537,47.314,8.556,47.329', '8.53,47.295,8.60,47.34'          # the ride itself / the basin around it


def get(url): return json.load(u.urlopen(url, timeout=60))
def latest(c, bbox, suffix):
    """Address of the newest file for each map tile."""
    url, best = f'{STAC}{c}/items?limit=100&bbox={bbox}', {}
    while url:
        d = get(url); url = next((l['href'] for l in d['links'] if l['rel'] == 'next'), None)
        for i in d['features']:
            for k, a in i['assets'].items():
                if k.endswith(suffix): t = i['id'].split('_')[-1]; best[t] = max(best.get(t, ('',)), (i['id'], a['href']))
    return [h for _, h in best.values()]


def save(url):
    p = f'{DATA}/{os.path.basename(url)}'
    if not os.path.exists(p): u.urlretrieve(url, p + '.part'); os.replace(p + '.part', p)
    return p


def lines(layer, out):
    """swissTLM3D lines through the identify service, asked for cell by cell."""
    if os.path.exists(f'{DATA}/{out}'): return
    def cell(c):
        e, n = c; o = []
        while True:
            r = get(f'{IDENT}?geometryType=esriGeometryEnvelope&geometry={e},{n},{e + 250},{n + 250}&imageDisplay=0,0,0&mapExtent=0,0,0,0&tolerance=0&sr=2056&geometryFormat=geojson&returnGeometry=true&layers=all:{layer}&limit=200&offset={len(o)}')['results']; o += r
            if len(r) < 200: return o
    with ThreadPoolExecutor(8) as P: A = {x['id']: x for r in P.map(cell, [(e, n) for e in range(2682800, 2684800, 250) for n in range(1240500, 1243250, 250)]) for x in r}
    json.dump(list(A.values()), open(f'{DATA}/{out}', 'w')); print(layer, len(A))


def buildings(gdbs):
    """Walls, roofs and floors of each building near the route, in the local frame."""
    out = {}
    for g in sorted(gdbs):
        for l in ('Wall', 'Roof', 'Roof_solid', 'Floor'):
            with fiona.open(g, layer=l) as f:
                for x in f:
                    p, c = x['properties'], x['geometry']['coordinates']; q = c[0][0][0]
                    if not (2682900 < q[0] < 2685200 and 1240700 < q[1] < 1242800): continue
                    b = out.setdefault(p['GEBAEUDEEINHEIT'], dict(art=p['OBJEKTART'], name=p['NAME_KOMPLETT'], nutz=p['GEBAEUDE_NUTZUNG'], egid=p['EGID'])); b.setdefault(l, []).extend([np.array(r) - ORG for r in poly] for poly in c)
    pickle.dump(out, open(f'{DATA}/bld.pkl', 'wb')); print('buildings', len(out))


if __name__ == '__main__':
    os.makedirs(DATA, exist_ok=True); os.makedirs(GEO, exist_ok=True); a, s, i = 'ch.swisstopo.swissalti3d', 'ch.swisstopo.swisssurface3d-raster', 'ch.swisstopo.swissimage-dop10'
    todo = latest(a, NEAR, '_0.5_2056_5728.tif') + latest(s, NEAR, '_0.5_2056_5728.tif') + latest(i, NEAR, '_0.1_2056.tif') + latest(a, WIDE, '_2_2056_5728.tif') + latest(i, WIDE, '_2_2056.tif')
    todo += [f'https://data.geo.admin.ch/ch.swisstopo.swissbuildings3d_3_0/swissbuildings3d_3_0_2025_{t}/swissbuildings3d_3_0_2025_{t}_2056_5728.gdb.zip' for t in ('1091-43', '1111-21')] + ['https://cms.geo.admin.ch/ogd/topography/DHM25_MM_ASCII_GRID.zip']
    print(len(todo), 'files')
    with ThreadPoolExecutor(10) as P: files = list(P.map(save, todo))
    for z, d in [(f, 'gdb') for f in files if f.endswith('.gdb.zip')] + [(files[-1], 'dhm')]:
        with zipfile.ZipFile(z) as f:
            if not all(os.path.exists(f'{DATA}/{d}/{n}') for n in f.namelist()): f.extractall(f'{DATA}/{d}')
    lines('ch.swisstopo.swisstlm3d-strassen', 'roads.json'); lines('ch.swisstopo.swisstlm3d-eisenbahnnetz', 'ch.swisstopo.swisstlm3d-eisenbahnnetz.json')
    if not os.path.exists(f'{DATA}/bld.pkl'): buildings(glob.glob(f'{DATA}/gdb/**/*.gdb', recursive=True))
