# Cargadores rápidos — contexto para Claude

App personal de Javier (taxista en Avilés, Asturias; coche: **Toyota bZ4X 2026**, también tiene un Deepal S05).
Mapa de cargadores de **50 kW o más** en España, disponibilidad en tiempo real, planificador de rutas con paradas
de carga (pensado para el taxi: ida + vuelta) y lectura de la batería por OBD.

- Web: https://baresy.github.io/cargadores/ (GitHub Pages, rama `main`, raíz)
- APK Android: https://github.com/Baresy/cargadores/releases/latest/download/cargadores.apk
- Idioma de la interfaz, comentarios y mensajes de commit: **español**. Javier no es programador: explicaciones sencillas.

## Arquitectura

Web estática **sin paso de compilación** (HTML + JS clásico, sin módulos ni bundler) que se sirve tal cual en GitHub Pages.
La APK es un **WebView que carga la web en vivo** + un puente nativo `window.Android`; casi todos los cambios son solo web
y no requieren reinstalar la APK.

| Fichero | Qué hace |
|---|---|
| `index.html` | Solo la estructura (barra, hojas de Ficha y Ajustes) y las etiquetas `<script>`/`<link>` con `?v=N` |
| `css/app.css` | Todos los estilos (incluidos los del planificador) |
| `js/base.js` | Ajustes guardados (`store`, `apps`, `opMap`, `favs`…), puente nativo (`NATIVE`), `appFor`, `appLink` |
| `js/mapa.js` | Mapa Leaflet, `render`, ficha del cargador (`openCharger`), filtros y ubicación (`myPos`) |
| `js/ajustes.js` | Pantalla de Ajustes (apps, operadores) y carga de `chargers.json` |
| `js/pagos.js` | Formas de pago: cuentas propias (Eranovum día/noche), Electroverse y sus exclusiones, tarifas de REVE (`data/tarifas.json`). `infoPrecio`, `appPago`, `puedePagar`, `esNoche` |
| `js/estado.js` | Disponibilidad en tiempo real (REVE) vía `Android.estadoReve`; caché 12 min por punto; `pintaEstado`, `pintaEstadoParadas`, `paradasAveriadas` |
| `js/cerca.js` | Estado en el mapa: aros libre/ocupado/averiado en los 8 cargadores más cercanos (`actualizarCerca`) |
| `js/ruta.js` | Planificador: coches, consumo ajustable, OBD + calibración, buscador (Nominatim), rutas (OSRM), algoritmo de paradas, vuelta del taxi, costes |
| `tests/` | Tests de Playwright con mocks: `python tests/run_tests.py` (ejecuta también `tests/test_*.py`) |
| `sw.js` | Service worker (red primero). Al cambiar JS/CSS, subir `?v=N` en `index.html` y la versión de la caché |

Todos los `.js` son scripts clásicos que comparten el ámbito global (orden de carga en `index.html`: base, mapa, ajustes, pagos, estado, ruta, cerca). Sin módulos.
| `chargers.json` | Datos que usa la app (generado, no editar a mano) |
| `data/reve.json` | Estado de la descarga de REVE (generado) |
| `tools/convert.py` | XML DATEX II de la DGT → `dgt.json` |
| `tools/reve_sync.py` | Descarga emplazamientos de REVE → `data/reve.json` (completa semanal, incremental el resto) |
| `tools/tarifas_sync.py` | Tarifas de REVE (`/connectors/tariffs`) → `data/tarifas_evse.json` (estado) y `data/tarifas.json` (`{id_cargador: [mín, máx]}` €/kWh, lo que lee la app) |
| `tools/build.py` | Junta REVE (principal) + DGT (solo los que REVE no tiene, a >120 m) → `chargers.json` |
| `android/` | App Android (Java, sin Kotlin): `MainActivity.java` (WebView + puente), `ObdBle.java` (OBD por BLE) |
| `.github/workflows/actualizar-datos.yml` | 2 veces al día: DGT + REVE → `chargers.json`, y hace commit |
| `.github/workflows/apk.yml` | Al cambiar `android/**`: compila la APK y la publica en Releases |

Formato de cada cargador en `chargers.json`: `{id, n (nombre), o (operador), lat, lon, kw, pts, con {conector: kW}, dir, ev [evse_id de los puntos ≥50 kW], src: "reve"|"dgt"}`.

### Puente nativo `window.Android` (MainActivity.java)
- `abrirApp(paquete)`: abre otra app como si pulsaras su icono (Chrome no lo permite desde la web: por eso existe la APK).
- `appsInstaladas()`: JSON `[{nombre, pkg}]`.
- `leerBateria()`: lee el SoC por OBD → `window.onBateriaObd(soc, error)`.
- `estadoReve(idsJson, clave, reqId)`: estado de hasta 40 puntos en paralelo (4 hilos) → `window.onEstadoReve(reqId, {evse_id: {status, upd} | {error, msg}})`.
- `version()`.

## Lecciones aprendidas (no repetir errores)

**API de REVE** (oficial, `https://www.mapareve.es/api/external/v1`, docs Swagger en `/docs/api/external/v1`):
- Clave en el secreto de GitHub `REVE_API_KEY`; en el móvil la pega el usuario en Ajustes (localStorage). **Nunca** en el repo (es público).
- La cabecera tiene que ir **exactamente** como `x-api-key` en minúsculas: con `X-Api-Key` devuelve 401. Por eso `urllib` de Python falla (capitaliza) y `reve_sync.py` usa `curl` por subprocess.
- Máximo **100** resultados por página (`limit` > 100 → 400). ~14.650 emplazamientos → ~147 páginas.
- Límite de **5 consultas por hora por consulta** (misma URL) + límite global (429). En la app: caché de 12 min por punto.
- En las URL, los `*` de los `evse_id` hay que codificarlos como `%2A` (sin codificar → 504).
- `/evses/{evse_id}/status` da `AVAILABLE | CHARGING | BLOCKED | RESERVED | OUTOFORDER | INOPERATIVE | PLANNED | REMOVED | UNKNOWN`.
- `/evses/operational_status` solo da un booleano (funciona / no funciona).
- `/connectors/tariffs` (explorado el 18/12/2026): lista (formato OCPI) de `{evse_id, connector_id, tariffs:[{elements:[{price_components:[{type, price, vat, step_size}], restrictions}]}]}`. Paginación `limit=100&page=N` (~456 páginas; funciona). **El `evse_id` de las tarifas es el UUID del punto (campo `id` del evse en `/locations`), NO el código `ES*XXX*…`** que usa `chargers.json`: por eso `tarifas_sync.py` recorre antes `/locations` para hacer el mapa UUID → código. El filtro `evse_id=` no filtra; `/evses` y `/evses/{id}/tariffs` dan 403 (solo `/evses/{id}`, `/evses/{id}/status`, `/locations`, `/connectors/tariffs`). Tipos de precio: `ENERGY` (€/kWh), `FLAT`, `PARKING_TIME`, `TIME`, `CONGESTION_TIME`. Restricciones: `start_time/end_time/day_of_week`, `max_power`, `start_date/end_date`, `min/max_duration`… Algunos puntos no tienen `ENERGY`. No se sabe si el `price` lleva IVA (trae `vat: 21`): la app lo muestra tal cual y avisa de que con Electroverse puede variar.
- La API no admite CORS: desde la web no se puede llamar, solo desde la APK (Java) o desde GitHub Actions.

**DGT**: el XML está en `https://nap.dgt.es/datex2/v3/miterd/EnergyInfrastructureTablePublication/electrolineras.xml` (la URL antigua de infocar.dgt.es da 502). Se actualiza cada 24 h y le faltan muchos cargadores: REVE es la fuente principal.

**OBD (bZ4X 2026, lector Vgate iCar Pro 2S por BLE)** — sacado de un log de Car Scanner:
- `ATSP6`, `ATSHDA5AE0`, `ATSP7` y luego `22F45B` → respuesta `62F45B xx`; **SoC = xx / 2,55** (ej. `DA` = 218 → 85,49 %).
- El % del OBD **no coincide** con el del cuadro (OBD 85,49 % ↔ cuadro 91 %; luego cuadro 90). Calibración por el usuario: pares `[obd, cuadro]` en localStorage (`obdCal`), recta por mínimos cuadrados si hay ≥2 puntos separados.
- Solo una app puede usar el lector a la vez (cerrar Car Scanner).
- El lector se busca por nombre (`vlink`, `icar`, `vgate`, `obd`…) y se guarda su MAC.

**Android / web**:
- Chrome añade `CATEGORY_BROWSABLE` a los `intent:` → no puede abrir apps sin deep link (por eso la APK).
- La APK se firma con `android/app/firma.keystore` (fija, para que cada APK nueva se instale encima). `versionCode` = `GITHUB_RUN_NUMBER`.
- `build.gradle` es Groovy: cuidado con `versionCode (expr).toInteger()` (se parsea mal): usar una variable.

**Planificador** (`planificar` en `ruta.js`): programación dinámica sobre los cargadores proyectados en la ruta
(pasillo de desvío configurable). Coste = minutos de carga + 6 min por parada + desvío + penalización si no es favorito.
Carga "lo justo" para llegar a la siguiente parada con `reservaParada` (15 %) + 3 % de margen. Ignora cargadores en los
últimos 10 km del destino final. Si una parada está entera fuera de servicio en REVE, la descarta y recalcula.
Vuelta del taxi: dos tramos OSRM (ida y vuelta) con los cargadores proyectados por tramo; destinos fijos garaje (guardado
solo en el móvil), Tanatorio de Avilés (Eranovum, id `1232f43f-c9ba-439f-bc1d-a01e128cb167`, descuento taxi) y Avilés.

**Electroverse** (app de pago por defecto): no funciona con Repsol (solo en Portugal), Endesa X Way, Tesla, Charging Together,
Plenoil, Punto Recargas, Zero Carbon, B:SM, Bonpreu, Maksu, Fenie, Naturgy… (revisado en su mapa el 16/12/2026).

## Cómo probar

`python tests/run_tests.py` (hace falta `pip install playwright` y `playwright install chromium`; en el PC de Javier hay un venv en `C:\Users\Manza\cargadores-venv`). Lanza un servidor local con hilos (¡con `request_queue_size` alto, si no se pierden scripts y los fallos son intermitentes!) y Playwright (Chromium) con:
- `service_workers='block'` en el contexto (si no, el SW se salta los mocks),
- `page.route('**/*')` para simular OSRM, Nominatim (con cabecera `Access-Control-Allow-Origin: *`) y cortar los mapas,
- un `window.Android` falso con `add_init_script` (estadoReve, leerBateria…).
Para la API de REVE real: workflow temporal en GitHub Actions con el secreto (desde el entorno de Claude no hay acceso a mapareve.es).

## Cómo trabajar en este repo (Claude Code)

- Repositorio: https://github.com/Baresy/cargadores — clónalo (`git clone https://github.com/Baresy/cargadores`) y trabaja dentro.
- Se trabaja en `main` (o en una rama y se fusiona, `--ff-only`): cada push publica la web en GitHub Pages en 1–2 minutos (y si cambia `android/`, compila la APK).
- Antes de subir: probar con Playwright (ver "Cómo probar"), subir `?v=N` de los scripts y la versión de caché de `sw.js`.
- Al terminar cada punto: contarle a Javier qué ha cambiado y qué tiene que hacer él (normalmente solo cerrar y abrir la app;
  reinstalar la APK solo si cambió `android/`).

## Hoja de ruta (decidida con Javier el 17/12/2026; puntos 1–3 hechos la noche del 17 al 18/12/2026)

1. ✅ **Ordenar el código.** CSS y JS fuera de `index.html` (`css/app.css`, `js/*.js`), sin bundler. Tests en `tests/`.

2. ✅ **Consumo ajustable por autovía, frío y calor.** En la pantalla de ruta, tres selectores ❄️ Frío / ☀️ Calor / 🛣️ Autovía
   (Auto / Sí / No). Auto = temperatura actual de Open-Meteo en origen y destino (frío < 5 °C, calor > 30 °C) y parte del
   trayecto con velocidad OSRM ≥ 85 km/h (`annotations=speed,distance`; recargo proporcional a esa parte). Porcentajes
   editables en "Datos del coche" (por defecto +20 % autovía, +20 % frío, +10 % calor). El resultado muestra el consumo usado.
   Simplificación: se usa la temperatura de ahora (no la de la hora del viaje) y un consumo medio para todo el trayecto.

3. ✅ **Precios y con qué se paga.** "Mis formas de pago" en Ajustes: cuentas propias con precio día/noche (por defecto Eranovum
   0,30 € día / 0,25 € noche, **noche de 23:00 a 07:00**, confirmado por Javier el 18/12/2026; el horario es editable) y Electroverse
   (con la lista editable de operadores donde no sirve). El planificador solo propone paradas donde se puede pagar (si no hay
   forma, reintenta incluyendo las demás y avisa), muestra €/kWh y coste por parada y total, y tiene "Priorizar: rápido / barato"
   (en barato, 1 € cuenta como 6 min). La ficha muestra el precio y abre la app con la que se paga.
   Precio sin cuenta propia: tarifas de REVE (`data/tarifas.json`, ver `tools/tarifas_sync.py` y la sección de la API).
   Estado de las tarifas de REVE: descarga completa de ~456 páginas; REVE corta por límite (429) hacia la página ~410, así que
   `tarifas_sync.py` guarda por dónde iba (`en_curso`, `pagina` en `data/tarifas_evse.json`) y sigue en la siguiente
   ejecución del workflow (2 al día). A partir de ahí, cada ejecución pide solo lo cambiado (`date_from`) y una vez por semana
   repite la completa. Primera descarga el 18/12/2026: ~5.500 de ~6.600 cargadores con precio de energía. Si un día falla,
   `continue-on-error` evita que se estropee la actualización de cargadores; la app sigue funcionando sin `data/tarifas.json`.

4. ✅ **Estado en el propio mapa** (18/12/2026, `js/cerca.js`). Con la APK y la clave de REVE, los **8 cargadores más cercanos**
   (a menos de 25 km, que cumplan el filtro de potencia) llevan un aro de color: 🟢 con el nº de puntos libres, 🟠 todos ocupados,
   🔴 ✕ todos averiados. Se consultan como mucho 6 puntos por cargador (≤40 por consulta) y se refresca al moverse más de 1,5 km
   o cada 12 min (la misma caché de `estado.js`, así se respeta el límite de 5/hora por punto). Posición con `watchPosition` de
   baja precisión. Texto "🟢 X de 8 cercanos con sitio libre" sobre el contador. Tests en `tests/test_cerca.py`.

### Lecciones de la noche del 17–18/12/2026
- `git push` desde el PC pide iniciar sesión en GitHub una vez (Git Credential Manager); luego funciona. Identidad de commit: `Baresy <Baresy@users.noreply.github.com>`.
- Los tests deben usar una ruta con cargadores cerca (la falsa pasa por Oviedo, Pajares, León, Valladolid y Adanero): una recta Avilés–Madrid no tiene ninguno y el planificador dice "no hay cargadores alcanzables".
- Los precios del consumo, como 22,75, se redondean a 22,7 o 22,8 según el flotante: los tests aceptan ambos.
- No subir `__pycache__` (hay `.gitignore`).
