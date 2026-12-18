"""Estado en el mapa (js/cerca.js): aros de color en los cargadores más cercanos."""

CLAVE = "localStorage.setItem('reveKey', JSON.stringify('CLAVE-TEST'));"

def con_estado(estado):
    # window.Android falso que devuelve el mismo estado para todos los puntos y cuenta las consultas
    return CLAVE + """
window.__llamadas = [];
const _orig = window.Android;
window.Android = Object.assign({}, _orig, {estadoReve(ids,k,req){
  const a = JSON.parse(ids); window.__llamadas.push(a.length);
  const r = {}; a.forEach(i => r[i] = {status: '%s', upd: ''});
  setTimeout(() => window.onEstadoReve(req, r), 30); }});
""" % estado

def run(p, nueva, calcular, check):
    # Con clave y APK: aparecen aros verdes en los cercanos
    b, pg, errs = nueva(p, init=con_estado('AVAILABLE'))
    pg.wait_for_selector('.aroCerca', timeout=15000)
    n = pg.locator('.aroCerca').count()
    check('aros en los cercanos (1 a 8)', 1 <= n <= 8, n)
    check('aro verde con nº de libres', pg.evaluate("[...document.querySelectorAll('.aroCerca')].every(e => /^\\d+$/.test(e.textContent))"))
    check('texto de cercanos con sitio libre', 'cercanos con sitio libre' in pg.inner_text('#cercaInfo'), pg.inner_text('#cercaInfo'))
    llamadas = pg.evaluate("window.__llamadas")
    check('como mucho 40 puntos por consulta', llamadas and max(llamadas) <= 40, llamadas)
    # Pulsar un aro abre la ficha
    pg.evaluate("capaCerca.getLayers()[0].fire('click')"); pg.wait_for_timeout(300)
    check('al pulsar el aro se abre la ficha', pg.evaluate("document.getElementById('sheet').classList.contains('open')"))
    # Refresco inmediato usa la caché (no vuelve a consultar)
    antes = len(pg.evaluate("window.__llamadas"))
    pg.evaluate("actualizarCerca(true)"); pg.wait_for_timeout(400)
    check('caché: no repite la consulta', len(pg.evaluate("window.__llamadas")) == antes, pg.evaluate("window.__llamadas"))
    check('sin errores JS', not errs, errs)
    b.close()

    # Todos ocupados → aro naranja; todos averiados → aro rojo con ✕
    for estado, color, txt in [('CHARGING', 'rgb(245, 158, 11)', '•'), ('OUTOFORDER', 'rgb(239, 68, 68)', '✕')]:
        b, pg, errs = nueva(p, init=con_estado(estado))
        pg.wait_for_selector('.aroCerca', timeout=15000)
        e = pg.locator('.aroCerca').first
        check(f'{estado}: color', e.evaluate("e => getComputedStyle(e).borderColor") == color, e.evaluate("e => getComputedStyle(e).borderColor"))
        check(f'{estado}: símbolo {txt}', e.inner_text() == txt, e.inner_text())
        check(f'{estado}: sin errores JS', not errs, errs)
        b.close()

    # Sin clave de REVE o sin APK: no consulta nada y no da errores
    for nombre, kw in [('sin clave', dict()), ('sin APK', dict(native=False, init=CLAVE))]:
        b, pg, errs = nueva(p, **kw)
        pg.wait_for_timeout(6500)
        check(f'{nombre}: sin aros', pg.locator('.aroCerca').count() == 0)
        check(f'{nombre}: sin errores JS', not errs, errs)
        b.close()
