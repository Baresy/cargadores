'use strict';
// =====================================================================
//  Estado en el propio mapa: los cargadores más cercanos se marcan con un
//  aro de color (🟢 hay algún punto libre, 🟠 todos ocupados, 🔴 todos
//  averiados) sin tener que abrirlos uno a uno.
//  Límite de REVE: 5 consultas por hora y punto → como mucho 8 cargadores,
//  6 puntos por cargador (40 por consulta) y la caché de 12 min de estado.js.
//  Solo funciona en la APK (la API de REVE no admite llamadas desde la web).
// =====================================================================
const CERCA_MAX = 8;            // cargadores cercanos que se consultan
const CERCA_RADIO_KM = 25;      // más lejos de esto no se consulta
const CERCA_PUNTOS = 6;         // puntos por cargador como máximo
const CERCA_REPETIR_MIN = 12;   // cada cuánto se refresca (igual que la caché)
const COLOR_CERCA = {libre: '#22c55e', ocupado: '#f59e0b', averiado: '#ef4444', nada: '#64748b'};

let capaCerca = null, ultimaCerca = null, posCerca = null, cercaEnCurso = false;

function estadoDe(c, res){
  const sts = (c.ev || []).slice(0, CERCA_PUNTOS).map(id => res[id] && res[id].status).filter(Boolean);
  if (!sts.length) return null;
  const libres = sts.filter(s => s === 'AVAILABLE').length;
  if (libres) return {tipo: 'libre', libres, total: sts.length};
  if (sts.every(s => ESTADOS_MALOS.includes(s))) return {tipo: 'averiado', libres: 0, total: sts.length};
  return {tipo: 'ocupado', libres: 0, total: sts.length};
}

function iconoCerca(e){
  const col = COLOR_CERCA[e.tipo];
  const txt = e.tipo === 'libre' ? e.libres : e.tipo === 'averiado' ? '✕' : '•';
  return L.divIcon({className: '', iconSize: [28, 28], iconAnchor: [14, 14],
    html: `<div class="aroCerca" style="border-color:${col};color:${col}">${txt}</div>`});
}

// Los cargadores más cercanos con datos de REVE que cumplen el filtro de potencia
function masCercanos(pos){
  if (!DATA) return [];
  return DATA.cargadores
    .filter(c => c.kw >= minKw && c.ev && c.ev.length)
    .map(c => ({c, d: km(pos, [c.lat, c.lon])}))
    .filter(x => x.d <= CERCA_RADIO_KM)
    .sort((a, b) => a.d - b.d)
    .slice(0, CERCA_MAX)
    .map(x => x.c);
}

async function actualizarCerca(forzar){
  if (!myPos || !DATA || !puedeConsultar() || cercaEnCurso) return;
  const movido = !posCerca || km(posCerca, myPos) > 1.5;
  const caducado = !ultimaCerca || Date.now() - ultimaCerca > CERCA_REPETIR_MIN * 60000;
  if (!forzar && !movido && !caducado) return;
  const lista = masCercanos(myPos);
  if (!lista.length) return;
  cercaEnCurso = true;
  try {
    const ids = lista.flatMap(c => c.ev.slice(0, CERCA_PUNTOS));
    const res = await consultarEstados(ids);
    if (capaCerca) map.removeLayer(capaCerca);
    capaCerca = L.layerGroup().addTo(map);
    let conLibres = 0;
    lista.forEach(c => {
      const e = estadoDe(c, res);
      if (!e) return;
      if (e.tipo === 'libre') conLibres++;
      L.marker([c.lat, c.lon], {icon: iconoCerca(e), zIndexOffset: 2000})
        .on('click', () => openCharger(c)).addTo(capaCerca);
    });
    ultimaCerca = Date.now(); posCerca = myPos.slice();
    const info = document.getElementById('cercaInfo');
    if (info) info.textContent = `🟢 ${conLibres} de ${lista.length} cercanos con sitio libre`;
  } finally {
    cercaEnCurso = false;
  }
}
window.actualizarCerca = actualizarCerca;

// Texto bajo el contador ("🟢 3 de 8 cercanos con sitio libre")
(function(){
  const count = document.getElementById('count');
  if (count && !document.getElementById('cercaInfo')){
    count.insertAdjacentHTML('afterend', '<div class="count" id="cercaInfo" style="bottom:calc(env(safe-area-inset-bottom) + 34px)"></div>');
  }
})();

// Al arrancar: si se puede consultar, pedir la ubicación sin molestar y marcar los cercanos
let cercaArrancado = false;
setInterval(() => {
  if (!DATA || !puedeConsultar()) return;
  if (!cercaArrancado){
    cercaArrancado = true;
    // Seguir la posición (sin GPS de alta precisión, para gastar poca batería): al moverse el taxi se refresca
    if (navigator.geolocation){
      navigator.geolocation.watchPosition(p => {
        myPos = [p.coords.latitude, p.coords.longitude];
      }, () => {}, {enableHighAccuracy: false, timeout: 20000, maximumAge: 60000});
    }
    // Al cambiar el filtro de potencia, volver a elegir los cercanos
    document.querySelectorAll('#chips .chip').forEach(b => b.addEventListener('click', () => setTimeout(() => actualizarCerca(true), 50)));
  }
  if (document.visibilityState === 'visible') actualizarCerca(false); // se mueve el taxi o pasan 12 min
}, 5000);
