def run(p, nueva, calcular, check):
    # 15 °C, ruta a 100 km/h: solo recargo de autovía (+20 %) -> 17,5 * 1,2 = 21,0
    b, pg, errs = nueva(p, temp=15); calcular(pg)
    t = pg.inner_text('#rConsInfo')
    check('autovía detectada: 21,0 kWh/100 km', '21,0 kWh/100 km' in t and 'autovía' in t, t)
    check('el resultado muestra el consumo usado', 'Consumo usado: 21,0' in pg.inner_text('#rResultado'))
    check('sin errores JS', not errs, errs); b.close()
    # 2 °C: frío +20 % y autovía +20 % -> 24,5
    b, pg, errs = nueva(p, temp=2); calcular(pg)
    t = pg.inner_text('#rConsInfo')
    check('frío detectado: 24,5', '24,5 kWh/100 km' in t and 'frío' in t, t); b.close()
    # 35 °C: calor +10 % + autovía +20 % -> 22,8
    b, pg, errs = nueva(p, temp=35); calcular(pg)
    t = pg.inner_text('#rConsInfo')
    check('calor detectado: 22,75', ('22,8 kWh/100 km' in t or '22,7 kWh/100 km' in t) and 'calor' in t, t); b.close()
    # Forzar: autovía No y frío Sí con 15 °C -> 17,5*1,2 = 21,0 (solo frío)
    b, pg, errs = nueva(p, temp=15)
    pg.click('#btnRuta'); pg.select_option('#rModoAutovia', 'no'); pg.select_option('#rModoFrio', 'si')
    calcular(pg)
    t = pg.inner_text('#rConsInfo')
    check('forzado: solo frío 21,0', '21,0 kWh/100 km' in t and 'frío' in t and 'autovía' not in t.split('detectado')[0], t)
    # Editar factores a mano y que se guarden
    pg.click('#btnRuta'); pg.wait_for_timeout(400); pg.click('#ruta details summary'); pg.fill('#fFrio', '30'); pg.dispatch_event('#fFrio', 'change')
    pg.reload(); pg.wait_for_function("document.getElementById('count').textContent.length>3")
    pg.click('#btnRuta')
    check('factor editado se guarda', pg.input_value('#fFrio') == '30', pg.input_value('#fFrio'))
    check('forzado se guarda', pg.input_value('#rModoFrio') == 'si')
    check('sin errores JS', not errs, errs); b.close()
