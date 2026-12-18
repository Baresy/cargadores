'use strict';
// =====================================================================
//  Formas de pago y precios: cuentas propias (Eranovum…), Electroverse
//  y tarifas de REVE (data/tarifas.json, generado en GitHub Actions).
// =====================================================================
const EV_EXCLUIDOS = ['Repsol', 'Endesa', 'Tesla', 'Charging Together', 'Plenoil', 'Punto Recargas', 'Zero Carbon',
  'B:SM', 'Bonpreu', 'Maksu', 'Fenie', 'Naturgy'];   // donde Electroverse no funciona (revisado el 16/12/2026)
const PAGOS_BASE = {
  cuentas: [{id: 'eranovum', nombre: 'Eranovum', match: 'eranovum', dia: 0.30, noche: 0.25}],
  nocheIni: '23:00', nocheFin: '07:00',   // horario de noche de Eranovum (editable)
  electroverse: true,
  excluidosEV: EV_EXCLUIDOS,
};
let pagos = Object.assign(JSON.parse(JSON.stringify(PAGOS_BASE)), store.get('pagos', {}));
const guardaPagos = () => store.set('pagos', pagos);

const fmtEur = x => x.toFixed(2).replace('.', ',');
const hhmm = s => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
// ¿Es de noche a esa hora? (el tramo puede cruzar la medianoche, p. ej. 23:00–07:00)
function esNoche(d){
  const a = hhmm(pagos.nocheIni), b = hhmm(pagos.nocheFin), m = d.getHours() * 60 + d.getMinutes();
  if (a === null || b === null || a === b) return false;
  return a < b ? (m >= a && m < b) : (m >= a || m < b);
}
const tieneNoche = cta => cta.noche !== '' && cta.noche !== null && cta.noche !== undefined && !isNaN(+cta.noche);
function cuentaPropia(op){
  const n = norm(op);
  return pagos.cuentas.find(c => c.match && n.includes(norm(c.match))) || null;
}
function evCompatible(op){
  if (!pagos.electroverse) return false;
  const n = norm(op);
  return !pagos.excluidosEV.some(x => x && n.includes(norm(x)));
}
const puedePagar = c => !!cuentaPropia(c.o) || evCompatible(c.o);

// Tarifas de REVE por cargador: {id: [mínimo, máximo]} €/kWh
let TARIFAS = null;
fetch('data/tarifas.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null)
  .then(d => { if (d && d.cargadores) TARIFAS = d.cargadores; }).catch(() => {});

// Precio y forma de pago de un cargador a una hora. eur = €/kWh para calcular (null = sin dato)
function infoPrecio(c, fecha){
  fecha = fecha || new Date();
  const cta = cuentaPropia(c.o);
  if (cta){
    const noche = tieneNoche(cta) && esNoche(fecha);
    const eur = tieneNoche(cta) ? (noche ? +cta.noche : +cta.dia) : +cta.dia;
    return {eur, fuente: 'propio', pago: cta.nombre,
      txt: `${fmtEur(eur)} €/kWh · tu cuenta ${cta.nombre}${tieneNoche(cta) ? (noche ? ' (noche)' : ' (día)') : ''}`};
  }
  const ev = evCompatible(c.o), t = TARIFAS && TARIFAS[c.id];
  if (t){
    const rango = t[0] === t[1] ? fmtEur(t[0]) : fmtEur(t[0]) + '–' + fmtEur(t[1]);
    return {eur: (t[0] + t[1]) / 2, fuente: 'reve', pago: ev ? 'Electroverse' : null,
      txt: `${rango} €/kWh según REVE${ev ? ' · con Electroverse puede variar' : ''}`};
  }
  if (ev) return {eur: null, fuente: null, pago: 'Electroverse', txt: 'Precio sin datos · pagas con Electroverse'};
  return {eur: null, fuente: null, pago: null, txt: '⚠️ Aquí no puedes pagar con tus formas de pago'};
}
// App con la que se paga: la que elijas para el operador > tu cuenta propia > Electroverse > la de siempre
function appPago(c){
  if (opMap[c.o]) return appFor(c.o);
  const cta = cuentaPropia(c.o);
  if (cta){
    const a = apps.find(x => x.nombre && norm(x.nombre).includes(norm(cta.nombre)));
    if (a) return a;
  } else if (evCompatible(c.o)){
    const a = apps.find(x => x.id === 'electroverse');
    if (a) return a;
  }
  return appFor(c.o);
}

// ---------- Pantalla de Ajustes: "Mis formas de pago" ----------
function renderPagos(){
  const box = document.getElementById('cuentasList');
  if (!box) return;
  box.innerHTML = pagos.cuentas.map((c, i) => `
    <div class="app-item">
      <label>Nombre de la cuenta</label><input data-i="${i}" data-f="nombre" value="${esc(c.nombre)}">
      <label>Operador (palabra que sale en su nombre)</label><input data-i="${i}" data-f="match" value="${esc(c.match)}">
      <div class="two">
        <div><label>€/kWh de día</label><input data-i="${i}" data-f="dia" type="number" step="0.01" min="0" value="${esc(c.dia)}"></div>
        <div><label>€/kWh de noche</label><input data-i="${i}" data-f="noche" type="number" step="0.01" min="0" value="${esc(c.noche)}" placeholder="igual que día"></div>
      </div>
      <button class="small-btn" data-del="${i}">Quitar</button>
    </div>`).join('') || '<div class="muted">Sin cuentas propias.</div>';
  box.querySelectorAll('input').forEach(inp => inp.onchange = () => {
    const c = pagos.cuentas[+inp.dataset.i], f = inp.dataset.f;
    if (f === 'dia' || f === 'noche'){
      const v = parseFloat(String(inp.value).replace(',', '.'));
      c[f] = isNaN(v) || v < 0 ? (f === 'noche' ? '' : c[f]) : v;
    } else c[f] = inp.value.trim();
    guardaPagos(); renderPagos();
  });
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { pagos.cuentas.splice(+b.dataset.del, 1); guardaPagos(); renderPagos(); });
  document.getElementById('nocheIni').value = pagos.nocheIni;
  document.getElementById('nocheFin').value = pagos.nocheFin;
  document.getElementById('evOn').checked = pagos.electroverse;
  document.getElementById('evExcl').value = pagos.excluidosEV.join(', ');
}
document.getElementById('addCuenta').onclick = () => {
  pagos.cuentas.push({id: 'c' + Date.now(), nombre: 'Nueva cuenta', match: '', dia: 0.40, noche: ''}); guardaPagos(); renderPagos();
};
['nocheIni', 'nocheFin'].forEach(id => document.getElementById(id).onchange = e => {
  if (hhmm(e.target.value) !== null){ pagos[id] = e.target.value; guardaPagos(); } else e.target.value = pagos[id];
});
document.getElementById('evOn').onchange = e => { pagos.electroverse = e.target.checked; guardaPagos(); };
document.getElementById('evExcl').onchange = e => {
  pagos.excluidosEV = e.target.value.split(',').map(x => x.trim()).filter(Boolean); guardaPagos();
};
document.getElementById('evReset').onclick = () => { pagos.excluidosEV = EV_EXCLUIDOS.slice(); guardaPagos(); renderPagos(); };
renderPagos();
