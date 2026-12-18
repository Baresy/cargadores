import json, os
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def run(p, nueva, calcular, check):
    datos = json.load(open(os.path.join(RAIZ, 'chargers.json'), encoding='utf-8'))['cargadores']
    eran = next(c for c in datos if 'eranovum' in c['o'].lower())
    rep = next(c for c in datos if 'repsol' in c['o'].lower())
    otro = next(c for c in datos if c.get('ev') and not any(x in c['o'].lower() for x in ['repsol','eranovum','endesa','tesla','plenoil','naturgy','fenie','bonpreu','maksu','zero','punto','charging','b:sm']))
    tarifas = {'generado': 'x', 'cargadores': {otro['id']: [0.35, 0.45]}}
    b, pg, errs = nueva(p, tarifas=tarifas)
    # Horario de noche por defecto 23:00-07:00
    esn = lambda h, m: pg.evaluate(f"esNoche(new Date(2026,11,18,{h},{m}))")
    check('23:00 es noche', esn(23, 0)); check('06:59 es noche', esn(6, 59))
    check('07:00 es día', not esn(7, 0)); check('12:00 es día', not esn(12, 0)); check('22:59 es día', not esn(22, 59))
    # Precio propio Eranovum día/noche
    pr = lambda c, h: pg.evaluate("([c,h]) => infoPrecio(c, new Date(2026,11,18,h,0))", [c, h])
    check('Eranovum noche 0,25', abs(pr(eran, 2)['eur'] - 0.25) < 1e-9, pr(eran, 2))
    check('Eranovum día 0,30', abs(pr(eran, 13)['eur'] - 0.30) < 1e-9, pr(eran, 13))
    # Electroverse y exclusiones
    check('Repsol: no se puede pagar', not pg.evaluate("puedePagar(arguments[0])", rep) if False else not pg.evaluate("c => puedePagar(c)", rep))
    check('otro operador: Electroverse sí', pg.evaluate("c => puedePagar(c)", otro))
    check('tarifa REVE en rango', '0,35–0,45' in pr(otro, 12)['txt'], pr(otro, 12))
    check('app de pago Eranovum', 'Eranovum' in pg.evaluate("c => appPago(c).nombre", eran))
    check('app de pago Electroverse', pg.evaluate("c => appPago(c).nombre", otro) == 'Electroverse')
    # Ficha
    pg.evaluate("c => openCharger(c)", otro); pg.wait_for_timeout(200)
    check('ficha muestra precio', '0,35–0,45' in pg.inner_text('#precioTag'), pg.inner_text('#precioTag'))
    pg.evaluate("c => openCharger(c)", eran); pg.wait_for_timeout(200)
    check('ficha Eranovum precio propio', 'tu cuenta Eranovum' in pg.inner_text('#precioTag'))
    # Ajustes: cuenta propia y horario editables y guardados
    pg.click('#btnCfg'); pg.wait_for_timeout(200)
    check('Ajustes muestra Eranovum 0,3', pg.input_value('#cuentasList input[data-f="dia"]') in ('0.3', '0.30'))
    pg.fill('#nocheIni', '22:30'); pg.dispatch_event('#nocheIni', 'change')
    pg.fill('#cuentasList input[data-f="noche"]', '0.2'); pg.dispatch_event('#cuentasList input[data-f="noche"]', 'change')
    pg.reload(); pg.wait_for_function("document.getElementById('count').textContent.length>3")
    check('horario guardado', pg.evaluate("pagos.nocheIni") == '22:30')
    check('22:45 ya es noche', pg.evaluate("esNoche(new Date(2026,11,18,22,45))"))
    check('precio de noche guardado 0,20', abs(pg.evaluate("c => infoPrecio(c, new Date(2026,11,18,23,0)).eur", eran) - 0.2) < 1e-9)
    # Ruta con precios
    calcular(pg)
    t = pg.inner_text('#rResultado')
    check('la ruta propone paradas y coste', 'Coste estimado' in t and 'No encuentro' not in t, t[:300])
    check('sin errores JS', not errs, errs)
    b.close()
    # Electroverse apagado: no se puede pagar en otros operadores
    b, pg, errs = nueva(p)
    pg.evaluate("pagos.electroverse = false")
    check('sin Electroverse no se paga en otros', not pg.evaluate("c => puedePagar(c)", otro))
    b.close()
    # Modo barato: calcula sin errores
    b, pg, errs = nueva(p, tarifas=tarifas)
    pg.click('#btnRuta'); pg.select_option('#rPrio', 'barato'); calcular(pg)
    check('modo barato calcula', 'km' in pg.inner_text('#rResultado') and not errs, errs)
    b.close()
