'use strict';
// Ajustes guardados, apps de recarga y puente nativo
// ---------- Ajustes guardados ----------
const DEFAULT_APPS = [
  {id:'electroverse', nombre:'Electroverse', pkg:''},
  {id:'zunder',       nombre:'Zunder',       pkg:''},
  {id:'eranovum',     nombre:'Eranovum',     pkg:''},
];
const store = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem(k); }catch(e){} }
};
let apps   = store.get('apps', DEFAULT_APPS);
let opMap  = store.get('opMap', {});           // operador -> id de app
let favs   = store.get('favs', null);           // operadores favoritos (null = aún sin configurar)
const esFav = op => !!(favs && favs.includes(op));
function toggleFav(op){
  favs = favs || [];
  favs = esFav(op) ? favs.filter(x => x !== op) : favs.concat(op);
  store.set('favs', favs);
}
let defApp = store.get('defApp', 'electroverse');
let minKw  = store.get('minKw', 50);
const norm = s => (s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
let myPos  = null;

function save(){ store.set('apps', apps); store.set('opMap', opMap); store.set('defApp', defApp); }

// Dentro de la APK existe window.Android (abre apps directamente y lista las instaladas)
const NATIVE = !!(window.Android && window.Android.abrirApp);
let instaladas = [];
if (NATIVE){
  try { instaladas = JSON.parse(window.Android.appsInstaladas()) || []; } catch(e){ instaladas = []; }
  // Si una app no tiene paquete, se busca entre las instaladas por nombre
  let cambio = false;
  apps.forEach(a => {
    if (a.pkg) return;
    const hit = instaladas.find(x => norm(x.nombre).includes(norm(a.nombre)));
    if (hit){ a.pkg = hit.pkg; cambio = true; }
  });
  if (cambio) save();
}

// Extrae el paquete de un enlace de Play Store o lo deja tal cual
function cleanPkg(s){
  s = (s||'').trim();
  const m = s.match(/[?&]id=([\w.]+)/);
  return m ? m[1] : s.replace(/\s+/g,'');
}

// Qué app toca para un operador
function appFor(op){
  const id = opMap[op];
  let a = apps.find(x => x.id === id);
  if (!a){ // coincidencia por nombre (p.ej. operador "Zunder" -> app Zunder)
    const n = norm(op);
    a = apps.find(x => x.nombre && n.includes(norm(x.nombre)));
  }
  return a || apps.find(x => x.id === defApp) || apps[0];
}

// Enlace para abrir una app Android por paquete (con Play Store si no está instalada)
function appLink(a){
  if (!a) return '#';
  if (!a.pkg){
    return 'https://play.google.com/store/search?q=' + encodeURIComponent(a.nombre) + '&c=apps';
  }
  const play = 'https://play.google.com/store/apps/details?id=' + a.pkg;
  const isAndroid = /Android/i.test(navigator.userAgent);
  if (!isAndroid) return play;
  return 'intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package='
    + a.pkg + ';S.browser_fallback_url=' + encodeURIComponent(play) + ';end';
}

