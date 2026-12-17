"""Tests de la app con Playwright (Chromium) y mocks.
Uso:  python tests/run_tests.py     (desde la raíz del repo)
Necesita:  pip install playwright && playwright install chromium
Simula OSRM, Nominatim, Open-Meteo y un window.Android falso. service_workers='block'
para que el service worker no se salte los mocks."""
import json, sys, threading, http.server, socketserver, functools, os
from playwright.sync_api import sync_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Silencioso(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=RAIZ, **k)
    def log_message(self, *a, **k): pass
socketserver.ThreadingTCPServer.daemon_threads = True
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), Silencioso)
PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{PORT}/index.html'
CORS = {'Access-Control-Allow-Origin': '*'}

# Ruta falsa Avilés -> Madrid en línea recta (~ 400 km) con velocidad por tramo
def ruta_falsa(a, b, vel=100):
    n = 80
    coords = [[a[0] + (b[0]-a[0])*i/n, a[1] + (b[1]-a[1])*i/n] for i in range(n+1)]
    import math
    d = 0
    for i in range(1, n+1):
        la = math.radians(coords[i][1]); d += math.hypot((coords[i][0]-coords[i-1][0])*math.cos(la), coords[i][1]-coords[i-1][1])*111.2
    return {'routes': [{'distance': d*1000, 'duration': d/vel*3600, 'geometry': {'coordinates': coords},
        'legs': [{'annotation': {'speed': [vel/3.6]*n, 'distance': [d*1000/n]*n}}]}]}

ANDROID = """
window.Android = {abrirApp(){}, appsInstaladas(){return '[]'}, version(){return '1'},
  leerBateria(){ setTimeout(()=>window.onBateriaObd(70,null),50) },
  estadoReve(ids,k,req){ const r={}; JSON.parse(ids).forEach(i=>r[i]={status:'AVAILABLE',upd:''}); setTimeout(()=>window.onEstadoReve(req,r),30) }};
"""

def mocks(ctx, temp=15):
    def h(route):
        u = route.request.url
        if '127.0.0.1' in u: return route.continue_()
        if 'nominatim' in u:
            q = u.split('q=')[1].lower()
            lat, lon = (40.4168, -3.7038) if 'madrid' in q else (43.5560, -5.9240)
            return route.fulfill(json=[{'display_name': q.title()+', España', 'lat': str(lat), 'lon': str(lon)}], headers=CORS)
        if 'router.project-osrm.org' in u:
            pts = u.split('driving/')[1].split('?')[0].split(';')
            a = [float(x) for x in pts[0].split(',')]; b = [float(x) for x in pts[1].split(',')]
            return route.fulfill(json=ruta_falsa(a, b), headers=CORS)
        if 'open-meteo' in u:
            return route.fulfill(json={'hourly': {'time': ['2026-12-18T12:00'], 'temperature_2m': [temp]}, 'current': {'temperature_2m': temp}}, headers=CORS)
        return route.abort()
    ctx.route('**/*', h)

ok = True
def check(nombre, cond, extra=''):
    global ok
    print(('  OK  ' if cond else '  FALLO ') + nombre + (' ' + str(extra) if (extra and not cond) else ''))
    if not cond: ok = False

def nueva(p, native=True, temp=15, init=''):
    b = p.chromium.launch()
    ctx = b.new_context(service_workers='block', viewport={'width': 400, 'height': 800}, locale='es-ES',
                        geolocation={'latitude': 43.556, 'longitude': -5.924}, permissions=['geolocation'])
    mocks(ctx, temp)
    if native: ctx.add_init_script(ANDROID)
    if init: ctx.add_init_script(init)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    pg.goto(URL); pg.wait_for_function("document.getElementById('count').textContent.length>3")
    return b, pg, errs

def calcular(pg, destino='Madrid'):
    pg.click('#btnRuta'); pg.wait_for_timeout(300)
    pg.fill('#rOrigen', 'Aviles'); pg.wait_for_selector('#sOrigen [data-i]'); pg.click('#sOrigen [data-i]')
    pg.fill('#rDestino', destino); pg.wait_for_selector('#sDestino [data-i]'); pg.click('#sDestino [data-i]')
    pg.click('#rCalcular'); pg.wait_for_selector('#rResultado .resumen', timeout=20000)

import importlib.util
extra = []
for f in sorted(os.listdir(os.path.join(RAIZ, 'tests'))):
    if f.startswith('test_') and f.endswith('.py'):
        spec = importlib.util.spec_from_file_location(f[:-3], os.path.join(RAIZ, 'tests', f))
        mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); extra.append(mod)

with sync_playwright() as p:
    print('Básico: carga, mapa, ajustes, ruta')
    b, pg, errs = nueva(p)
    check('hay cargadores en el contador', 'cargadores' in pg.inner_text('#count'))
    pg.click('#btnCfg'); pg.wait_for_timeout(300)
    check('ajustes abre', pg.evaluate("document.getElementById('cfg').classList.contains('open')"))
    pg.click('#cfg .close')
    calcular(pg)
    check('ruta calculada con km', 'km' in pg.inner_text('#rResultado'))
    check('sin errores JS', not errs, errs)
    b.close()
    for m in extra:
        print(m.__name__); m.run(p, nueva, calcular, check)

srv.shutdown()
print('\nTODO OK' if ok else '\nHAY FALLOS'); sys.exit(0 if ok else 1)
