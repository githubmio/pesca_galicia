# Pesca Galicia — PWA (versión 38)

PWA ligera (HTML + CSS + JavaScript, sin compilación) con viento, oleaje, mar de fondo, mareas, luna, batimetría e isobaras para pescar en la costa gallega. Exporta las previsiones a Google Drive en JSON y permite analizarlas y compararlas después.

```
pesca/
├── index.html          Estructura de la app y carga de scripts
├── styles.css          Estilos de pantalla y de impresión (PDF)
├── config.js           Configuración: ID de cliente de Google, URL de MeteoGalicia
├── config.example.js   Plantilla de config.js
├── lubina.js           Reglas y textos de pesca de lubina (umbrales editables)
├── especies.js         Lubina, sargo y dorada: calendario, zonas, nota del día y consejos (pesos editables)
├── actividad.js        Calendario de actividad: nota hora a hora y mejores franjas (pesos editables)
├── capturas.js         Conclusiones: cruza la previsión con las capturas de «Lo que hemos pescado»
├── invitaciones.js     Acceso solo por invitación (enlace o QR firmados)
├── qrcode.js           Generador de códigos QR (Kazuhiko Arase, licencia MIT)
├── invitaciones.json   (lo creas tú desde la app) llave pública y anuladas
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

Para actualizar: en el repositorio, **Add file → Upload files**, arrastra los ficheros cambiados y **Commit changes**. Antes, sube la versión en los ocho sitios del apartado 8.

### Quitar la app de Netlify

1. En app.netlify.com abre el sitio.
2. **Site configuration → General → Danger zone → Delete this site** y confirma con su nombre.
3. En cada móvil, desinstala la app antigua (mantén pulsado el icono → Desinstalar).

La dirección nueva es otro sitio para el navegador: **los pesqueros guardados no pasan solos** de una dirección a otra. Apúntalos antes de desinstalar y guárdalos otra vez en la nueva. El historial de previsiones sí vuelve solo al pulsar **Sincronizar**, porque está en Google Drive.

## 2a. Pestañas del informe (versión 14)

El informe de resultados se divide en pestañas, bajo la cabecera: **Mejores horas** (calendario de actividad), **Mapa** (zona y resumen del día), **Barómetro** (presión para la lubina e isobaras), **Viento y mar** (tabla hora a hora y mar de fondo), **Lubina** (agua y ola máxima, consejos para tu horario —dónde, cuándo y cómo— y los consejos generales desplegados), **Mareas y luna** y **Batimetría**. La app recuerda la última pestaña abierta. El PDF sigue incluyendo toda la información.

### Consejos de lubina para tu horario
En la pestaña «Especies», subpestaña «Lubina», el bloque **Lubina: dónde, cuándo y cómo** aplica los consejos generales (`LUBINA.TIPS_HTML`) a la previsión de tu horario: tipo de playa según la ola máxima, periodo de ola y fondo, horas concretas de marea (bajamar, subida, pleamar; con mucha mar, bajamares a evitar), amanecer y atardecer, calado, temperatura del agua y viento de mar o de tierra. Las reglas están en `LUBINA.advice()` (`lubina.js`).

## 2b. Calendario de actividad (versión 14)

Bloque nuevo justo debajo del resumen del día. Puntúa de 0 a 100 cada hora del **día elegido y del día siguiente** y da:

- La **mejor franja de 2 horas** de cada día (y hasta dos más), con su nivel: Muy alta (≥80), Alta (68–79), Media (55–67), Baja (40–54), Muy baja (<40).
- Si la mejor franja es de noche, también la **mejor con luz**.
- La mejor franja **dentro de tu horario** (Desde–Hasta).
- **Por qué un día es mejor que el otro**, factor a factor.
- Tabla hora a hora (actividad, marea ▲▼≈, ola, viento, luz, periodos solunares ●○) y, en cada franja, qué factores la favorecen (✓) o la penalizan (✗).

| Factor | Peso | Qué puntúa |
|---|---|---|
| Marea | 30 % | Movimiento del agua (curva entre extremos × coeficiente) y fase: primeras horas de llenante, repuntes. Con poca mar premia de 2 h antes de la bajamar a 2 h después de la pleamar; con mucha mar castiga la bajamar |
| Oleaje | 20 % | Ideal 0,8–1,8 m y periodo 5–9 s (los rangos de `lubina.js`) |
| Luz | 20 % | Alba y ocaso al máximo; noche buena; pleno día bajo (algo mejor si está cubierto) |
| Presión | 12 % | Escenario de `lubina.js` en las 6 h previas a cada hora: bajando es lo mejor, subiendo rápido lo peor |
| Viento | 10 % | Brisa de mar de 15–28 km/h lo mejor; de tierra alisa; >38 km/h o rachas ≥60 malo. Avisa de roladas |
| Solunar | 8 % | Periodos mayores (tránsitos lunares) y menores (salida y puesta), más fuertes con luna nueva o llena |

La temperatura del agua multiplica la nota del día (×0,93 favorable, ×0,82 fuera de rango) y con ola ≥3,5 m o rachas ≥70 km/h la hora queda en 20 como máximo. **Todo es editable** al principio de `actividad.js` (pesos, tablas, umbrales, duración de las franjas).

Las horas ya pasadas de hoy se ven atenuadas y no cuentan para las franjas. El día siguiente necesita una descarga extra (viento, presión, oleaje y mareas de los dos días), hecha en paralelo con el resto. Si el modelo de oleaje no llega tan lejos, se avisa. Las previsiones exportadas con la versión 13 se pueden abrir, pero solo puntúan el día elegido.

## 2q. Cefalópodos en «Especies» (versión 38)

- Nueva subpestaña **Cefalópodos** con **calamar**, **choco** y **pulpo** (reglas en `especies.js`: `CEF`, `WC`, `evaluateCef`, `adviceCef`, calendario, ficha, zonas y comparativa).
- Nota de 0 a 100: época 25 · mar 20 · luz 20 · agua (claridad y lluvia) 12 · marea 10 · viento 10, más temperatura del agua y luna (calamar de noche). Fuera de temporada no pasa de 60; con 1,5–2 m de ola no pasa de 40 y con más de 2 m, de 30.
- Reglas comunes: agua limpia, salada y tranquila; las lluvias fuertes (agua dulce en la ría) y el agua turbia tras un temporal restan.
- Calamar: octubre–febrero, atardecer y noche bajo las luces del puerto, pleamar, noches sin luna. Choco: marzo–junio, fondos de arena y algas en las rías, marea subiendo. Pulpo: junio–septiembre, roca y escolleras, agua templada, peso mínimo 1 kg y veda.
- Son tendencias generales de pesca, orientativas.

## 2p. Mis pesqueros por tipo, sin «Exportar previsiones» (versión 38)

- **Mis pesqueros** es un desplegable agrupado por tipo: Costa, Puerto, Río y Embalse (y «Sin tipo»). Al elegir uno se va a él; ✎ cambia el nombre o el tipo y ✕ lo borra. Los pesqueros antiguos toman el tipo de su nombre la primera vez.
- **Guardar pesquero** averigua solo el nombre y el tipo: primero una jornada de «Lo que hemos pescado» a menos de 300 m; si no, OpenStreetMap (puerto, espigón, playa, embalse, río o costa, con el pueblo más cercano si no hay nombre). Si no lo averigua, se escribe a mano.
- Se quita el botón **«Exportar previsiones»**: cada consulta se guarda sola en el móvil y las hechas desde «Lo que hemos pescado» también van a Drive y a «Análisis de previsiones pasadas».
- **Conclusiones: previsión + capturas** queda desactivado de momento.

## 2o. Pestaña «Alertas», MeteoGalicia primero y «Presión» (versión 32)

- **Alertas** (segunda pestaña, con el número de avisos y su color): para el día consultado y el siguiente.
  - Avisos oficiales de AEMET para Galicia (vía MeteoAlarm, `alertas.js`), los de la provincia del punto primero y el resto de Galicia plegado. Si no se pueden leer, enlace a AEMET y MeteoGalicia.
  - Tormentas: ahora mismo en el punto y en 16 puntos alrededor (20 y 40 km, solo si se consulta hoy); previstas en el punto o alrededor (código de tormenta de Open-Meteo y cielo de MeteoGalicia), y ambiente tormentoso (CAPE ≥ 1000 J/kg con chubascos).
  - Calculadas para pescar: rachas ≥ 70 km/h, viento ≥ 40 km/h, olas ≥ 3 m (amarillo ≥ 4, naranja ≥ 5,5, rojo ≥ 7), mar de fondo largo (≥ 1,5 m y ≥ 14 s), lluvia fuerte, niebla, calor y helada, con horas y fuente.
- **MeteoGalicia primero**: con clave, viento (velocidad y dirección), temperatura y lluvia del punto y altura, dirección y periodo del oleaje y temperatura del agua salen de MeteoGalicia (`getNumericForecastInfo`) en las horas que da; rachas y presión siguen de Open-Meteo. Bloque «Fuentes de datos» en «Viento y mar» con el origen de cada dato. Si MeteoGalicia falla, todo sale de Open-Meteo sin errores.
- Barómetro: el título «Lubina: presión» pasa a «Presión».

## 2n. Tipos de lugar nuevos de «Lo que hemos pescado» (versión 31)

- Conclusiones acepta los tipos Playa, Espigón y Rocas (además de Mar, Puerto y Embarcación).
- Las posiciones guardadas en «Posición de cada lugar» con los nombres viejos («Puerto de Cariño», «Playa Area Longa…») pasan a los nombres nuevos («Cariño», «Arealonga»…), una sola vez.

## 2m. «Leer de Google Drive» en Conclusiones (versión 30)

- Si «Lo que hemos pescado» está en el mismo móvil, el botón no sale: sus capturas ya se leen solas.
- Si Drive no deja ver `lo-que-hemos-pescado.json`, se explica el motivo: IDs de cliente distintos, otra cuenta de Google, o el fichero creado con otro ID.
- Al conectar con Google se propone la misma cuenta que usa «Lo que hemos pescado».

## 2l. ID de Google en Ajustes (versión 29)

- **Ajustes › Google Drive › ID de cliente de Google (OAuth)**: ya no hace falta ponerlo en `config.js`. Orden: lo escrito en Ajustes de este móvil > `googleClientId` de `config.js` > el de «Lo que hemos pescado» de este móvil (misma web). «Lo que hemos pescado» también usa este si el suyo está vacío: basta con ponerlo en una de las dos.

## 2k. Temporales recientes y consultas guardadas solas (versión 28)

- **Mejores horas › Temporales recientes**: ola máxima de cada uno de los 7 días antes del día consultado (Open-Meteo Marine) con barras. Si algún día llegó a 4 m o más, aviso en rojo con la estimación de los días que tarda el mar en asentarse y el agua en aclarar (3 a 6 días según la ola, +1 si llovió 30 mm o más en los 4 días anteriores) y del efecto ese día: fuerte, moderado, buena ventana o poco. Con 3 a 4 m: aviso de mar gruesa. Se guarda también en la previsión exportada (`resumen.temporal`).
- **Cada consulta se guarda sola** en el historial del móvil (marcada `auto`, las 40 últimas; no se sube a Drive ni sale en «Análisis»). Así «Lo que hemos pescado» puede copiarla en la jornada sin pulsar «Exportar previsiones». Exportar la sigue subiendo a Drive.
- **`#prevlq=<id>`**: abre la copia de la previsión que guarda la jornada de «Lo que hemos pescado» (la deja en `localStorage['pg.prevOpen']`), aunque este móvil ya no la tenga.
- **Conclusiones** usa también esa copia de la jornada cuando no encuentra la previsión en el historial.
- La sincronización con Drive ya no borra del móvil una previsión recién subida que Drive aún no lista.

## 2j. Nombres de las exportaciones, mar de fondo y enlace con «Lo que hemos pescado» (versión 27)

- **Nombre de las previsiones exportadas**: `prevision <lugar> <dd-mm-aaaa> <hh>-<hh>h.json`, por ejemplo `prevision Espigón de Burela 26-12-2026 07-13h.json`. El lugar es el nombre del pesquero guardado (a menos de 300 m); si no hay pesquero, la latitud y longitud. El PDF propone el mismo nombre.
- **Consejos de mar de fondo** para la pesca en general (no solo lubina).
- **Enlace directo** (lo usa «Lo que hemos pescado»):
  - `#q=lat,lon,aaaa-mm-dd,desde,hasta` consulta ese punto, día y horas; con `&export=1` la previsión se guarda en el historial para enlazarla a la jornada.
  - `#prev=<exportId>` abre una previsión guardada (si no está en este móvil, se vuelve a consultar con `q` si el día aún se puede consultar).
  - `&back=<url>` muestra el botón «↩ Volver» a la otra app.

## 2i. Pesquero en la cabecera y diálogos nuevos (versión 26)

- Si el punto consultado está a menos de 300 m de uno de «Mis pesqueros», la cabecera del informe muestra su nombre («📍 Espigón de Burela») y debajo el día, las horas y la latitud y longitud. También se ve en la etiqueta del punto del mapa y en el título de la pestaña del navegador.
- Las ventanas del navegador (`prompt`/`confirm`) se han cambiado por un diálogo propio (`pgAsk` en `app.js`): guardar y borrar pesquero, quitar la llave de GitHub, eliminar invitaciones anuladas y borrar previsiones.
- Los diálogos (Ajustes y estos nuevos) tienen esquinas redondeadas, sombra, fondo desenfocado, animación y la fila final de botones fija; en el móvil, Ajustes sale como hoja desde abajo.

## 2h. Copia de las llaves en Google Drive (versión 25)

Cada vez que cambia lo que lleva la copia de las llaves (llaves, llave de datos, lista de invitaciones o dirección de la app de capturas), el móvil del dueño la sube sola a su Drive: carpeta **«Datos app pesca en Galicia»** (la misma de las previsiones exportadas), fichero **«llaves pesca en Galicia dd-mm-aaaa hh:mm:ss.json»**. Después la **comprueba**: la vuelve a leer de Drive y la compara con lo enviado, y mira que esté en la carpeta y no en la papelera. Si no coincide, la manda a la papelera y avisa.

- Si no hay sesión de Drive abierta, sale abajo un aviso con el botón «Guardar en Drive» (la ventana de Google solo puede abrirse con un toque). Al abrir la app como dueño también se mira si falta copia; por ejemplo, cuando la llave de datos se creó en la app de capturas.
- En Invitaciones › Estado se ve la última copia comprobada y el botón «Guardar copia en Drive ahora». «Copia de las llaves» sigue descargando el fichero al móvil.
- Hace falta el ID de cliente de Google en `config.js` (el mismo de «Exportar previsiones»). La sincronización de previsiones no toca estos ficheros.
- Código: `saveKeysToDrive` en `sync.js`; `keysToDrive`, `keysBanner` y `backupSig` en `invitaciones.js`. La firma de la última copia se guarda en `pg.invDriveBackup`.

## 2f. Invitaciones que ven lo pescado (versión 22)

Al crear una invitación para «Lo que hemos pescado» (o las dos apps) hay una casilla **«Puede ver lo pescado»**. Si se marca, la invitación lleva la **llave de datos** del dueño (`admin.dataKey`, AES-256, se crea la primera vez) y esa persona puede leer el `datos.json` cifrado que publica la app de capturas. Sin marcar, ve la app vacía. La lista muestra «ve lo pescado» o «app vacía». Desde la versión 23, Ajustes tiene el botón **«Abrir «Lo que hemos pescado»»** para los invitados de las dos apps y para el dueño: como las dos apps están en la misma dirección web, la app de capturas usa la invitación guardada en Pesca Galicia. La llave de datos va en la copia de las llaves y se conserva al restaurarla. Para que la app de capturas publique sola, la llave de GitHub necesita acceso también a su repositorio.

## 2e. Tendencias de 7 días y orden de pestañas (versión 21)

Pestañas, en este orden: Mapa, Viento y mar, Barómetro, Mareas y luna, Batimetría, Mejores horas, **Tendencias** y Especies.

**Tendencias** va siempre desde la hora actual hasta dentro de 7 días, en el punto elegido, sea cual sea el día consultado (`fetchTrend` en `app.js`: una petición más de previsión, otra de oleaje y otra de mareas):

- **Resumen de la semana**: día más tranquilo y más duro, evolución de la presión y tabla por días (presión media con ↑ ↓ si cambia 3 hPa o más, viento máximo y rachas con dirección, ola máxima, mar de fondo máximo con su periodo). Colores con cortes de 20/35 km/h y 1,5/2,5 m (el mar de fondo de 14 s o más cuenta como más fuerte).
- **Barómetro**: gráfica con la línea de 1013 hPa, mínimo y máximo, y aviso de bajada o subida rápida (6 hPa o más en 24 h).
- **Mar de fondo**, **Viento** (medio y rachas) y **Oleaje**: gráficas con flechas de dirección (hacia dónde va) y resumen de máximos, días tranquilos y periodo largo.
- **Pleamares y bajamares**: curva de 7 días y tabla por días con horas, alturas y coeficiente. MeteoGalicia si hay clave y da la semana entera; si no, Open-Meteo en el puerto patrón con su corrección de minutos.

Las consultas exportadas antes de la versión 21 no tienen tendencias.

## 2d. Especies: lubina, sargo y dorada (versión 19)

La pestaña **Especies** (antes «Lubina») se basa en la guía «Pesca en el mar en Galicia: lubina, sargo y dorada». Todo está en `especies.js` y es orientativo.

- **¿Qué especie buscar?**: nota de 0 a 100 para cada especie con las condiciones de tu horario, ordenadas de mejor a peor, avisos de seguridad (más de 2 m de ola, mar de fondo de periodo largo, rachas fuertes) y las situaciones de la guía que encajan con el día.
- **Subpestañas Lubina, Sargo y Dorada**, cada una con: la nota del día y sus motivos a favor y en contra; **dónde, cuándo y cómo** para tu horario (zona de Galicia, mar, viento, tramos de marea y de luz con sus horas, temperatura del agua); y un **resumen** de la guía (calendario de los 12 meses con el mes elegido marcado, condiciones, mareas, equipo y cebos o señuelos, zonas, jornada tipo y talla mínima). La lubina conserva además sus bloques de `lubina.js` (agua y ola, consejos generales).
- **Nota del día** (`ESPECIES.W`): época hasta 25 puntos · mar hasta 25 (según la ola máxima: calma < 0,5 m, poca < 1, movida < 1,5, fuerte < 2, mucha ≥ 2) · luz hasta 20 (la mejor franja de tu horario: madrugada, amanecer, día, mediodía, atardecer, noche) · marea hasta 15 (el mejor tramo: subiendo, 2 h antes de la bajamar, bajamar, pleamar, bajando) · viento hasta 10. Ajustes: temperatura del agua (±5), agua turbia o clara estimada por la ola, la lluvia y la mar de los días previos, y +5/+8 si se viene de un temporal y la mar baja. Con 2 m o más de ola la nota no pasa de 45. Cortes: ≥ 80 muy buen día, ≥ 65 buen día, ≥ 50 regular, < 50 difícil.
- **Zona de Galicia** por coordenadas: Rías Baixas, Costa da Morte, Golfo Ártabro, Rías Altas y Costa de Lugo.
- **Temporal previo**: la app descarga también la altura de ola de los dos días anteriores (`prevWaves`). Las previsiones exportadas antes de la versión 19 no la tienen, así que en ellas no se detecta.

## 2c. Conclusiones: previsión + capturas (versión 14)

**Desde la versión 24**, Conclusiones lee sola las jornadas y capturas de «Lo que hemos pescado» guardadas en el mismo móvil (las dos apps están en la misma dirección web y comparten `localStorage`), incluidas las que comparte el dueño. Se actualizan al abrir la pantalla. Cargar un fichero o leer de Drive sigue funcionando para móviles sin la app de capturas.

Botón **Conclusiones: previsión + capturas** del panel inferior. Cruza las jornadas de la app «Lo que hemos pescado» con las condiciones de cada día y dice cuándo y en qué horarios pescáis más. Solo usa jornadas de **Mar**, **Puerto** y **Embarcación**.

1. **Datos → Cargar fichero**: la copia JSON que descarga «Lo que hemos pescado» (pestaña Datos). **Leer de Google Drive** solo funciona si las dos apps usan el mismo ID de cliente de Google (el permiso `drive.file` no deja ver ficheros de otra app).
2. **Posición de cada lugar**: la de la propia jornada (botón «📍 Guardar mi posición» de la app de capturas), la de otra jornada del mismo lugar, la de un pesquero guardado con el mismo nombre, o asignada aquí (pesquero, punto del mapa o «lat, lon»). Se guarda en el móvil (`pg.lugares`).
3. **Calcular condiciones**: para cada jornada, si exportaste la previsión de ese día a menos de 2 km se usa esa; si no, se descargan los datos de Open-Meteo de ese día (previsión o, si es de hace más de ~3 meses, su archivo histórico), el oleaje y el nivel del mar del puerto patrón. Se calcula la misma nota y los mismos factores que en el calendario, **en el horario real de la jornada** (hora de inicio y fin; si no están, el que corresponde al momento apuntado: amanecer = 1 h antes a 1 h después de la salida del sol, etc.). El resultado se guarda en el móvil (`pg.condiciones`).
4. Pestañas:
   - **Conclusiones**: resumen, qué grupos rinden un 30 % más que la media (con 3 salidas o más, marcados como indicio, tendencia o bastante fiable) y si la nota del calendario acierta (correlación de Spearman).
   - **Horarios**: piezas por hora pescada en franjas de 2 h. Usa la hora de cada captura si se apuntó ese mismo día; si no, reparte las piezas en el horario de la jornada.
   - **Factores**: tablas por nota, marea, coeficiente, presión, oleaje, viento, luz, momento, luna, periodo solunar, mejor franja y lugar; y la relación de cada factor del calendario con vuestras capturas, para ajustar los pesos de `actividad.js`.
   - **Jornadas**: una fila por jornada con sus condiciones y **Descargar datos cruzados (CSV)**.
   - Se puede filtrar por especie.

Desde la versión 17 cuenta también las jornadas de **Embarcación** y agrupa por **tipo de pesca** (los que se apuntan al editar la jornada en la app de capturas; una jornada con varios cuenta en cada uno).

Para que las conclusiones valgan, apuntad también las **salidas sin capturas** y la hora de inicio y fin.

## 2g. Invitaciones: quién puede usar las apps (versión 14)

Sin servidor y sin Cloudflare: tú firmas invitaciones con una llave que solo está en tu móvil, y las apps comprueban la firma.

**Activarlas (una vez):**
1. Engranaje → **Invitaciones** → **Crear mis llaves**.
2. **Copia de las llaves**: guarda el fichero fuera del móvil (tu Drive, por ejemplo). Si lo pierdes, tendrás que crear llaves nuevas y volver a invitar a todos. No se lo envíes a nadie.
3. Escribe la dirección de «Lo que hemos pescado».
4. **Descargar invitaciones.json** y súbelo a la raíz de este repositorio. Desde ese momento las dos apps piden invitación. Mientras no lo subas, siguen abiertas.

**Invitar:** **Nueva invitación** → nombre, apps (las dos, solo Pesca Galicia o solo Lo que hemos pescado), **activar antes de** (10 minutos, 1 hora, 1 día, 1 semana o sin plazo) y **puede usar la app** (siempre, 1 día… 1 año) → **Crear invitación**. El plazo para activar solo se comprueba cuando un móvil la abre por primera vez: con «10 minutos» y la persona escaneando el QR delante de ti, una foto del QR o el enlace reenviado después ya no sirven en otro móvil (quien ya la activó sigue entrando). Lo comprueba cada móvil con su propia hora, así que alguien que retrase a propósito el reloj podría saltárselo. Sale el código QR, el enlace y el botón **Compartir** (WhatsApp, correo…). Quien abre el enlace o escanea el QR entra directamente; también puede pegar el enlace en la pantalla de entrada. Con una invitación para las dos apps, Pesca Galicia le ofrece abrir la otra, y como están en el mismo dominio la reconoce sola.

**Anular:** **Anular** junto a la invitación solo lo apunta en tu móvil. Para que deje de valer: **Descargar invitaciones.json**, súbelo otra vez a GitHub y espera a que GitHub Pages lo publique (unos minutos). Vale en cuanto ese móvil vuelve a abrir la app con conexión. Mientras falte subirlo, la pantalla Invitaciones avisa de «cambios sin subir».

**Publicar desde el móvil (recomendado):** en Invitaciones → «Publicar en GitHub desde el móvil», pega una llave de GitHub (fine-grained token) limitada al repositorio `pesca_galicia` con el permiso **Contents: Read and write** (los pasos están en la propia pantalla). Desde entonces, al anular, reactivar o eliminar invitaciones la app sube sola `invitaciones.json` por la API de GitHub, y hay un botón **Publicar ahora**. La pantalla indica «Subido a GitHub… GitHub Pages lo publicará en unos minutos» hasta que el fichero nuevo está en línea. La llave solo se guarda en ese móvil (no va en el repositorio ni en la copia de las llaves); si caduca o pierdes el móvil, bórrala en github.com/settings/personal-access-tokens y crea otra.

**Eliminar:** las invitaciones anuladas tienen el botón **Eliminar** (y **Eliminar todas las anuladas**). Desaparecen de la lista, pero su código sigue anulado para siempre en `invitaciones.json` y en la copia de las llaves: no vuelven a valer ni se pueden reactivar.

**Tú** entras siempre desde el móvil donde están las llaves. En otro móvil tuyo: **Restaurar copia de las llaves**.

**Límite:** la comprobación se hace en el móvil y el código es público. Nadie puede fabricar una invitación sin tu llave, pero alguien con conocimientos podría copiar el código y quitar la comprobación. Esa copia, en otra dirección, no tendría Google Drive ni el proxy de MeteoGalicia, que solo aceptan `githubmio.github.io`.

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
  "app": { "nombre": "Pesca Galicia", "version": "14" },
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
    "actividad": {
      "pesos": { "marea": 0.3, "oleaje": 0.2, "luz": 0.2, "presion": 0.12, "viento": 0.1, "solunar": 0.08 },
      "dias": [  // [0] = día consultado, [1] = día siguiente
        { "fecha", "disponible", "puntuacionDia", "nivelDia",
          "franjas": [ { "desde": "08:00", "hasta": "10:00", "puntuacion": 76, "nivel": "Alta" } ],
          "mejorConLuz": null, "mejorEnHorario": { },
          "horas": [ { "hora": "08:00", "puntuacion", "nivel", "peligro",
                       "factores": { "marea": { "nota": 0-100, "texto" }, "oleaje", "luz", "presion", "viento", "solunar" } } ] }
      ]
    },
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
| Calendario de actividad | `actividad.js` sobre los datos anteriores (más una descarga del día siguiente) y SunCalc |
| Conclusiones | Capturas de «Lo que hemos pescado» + previsión exportada u Open-Meteo histórico (`historical-forecast-api.open-meteo.com`) |
| Luna y sol | SunCalc, en el propio móvil |
| Batimetría | EMODnet Bathymetry |
| Isobaras | Malla de 88 puntos de Open-Meteo, trazadas en el móvil |
| Exportación | Google Drive API v3 + Google Identity Services |

## 8. Actualizar la versión

Cambia la misma versión en los ocho sitios y sube la carpeta completa:

- `index.html`: `<meta name="app-version" content="38">` y el texto "Versión de la app: 38 (31 dic 2026)"
- `app.js`: `APP_VERSION` y su fecha, `APP_DATE` (la que se ve junto al número)
- `lubina.js`: `version`
- `actividad.js`: `ACTIVIDAD.version`
- `capturas.js`: `CAPTURAS.version`
- `invitaciones.js`: `INV.version`
- `sync.js`: `PG_SYNC.version`
- `sw.js`: `VERSION = 'pg-v38'`

Si se mezclan versiones, la app lo avisa al abrirse.

### Aviso de versión nueva

El panel inferior muestra la versión instalada («Versión 14 · al día»). La app lee la versión del `index.html` publicado (la etiqueta `app-version`) al abrirse, al volver a ella, al recuperar la cobertura y cada 30 minutos. Si la publicada es mayor, avisa y muestra el botón **Actualizar**, que renueva el service worker y recarga la app: ya no hace falta cerrarla y abrirla dos veces.

- Basta con subir la versión en los ocho sitios de arriba (y la fecha en `APP_DATE`); no hay que tocar nada más.
- **Sube siempre el número al publicar cambios.** Si publicas con el mismo número, los móviles reciben los ficheros nuevos al abrir la app, pero el aviso «hay una nueva» no salta.
- GitHub Pages puede tardar unos minutos (hasta ~10) en servir el fichero nuevo, así que el aviso puede llegar con ese retraso.
- Los móviles que aún tengan la versión 13 no tienen este aviso: esa primera vez hay que cerrar y abrir la app dos veces.

## Aviso

Herramienta orientativa. Para la seguridad en el mar consulta siempre los avisos oficiales de MeteoGalicia, AEMET y Salvamento Marítimo.
