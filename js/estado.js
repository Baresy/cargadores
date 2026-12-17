'use strict';
// =====================================================================
//  Disponibilidad en tiempo real de REVE (libre / cargando / averiado)
//  La consulta la hace la app Android (window.Android.estadoReve) con la
//  clave que el usuario pega en Ajustes. REVE permite 5 consultas por hora
//  y punto, así que cada cargador se guarda 12 minutos.
// =====================================================================
const ESTADOS = {
  AVAILABLE:  ['#22c55e', 'Libre'],
  CHARGING:   ['#f59e0b', 'Cargando'],
  BLOCKED:    ['#f59e0b', 'Bloqueado'],
  RESERVED:   ['#f59e0b', 'Reservado'],
  OUTOFORDER: ['#ef4444', 'Averiado'],
  INOPERATIVE:['#ef4444', 'Fuera de servicio'],
  PLANNED:    ['#64748b', 'En construcción'],
  REMOVED:    ['#64748b', 'Retirado'],
  UNKNOWN:    ['#64748b', 'Sin datos'],
};
const CACHE_MIN = 12;
let reveKey = store.get('reveKey', '');
const cacheEstado = store.get('cacheEstado', {});   // evse_id -> {status, t}
const pendientes = {};

(function ajustesClave(){
  const inp = document.getElementById('reveKey'), info = document.getElementById('reveKeyInfo');
  const pinta = () => {
    inp.value = reveKey;
    info.textContent = !NATIVE ? 'La disponibilidad solo funciona en la app Android.'
      : reveKey ? '✅ Clave guardada.' : 'Sin clave: no se puede consultar la disponibilidad.';
  };
  inp.onchange = () => { reveKey = inp.value.trim(); store.set('reveKey', reveKey); pinta(); };
  pinta();
})();

function puedeConsultar(){ return NATIVE && window.Android.estadoReve && reveKey; }

// Pide el estado de una lista de puntos; usa la caché si es reciente
function consultarEstados(ids){
  return new Promise(ok => {
    const ahora = Date.now(), res = {}, faltan = [];
    ids.forEach(id => {
      const c = cacheEstado[id];
      if (c && ahora - c.t < CACHE_MIN * 60000) res[id] = c; else faltan.push(id);
    });
    if (!faltan.length || !puedeConsultar()) return ok(res);
    const req = 'r' + ahora + Math.random().toString(36).slice(2, 6);
    pendientes[req] = r => {
      Object.entries(r).forEach(([id, v]) => {
        res[id] = v;
        if (v.status) cacheEstado[id] = {status: v.status, upd: v.upd, t: Date.now()};
      });
      store.set('cacheEstado', cacheEstado);
      ok(res);
    };
    window.Android.estadoReve(JSON.stringify(faltan), reveKey, req);
    setTimeout(() => { if (pendientes[req]){ delete pendientes[req]; ok(res); } }, 30000);
  });
}
window.onEstadoReve = (req, r) => { const f = pendientes[req]; if (f){ delete pendientes[req]; f(r || {}); } };

// Resumen: cuántos libres de cuántos
function resumen(ids, res){
  const sts = ids.map(id => res[id] && res[id].status).filter(Boolean);
  const errores = ids.map(id => res[id] && res[id].error).filter(e => e !== undefined);
  if (!sts.length){
    if (errores.includes(401) || errores.includes(403)) return {color:'#ef4444', txt:'Clave de REVE no válida'};
    if (errores.includes(429)) return {color:'#64748b', txt:'Límite de consultas: prueba en unos minutos'};
    const e = ids.map(id => res[id]).find(x => x && x.error !== undefined);
    if (e) return {color:'#64748b', txt:`Error REVE ${e.error || ''}: ${(e.msg || '').slice(0, 90)}`};
    return null;
  }
  const libres = sts.filter(s => s === 'AVAILABLE').length;
  const averiados = sts.filter(s => s === 'OUTOFORDER' || s === 'INOPERATIVE').length;
  if (libres) return {color:'#22c55e', txt:`${libres} de ${ids.length} libre${libres > 1 ? 's' : ''}`, libres};
  if (averiados === sts.length) return {color:'#ef4444', txt:'Todos fuera de servicio', libres:0};
  return {color:'#f59e0b', txt:'Todos ocupados', libres:0};
}

// En la ficha del cargador
window.pintaEstado = async (c) => {
  const live = document.getElementById('stLive'), puntos = document.getElementById('stPuntos');
  if (!live || !c.ev || !c.ev.length) return;
  if (!NATIVE || !window.Android.estadoReve){
    live.innerHTML = '<span class="dot"></span>Disponibilidad: solo en la app Android'; return;
  }
  if (!reveKey){
    live.innerHTML = '<span class="dot"></span>Disponibilidad: pon la clave de REVE en ⚙️'; return;
  }
  live.innerHTML = '<span class="dot"></span>Consultando disponibilidad…';
  const res = await consultarEstados(c.ev);
  if (document.getElementById('stLive') !== live) return; // se abrió otra ficha mientras tanto
  const r = resumen(c.ev, res);
  live.innerHTML = r ? `<span class="dot" style="background:${r.color}"></span><b style="color:${r.color}">${esc(r.txt)}</b>`
                     : '<span class="dot"></span>Disponibilidad: sin respuesta de REVE';
  puntos.innerHTML = c.ev.map((id, i) => {
    const s = res[id] && res[id].status, e = ESTADOS[s] || ESTADOS.UNKNOWN;
    return `<span class="tag" title="${esc(id)}"><span class="dot" style="background:${e[0]};display:inline-block;margin-right:4px"></span>P${i+1} ${esc(e[1])}</span>`;
  }).join('');
};

// En las paradas de una ruta: añade "2 de 4 libres" a cada parada
window.pintaEstadoParadas = async (paradas) => {
  if (!puedeConsultar()) return;
  const ids = [...new Set(paradas.flatMap(p => p.c.ev || []))];
  if (!ids.length) return;
  const res = await consultarEstados(ids);
  paradas.forEach((p, i) => {
    const el = document.querySelector(`[data-estado-parada="${i}"]`);
    if (!el || !p.c.ev || !p.c.ev.length) return;
    const r = resumen(p.c.ev, res);
    if (r) el.innerHTML = `<span class="tag" style="color:${r.color}"><b>● ${esc(r.txt)}</b></span>`;
  });
};

// Para el planificador: devuelve los cargadores de la ruta que están enteros fuera de servicio
const ESTADOS_MALOS = ['OUTOFORDER', 'INOPERATIVE', 'REMOVED', 'PLANNED'];
window.paradasAveriadas = async (paradas) => {
  if (!puedeConsultar()) return [];
  const ids = [...new Set(paradas.flatMap(p => p.c.ev || []))];
  if (!ids.length) return [];
  const res = await consultarEstados(ids);
  return paradas.filter(p => {
    const sts = (p.c.ev || []).map(id => res[id] && res[id].status).filter(Boolean);
    return sts.length > 0 && sts.every(st => ESTADOS_MALOS.includes(st));
  }).map(p => p.c);
};
