# Pesca Galicia — PWA

PWA ultraligera (HTML + CSS + JS vanilla, sin build) para consultar viento, oleaje, mareas y luna en cualquier punto de la costa gallega.

```
pesca-galicia/
├── index.html      Estructura: mapa, panel inferior, resultados, ajustes
├── styles.css      Tema de alto contraste (legible a pleno sol), sin fuentes externas
├── lubina.js     Reglas y textos de pesca de lubina (umbrales editables)
├── app.js          Toda la lógica (mapa, APIs, mareas, astronomía, caché)
├── manifest.json   Instalación como app
├── sw.js           Service Worker: shell offline, API network-first, teselas en caché
├── config.js     Tu API Key de MeteoGalicia (no lo compartas)
├── config.example.js  Plantilla sin clave
├── icon-192.png
└── icon-512.png
```

Peso total aproximado: unos 45 KB propios + Leaflet (≈40 KB gzip) + SunCalc (≈3 KB).

## Ejecutar

El Service Worker y el GPS exigen `https` o `localhost`:

```bash
cd pesca-galicia
python3 -m http.server 8080
# abre http://localhost:8080
```

Para el móvil, publica la carpeta tal cual en cualquier hosting estático con HTTPS (GitHub Pages, Netlify, Cloudflare Pages).

## Fuentes de datos

| Bloque | Con API Key de MeteoGalicia | Sin API Key |
|---|---|---|
| A · Resumen del día | MeteoSIX `getNumericForecastInfo` (temperatura, estado del cielo, precipitación) + probabilidad de lluvia de Open-Meteo | Open-Meteo Forecast |
| B · Tabla horaria | Open-Meteo Forecast + Marine | Igual |
| C · Mareas | MeteoSIX `getTidesInfo` (si falla, cae a Open-Meteo) | Open-Meteo Marine `sea_level_height_msl` en el puerto patrón más cercano |
| D · Luna y sol | SunCalc en el propio móvil | Igual |
| Lubina (agua, oleaje, presión) | Open-Meteo Marine (`sea_surface_temperature`) + presión horaria de 3 días; reglas en `lubina.js` | Igual |
| Batimetría | EMODnet Bathymetry (WMS + servicio de profundidad), sin clave | Igual |
| Isobaras de Galicia | Malla de 88 puntos de Open-Meteo, isobaras calculadas en el móvil | Igual |

Open-Meteo no necesita clave para uso no comercial.

## API Key de MeteoGalicia (MeteoSIX API v4)

1. Entra en la web de MeteoGalicia y busca la sección **MeteoSIX API** (servicios para desarrolladores / datos abiertos).
2. Rellena el formulario de solicitud de clave: es gratuita y llega por correo electrónico.
3. En la app, pulsa el botón de ajustes (engranaje), pega la clave y guarda. Se almacena solo en el `localStorage` del dispositivo.

Notas importantes:

- MeteoSIX recibe las coordenadas como `lon,lat` (ya contemplado en `app.js`).
- **CORS:** si el navegador bloquea las llamadas directas a `servizos.meteogalicia.gal`, monta un proxy mínimo y pon su URL en “URL base de la API”. Un Cloudflare Worker gratuito basta:

```js
export default {
  async fetch(req) {
    const u = new URL(req.url);
    const target = 'https://servizos.meteogalicia.gal/apiv4' + u.pathname + u.search;
    const r = await fetch(target);
    const h = new Headers(r.headers);
    h.set('Access-Control-Allow-Origin', '*');
    return new Response(r.body, { status: r.status, headers: h });
  },
};
```

  El proxy también sirve para guardar la clave en el servidor (añádela allí y quítala del cliente) si vas a publicar la app para otros usuarios.
- He escrito el análisis de la respuesta JSON de MeteoSIX de forma defensiva, pero conviene contrastar los nombres de campos (`days`, `variables`, `values`, `summary`, `state`, `height`) con el manual oficial de la API v4 al activar tu clave.

## Comportamientos clave

- **Punto en tierra:** si Open-Meteo Marine no devuelve oleaje, `findMarinePoint()` prueba anillos de 1, 2 y 3 km en 8 rumbos (una petición por anillo), usa el punto de mar válido más cercano, avisa al usuario y lo marca en azul en el mapa.
- **Sin cobertura:** cada consulta correcta se guarda en `localStorage`. Si falla la red, se muestra la última con un aviso y su fecha. El Service Worker además guarda la app, las respuestas de API y hasta 400 teselas del mapa.
- **Coeficiente de marea:** si la fuente no lo da, se estima como `95 × carrera / carrera media de vivas del puerto` y se marca con asterisco. Es orientativo; el oficial lo publica el Instituto Hidrográfico de la Marina.
- **Alturas de marea sin clave:** son respecto al nivel medio del mar (no al cero del puerto de los anuarios), así que no coinciden en valor absoluto con la tabla oficial, aunque sí en horas aproximadas y en carrera.
- **Zona horaria:** todo se muestra en hora de Galicia (Europe/Madrid). Los periodos solunares asumen que el móvil está en esa misma zona horaria.

## Aviso

Es una herramienta orientativa. Para seguridad en el mar consulta siempre los avisos oficiales de MeteoGalicia, AEMET y Salvamento Marítimo.
