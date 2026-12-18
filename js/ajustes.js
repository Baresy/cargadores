'use strict';
// Pantalla de Ajustes y carga de datos
// ---------- Ajustes ----------
function appOptions(sel, withAuto){
  return (withAuto ? `<option value="">Automática</option>` : '') +
    apps.map(a => `<option value="${esc(a.id)}"${a.id===sel?' selected':''}>${esc(a.nombre)}</option>`).join('');
}
function renderApps(){
  const box = document.getElementById('appsList');
  box.innerHTML = apps.map((a,i) => `
    <div class="app-item">
      <label>Nombre</label><input data-i="${i}" data-f="nombre" value="${esc(a.nombre)}">
      ${NATIVE ? `<label>App del móvil</label>
      <select data-pick="${i}"><option value="">— Elegir de las instaladas —</option>${instaladas.map(x =>
        `<option value="${esc(x.pkg)}"${x.pkg===a.pkg?' selected':''}>${esc(x.nombre)}</option>`).join('')}</select>` : ''}
      <label>Paquete Android ${a.pkg ? '' : '<span style="color:#f59e0b">(sin poner: abrirá la búsqueda en Play Store)</span>'}</label>
      <input data-i="${i}" data-f="pkg" value="${esc(a.pkg)}" placeholder="https://play.google.com/store/apps/details?id=...">
      <button class="small-btn" data-del="${i}">Quitar</button>
    </div>`).join('');
  box.querySelectorAll('input').forEach(inp => inp.onchange = () => {
    const a = apps[+inp.dataset.i];
    a[inp.dataset.f] = inp.dataset.f === 'pkg' ? cleanPkg(inp.value) : inp.value.trim();
    save(); renderApps(); renderCfgSelects();
  });
  box.querySelectorAll('[data-pick]').forEach(sel => sel.onchange = () => {
    if (!sel.value) return;
    const a = apps[+sel.dataset.pick], x = instaladas.find(y => y.pkg === sel.value);
    a.pkg = sel.value;
    if (x && (!a.nombre || a.nombre === 'Nueva app')) a.nombre = x.nombre;
    save(); renderApps(); renderCfgSelects();
  });
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (apps.length <= 1) return;
    apps.splice(+b.dataset.del, 1); save(); renderApps(); renderCfgSelects();
  });
}
document.getElementById('addApp').onclick = () => {
  apps.push({id:'app'+Date.now(), nombre:'Nueva app', pkg:''}); save(); renderApps(); renderCfgSelects();
};
function renderCfgSelects(){
  const d = document.getElementById('defApp');
  d.innerHTML = appOptions(defApp, false);
  d.onchange = () => { defApp = d.value; save(); };
  renderOps();
}
function renderOps(focus){
  const box = document.getElementById('opsList');
  if (!DATA){ box.innerHTML = '<div class="muted">Sin datos cargados.</div>'; return; }
  const q = norm(document.getElementById('opFilter').value);
  const counts = {};
  DATA.cargadores.forEach(c => counts[c.o] = (counts[c.o]||0) + 1);
  let ops = Object.entries(counts).sort((a,b) => b[1]-a[1]);
  if (q) ops = ops.filter(([o]) => norm(o).includes(q));
  box.innerHTML = ops.slice(0, 80).map(([o,n]) => `
    <div class="op-item"><button class="star" data-fav="${esc(o)}" title="Favorito">${esFav(o) ? '⭐' : '☆'}</button><span title="${esc(o)}">${esc(o)} <span class="muted">(${n})</span></span>
    <select data-op="${esc(o)}">${appOptions(opMap[o]||'', true)}</select></div>`).join('');
  box.querySelectorAll('select').forEach(s => s.onchange = () => {
    if (s.value) opMap[s.dataset.op] = s.value; else delete opMap[s.dataset.op];
    save();
  });
  box.querySelectorAll('[data-fav]').forEach(b => b.onclick = () => { toggleFav(b.dataset.fav); renderOps(); });
}
document.getElementById('opFilter').oninput = () => renderOps();
function openCfg(op){
  document.getElementById('opFilter').value = op || '';
  renderApps(); renderCfgSelects(); if (window.renderPagos) renderPagos(); show('cfg');
  if (op) setTimeout(() => document.getElementById('opFilter').scrollIntoView({block:'start'}), 250);
}
document.getElementById('btnCfg').onclick = () => openCfg('');
document.getElementById('resetCfg').onclick = () => {
  if (!confirm('¿Volver a los ajustes iniciales?')) return;
  ['apps','opMap','defApp','pagos'].forEach(store.del);
  if (typeof PAGOS_BASE !== 'undefined') pagos = JSON.parse(JSON.stringify(PAGOS_BASE));
  apps = JSON.parse(JSON.stringify(DEFAULT_APPS)); opMap = {}; defApp = 'electroverse';
  openCfg('');
};

// ---------- Carga de datos ----------
function message(html){
  const m = document.createElement('div'); m.className = 'msg'; m.innerHTML = html; document.body.appendChild(m);
}
fetch('chargers.json', {cache:'no-cache'})
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => {
    DATA = d; render();
    if (favs === null){
      favs = [...new Set(d.cargadores.map(c => c.o).filter(o => /zunder|eranovum/i.test(o)))];
      store.set('favs', favs);
    }
    const f = new Date(d.generado);
    document.getElementById('dataInfo').textContent =
      `${d.cargadores.length} cargadores de ${d.min_kw} kW o más (de ${d.total_emplazamientos} emplazamientos). ` +
      `Actualizado: ${isNaN(f) ? d.generado : f.toLocaleString('es-ES')}. Fuente: ${d.fuente}.`;
  })
  .catch(() => message('<b>Aún no hay datos</b><p class="muted">Falta el archivo <code>chargers.json</code>. En GitHub, entra en <b>Actions → Actualizar cargadores → Run workflow</b> y espera un par de minutos.</p>'));

if (!NATIVE && /Android/i.test(navigator.userAgent)) document.getElementById('apkBox').style.display = 'block';
if (NATIVE && (!window.Android.leerBateria || !window.Android.estadoReve)){ // APK antigua: avisar de la nueva versión
  const bx = document.getElementById('apkBox'); bx.style.display = 'block';
  bx.querySelector('b').textContent = '📲 Hay una versión nueva de la app';
  bx.querySelector('.muted').textContent = 'Incluye la batería por OBD y la disponibilidad en tiempo real. Descárgala e instálala encima.';
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
