'use strict';
// Mapa, ficha del cargador, filtros y ubicación
// ---------- Mapa ----------
const map = L.map('map', {zoomControl:false, preferCanvas:true}).setView([43.5, -5.9], 9); // Asturias
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '© OpenStreetMap · Datos: DGT/MITERD'
}).addTo(map);
const cluster = L.markerClusterGroup({showCoverageOnHover:false, maxClusterRadius:45, disableClusteringAtZoom:13});
map.addLayer(cluster);

const colorKw = kw => kw >= 150 ? 'var(--p150)' : kw >= 100 ? 'var(--p100)' : 'var(--p50)';
const iconCache = {};
function iconFor(kw){
  const c = colorKw(kw);
  return iconCache[c] || (iconCache[c] = L.divIcon({className:'', html:`<div class="pin" style="background:${c}"></div>`, iconSize:[16,16]}));
}

let DATA = null;
function render(){
  cluster.clearLayers();
  if (!DATA) return;
  const list = DATA.cargadores.filter(c => c.kw >= minKw);
  cluster.addLayers(list.map(c => L.marker([c.lat, c.lon], {icon: iconFor(c.kw)}).on('click', () => openCharger(c))));
  document.getElementById('count').textContent = list.length + ' cargadores · ' + minKw + ' kW o más';
}

function km(a, b){
  const R = 6371, t = x => x*Math.PI/180;
  const dLa = t(b[0]-a[0]), dLo = t(b[1]-a[1]);
  const h = Math.sin(dLa/2)**2 + Math.cos(t(a[0]))*Math.cos(t(b[0]))*Math.sin(dLo/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));

// Nombre legible de los conectores DATEX
const CON = {iec62196T2COMBO:'CCS2', iec62196T2:'Tipo 2', chademo:'CHAdeMO', iec62196T1COMBO:'CCS1', teslaS:'Tesla', iec62196T3A:'Tipo 3A', iec62196T3C:'Tipo 3C', domesticF:'Schuko'};

function openCharger(c){
  const a = appPago(c), pr = infoPrecio(c);
  const cons = Object.entries(c.con||{}).map(([k,v]) => `<span class="tag">${esc(CON[k]||k)}${v?' · '+v+' kW':''}</span>`).join('');
  const dist = myPos ? ` · a ${km(myPos,[c.lat,c.lon]).toFixed(1)} km` : '';
  // Estado: el JSON aún no trae disponibilidad; preparado para cuando la tenga (c.st)
  const st = c.ev && c.ev.length ? ['#64748b', 'Disponibilidad: —'] : ['#64748b', 'Disponibilidad: sin datos (solo DGT)'];
  document.getElementById('sheetBody').innerHTML = `
    <h2>${esFav(c.o) ? '⭐ ' : ''}${esc(c.n || c.o)}</h2>
    <div class="muted">${esc(c.o)}${dist}</div>
    <div class="row" style="align-items:center">
      <span class="kw" style="color:${colorKw(c.kw)}">${c.kw} kW</span>
      ${c.pts ? `<span class="tag">${c.pts} puntos</span>` : ''}
      <span class="status" id="stLive"><span class="dot" style="background:${st[0]}"></span>${st[1]}</span>
    </div>
    <div class="row" id="stPuntos" style="margin-top:0"></div>
    <div class="row" style="margin-top:0"><span class="tag" id="precioTag" style="${pr.fuente === null && !pr.pago ? 'color:#fbbf24' : ''}">💶 ${esc(pr.txt)}</span></div>
    ${cons ? `<div class="row">${cons}</div>` : ''}
    ${c.dir ? `<div class="muted">${esc(c.dir)}</div>` : ''}
    <div class="actions">
      <a class="act main" id="openApp" href="${esc(appLink(a))}">Abrir ${esc(a ? a.nombre : 'app')}</a>
      <div class="two">
        <a class="act sec" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}">🧭 Cómo llegar</a>
        <a class="act sec" target="_blank" rel="noopener" href="https://www.mapareve.es/mapa-puntos-recarga">Ver en REVE</a>
      </div>
      <div class="two">
        <button class="act sec" id="favBtn">${esFav(c.o) ? '⭐ Quitar de favoritos' : '☆ Operador favorito'}</button>
        <button class="act sec" id="chgApp">Cambiar app</button>
      </div>
    </div>`;
  document.getElementById('chgApp').onclick = () => { openCfg(c.o); };
  document.getElementById('favBtn').onclick = () => { toggleFav(c.o); openCharger(c); };
  if (window.pintaEstado) window.pintaEstado(c);
  if (NATIVE && a && a.pkg){
    document.getElementById('openApp').onclick = ev => { ev.preventDefault(); window.Android.abrirApp(a.pkg); };
  }
  show('sheet');
}

function show(id){ document.querySelectorAll('.sheet').forEach(s => s.classList.toggle('open', s.id === id)); }
function hide(){ document.querySelectorAll('.sheet').forEach(s => s.classList.remove('open')); }
document.querySelectorAll('[data-close]').forEach(b => b.onclick = hide);
map.on('click', hide);

// ---------- Filtros y ubicación ----------
document.querySelectorAll('#chips .chip').forEach(b => {
  b.classList.toggle('on', +b.dataset.kw === minKw);
  b.onclick = () => {
    minKw = +b.dataset.kw; store.set('minKw', minKw);
    document.querySelectorAll('#chips .chip').forEach(x => x.classList.toggle('on', x === b));
    render();
  };
});
let posMarker = null;
document.getElementById('btnLoc').onclick = () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(p => {
    myPos = [p.coords.latitude, p.coords.longitude];
    if (posMarker) posMarker.setLatLng(myPos);
    else posMarker = L.circleMarker(myPos, {radius:8, color:'#fff', weight:2, fillColor:'#0ea5e9', fillOpacity:1}).addTo(map);
    map.setView(myPos, 12);
  }, () => alert('No se pudo obtener la ubicación'), {enableHighAccuracy:true, timeout:10000});
};

