#!/usr/bin/env python3
"""Descarga los emplazamientos de REVE (API oficial de Red Eléctrica) y los guarda en data/reve.json.

- La primera vez (y una vez por semana) hace una descarga completa, página a página (100 por página).
- El resto de días solo pide lo que ha cambiado desde la última vez (date_from).
- Si la API corta por límite de uso (429), guarda por dónde iba y sigue en la siguiente ejecución.

Uso: REVE_API_KEY=... python tools/reve_sync.py data/reve.json
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

BASE = 'https://www.mapareve.es/api/external/v1'
KEY = os.environ.get('REVE_API_KEY', '').strip()
AHORA = datetime.now(timezone.utc)


def iso(d):
    return d.strftime('%Y-%m-%dT%H:%M:%SZ')


class Limite(Exception):
    pass


def pedir(ruta, params):
    url = BASE + ruta + '?' + urllib.parse.urlencode(params)
    for intento in range(6):
        req = urllib.request.Request(url, headers={'x-api-key': KEY, 'Accept': 'application/json',
                                                   'User-Agent': 'curl/8.5.0'})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                if intento >= 2:
                    raise Limite()
                print(f'  429 (límite de uso), espero 65 s…', flush=True)
                time.sleep(65)
            elif e.code >= 500:
                time.sleep(10)
            else:
                raise
        except Exception as e:  # cortes de red
            print('  error de red:', e, flush=True)
            time.sleep(10)
    raise Limite()


def compacta(loc):
    """Se queda solo con lo que usa la app."""
    c = loc.get('coordinates') or {}
    try:
        lat, lon = float(c.get('latitude')), float(c.get('longitude'))
    except (TypeError, ValueError):
        return None
    evs = []
    for e in loc.get('evses') or []:
        kw, stds, dc = 0, set(), False
        for con in e.get('connectors') or []:
            p = con.get('max_electric_power') or 0
            try:
                p = float(p)
            except (TypeError, ValueError):
                p = 0
            kw = max(kw, p / 1000 if p > 2000 else p)
            if con.get('standard'):
                stds.add(con['standard'])
            if str(con.get('power_type', '')).startswith('DC'):
                dc = True
        evs.append([e.get('evse_id') or '', round(kw, 1), sorted(stds), dc])
    dirs = ', '.join(x for x in [loc.get('address', '').strip().rstrip(','), loc.get('city', '')] if x)
    return {
        'id': loc.get('id'), 'n': loc.get('name') or '', 'o': (loc.get('cpo_name') or '').strip(),
        'lat': round(lat, 6), 'lon': round(lon, 6), 'dir': dirs[:200], 'ev': evs,
        'upd': loc.get('last_updated'),
    }


def descargar(params_extra, desde_pagina, destino, estado, clave_progreso):
    pagina = desde_pagina
    while True:
        datos = pedir('/locations', dict(params_extra, limit=100, page=pagina))
        if not isinstance(datos, list):
            print('Respuesta inesperada:', str(datos)[:300])
            break
        for loc in datos:
            c = compacta(loc)
            if c and c['id']:
                destino[c['id']] = c
        print(f'  página {pagina}: {len(datos)} emplazamientos (total {len(destino)})', flush=True)
        if len(datos) < 100:
            return True
        pagina += 1
        estado[clave_progreso] = pagina
        time.sleep(1.2)
    return True


def main():
    if not KEY:
        sys.exit('Falta REVE_API_KEY')
    ruta = sys.argv[1]
    try:
        estado = json.load(open(ruta, encoding='utf-8'))
    except (FileNotFoundError, json.JSONDecodeError):
        estado = {}
    locs = estado.get('loc', {})
    completo = estado.get('sync_completo')
    necesita_completa = not completo or AHORA - datetime.fromisoformat(completo.replace('Z', '+00:00')) > timedelta(days=7)
    inicio_ejecucion = AHORA

    try:
        if necesita_completa or estado.get('parcial') is not None:
            print('Descarga completa de REVE…')
            parcial = estado.get('parcial') or {}
            desde = estado.get('pagina_parcial', 1)
            estado['parcial'] = parcial
            descargar({}, desde, parcial, estado, 'pagina_parcial')
            locs = parcial
            estado['sync_completo'] = iso(inicio_ejecucion)
            estado['ultimo_sync'] = iso(inicio_ejecucion)
            estado.pop('parcial', None)
            estado.pop('pagina_parcial', None)
        else:
            desde_fecha = datetime.fromisoformat(estado['ultimo_sync'].replace('Z', '+00:00')) - timedelta(hours=2)
            print('Cambios desde', iso(desde_fecha))
            cambios = {}
            descargar({'date_from': iso(desde_fecha)}, 1, cambios, {}, 'x')
            locs.update(cambios)
            estado['ultimo_sync'] = iso(inicio_ejecucion)
            print('Actualizados:', len(cambios))
    except Limite:
        print('Límite de uso de REVE alcanzado: se continúa en la próxima ejecución.')
    except Exception as e:  # cualquier otro fallo: se guarda lo que haya y la app sigue con lo anterior
        print('ERROR descargando REVE:', e)

    estado['loc'] = locs
    with open(ruta, 'w', encoding='utf-8') as f:
        json.dump(estado, f, ensure_ascii=False, separators=(',', ':'))
    print('Emplazamientos REVE guardados:', len(locs))


if __name__ == '__main__':
    main()
