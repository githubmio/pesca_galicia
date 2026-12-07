# Pesca Galicia — PWA (versión 13)

PWA ligera (HTML + CSS + JavaScript, sin compilación) con viento, oleaje, mar de fondo, mareas, luna, batimetría e isobaras para pescar en la costa gallega. Exporta las previsiones a Google Drive en JSON y permite analizarlas y compararlas después.

```
pesca/
├── index.html          Estructura de la app y carga de scripts
├── styles.css          Estilos de pantalla y de impresión (PDF)
├── config.js           Configuración: ID de cliente de Google, URL de MeteoGalicia
├── config.example.js   Plantilla de config.js
├── lubina.js           Reglas y textos de pesca de lubina (umbrales editables)
├── app.js              Lógica principal: mapa, datos, cálculos, informe, PDF
├── sync.js             Exportar a Google Drive, historial sincronizado, análisis
├── sw.js               Service worker (modo sin conexión)
├── manifest.json       Instalación como app
├── icon-192.png
├── icon-512.png
├── .nojekyll           Indica a GitHub Pages que sirva los ficheros tal cual
└── README.md
```

## 1. Probar en local

El service worker, el GPS y el inicio de sesión de Google exigen `https` o `localhost`:

```bash
cd pesca
python -m http.server 5500
# abre http://localhost:5500
```

En Windows el puerto 8080 puede estar reservado (`WinError 10013`); usa 5500, 3000 u 8888.

## 2. Publicar en GitHub Pages

GitHub Pages gratuito necesita un repositorio **público**: cualquiera puede leer los ficheros. Por eso `config.js` va **sin** la API Key de MeteoGalicia (ver apartado 4).

1. Crea una cuenta en github.com si no la tienes.
2. Pulsa **New repository**. Nombre, por ejemplo, `pesca-galicia`. Marca **Public** y pulsa **Create repository**.
3. En el repositorio vacío pulsa **uploading an existing file**. Arrastra **todos los ficheros de dentro** de la carpeta `pesca` (no la carpeta en sí) y pulsa **Commit changes**.
4. Ve a **Settings → Pages**. En **Source** elige **Deploy from a branch**, rama **main**, carpeta **/ (root)** y pulsa **Save**.
5. En uno o dos minutos la app estará en `https://TU_USUARIO.github.io/pesca-galicia/`.
6. En cada Android: abre esa dirección en Chrome, menú ⋮ → **Instalar aplicación**.

Para actualizar: en el repositorio, **Add file → Upload files**, arrastra los ficheros cambiados y **Commit changes**. Antes, sube la versión en los cinco sitios del apartado 8.

### Quitar la app de Netlify

1. En app.netlify.com abre el sitio.
2. **Site configuration → General → Danger zone → Delete this site** y confirma con su nombre.
3. En cada móvil, desinstala la app antigua (mantén pulsado el icono → Desinstalar).

La dirección nueva es otro sitio para el navegador: **los pesqueros guardados no pasan solos** de una dirección a otra. Apúntalos antes de desinstalar y guárdalos otra vez en la nueva. El historial de previsiones sí vuelve solo al pulsar **Sincronizar**, porque está en Google Drive.

## 3. Configurar Google Drive (para "Exportar previsiones")

Sin esta configuración la app funciona igual: al exportar avisa **"Exportación no configurada"** y guarda la previsión solo en el móvil. En cuanto se configure, lo pendiente se sube solo.

1. Entra en [console.cloud.google.com](https://console.cloud.google.com) con tu cuenta de Google y crea un proyecto, por ejemplo "Pesca Galicia".
2. **APIs y servicios → Biblioteca**: busca **Google Drive API** y pulsa **Habilitar**.
3. **Google Auth Platform** (o "Pantalla de consentimiento de OAuth"):
   - Tipo de usuario **Externo**, nombre de la app y tu correo de contacto.
   - En **Público** deja la app en modo **Prueba** y añade como **usuarios de prueba** las cuentas de Gmail de los 4 compañeros.
   - En **Acceso a datos** añade el permiso `https://www.googleapis.com/auth/drive.file`.
4. **Clientes → Crear cliente**, tipo **Aplicación web**. En **Orígenes de JavaScript autorizados** añade:
   - `https://TU_USUARIO.github.io` (sin la parte `/pesca-galicia`)
   - `http://localhost:5500` (para probar en local)

   No hace falta URI de redirección.
5. Copia el **ID de cliente** (termina en `.apps.googleusercontent.com`) en `config.js`:

```javascript
googleClientId: '1234567890-abcdefg.apps.googleusercontent.com',
```

El ID de cliente no es secreto: puede estar en el repositorio público.

Cosas a saber:

- **No crees la carpeta a mano.** Con el permiso `drive.file` la app solo ve lo que ella misma crea. La primera exportación crea "Datos app pesca en Galicia" en tu Drive. Si ya la creaste a mano, bórrala para no tener dos.
- La primera vez Google enseña un aviso de "app no verificada" porque está en modo Prueba: pulsa **Continuar**.
- Cada compañero exporta a **su propio** Google Drive.
- La sesión de Google dura una hora. Al exportar o al pulsar **Sincronizar** se renueva sola, a veces con una ventana breve.

## 4. API Key de MeteoGalicia (opcional)

Con clave, el resumen del día y las mareas salen de MeteoGalicia; sin ella, todo sale de Open-Meteo.

1. Pide la clave gratuita de MeteoSIX en la web de MeteoGalicia.
2. En cada móvil: engranaje → **API Key** → pegar → **Guardar ajustes**. Se guarda solo en ese móvil.

No la pongas en `config.js` si el repositorio es público.

La app usa la **API v5** de MeteoSIX (`https://servizos.meteogalicia.gal/apiv5`, manual v5.1). La misma clave de la v4 sirve; si algún móvil tenía guardada la dirección `apiv4`, la app la cambia sola.

**Probar conexión con MeteoGalicia** (en Ajustes): pide las mareas y la previsión de hoy y dice si funcionan o el motivo exacto del fallo:

| Mensaje | Qué hacer |
|---|---|
| La API Key no es válida (código 006) | Vuelve a pegar la clave, completa y sin espacios |
| El navegador no pudo conectar (bloqueo CORS o servidor caído) | Monta el proxy de abajo y pon su URL en «URL base de la API» |
| La dirección de la API no existe (HTTP 404) | Revisa «URL base de la API» |
| Cualquier otro código | Viene explicado en el propio mensaje (capítulo 9 del manual) |

Si el navegador bloquea las llamadas (CORS), monta un proxy y pon su URL en "URL base de la API". Ejemplo de Cloudflare Worker gratuito:

```js
export default {
  async fetch(req) {
    const u = new URL(req.url);
    const target = 'https://servizos.meteogalicia.gal/apiv5' + u.pathname + u.search;
    const r = await fetch(target);
    const h = new Headers(r.headers);
    h.set('Access-Control-Allow-Origin', '*');
    return new Response(r.body, { status: r.status, headers: h });
  },
};
```

### Mareas: de dónde salen las horas

1. **MeteoGalicia** (si hay API Key): pleamares y bajamares oficiales del puerto de MeteoGalicia más cercano a tu punto (15 puertos gallegos). Es la fuente buena.
2. **Open-Meteo** si MeteoGalicia falla o no hay clave. Su modelo global adelanta la marea unos 30 minutos respecto al puerto, así que la app **suma una corrección**:
   - por defecto `tideOffsetMin: 30` en `config.js`;
   - cada móvil puede cambiarla en Ajustes, en «Corrección de mareas de Open-Meteo»;
   - un puerto concreto puede llevar la suya, con `tideOffsetMin` en la lista `PORTS` de `app.js`.

El bloque de mareas indica siempre la fuente, la corrección aplicada y, si MeteoGalicia falló, el motivo.

## 5. Exportar, analizar y sincronizar

- **Exportar previsiones** (botón bajo la cabecera del informe): guarda la previsión en el historial del móvil y la sube a Google Drive como un fichero JSON. No duplica si se pulsa dos veces.
- **Análisis de previsiones pasadas** (botón del panel inferior):
  - Lista de previsiones guardadas, con buscador por pesquero, puerto o fecha.
  - **Ver informe**: vuelve a mostrar el informe completo tal como era.
  - **Comparar**: marca de 2 a 4 previsiones. Muestra gráficas hora a hora de viento, ola y mar de fondo, y una tabla con las diferencias respecto a la más antigua.
  - **Mismo día y lugar**: compara de golpe todas las previsiones del mismo día a menos de 2 km.
  - **Borrar**: la quita del móvil y la manda a la papelera de Drive.
- **Sincronización**:
  - Sube lo pendiente y trae lo exportado desde otro móvil con la misma cuenta.
  - Quita del historial lo que se borre en Drive.
  - Se hace al exportar, al pulsar **Sincronizar**, al recuperar la cobertura y al volver a la app si la sesión de Google sigue abierta.
- Si falta configuración o se deniega el permiso de Google, se avisa con **"Exportación no configurada"** y la app sigue funcionando.

## 6. Formato del JSON (para la app de análisis)

Un fichero por previsión exportada, en la carpeta "Datos app pesca en Galicia":

`prevision_AAAA-MM-DD_HH-HHh_LAT_LON_AAAAMMDD-HHMM.json` (día de pesca, horario, punto y momento de la exportación).

```jsonc
{
  "schema": "pesca-galicia/prevision",     // identifica el tipo de fichero
  "schemaVersion": 1,
  "exportId": "uuid",                        // identificador único
  "exportedAt": "2026-12-06T09:40:00.000Z",  // UTC
  "app": { "nombre": "Pesca Galicia", "version": "13" },
  "consulta": {
    "lat": 42.5, "lon": -8.95, "fecha": "2026-12-07", "desde": 8, "hasta": 14,
    "zonaHoraria": "Europe/Madrid", "pesquero": "Nombre o null",
    "puertoReferencia": { "nombre": "Vilagarcía de Arousa", "distanciaKm": 20.1 },
    "descargadoEn": "ISO UTC", "googleMaps": "https://..."
  },
  "resumen": {
    "dia":      { "cielo", "tempMaxC", "tempMinC", "probLluviaPct", "lluviaTotalMm", "fuente" },
    "horario":  { "vientoMedioKmh", "vientoMaxKmh", "rachaMaxKmh", "dirVientoDominante", "olaMaxM", "periodoOlaMedioS", "aguaMediaC", "lluviaMm" },
    "horas": [  // una fila por hora del horario (hora local)
      { "hora": "08:00", "vientoKmh", "beaufort", "rachasKmh", "dirViento", "dirVientoGrados",
        "olaM", "periodoOlaS", "dirOla", "fondoM", "periodoFondoS", "dirFondo", "marVientoM",
        "aguaC", "aireC", "presionHpa", "nubesPct", "probLluviaPct", "lluviaMm" }
    ],
    "lubina": {
      "agua":    { "mediaC", "nivel": "good|fair|bad", "texto" },
      "oleaje":  { "olaMaxM", "nivel": "calm|moderate|high|big", "texto" },
      "presion": { "inicioHpa", "cambio6hHpa", "escenario": "falling|rising|lowStable|highNew|highStable|normal", "titulo", "resumen", "comportamiento", "comoPescar": [], "horasPresionAlta" }
    },
    "marDeFondo": { "disponible", "alturaM", "periodoS", "direccion", "hayMarDeFondo", "nivel": 0-5, "clase", "veredicto", "energiaKwM", "rompienteM", "olaMaximaProbableM", "tendencia", "picoDia", "mezcla", "entradaCosta", "consejos": [] },
    "mareas":     { "puerto", "fuente", "referenciaAlturas", "correccionMin", "avisoMeteoGalicia", "tendenciaAlInicio", "extremos": [ { "tipo": "pleamar|bajamar", "fecha", "hora", "alturaM", "coeficiente", "coeficienteEstimado", "enHorario" } ] },
    "astro":      { "faseLunar", "iluminacionPct", "actividadLunar", "amanecer", "atardecer", "primeraLuz", "ultimaLuz", "salidaLuna", "puestaLuna", "periodosSolunares": [] },
    "isobaras":   { "hora", "presionPuntoHpa", "minGaliciaHpa", "maxGaliciaHpa" },
    "profundidadM": 6.4,
    "oleajeOrigen": { "puntoDesplazadoKm", "distanciaCeldaKm", "celda" },
    "avisos": []
  },
  "datos": { }  // datos brutos descargados (Open-Meteo, mareas, presión, malla de isobaras): sirven para redibujar el informe
}
```

Para la otra app:

- Usa `resumen` para analizar y cruzar con tus capturas por `consulta.fecha`, `consulta.desde`–`hasta` y la posición (`lat`, `lon` o `pesquero`).
- Varias exportaciones del mismo día son previsiones hechas en momentos distintos; ordénalas por `consulta.descargadoEn`.
- Acceso a los ficheros: con el permiso `drive.file`, Drive limita cada fichero a la app que lo creó. Si la otra app no consigue verlos, que use el mismo proyecto de Google Cloud o un permiso de lectura de Drive (`drive.readonly`). También puede leerlos desde una copia descargada de la carpeta.

## 7. Fuentes de datos

| Bloque | Fuente |
|---|---|
| Resumen del día | MeteoGalicia (con clave) o Open-Meteo Forecast |
| Tabla hora a hora, mar de fondo, temperatura del agua | Open-Meteo Forecast + Marine |
| Mareas | MeteoGalicia API v5 (con clave) o nivel del mar de Open-Meteo Marine en el puerto patrón, con corrección de hora |
| Lubina | Reglas de `lubina.js` sobre los datos anteriores |
| Luna y sol | SunCalc, en el propio móvil |
| Batimetría | EMODnet Bathymetry |
| Isobaras | Malla de 88 puntos de Open-Meteo, trazadas en el móvil |
| Exportación | Google Drive API v3 + Google Identity Services |

## 8. Actualizar la versión

Cambia la misma versión en los cinco sitios y sube la carpeta completa:

- `index.html`: `<meta name="app-version" content="13">` y el texto "Versión de la app: 13"
- `app.js`: `APP_VERSION`
- `lubina.js`: `version`
- `sync.js`: `PG_SYNC.version`
- `sw.js`: `VERSION = 'pg-v13'`

Si se mezclan versiones, la app lo avisa al abrirse.

## Aviso

Herramienta orientativa. Para la seguridad en el mar consulta siempre los avisos oficiales de MeteoGalicia, AEMET y Salvamento Marítimo.
