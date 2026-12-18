'use strict';
// =====================================================================
//  Planificador de rutas: calcula dónde parar a cargar según el coche,
//  la batería y los cargadores rápidos que hay cerca del trayecto.
//  Usa: OSRM (ruta) y Nominatim (buscar direcciones), ambos de OpenStreetMap.
// =====================================================================

// ---------- Coches (editables en la pantalla de ruta) ----------
// kwh: batería útil · consumo: kWh/100 km en uso real (no WLTP)
// dcMax: potencia máxima de carga rápida · dcMedia: media real de 10 a 80 %
const COCHES_BASE = [
  {id:'bz4x',   nombre:'Toyota bZ4X (2026)', kwh:71, consumo:17.5, dcMax:150, dcMedia:80},
  {id:'deepal', nombre:'Deepal S05',         kwh:67, consumo:18,   dcMax:200, dcMedia:105},
];
let coches   = store.get('coches', COCHES_BASE);
let rutaCfg  = Object.assign({coche:'bz4x', bateria:80, llegada:15, reservaParada:15, cargarHasta:80, minKw:100, pasillo:3, prefFav:15,
                              vuelta:'no', pctVuelta:{garaje:15, tanatorio:15, aviles:50},
                              facAutovia:20, facFrio:20, facCalor:10, modoAutovia:'auto', modoFrio:'auto', modoCalor:'auto', prioridad:'rapido'},
                              store.get('rutaCfg', {}));
if (!store.get('rutaV2', false)){ rutaCfg.reservaParada = 15; store.set('rutaV2', true); }
const guardaRuta = () => { store.set('coches', coches); store.set('rutaCfg', rutaCfg); };
const cocheActual = () => coches.find(c => c.id === rutaCfg.coche) || coches[0];

// ---------- Interfaz ----------
const rutaHTML = `
<div class="sheet" id="ruta">
  <button class="close" data-close2="ruta">✕</button>
  <div class="grab"></div>
  <h2>🧭 Planificar ruta</h2>

  <label>Origen</label>
  <div class="geo">
    <input id="rOrigen" placeholder="Mi ubicación" autocomplete="off">
    <div class="sug" id="sOrigen"></div>
  </div>
  <label>Destino</label>
  <div class="geo">
    <input id="rDestino" placeholder="Ciudad, dirección o lugar…" autocomplete="off">
    <div class="sug" id="sDestino"></div>
  </div>

  <label>🔁 Vuelta (taxi)</label>
  <select id="rVuelta">
    <option value="no">Sin vuelta (solo ida)</option>
    <option value="garaje">🏠 Volver al garaje</option>
    <option value="tanatorio">⚡ Volver a cargar al Tanatorio de Avilés (Eranovum)</option>
    <option value="aviles">🚕 Volver a Avilés a seguir trabajando</option>
  </select>
  <div id="rVueltaOpts" style="display:none;margin-top:6px">
    <div class="two">
      <div><label id="rPctVueltaLbl">Llegar con</label><select id="rPctVuelta"></select></div>
      <div id="rGarajeBox"><label>Mi garaje</label><button class="small-btn" id="rGarajeAqui" style="width:100%;margin-top:0;padding:10px">📍 Estoy aquí: guardar</button></div>
    </div>
    <div class="muted" id="rVueltaTxt" style="margin-top:4px"></div>
  </div>

  <label>Coche</label>
  <select id="rCoche"></select>

  <label>Batería ahora: <b id="rBatTxt"></b></label>
  <div class="bat">
    <input type="range" id="rBat" min="1" max="100" step="1">
    <button class="small-btn" id="rObd" title="Leer del coche">🔌 OBD</button>
  </div>

  <div class="two" style="margin-top:6px">
    <div><label>Llegar al cargador con</label><select id="rReserva"></select></div>
    <div><label>Llegar al destino con</label><select id="rLlegada"></select></div>
  </div>
  <div class="two">
    <div><label>Cargar hasta</label><select id="rHasta"></select></div>
    <div><label>Preferir ⭐ favoritos</label><select id="rPref">
      <option value="0">No</option><option value="8">Un poco</option><option value="15">Sí</option><option value="30">Mucho</option></select></div>
  </div>
  <div class="muted" id="rFavTxt" style="margin-top:4px"></div>
  <div class="two">
    <div><label>Cargadores de</label><select id="rMinKw">
      <option value="50">50 kW o más</option><option value="100">100 kW o más</option><option value="150">150 kW o más</option></select></div>
    <div><label>Desvío máximo</label><select id="rPasillo">
      <option value="1">1 km</option><option value="3">3 km</option><option value="5">5 km</option><option value="10">10 km</option></select></div>
  </div>
  <label>Priorizar</label>
  <select id="rPrio"><option value="rapido">⏱️ Lo más rápido</option><option value="barato">💶 Lo más barato</option></select>

  <label>Consumo según el viaje</label>
  <div class="three">
    <div><select id="rModoFrio" title="Frío"><option value="auto">❄️ Auto</option><option value="si">❄️ Sí</option><option value="no">❄️ No</option></select></div>
    <div><select id="rModoCalor" title="Calor"><option value="auto">☀️ Auto</option><option value="si">☀️ Sí</option><option value="no">☀️ No</option></select></div>
    <div><select id="rModoAutovia" title="Autovía"><option value="auto">🛣️ Auto</option><option value="si">🛣️ Sí</option><option value="no">🛣️ No</option></select></div>
  </div>
  <div class="muted" id="rConsInfo" style="margin-top:4px">Auto = la app lo detecta al calcular (temperatura y tipo de vía). Puedes forzarlo.</div>

  <details style="margin-top:10px"><summary class="muted">Datos del coche</summary>
    <div class="two">
      <div><label>Batería útil (kWh)</label><input id="cKwh" type="number" step="0.1"></div>
      <div><label>Consumo real (kWh/100 km)</label><input id="cCons" type="number" step="0.1"></div>
      <div><label>Carga rápida máx. (kW)</label><input id="cDcMax" type="number"></div>
      <div><label>Media real 10–80 % (kW)</label><input id="cDcMed" type="number"></div>
      <div><label>Más consumo en autovía (%)</label><input id="fAut" type="number" step="1"></div>
      <div><label>Más consumo con frío &lt; 5 °C (%)</label><input id="fFrio" type="number" step="1"></div>
      <div><label>Más consumo con calor &gt; 30 °C (%)</label><input id="fCalor" type="number" step="1"></div>
    </div>
    <div class="muted" style="margin-top:6px">El consumo real es el de uso normal; en autovía, con frío o con calor la app lo sube con estos porcentajes. Si llegas con menos batería de la calculada, súbelos.</div>
    <button class="small-btn" id="cReset">Valores de fábrica</button>
  </details>

  <button class="act main" id="rCalcular" style="margin-top:14px">Calcular ruta</button>
  <div id="rResultado"></div>
</div>`;
document.body.insertAdjacentHTML('beforeend', rutaHTML);
// Botón 🧭 en la barra
const btnRuta = document.createElement('button');
btnRuta.className = 'btn-ic'; btnRuta.id = 'btnRuta'; btnRuta.title = 'Planificar ruta'; btnRuta.textContent = '🧭';
document.getElementById('btnLoc').before(btnRuta);
document.querySelector('[data-close2="ruta"]').onclick = hide;

const $ = id => document.getElementById(id);

// ---------- Vuelta del taxi: lugares fijos ----------
// El garaje lo guarda el usuario en su móvil (no se publica en la web).
const TANATORIO_ID = '1232f43f-c9ba-439f-bc1d-a01e128cb167';
let lugaresFijos = Object.assign({
  garaje: null,
  tanatorio: {lat: 43.563528, lon: -5.940508, nombre: 'Tanatorio de Avilés (Eranovum)'},
  aviles: {lat: 43.5560, lon: -5.9240, nombre: 'Avilés'},
}, store.get('lugaresFijos', {}));
const guardaLugares = () => store.set('lugaresFijos', lugaresFijos);
function puntoVuelta(){
  if (rutaCfg.vuelta === 'tanatorio' && DATA){
    const c = DATA.cargadores.find(x => x.id === TANATORIO_ID);
    if (c) return {lat: c.lat, lon: c.lon, nombre: 'Tanatorio de Avilés (Eranovum)', cargador: c};
  }
  return lugaresFijos[rutaCfg.vuelta] || null;
}
function pintaVuelta(){
  const v = rutaCfg.vuelta;
  $('rVuelta').value = v;
  $('rVueltaOpts').style.display = v === 'no' ? 'none' : 'block';
  if (v === 'no') return;
  const pct = rutaCfg.pctVuelta[v];
  $('rPctVuelta').innerHTML = [10,15,20,25,30,40,50,60,70,80].map(x => `<option value="${x}"${x===pct?' selected':''}>${x} %</option>`).join('');
  $('rPctVueltaLbl').textContent = v === 'aviles' ? 'Llegar a Avilés con' : v === 'garaje' ? 'Llegar al garaje con' : 'Llegar al tanatorio con';
  $('rGarajeBox').style.display = v === 'garaje' ? 'block' : 'none';
  const p = puntoVuelta();
  $('rVueltaTxt').textContent = v === 'garaje' && !p
    ? '⚠️ Aún no has guardado tu garaje: cuando estés en él, pulsa "Estoy aquí: guardar".'
    : v === 'garaje' ? '🏠 Garaje guardado. Si cambia, pulsa "Estoy aquí: guardar" estando en él.'
    : v === 'tanatorio' ? '⚡ Eranovum con descuento taxi. Al llegar, el planificador no cuenta lo que cargues allí.'
    : '🚕 Para volver a la parada con batería de sobra.';
}
function pintaForm(){
  $('rCoche').innerHTML = coches.map(c => `<option value="${esc(c.id)}"${c.id===rutaCfg.coche?' selected':''}>${esc(c.nombre)}</option>`).join('');
  const pct = (sel, vals, v) => { $(sel).innerHTML = vals.map(x => `<option value="${x}"${x===v?' selected':''}>${x} %</option>`).join(''); };
  pct('rLlegada', [5,10,15,20,25,30], rutaCfg.llegada);
  pct('rReserva', [10,15,20,25,30], rutaCfg.reservaParada);
  $('rPref').value = String(rutaCfg.prefFav);
  const corto = o => { const m = o.match(/\(([^)]+)\)/); let t = m ? m[1] : o.split(',')[0];
    t = t.replace(/\b(S\.?L\.?U?|S\.?A\.?U?|SLU|SAU|GmbH|Sucursal.*|E-MOBILITY|Services?.*)\b\.?/gi,'').trim();
    return t.charAt(0) + t.slice(1).toLowerCase(); };
  $('rFavTxt').textContent = favs && favs.length ? '⭐ Favoritos: ' + favs.map(corto).join(', ') : 'Sin favoritos: márcalos con ⭐ en la ficha de un cargador o en Ajustes.';
  pct('rHasta', [60,70,80,90,100], rutaCfg.cargarHasta);
  $('rPrio').value = rutaCfg.prioridad;
  $('rMinKw').value = String(rutaCfg.minKw);
  $('rPasillo').value = String(rutaCfg.pasillo);
  $('rBat').value = rutaCfg.bateria; $('rBatTxt').textContent = rutaCfg.bateria + ' %';
  pintaVuelta();
  const c = cocheActual();
  $('rModoFrio').value = rutaCfg.modoFrio; $('rModoCalor').value = rutaCfg.modoCalor; $('rModoAutovia').value = rutaCfg.modoAutovia;
  $('fAut').value = rutaCfg.facAutovia; $('fFrio').value = rutaCfg.facFrio; $('fCalor').value = rutaCfg.facCalor;
  $('cKwh').value = c.kwh; $('cCons').value = c.consumo; $('cDcMax').value = c.dcMax; $('cDcMed').value = c.dcMedia;
}
$('rVuelta').onchange = () => { rutaCfg.vuelta = $('rVuelta').value; guardaRuta(); pintaVuelta(); };
$('rPctVuelta').onchange = () => { rutaCfg.pctVuelta[rutaCfg.vuelta] = +$('rPctVuelta').value; guardaRuta(); };
$('rGarajeAqui').onclick = () => {
  if (!navigator.geolocation) return alert('Sin GPS');
  $('rGarajeAqui').textContent = '⏳ Buscando…';
  navigator.geolocation.getCurrentPosition(p => {
    lugaresFijos.garaje = {lat: p.coords.latitude, lon: p.coords.longitude, nombre: 'Garaje'};
    guardaLugares(); $('rGarajeAqui').textContent = '📍 Estoy aquí: guardar'; pintaVuelta();
  }, () => { $('rGarajeAqui').textContent = '📍 Estoy aquí: guardar'; alert('No se pudo obtener tu ubicación'); },
  {enableHighAccuracy: true, timeout: 15000});
};
$('rBat').oninput = () => { rutaCfg.bateria = +$('rBat').value; $('rBatTxt').textContent = rutaCfg.bateria + ' %'; guardaRuta(); };
$('rCoche').onchange = () => { rutaCfg.coche = $('rCoche').value; guardaRuta(); pintaForm(); };
[['rLlegada','llegada'],['rReserva','reservaParada'],['rPref','prefFav'],['rHasta','cargarHasta'],['rMinKw','minKw'],['rPasillo','pasillo']].forEach(([id,k]) =>
  $(id).onchange = () => { rutaCfg[k] = +$(id).value; guardaRuta(); });
[['rPrio','prioridad'],['rModoFrio','modoFrio'],['rModoCalor','modoCalor'],['rModoAutovia','modoAutovia']].forEach(([id,k]) =>
  $(id).onchange = () => { rutaCfg[k] = $(id).value; guardaRuta(); });
[['fAut','facAutovia'],['fFrio','facFrio'],['fCalor','facCalor']].forEach(([id,k]) =>
  $(id).onchange = () => { const v = parseFloat($(id).value); if (v >= 0 && v <= 100){ rutaCfg[k] = v; guardaRuta(); } else $(id).value = rutaCfg[k]; });
[['cKwh','kwh'],['cCons','consumo'],['cDcMax','dcMax'],['cDcMed','dcMedia']].forEach(([id,k]) =>
  $(id).onchange = () => { const v = parseFloat($(id).value); if (v > 0){ cocheActual()[k] = v; guardaRuta(); } });
$('cReset').onclick = () => {
  const base = COCHES_BASE.find(c => c.id === rutaCfg.coche);
  if (base){ Object.assign(cocheActual(), base); guardaRuta(); pintaForm(); }
};
// ---------- OBD: batería leída del coche ----------
// El % del OBD (batería real) no coincide con el del cuadro: se calibra con lecturas reales.
// Primera lectura: OBD 85,49 % ↔ cuadro 91 % (16/12/2026, bZ4X 2026).
let obdCal = store.get('obdCal', {bz4x: [[85.49, 91]]});
function obdACuadro(obd){
  const pts = obdCal[rutaCfg.coche] || [];
  if (!pts.length) return obd;
  let v;
  if (pts.length >= 2){
    // Recta por mínimos cuadrados con todas las lecturas
    const n = pts.length, sx = pts.reduce((a,p)=>a+p[0],0), sy = pts.reduce((a,p)=>a+p[1],0);
    const sxx = pts.reduce((a,p)=>a+p[0]*p[0],0), sxy = pts.reduce((a,p)=>a+p[0]*p[1],0);
    const den = n*sxx - sx*sx;
    if (Math.abs(den) > 50){ const m = (n*sxy - sx*sy)/den, b = (sy - m*sx)/n; v = m*obd + b; }
  }
  if (v === undefined){ const [o, c] = pts[pts.length-1]; v = obd * c / o; }
  return Math.max(0, Math.min(100, v));
}
document.querySelector('#rBat').closest('.bat').insertAdjacentHTML('afterend',
  `<div id="rObdInfo" class="muted" style="display:none;margin-top:6px"></div>`);
let ultimaObd = null;
function pintaObdInfo(){
  const box = $('rObdInfo');
  if (ultimaObd === null){ box.style.display = 'none'; return; }
  const n = (obdCal[rutaCfg.coche] || []).length;
  box.style.display = 'block';
  box.innerHTML = `🔌 OBD ${ultimaObd.toFixed(1)} % → cuadro ≈ <b>${Math.round(obdACuadro(ultimaObd))} %</b>
    <span class="muted">(${n} calibraci${n===1?'ón':'ones'})</span><br>
    ¿El cuadro marca otra cosa? <input id="rCalIn" type="number" min="1" max="100" placeholder="% cuadro" style="width:90px;padding:6px;display:inline-block">
    <button class="small-btn" id="rCalOk">Corregir</button>`;
  $('rCalOk').onclick = () => {
    const c = parseFloat($('rCalIn').value);
    if (!(c > 0 && c <= 100)) return;
    const pts = obdCal[rutaCfg.coche] = (obdCal[rutaCfg.coche] || []).filter(p => Math.abs(p[0] - ultimaObd) > 3);
    pts.push([ultimaObd, c]);
    store.set('obdCal', obdCal);
    rutaCfg.bateria = Math.round(c); guardaRuta(); pintaForm(); pintaObdInfo();
  };
}
let obdSilencioso = false;
window.onBateriaObd = (soc, err) => {
  $('rObd').disabled = false; $('rObd').textContent = '🔌 OBD';
  if (err || soc === null){
    if (obdSilencioso){ // lectura automática: no molestar, solo indicarlo
      const box = $('rObdInfo'); box.style.display = 'block';
      box.textContent = '🔌 OBD no disponible ahora: uso el último valor (' + rutaCfg.bateria + ' %).';
    } else alert(err || 'No se pudo leer la batería');
    obdSilencioso = false; return;
  }
  obdSilencioso = false;
  ultimaObd = soc;
  rutaCfg.bateria = Math.round(obdACuadro(soc)); guardaRuta(); pintaForm(); pintaObdInfo();
};
function leerObd(silencioso){
  if (!(window.Android && window.Android.leerBateria) || $('rObd').disabled) return false;
  obdSilencioso = silencioso;
  $('rObd').disabled = true; $('rObd').textContent = '⏳ Leyendo…';
  window.Android.leerBateria();
  return true;
}
$('rObd').onclick = () => {
  if (window.Android && window.Android.leerBateria){ leerObd(false); return; }
  alert(NATIVE ? 'Actualiza la app para leer el OBD: ⚙️ → Descargar APK.' : 'La lectura por OBD solo funciona en la app Android.');
};
btnRuta.onclick = () => { pintaForm(); show('ruta'); leerObd(true); }; // lee la batería sola al abrir

// ---------- Buscador de direcciones (Nominatim) ----------
const lugares = {origen:null, destino:null};
function buscador(inputId, sugId, clave){
  const inp = $(inputId), box = $(sugId);
  let t = null;
  inp.oninput = () => {
    lugares[clave] = null;
    clearTimeout(t);
    const q = inp.value.trim();
    if (q.length < 3){ box.style.display = 'none'; return; }
    t = setTimeout(async () => {
      try {
        const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=es,pt,fr,ad&accept-language=es&q=' + encodeURIComponent(q);
        const res = await fetch(url).then(r => r.json());
        box.innerHTML = res.map((r,i) => `<div data-i="${i}">${esc(r.display_name)}</div>`).join('') || '<div class="muted">Sin resultados</div>';
        box.style.display = 'block';
        box.querySelectorAll('[data-i]').forEach(d => d.onclick = () => {
          const r = res[+d.dataset.i];
          lugares[clave] = {lat:+r.lat, lon:+r.lon, nombre:r.display_name.split(',').slice(0,2).join(',')};
          inp.value = lugares[clave].nombre; box.style.display = 'none';
        });
      } catch(e){ box.style.display = 'none'; }
    }, 450);
  };
  inp.onblur = () => setTimeout(() => box.style.display = 'none', 250);
}
buscador('rOrigen', 'sOrigen', 'origen');
buscador('rDestino', 'sDestino', 'destino');

function miUbicacion(){
  return new Promise((ok, ko) => {
    if (myPos) return ok({lat:myPos[0], lon:myPos[1], nombre:'Mi ubicación'});
    if (!navigator.geolocation) return ko(new Error('Sin GPS'));
    navigator.geolocation.getCurrentPosition(p => {
      myPos = [p.coords.latitude, p.coords.longitude];
      ok({lat:myPos[0], lon:myPos[1], nombre:'Mi ubicación'});
    }, () => ko(new Error('No se pudo obtener tu ubicación')), {enableHighAccuracy:true, timeout:10000});
  });
}

// ---------- Cálculo ----------
// Proyecta los cargadores sobre la ruta: km del trayecto en el que quedan y distancia a la carretera
function cargadoresEnRuta(coords, cumKm, minKw, pasilloKm){
  let minLa=90, maxLa=-90, minLo=180, maxLo=-180;
  coords.forEach(([lo,la]) => { if(la<minLa)minLa=la; if(la>maxLa)maxLa=la; if(lo<minLo)minLo=lo; if(lo>maxLo)maxLo=lo; });
  const m = pasilloKm / 90;
  const cand = DATA.cargadores.filter(c => c.kw >= minKw && c.lat > minLa-m && c.lat < maxLa+m && c.lon > minLo-m*1.4 && c.lon < maxLo+m*1.4);
  // Puntos de la ruta cada ~500 m para ir rápido
  const muestras = [];
  let ultimo = -1;
  for (let i = 0; i < coords.length; i++){
    if (cumKm[i] - ultimo >= 0.5 || i === coords.length-1){ muestras.push(i); ultimo = cumKm[i]; }
  }
  const out = [];
  for (const c of cand){
    let best = 1e9, bi = 0;
    for (const i of muestras){
      const d = km([c.lat, c.lon], [coords[i][1], coords[i][0]]);
      if (d < best){ best = d; bi = i; }
    }
    if (best <= pasilloKm) out.push({c, kmRuta: cumKm[bi], desvio: best});
  }
  // Varios cargadores en el mismo sitio: se queda el más potente
  out.sort((a,b) => a.kmRuta - b.kmRuta);
  return out;
}

function planificar(totalKm, enRuta, coche, cfg){
  // Busca la combinación de paradas con menos tiempo total (cargas + desvíos + parar).
  // En cada parada se carga lo justo para llegar a la siguiente (o al destino) con margen.
  const k = coche.consumo / coche.kwh;          // % de batería por km
  const MARGEN = 3;                              // % extra de seguridad en cada tramo
  const reserva = cfg.reservaParada;
  const potencia = (e, socSalida) => Math.min(e.c.kw * 0.85, coche.dcMedia) * (socSalida > 80 ? 0.7 : 1);
  const llegoDirecto = cfg.bateria - totalKm * k;
  // No tiene sentido parar a cargar en el propio destino: se ignoran los cargadores de los últimos 10 km
  enRuta = enRuta.filter(e => totalKm - e.kmRuta > 10);
  if (llegoDirecto >= cfg.llegada) return {ok:true, paradas:[], llegada: llegoDirecto};

  const n = enRuta.length;
  const best = new Array(n).fill(null);         // mejor forma de llegar a cada cargador
  // Desde el origen
  for (let j = 0; j < n; j++){
    const e = enRuta[j];
    const soc = cfg.bateria - (e.kmRuta + e.desvio) * k;
    if (soc >= reserva) best[j] = {coste: 0, socLlegada: soc, prev: -1};
  }
  const tramo = (i, j) => enRuta[j].kmRuta - enRuta[i].kmRuta + enRuta[i].desvio + enRuta[j].desvio;
  const costeParada = (e, socLlegada, socSalida) => {
    const kwh = Math.max(0, socSalida - socLlegada) / 100 * coche.kwh;
    const extraNoFav = (favs && favs.length && !esFav(e.c.o)) ? (cfg.prefFav || 0) : 0; // preferir favoritos
    // Modo barato: cada euro de la carga cuenta como 6 min (sin precio se supone 0,50 €/kWh)
    const extraPrecio = cfg.prioridad === 'barato' ? kwh * (e.eur ?? 0.5) * 6 : 0;
    return kwh / potencia(e, socSalida) * 60 + 6 + e.desvio * 2 / 50 * 60 + extraNoFav + extraPrecio; // carga + parar + desvío + precio
  };
  for (let i = 0; i < n; i++){
    if (!best[i]) continue;
    for (let j = i + 1; j < n; j++){
      const d = tramo(i, j);
      if (d < 15) continue;
      const salida = Math.max(best[i].socLlegada, reserva + MARGEN + d * k);
      if (salida > cfg.cargarHasta) break;      // ya no llega: los siguientes están más lejos
      const coste = best[i].coste + costeParada(enRuta[i], best[i].socLlegada, salida);
      const socJ = salida - d * k;
      if (!best[j] || coste < best[j].coste - 0.01) best[j] = {coste, socLlegada: socJ, prev: i, salida};
    }
  }
  // Último tramo hasta el destino
  let fin = null;
  for (let i = 0; i < n; i++){
    if (!best[i]) continue;
    const e = enRuta[i];
    const d = totalKm - e.kmRuta + e.desvio;
    const salida = Math.max(best[i].socLlegada, cfg.llegada + MARGEN + d * k);
    if (salida > cfg.cargarHasta) continue;
    const coste = best[i].coste + costeParada(e, best[i].socLlegada, salida);
    if (!fin || coste < fin.coste) fin = {coste, i, salida, llegada: salida - d * k};
  }
  if (!fin){
    // No hay forma: informar hasta dónde se llega
    let lejos = 0; best.forEach((b, i) => { if (b) lejos = Math.max(lejos, enRuta[i].kmRuta); });
    return {ok:false, paradas:[], pos: lejos || (cfg.bateria - reserva) / k, soc: reserva};
  }
  // Reconstruir las paradas
  const idx = []; let cur = fin.i;
  while (cur >= 0){ idx.unshift(cur); cur = best[cur].prev; }
  const paradas = idx.map((i, t) => {
    const e = enRuta[i];
    const socLlegada = best[i].socLlegada;
    const socSalida = t === idx.length - 1 ? fin.salida : best[idx[t+1]].salida;
    const kwhCarga = Math.max(0, socSalida - socLlegada) / 100 * coche.kwh;
    return {...e, socLlegada, socSalida, kwhCarga, minutos: kwhCarga / potencia(e, socSalida) * 60 + 4};
  });
  return {ok:true, paradas, llegada: fin.llegada};
}

// ---------- Consumo según autovía, frío y calor ----------
const VEL_AUTOVIA = 85, T_FRIO = 5, T_CALOR = 30;
// Temperatura actual en un punto (Open-Meteo, gratis y con CORS). Devuelve null si falla.
async function temperaturaEn(p){
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(3)}&longitude=${p.lon.toFixed(3)}&current=temperature_2m`).then(x => x.json());
    const t = r && r.current && r.current.temperature_2m;
    return typeof t === 'number' ? t : null;
  } catch(e){ return null; }
}
// Calcula el consumo ajustado. auto: {tMin, tMax, shareAutovia} (null = sin dato)
function consumoAjustado(base, cfg, auto){
  const n = x => x === null || x === undefined;
  const modo = (m, a) => m === 'si' ? 1 : m === 'no' ? 0 : (n(a) ? 0 : a);
  const frio = modo(cfg.modoFrio, n(auto.tMin) ? null : (auto.tMin < T_FRIO ? 1 : 0));
  const calor = modo(cfg.modoCalor, n(auto.tMax) ? null : (auto.tMax > T_CALOR ? 1 : 0));
  const aut = cfg.modoAutovia === 'si' ? 1 : cfg.modoAutovia === 'no' ? 0 : (n(auto.shareAutovia) ? 0 : auto.shareAutovia);
  const pFrio = frio * cfg.facFrio, pCalor = calor * cfg.facCalor, pAut = aut * cfg.facAutovia;
  const consumo = base * (1 + (pFrio + pCalor + pAut) / 100);
  const partes = [];
  if (pAut) partes.push(`+${Math.round(pAut)} % autovía${aut < 1 ? ` (${Math.round(aut * 100)} % del trayecto)` : ''}`);
  if (pFrio) partes.push(`+${Math.round(pFrio)} % frío`);
  if (pCalor) partes.push(`+${Math.round(pCalor)} % calor`);
  const det = [];
  if (!n(auto.tMin)) det.push(`${Math.round(auto.tMin)} °C`);
  if (!n(auto.shareAutovia)) det.push(`autovía ${Math.round(auto.shareAutovia * 100)} %`);
  return {consumo, base, partes, texto: `${consumo.toFixed(1).replace('.', ',')} kWh/100 km` +
    (partes.length ? ` (base ${String(base).replace('.', ',')} ${partes.join(', ')})` : ' (sin recargos)') +
    (det.length ? ` · detectado: ${det.join(', ')}` : '')};
}
let infoConsumo = '';

// Una ruta por carretera entre dos puntos (OSRM), con los km acumulados ajustados a la distancia real
async function tramoOSRM(a, b){
  const url = `https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson&annotations=speed,distance`;
  const r = await fetch(url).then(x => x.json());
  if (!r.routes || !r.routes.length) throw new Error('No se encontró ruta');
  const ruta = r.routes[0], coords = ruta.geometry.coordinates, cumKm = [0];
  for (let i = 1; i < coords.length; i++)
    cumKm.push(cumKm[i-1] + km([coords[i-1][1], coords[i-1][0]], [coords[i][1], coords[i][0]]));
  const kmR = ruta.distance / 1000, f = kmR / (cumKm[cumKm.length-1] || 1);
  for (let i = 0; i < cumKm.length; i++) cumKm[i] *= f;
  // Kilómetros "de autovía": tramos donde OSRM da 85 km/h o más (autovías, autopistas y vías rápidas)
  let kmRapidos = null;
  try {
    const an = ruta.legs.map(l => l.annotation);
    const sp = an.flatMap(a => a.speed), di = an.flatMap(a => a.distance);
    if (sp.length && sp.length === di.length){
      kmRapidos = 0; sp.forEach((v, i) => { if (v * 3.6 >= VEL_AUTOVIA) kmRapidos += di[i] / 1000; });
    }
  } catch(e){ kmRapidos = null; }
  return {coords, cumKm, km: kmR, min: ruta.duration / 60, kmRapidos};
}

let capaRuta = null;
const fmtH = min => { const h = Math.floor(min/60), m = Math.round(min%60); return h ? `${h} h ${m} min` : `${m} min`; };

$('rCalcular').onclick = async () => {
  const out = $('rResultado');
  out.innerHTML = '<div class="muted" style="margin-top:10px">Calculando…</div>';
  try {
    if (!DATA) throw new Error('Aún no se han cargado los cargadores');
    const origen = lugares.origen || ($('rOrigen').value.trim() ? null : await miUbicacion());
    if (!origen) throw new Error('Elige el origen de la lista de sugerencias');
    const destino = lugares.destino;
    if (!destino) throw new Error('Escribe el destino y elígelo de la lista');
    const vuelta = rutaCfg.vuelta !== 'no' ? puntoVuelta() : null;
    if (rutaCfg.vuelta === 'garaje' && !vuelta) throw new Error('Guarda primero tu garaje (pulsa "Estoy aquí: guardar" estando en él).');
    const ida = await tramoOSRM(origen, destino);
    const tramos = [ida];
    if (vuelta) tramos.push(await tramoOSRM(destino, vuelta));
    const coords = tramos.flatMap((t, i) => i ? t.coords.slice(1) : t.coords);
    const kmIda = ida.km, totalKm = tramos.reduce((a, t) => a + t.km, 0);
    const minutos = tramos.reduce((a, t) => a + t.min, 0);
    // Cargadores de cada tramo por separado (si la vuelta es por la misma carretera, cuentan en los dos sentidos)
    const salida = new Date();
    const enRutaPara = (kw, soloPagables) => {
      let off = 0, lista = [];
      tramos.forEach(t => {
        cargadoresEnRuta(t.coords, t.cumKm, kw, rutaCfg.pasillo).forEach(e => lista.push({...e, kmRuta: e.kmRuta + off}));
        off += t.km;
      });
      if (soloPagables) lista = lista.filter(e => puedePagar(e.c));
      // Precio a la hora aproximada a la que se llegaría (conduciendo sin contar las cargas)
      lista.forEach(e => { const pi = infoPrecio(e.c, new Date(salida.getTime() + (e.kmRuta / totalKm) * minutos * 60000)); e.eur = pi.eur; e.precioInfo = pi; });
      return lista.sort((x, y) => x.kmRuta - y.kmRuta);
    };
    const cfgPlan = vuelta ? {...rutaCfg, llegada: rutaCfg.pctVuelta[rutaCfg.vuelta]} : rutaCfg;
    const destinoFinal = vuelta || destino;

    // Consumo según el viaje (temperatura en origen y destino + parte de autovía)
    const [t1, t2] = await Promise.all([temperaturaEn(origen), temperaturaEn(destino)]);
    const temps = [t1, t2].filter(t => t !== null);
    const conRapidos = tramos.every(t => t.kmRapidos !== null);
    const cAj = consumoAjustado(cocheActual().consumo, rutaCfg, {
      tMin: temps.length ? Math.min(...temps) : null, tMax: temps.length ? Math.max(...temps) : null,
      shareAutovia: conRapidos ? tramos.reduce((a, t) => a + t.kmRapidos, 0) / totalKm : null});
    infoConsumo = cAj.texto;
    $('rConsInfo').textContent = '🔋 ' + cAj.texto;
    const coche = {...cocheActual(), consumo: cAj.consumo};
    // Intentos: solo donde puedes pagar (con tu potencia mínima, luego 50 kW); si no hay forma, también donde no puedes pagar
    let enRuta = enRutaPara(rutaCfg.minKw, true);
    let plan = planificar(totalKm, enRuta, coche, cfgPlan);
    let aviso = '';
    if (!plan.ok && rutaCfg.minKw > 50){ // segundo intento con cargadores de 50 kW
      const e2 = enRutaPara(50, true), p2 = planificar(totalKm, e2, coche, cfgPlan);
      if (p2.ok){ plan = p2; enRuta = e2; aviso = `Con cargadores de ${rutaCfg.minKw} kW o más no llegabas: he incluido los de 50 kW.`; }
    }
    if (!plan.ok){ // tercer intento: también cargadores donde no tienes forma de pago
      for (const kw of rutaCfg.minKw > 50 ? [rutaCfg.minKw, 50] : [50]){
        const e3 = enRutaPara(kw, false), p3 = planificar(totalKm, e3, coche, cfgPlan);
        if (p3.ok){ plan = p3; enRuta = e3; aviso = 'No llegabas solo con cargadores donde puedes pagar: hay paradas donde NO tienes forma de pago (mira el aviso en cada parada).'; break; }
      }
    }
    // Comprobar en REVE que las paradas funcionan; si alguna está entera fuera de servicio, se descarta y se recalcula
    const descartados = [];
    for (let k = 0; k < 4 && plan.ok && plan.paradas.length && window.paradasAveriadas; k++){
      out.innerHTML = '<div class="muted" style="margin-top:10px">Comprobando que las paradas funcionan…</div>';
      const malas = await window.paradasAveriadas(plan.paradas);
      if (!malas.length) break;
      malas.forEach(c => descartados.push(c));
      enRuta = enRuta.filter(e => !descartados.includes(e.c));
      plan = planificar(totalKm, enRuta, coche, cfgPlan);
    }
    if (descartados.length){
      aviso = (aviso ? aviso + ' ' : '') + 'Descartado por estar fuera de servicio ahora: ' +
        descartados.map(c => (c.n || c.o)).join(', ') + '.';
    }
    pintaRuta(coords, plan, origen, destinoFinal, enRuta, vuelta ? destino : null);
    pintaResultado(plan, totalKm, minutos, coche, origen, destinoFinal, aviso, vuelta ? {destino, kmIda, cfg: cfgPlan} : null);
  } catch(e){
    out.innerHTML = `<div class="aviso">${esc(e.message || 'Error al calcular la ruta')}</div>`;
  }
};

function quitarRuta(){
  if (capaRuta) map.removeLayer(capaRuta);
  capaRuta = null;
  if (!map.hasLayer(cluster)) map.addLayer(cluster);
  btnQuitar.style.display = 'none';
}
const btnQuitar = document.createElement('button');
btnQuitar.className = 'chip'; btnQuitar.textContent = '✕ Quitar ruta';
btnQuitar.style.cssText = 'position:fixed;right:10px;bottom:calc(env(safe-area-inset-bottom) + 10px);z-index:900;display:none';
btnQuitar.onclick = quitarRuta;
document.body.appendChild(btnQuitar);

function pintaRuta(coords, plan, origen, destino, enRuta, intermedio){
  if (capaRuta) map.removeLayer(capaRuta);
  capaRuta = L.layerGroup().addTo(map);
  // Mientras hay ruta, solo se ven los cargadores del camino
  map.removeLayer(cluster);
  btnQuitar.style.display = 'block';
  const enParada = new Set(plan.paradas.map(p => p.c));
  enRuta.forEach(e => { if (!enParada.has(e.c))
    L.marker([e.c.lat, e.c.lon], {icon: iconFor(e.c.kw)}).on('click', () => openCharger(e.c)).addTo(capaRuta); });
  const linea = L.polyline(coords.map(([lo,la]) => [la,lo]), {color:'#38bdf8', weight:5, opacity:.85}).addTo(capaRuta);
  L.circleMarker([origen.lat, origen.lon], {radius:7, color:'#fff', weight:2, fillColor:'#0ea5e9', fillOpacity:1}).addTo(capaRuta);
  L.circleMarker([destino.lat, destino.lon], {radius:7, color:'#fff', weight:2, fillColor:'#ef4444', fillOpacity:1}).addTo(capaRuta);
  if (intermedio) L.circleMarker([intermedio.lat, intermedio.lon], {radius:7, color:'#fff', weight:2, fillColor:'#f59e0b', fillOpacity:1}).addTo(capaRuta);
  plan.paradas.forEach((p,i) => {
    L.marker([p.c.lat, p.c.lon], {icon: L.divIcon({className:'', html:`<div class="pinStop">${i+1}</div>`, iconSize:[26,26]}), zIndexOffset:1000})
      .on('click', () => openCharger(p.c)).addTo(capaRuta);
  });
  map.fitBounds(linea.getBounds(), {padding:[30,30]});
}

function pintaResultado(plan, totalKm, minConduccion, coche, origen, destino, aviso, ida){
  const out = $('rResultado');
  const minCarga = plan.paradas.reduce((s,p) => s + p.minutos, 0);
  // Puntos intermedios para Google Maps: paradas de ida, el destino del cliente y paradas de vuelta
  const puntos = plan.paradas.map(p => ({km: p.kmRuta, t: `${p.c.lat},${p.c.lon}`}));
  if (ida) puntos.push({km: ida.kmIda, t: `${ida.destino.lat},${ida.destino.lon}`});
  const wp = puntos.sort((a, b) => a.km - b.km).map(p => p.t).join('|');
  const nav = `https://www.google.com/maps/dir/?api=1&origin=${origen.lat},${origen.lon}&destination=${destino.lat},${destino.lon}` +
              (wp ? `&waypoints=${encodeURIComponent(wp)}` : '') + '&travelmode=driving';
  let html = '';
  if (!plan.ok){
    html += `<div class="aviso">⚠️ No encuentro cómo llegar con esta configuración: no hay cargadores alcanzables a partir del km ${Math.round(plan.pos)}.
      Prueba a ampliar el desvío máximo, bajar la potencia mínima o subir "Cargar hasta".</div>`;
  }
  if (aviso) html += `<div class="aviso">${esc(aviso)}</div>`;
  html += `<div class="resumen">
    <div><b>${Math.round(totalKm)} km</b><span class="muted">${ida ? `ida ${Math.round(ida.kmIda)} + vuelta ${Math.round(totalKm - ida.kmIda)}` : 'distancia'}</span></div>
    <div><b>${fmtH(minConduccion + minCarga)}</b><span class="muted">${plan.paradas.length ? 'con cargas' : 'conduciendo'}</span></div>
    <div><b>${plan.ok ? Math.round(plan.llegada) + ' %' : '—'}</b><span class="muted">${ida ? 'al volver' : 'al llegar'}</span></div>
  </div>`;
  if (ida && plan.ok){
    // Batería al dejar al cliente
    const k = coche.consumo / coche.kwh;
    const antes = plan.paradas.filter(p => p.kmRuta < ida.kmIda).pop();
    const socDestino = antes ? antes.socSalida - (ida.kmIda - antes.kmRuta + antes.desvio) * k : rutaCfg.bateria - ida.kmIda * k;
    const nombreVuelta = {garaje: 'al garaje', tanatorio: 'al Tanatorio de Avilés', aviles: 'a Avilés'}[rutaCfg.vuelta];
    html += `<div class="stop">🚕 Dejas al cliente con unos <b>${Math.round(socDestino)} %</b> · 🔁 Vuelves ${nombreVuelta} con <b>${Math.round(plan.llegada)} %</b>
      <span class="muted">(pediste ${ida.cfg.llegada} %)</span></div>`;
  }
  if (plan.ok && plan.paradas.length){
    const conPrecio = plan.paradas.filter(p => p.eur !== null && p.eur !== undefined);
    const total = conPrecio.reduce((s, p) => s + p.kwhCarga * p.eur, 0);
    const sin = plan.paradas.length - conPrecio.length;
    html += `<div class="stop">💶 Coste estimado de las cargas: <b>${conPrecio.length ? '≈ ' + fmtEur(total) + ' €' : 'sin datos de precio'}</b>` +
      (sin && conPrecio.length ? ` <span class="muted">(${sin} parada${sin > 1 ? 's' : ''} sin precio no cuenta${sin > 1 ? 'n' : ''})</span>` : '') + `</div>`;
  }
  if (plan.ok && !plan.paradas.length){
    html += `<div class="stop">✅ <b>No necesitas parar.</b> Sales con ${rutaCfg.bateria} % y llegas con unos ${Math.round(plan.llegada)} %.</div>`;
  }
  plan.paradas.forEach((p,i) => {
    const a = appPago(p.c), pi = p.precioInfo || infoPrecio(p.c);
    html += `<div class="stop">
      <div><span class="n">${i+1}</span><b>${esFav(p.c.o) ? '⭐ ' : ''}${esc(p.c.n || p.c.o)}</b></div>
      <div class="muted" style="margin:4px 0">${ida ? (p.kmRuta < ida.kmIda ? '➡️ Ida · ' : '🔁 Vuelta · ') : ''}${esc(p.c.o)} · km ${Math.round(p.kmRuta)}${p.desvio > 0.3 ? ` · ${p.desvio.toFixed(1)} km de desvío` : ''}</div>
      <div class="row" style="margin:6px 0">
        <span class="tag" style="color:${colorKw(p.c.kw)}"><b>${p.c.kw} kW</b></span>
        <span class="tag">Llegas con ${Math.round(p.socLlegada)} %</span>
        <span class="tag">Cargar a ${Math.round(p.socSalida)} %</span>
        <span class="tag">≈ ${Math.round(p.minutos)} min</span>
        <span data-estado-parada="${i}"></span>
      </div>
      <div class="muted" style="margin:2px 0 6px;${pi.fuente === null && !pi.pago ? 'color:#fbbf24' : ''}">💶 ${esc(pi.txt)}${p.eur !== null && p.eur !== undefined ? ` · carga ≈ ${fmtEur(p.kwhCarga * p.eur)} €` : ''}</div>
      <div class="two">
        <a class="act main" data-app="${i}" href="${esc(appLink(a))}" style="padding:10px">Abrir ${esc(a ? a.nombre : 'app')}</a>
        <button class="act sec" data-ver="${i}" style="padding:10px">Ver ficha</button>
      </div>
    </div>`;
  });
  html += `<a class="act sec" target="_blank" rel="noopener" href="${esc(nav)}" style="margin-top:6px">🗺️ Navegar con Google Maps${plan.paradas.length ? ' (con paradas)' : ''}</a>
    <div class="muted" style="margin-top:8px">Cálculo para ${esc(coche.nombre)}: ${coche.kwh} kWh útiles. Consumo usado: ${esc(infoConsumo)}. Tiempos de carga aproximados.</div>`;
  out.innerHTML = html;
  out.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => openCharger(plan.paradas[+b.dataset.ver].c));
  if (window.pintaEstadoParadas) window.pintaEstadoParadas(plan.paradas);
  out.querySelectorAll('[data-app]').forEach(b => {
    const a = appPago(plan.paradas[+b.dataset.app].c);
    if (NATIVE && a && a.pkg) b.onclick = ev => { ev.preventDefault(); window.Android.abrirApp(a.pkg); };
  });
}
