# Cargadores rápidos (≥50 kW)

Mapa de cargadores de 50 kW o más en España con datos oficiales de la DGT (Punto de Acceso Nacional).
Al tocar un cargador se abre la app de recarga que elijas para ese operador (Electroverse, Zunder, Eranovum…).

## Ponerla en marcha en GitHub Pages
1. Crea un repositorio nuevo (por ejemplo `cargadores`) y sube **todo** el contenido de esta carpeta, incluida la carpeta oculta `.github`.
2. **Settings → Actions → General → Workflow permissions**: marca *Read and write permissions* y guarda.
3. **Actions → Actualizar cargadores → Run workflow**. En 1–2 minutos aparece `chargers.json`.
   Después se actualiza solo todas las noches.
4. **Settings → Pages**: *Deploy from a branch*, rama `main`, carpeta `/ (root)`.
5. Abre la web en el móvil con Chrome → menú → *Añadir a pantalla de inicio*.

## Configurar las apps
Botón ⚙️:
- **Mis apps de recarga**: pega el enlace de Google Play de cada app (el que lleva `id=`). Sin enlace, el botón abre la búsqueda en Play Store.
- **App por defecto**: la que se abre si el operador no tiene app asignada.
- **Operadores**: elige qué app abrir con cada operador. Si el nombre del operador contiene el de una app (p. ej. "Zunder"), se elige sola.

## Pendiente
- Disponibilidad en tiempo real (libre/ocupado): la ficha ya tiene el hueco (`st` en el JSON); falta una fuente de datos fiable.
- Batería por OBD (Vgate iCar Pro 2S, Web Bluetooth).

Si el primer *Run workflow* falla con "no encontré ningún energyInfrastructureSite" o "ninguno de 50 kW",
el formato del XML no es el esperado: pasa el log del paso "Convertir a JSON".
