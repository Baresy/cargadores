#!/usr/bin/env python3
"""Convierte el XML DATEX II de la DGT (puntos de recarga) en chargers.json.

Uso:  python tools/convert.py electrolineras.xml chargers.json [potencia_minima_kW]

Solo usa la librería estándar. Lee el XML sin depender de los namespaces,
buscando las etiquetas por su nombre (energyInfrastructureSite, latitude,
longitude, maxPowerAtSocket, connectorType, operator...).
"""
import json
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timezone


def local(tag):
    return tag.rsplit('}', 1)[-1] if isinstance(tag, str) else ''


def first(el, name):
    for e in el.iter():
        if local(e.tag) == name:
            return e
    return None


def all_named(el, name):
    return [e for e in el.iter() if local(e.tag) == name]


def text_values(el):
    """Textos de un bloque multilingüe DATEX (values/value) o texto directo."""
    if el is None:
        return []
    vals = [v.text.strip() for v in all_named(el, 'value') if v.text and v.text.strip()]
    if not vals and el.text and el.text.strip():
        vals = [el.text.strip()]
    return vals


def num(s):
    try:
        return float(str(s).replace(',', '.'))
    except (TypeError, ValueError):
        return None


def operator_name(site):
    for tag in ('operator', 'owner', 'energyProvider'):
        op = first(site, tag)
        if op is None:
            continue
        for cand in ('name', 'organisationName', 'publicName'):
            n = first(op, cand)
            v = text_values(n)
            if v:
                return v[0]
        v = text_values(op)
        if v:
            return v[0]
    return 'Desconocido'


def site_name(site):
    for child in site:
        if local(child.tag) == 'name':
            v = text_values(child)
            if v:
                return v[0]
    v = text_values(first(site, 'name'))
    return v[0] if v else ''


def address(site):
    parts = []
    for tag in ('addressLine', 'street', 'postcode', 'city', 'municipality', 'province'):
        for e in all_named(site, tag):
            for v in text_values(e):
                if v not in parts:
                    parts.append(v)
    txt = ', '.join(parts)
    out = []
    for seg in txt.split(', '):
        if seg.startswith(('Comunidad Autónoma', 'Principado de', 'Región de', 'Comunitat', 'Comunidad de', 'Comunidad Foral')):
            continue
        for lab in ('Dirección: ', 'Municipio: ', 'Provincia: ', 'Código postal: '):
            if seg.startswith(lab):
                seg = seg[len(lab):]
        if seg and seg not in out:
            out.append(seg)
    return ', '.join(out)[:200]


def coords(site):
    lat = first(site, 'latitude')
    lon = first(site, 'longitude')
    if lat is None or lon is None:
        return None
    la, lo = num(lat.text), num(lon.text)
    if la is None or lo is None:
        return None
    return round(la, 6), round(lo, 6)


POWER_TAGS = ('maxPowerAtSocket', 'availableChargingPower', 'maximumPower', 'maxPower', 'power')


def parse_site(site):
    c = coords(site)
    if not c:
        return None
    powers, connectors = [], {}
    points = all_named(site, 'refillPoint') or all_named(site, 'electricChargingPoint')
    for conn in all_named(site, 'connector') or [site]:
        p = None
        for tag in POWER_TAGS:
            e = first(conn, tag)
            if e is not None and num(e.text) is not None:
                p = num(e.text)
                break
        ctype = first(conn, 'connectorType')
        ct = ctype.text.strip() if ctype is not None and ctype.text else None
        if p is not None:
            powers.append(p)
        if ct:
            connectors[ct] = max(connectors.get(ct, 0), p or 0)
    if not powers:
        for tag in POWER_TAGS:
            powers += [num(e.text) for e in all_named(site, tag) if num(e.text) is not None]
    if not powers:
        return None
    mx = max(powers)
    # DATEX puede venir en W o en kW: si sale un número enorme, son vatios.
    if mx > 2000:
        mx /= 1000
        connectors = {k: (v / 1000 if v > 2000 else v) for k, v in connectors.items()}
    return {
        'id': site.get('id') or '',
        'n': site_name(site),
        'o': operator_name(site),
        'lat': c[0],
        'lon': c[1],
        'kw': round(mx, 1),
        'pts': len(points) or None,
        'con': {k: round(v, 1) for k, v in connectors.items()},
        'dir': address(site),
    }


def main():
    src, dst = sys.argv[1], sys.argv[2]
    min_kw = float(sys.argv[3]) if len(sys.argv) > 3 else 50
    min_kw = int(min_kw) if min_kw.is_integer() else min_kw
    out, total = [], 0
    for _, el in ET.iterparse(src, events=('end',)):
        if local(el.tag) == 'energyInfrastructureSite':
            total += 1
            s = parse_site(el)
            if s and s['kw'] >= min_kw:
                out.append(s)
            el.clear()
    if total == 0:
        sys.exit('ERROR: no encontré ningún energyInfrastructureSite en el XML. ¿Ha cambiado el formato?')
    if not out:
        sys.exit(f'ERROR: leí {total} emplazamientos pero ninguno de {min_kw} kW o más. Revisar potencias.')
    data = {
        'generado': datetime.now(timezone.utc).isoformat(timespec='minutes'),
        'fuente': 'DGT - Punto de Acceso Nacional (MITERD), DATEX II',
        'min_kw': min_kw,
        'total_emplazamientos': total,
        'cargadores': out,
    }
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    ops = {}
    for s in out:
        ops[s['o']] = ops.get(s['o'], 0) + 1
    print(f'Emplazamientos leídos: {total} | de {min_kw} kW o más: {len(out)}')
    for o, n in sorted(ops.items(), key=lambda x: -x[1])[:25]:
        print(f'  {n:5d}  {o}')


if __name__ == '__main__':
    main()
