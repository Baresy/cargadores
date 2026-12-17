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
| `index.html` | Mapa (Leaflet + markercluster en `lib/`), ficha de cargador, Ajustes, favoritos, apps por operador. Variables globales compartidas: `map`, `cluster`, `DATA`, `apps`, `opMap`, `favs`, `store`, `NATIVE`, `esc`, `km`, `show`, `hide`, `openCharger`, `appFor`, `appLink`, `iconFor`, `colorKw`, `myPos` |
| `estado.js` | Disponibilidad en tiempo real (REVE) vía `Android.estadoReve`; caché 12 min por punto; `pintaEstado`, `pintaEstadoParadas`, `paradasAveriadas` |
| `ruta.js` | Planificador: coches, OBD + calibración, buscador (Nominatim), rutas (OSRM), algoritmo de paradas, vuelta del taxi |
| `sw.js` | Service worker (red primero). Al cambiar JS, subir `?v=N` en las etiquetas `<script>` de `index.html` y la versión de la caché |
| `chargers.json` | Datos que usa la app (generado, no editar a mano) |
| `data/reve.json` | Estado de la descarga de REVE (generado) |
| `tools/convert.py` | XML DATEX II de la DGT → `dgt.json` |
| `tools/reve_sync.py` | Descarga emplazamientos de REVE → `data/reve.json` (completa semanal, incremental el resto) |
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
- `/connectors/tariffs` (sin explorar aún): tarifas por conector (~46.000, paginado).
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

No hay tests en el repo todavía. Lo que se ha usado: servidor local (`python3 -m http.server`) + Playwright (Chromium) con:
- `service_workers='block'` en el contexto (si no, el SW se salta los mocks),
- `page.route('**/*')` para simular OSRM, Nominatim (con cabecera `Access-Control-Allow-Origin: *`) y cortar los mapas,
- un `window.Android` falso con `add_init_script` (estadoReve, leerBateria…).
Para la API de REVE real: workflow temporal en GitHub Actions con el secreto (desde el entorno de Claude no hay acceso a mapareve.es).

## Cómo trabajar en este repo (Claude Code)

- Repositorio: https://github.com/Baresy/cargadores — clónalo (`git clone https://github.com/Baresy/cargadores`) y trabaja dentro.
- Se trabaja directamente en `main`: cada push publica la web en GitHub Pages en 1–2 minutos (y si cambia `android/`, compila la APK).
- Antes de subir: probar con Playwright (ver "Cómo probar"), subir `?v=N` de los scripts y la versión de caché de `sw.js`.
- Al terminar cada punto: contarle a Javier qué ha cambiado y qué tiene que hacer él (normalmente solo cerrar y abrir la app;
  reinstalar la APK solo si cambió `android/`).

## Hoja de ruta (decidida con Javier el 17/12/2026, aún sin empezar)

Orden: 1 → 2 → 3 → 4.

1. **Ordenar el código.** Sacar CSS y JS de `index.html` a ficheros (`css/app.css`, `js/mapa.js`, `js/ajustes.js`…), sin bundler
   (sigue siendo GitHub Pages tal cual). Añadir los tests de Playwright con mocks a `tests/` para comprobar cada cambio.
   Sin cambiar nada de lo que ve el usuario.

2. **Consumo ajustable por autovía, frío y calor** (el "consumo real aprendido" por OBD está DESCARTADO).
   - Consumo base del coche editable (ya existe en "Datos del coche").
   - Factores de aumento editables a mano por Javier, con valores por defecto razonables, por ejemplo:
     autovía/autopista +20 %, frío (< 5 °C) +20 %, calor (> 30 °C, aire acondicionado) +10 %.
   - Detección automática: autovía por tramo con la velocidad de OSRM (`annotations=speed`/`maxspeed` o tipo de vía);
     temperatura con Open-Meteo (gratis, con CORS) en origen/destino a la hora del viaje.
   - En la pantalla de ruta, interruptores ❄️ Frío / ☀️ Calor / 🛣️ Autovía con el valor automático pero que Javier pueda
     forzar, y mostrar en el resultado qué consumo se ha usado.

3. **Precios y con qué se paga.**
   - Javier paga, si puede, con **su cuenta de Eranovum**: **0,25 €/kWh de noche y 0,30 €/kWh de día**
     (horario de noche: PENDIENTE de confirmar con Javier). Si no, con **Electroverse**.
   - Sección "Mis formas de pago" en Ajustes: operadores donde tiene cuenta propia con su precio (fijo o día/noche),
     y Electroverse como opción general. Electroverse NO sirve en los operadores de la lista de arriba (Repsol, Endesa X Way…).
   - Precio de cada cargador: el propio de Javier si tiene cuenta; si no, el de REVE (`/connectors/tariffs`, descargado en
     GitHub Actions de forma incremental con `date_from`) avisando de que con Electroverse puede variar.
   - Planificador: solo proponer paradas donde Javier PUEDE pagar (cuenta propia o Electroverse compatible); mostrar coste
     por parada y total del viaje; opción de priorizar barato frente a rápido.
   - Ficha del cargador: €/kWh y con qué app pagar ("Abrir Eranovum" / "Abrir Electroverse").

4. **Estado en el propio mapa.** Colorear libre/ocupado automáticamente los **cargadores más cercanos** a Javier
   (5–10 como máximo), respetando el límite de REVE de 5 consultas/hora por punto (caché de 12 min). Necesita la APK
   (la API de REVE no admite llamadas desde la web).
