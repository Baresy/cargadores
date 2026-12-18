#!/usr/bin/env python3
"""Descarga las tarifas de REVE (/connectors/tariffs) y guarda el precio de la energía (€/kWh) por cargador.

- data/tarifas_evse.json : estado, precio [mínimo, máximo] por punto (evse_id). No lo usa la app.
- data/tarifas.json      : lo que usa la app, {id_cargador: [mínimo, máximo]} (solo cargadores de chargers.json).
- Primera vez (y una vez por semana): descarga completa, 100 por página. El resto de días: solo lo cambiado (date_from).
- Si REVE corta por límite de uso (429), guarda por dónde iba y sigue en la siguiente ejecución.
- Solo se cuentan los elementos de tarifa que valen para 50 kW o más y que están vigentes hoy.
  Si hay precios distintos (por hora, por potencia…) se guarda el mínimo y el máximo.

Uso: REVE_API_KEY=... python tools/tarifas_sync.py
"""
import json, os, subprocess, sys, time, urllib.parse
from datetime import datetime, timedelta, timezone

BASE = 'https://www.mapareve.es/api/external/v1'
KEY = os.environ.get('REVE_API_KEY', '').strip()
EVSE = 'data/tarifas_evse.json'
SALIDA = 'data/tarifas.json'
AHORA = datetime.now(timezone.utc)
HOY = AHORA.strftime('%Y-%m-%d')
TMP = os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'reve_tarifas.json')


class Limite(Exception):
    pass


def pedir(params):
    url = BASE + '/connectors/tariffs?' + urllib.parse.urlencode(params)
    for intento in range(6):
        r = subprocess.run(['curl', '-sS', '-m', '180', '-o', TMP, '-w', '%{http_code}',
                            '-H', 'x-api-key: ' + KEY, '-H', 'Accept: application/json', url],
                           capture_output=True, text=True)
        code = int(r.stdout.strip() or 0)
        if code == 200:
            with open(TMP, encoding='utf-8') as f:
                return json.load(f)
        if code == 429:
            if intento >= 2:
                raise Limite()
            print('  429 (límite de uso), espero 65 s…', flush=True)
            time.sleep(65)
        elif code == 0 or code >= 500:
            print(f'  fallo {code}, reintento…', flush=True)
            time.sleep(10)
        else:
            raise RuntimeError(f'HTTP {code}')
    raise Limite()


def precio_energia(tarifas):
    """[mínimo, máximo] €/kWh vigente hoy y válido para 50 kW o más; None si no hay precio de energía."""
    precios = []
    for t in tarifas or []:
        ini, fin = t.get('start_date_time'), t.get('end_date_time')
        if (ini and ini[:10] > HOY) or (fin and fin[:10] < HOY):
            continue
        for e in t.get('elements') or []:
            r = e.get('restrictions') or {}
            if (r.get('start_date') and r['start_date'] > HOY) or (r.get('end_date') and r['end_date'] < HOY):
                continue
            if r.get('max_power') is not None and r['max_power'] < 50:
                continue
            for pc in e.get('price_components') or []:
                if pc.get('type') == 'ENERGY' and isinstance(pc.get('price'), (int, float)):
                    precios.append(round(pc['price'], 4))
    return [min(precios), max(precios)] if precios else None


def cargar(ruta, defecto):
    try:
        with open(ruta, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return defecto


def main():
    if not KEY:
        print('Sin REVE_API_KEY: no se descargan tarifas'); return
    cargadores = cargar('chargers.json', {}).get('cargadores', [])
    quiero = {e for c in cargadores for e in (c.get('ev') or [])}
    est = cargar(EVSE, {})
    precios = est.get('precios', {})
    ultima = est.get('completa_el')                      # fecha de la última descarga completa
    completa = not ultima or (AHORA - datetime.fromisoformat(ultima)).days >= 7
    pagina = est.get('pagina', 1) if est.get('en_curso') else 1
    params0 = {'limit': 100}
    if not completa:
        params0['date_from'] = (datetime.fromisoformat(est['ultima_ejecucion']) - timedelta(hours=2)).strftime('%Y-%m-%dT%H:%M:%SZ')
    if completa and pagina == 1:
        precios = {}
    print(f"Descarga {'completa' if completa else 'incremental'} desde la página {pagina}; puntos que interesan: {len(quiero)}", flush=True)
    terminado = False
    vistos = set()
    try:
        while True:
            datos = pedir(dict(params0, page=pagina))
            if not isinstance(datos, list):
                raise RuntimeError('respuesta inesperada: ' + str(type(datos)))
            for x in datos:
                ev = x.get('evse_id')
                if ev not in quiero:
                    continue
                p = precio_energia(x.get('tariffs'))
                if p is None:
                    continue
                # un punto con varios conectores: rango que abarque todos (solo dentro de esta ejecución)
                if ev in vistos:
                    p = [min(p[0], precios[ev][0]), max(p[1], precios[ev][1])]
                vistos.add(ev); precios[ev] = p
            if pagina % 50 == 0:
                print(f'  página {pagina}, {len(precios)} puntos con precio', flush=True)
            if len(datos) < 100:
                terminado = True; break
            pagina += 1
    except Limite:
        print('Límite de REVE: sigo en la próxima ejecución')
    est = {'precios': precios, 'ultima_ejecucion': AHORA.strftime('%Y-%m-%dT%H:%M:%S'),
           'completa_el': AHORA.strftime('%Y-%m-%dT%H:%M:%S') if (terminado and completa) else ultima,
           'en_curso': not terminado, 'pagina': pagina}
    os.makedirs('data', exist_ok=True)
    with open(EVSE, 'w', encoding='utf-8') as f:
        json.dump(est, f, separators=(',', ':'))
    # Precio por cargador (rango de todos sus puntos con precio)
    por_cargador = {}
    for c in cargadores:
        ps = [precios[e] for e in (c.get('ev') or []) if e in precios]
        if ps:
            por_cargador[c['id']] = [min(p[0] for p in ps), max(p[1] for p in ps)]
    with open(SALIDA, 'w', encoding='utf-8') as f:
        json.dump({'generado': AHORA.strftime('%Y-%m-%dT%H:%M:%SZ'), 'cargadores': por_cargador}, f, separators=(',', ':'), ensure_ascii=False)
    print(f'Listo: {len(precios)} puntos y {len(por_cargador)} cargadores con precio. Terminado={terminado}')


if __name__ == '__main__':
    main()
