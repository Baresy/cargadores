#!/usr/bin/env python3
"""Junta REVE (principal) y DGT (respaldo) en chargers.json para la app.

Uso: python tools/build.py data/reve.json dgt.json chargers.json [potencia_minima_kW]
"""
import json
import math
import sys
from datetime import datetime, timezone

NOMBRES_CON = {
    'IEC_62196_T2_COMBO': 'CCS2', 'CHADEMO': 'CHAdeMO', 'IEC_62196_T2': 'Tipo 2',
    'IEC_62196_T1_COMBO': 'CCS1', 'TESLA_S': 'Tesla', 'TESLA_R': 'Tesla', 'GBT_DC': 'GB/T',
    'DOMESTIC_F': 'Schuko', 'IEC_62196_T3A': 'Tipo 3A', 'IEC_62196_T3C': 'Tipo 3C',
}


def dist_m(a, b):
    R = 6371000
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def main():
    reve_path, dgt_path, out_path = sys.argv[1:4]
    min_kw = float(sys.argv[4]) if len(sys.argv) > 4 else 50
    try:
        reve = json.load(open(reve_path, encoding='utf-8')).get('loc', {})
    except FileNotFoundError:
        reve = {}
    try:
        dgt = json.load(open(dgt_path, encoding='utf-8'))
    except FileNotFoundError:
        dgt = {'cargadores': [], 'total_emplazamientos': 0}

    out = []
    rejilla = {}  # para buscar rápido emplazamientos REVE cercanos

    def celda(lat, lon):
        return (round(lat * 200), round(lon * 200))  # ~550 m

    for loc in reve.values():
        rapidos = [e for e in loc['ev'] if e[1] >= min_kw]
        if not rapidos:
            continue
        con = {}
        for _, kw, stds, _dc in rapidos:
            for s in stds:
                nombre = NOMBRES_CON.get(s, s)
                con[nombre] = max(con.get(nombre, 0), kw)
        c = {
            'id': loc['id'], 'n': loc['n'], 'o': loc['o'], 'lat': loc['lat'], 'lon': loc['lon'],
            'kw': round(max(e[1] for e in rapidos), 1), 'pts': len(rapidos), 'con': con,
            'dir': loc['dir'], 'ev': [e[0] for e in rapidos if e[0]], 'src': 'reve',
        }
        out.append(c)
        rejilla.setdefault(celda(c['lat'], c['lon']), []).append((c['lat'], c['lon'], c['kw']))

    n_reve = len(out)
    n_dgt = 0
    for c in dgt.get('cargadores', []):
        cerca = False
        cy, cx = celda(c['lat'], c['lon'])
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for (la, lo, _kw) in rejilla.get((cy + dy, cx + dx), []):
                    if dist_m((c['lat'], c['lon']), (la, lo)) < 120:
                        cerca = True
                        break
        if not cerca:
            c = dict(c, src='dgt')
            out.append(c)
            n_dgt += 1

    data = {
        'generado': datetime.now(timezone.utc).isoformat(timespec='minutes'),
        'fuente': 'REVE (Red Eléctrica) + DGT/MITERD',
        'min_kw': int(min_kw) if float(min_kw).is_integer() else min_kw,
        'total_emplazamientos': len(reve) + dgt.get('total_emplazamientos', 0),
        'cargadores': out,
    }
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print(f'Cargadores de {min_kw} kW o más: {len(out)}  (REVE {n_reve} + solo en DGT {n_dgt})')


if __name__ == '__main__':
    main()
