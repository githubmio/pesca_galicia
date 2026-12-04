/* =========================================================
   Pesca Galicia — lubina.js
   Reglas y textos para la pesca de la lubina. Todo lo que es
   "criterio de pesca" está aquí, para poder retocarlo sin tocar app.js.
   ========================================================= */
'use strict';

const LUBINA = {
  version: '11',

  /* ------------------------------------------------------
     CAMBIO 2 · Temperatura del agua
     Se redondea al grado: 13–16 óptima · 12, 17, 18 favorable · resto no óptima
     ------------------------------------------------------ */
  temperature(t) {
    if (t == null || isNaN(t)) return null;
    const r = Math.round(t);
    if (r >= 13 && r <= 16) return { level: 'good', text: 'Temperatura óptima para la lubina' };
    if (r === 12 || r === 17 || r === 18) return { level: 'fair', text: 'Temperatura favorable para la lubina' };
    return { level: 'bad', text: 'Temperatura no óptima para la lubina' };
  },

  /* ------------------------------------------------------
     CAMBIO 3 · Elección de playa según el oleaje
     Los rangos pedidos dejan huecos (0,6–0,8 y 1,9–2,0) y se solapan
     (1,2–1,5). Para que siempre haya un mensaje, los cortes son:
       < 0,7  → poca mar
       0,7 – 1,4 → moderada
       1,4 – 2,0 → alta
       ≥ 2,0 → mucha mar
     Cambia estos tres números si prefieres otros cortes.
     ------------------------------------------------------ */
  waveCuts: { calm: 0.7, moderate: 1.4, high: 2.0 },

  waves(h) {
    if (h == null || isNaN(h)) return null;
    const c = this.waveCuts;
    if (h < c.calm) return { level: 'calm', text: 'Olas inferiores a 0,6 metros, mejor arenales grandes (2 h antes de la bajamar y 2 h después de la pleamar)' };
    if (h < c.moderate) return { level: 'moderate', text: 'Olas moderadas: ir a playas grandes, de más de 1 km de longitud' };
    if (h < c.high) return { level: 'high', text: 'Olas altas: ir a playas medianas, de entre 300 y 400 metros' };
    return { level: 'big', text: 'Mucha mar: ir a playas pequeñas y protegidas, evitar la bajamar por las corrientes' };
  },

  /* ------------------------------------------------------
     CAMBIO 5 · Presión atmosférica
     Tendencia = cambio de presión en las 6 horas previas al inicio
     de tu salida. Umbrales editables:
     ------------------------------------------------------ */
  pressureCuts: {
    trend6h: 1.5,     // hPa en 6 h para considerar que sube o baja
    veryLow: 1005,    // presión muy baja
    high: 1020,       // presión alta
    stableHours: 48,  // horas seguidas de presión alta para "anticiclón asentado"
  },

  /**
   * @param ts  tiempos (ms naive, hora de Galicia)
   * @param ps  presiones hPa
   * @param tRef instante de referencia (inicio de la salida)
   */
  pressure(ts, ps, tRef) {
    const H = 3600e3, c = this.pressureCuts;
    const at = (t) => {
      let best = null, bd = Infinity;
      ts.forEach((x, i) => { const d = Math.abs(x - t); if (d < bd && ps[i] != null) { bd = d; best = ps[i]; } });
      return bd <= H ? best : null;
    };
    const p0 = at(tRef), p6 = at(tRef - 6 * H), p3 = at(tRef - 3 * H);
    if (p0 == null || p6 == null) return null;
    const d6 = p0 - p6;
    const d3 = p3 != null ? p0 - p3 : null;

    // Horas seguidas con presión alta hasta tRef
    let highHours = 0;
    for (let i = ts.length - 1; i >= 0; i--) {
      if (ts[i] > tRef) continue;
      if (ps[i] != null && ps[i] >= c.high) highHours++; else break;
    }

    let key;
    if (d6 <= -c.trend6h) key = 'falling';
    else if (d6 >= c.trend6h) key = 'rising';
    else if (p0 <= c.veryLow) key = 'lowStable';
    else if (p0 >= c.high) key = highHours >= c.stableHours ? 'highStable' : 'highNew';
    else key = 'normal';

    return { key, p0, d6, d3, highHours, ...this.PRESSURE_TEXT[key] };
  },

  PRESSURE_TEXT: {
    falling: {
      level: 'good',
      title: 'Barómetro bajando: corre a pescar',
      summary: 'Actividad máxima en la espuma.',
      behaviour: 'La lubina nota la caída de presión y se anticipa al temporal con un frenesí alimenticio. El aumento del oleaje oxigena el agua, levanta alimento del fondo y la espuma le da cobertura para cazar sin ser vista.',
      how: [
        'Acércate a zonas de rompiente, espumeros, playas con ola y puntas rocosas batidas.',
        'Usa señuelos llamativos y con buena vibración: minnows de buen lance, paseantes hundidos (sinking pencils), vinilos con cabezas plomadas pesadas o jigs que aguanten bien la corriente y el viento.',
      ],
    },
    lowStable: {
      level: 'good',
      title: 'Presión muy baja y estable: en pleno temporal',
      summary: 'Siguen activas si el mar no es peligroso ni está demasiado turbio.',
      behaviour: 'Las lubinas patrullan las zonas de corriente y resaca buscando peces pasto desorientados o cangrejos y gusanos desenterrados. Si el agua se vuelve “chocolate” (muy tomada por el barro), pueden desplazarse a zonas más resguardadas o a las rías.',
      how: [
        'Busca los límites entre el agua muy turbia y el agua más clara, o zonas de abrigo dentro de rías y puertos.',
        'Señuelos de colores muy visibles (blanco, chartreuse, rosa) o muy oscuros (negro o morado, que recortan bien la silueta).',
      ],
    },
    rising: {
      level: 'bad',
      title: 'Barómetro subiendo rápido: tómatelo con calma',
      summary: 'Pesca lenta, sutil y cerca del fondo.',
      behaviour: 'El peor escenario. El cambio repentino les genera estrés; además, al aclararse el agua y calmarse el mar pierden su camuflaje y se vuelven muy desconfiadas. Suelen fondearse, esconderse en cuevas o grietas y dejar de comer.',
      how: [
        'Pesca muy fina y técnica (finesse).',
        'Baja el diámetro de tus bajos de fluorocarbono.',
        'Vinilos naturales (imitaciones de lanzón o pequeños peces) recogidos muy despacio cerca del fondo, o paseantes en superficie al amanecer y al anochecer.',
      ],
    },
    highNew: {
      level: 'fair',
      title: 'Presión alta, anticiclón reciente',
      summary: 'Aún no se han acostumbrado: pesca fina y en horas de poca luz.',
      behaviour: 'Tras la subida, las lubinas tardan 2 o 3 días de estabilidad en volver a comer con normalidad. Mientras tanto están desconfiadas y evitan las aguas someras a plena luz.',
      how: [
        'Prioriza el alba, el ocaso y la noche.',
        'Pesca fina: bajos de fluorocarbono finos y vinilos naturales recogidos despacio cerca del fondo.',
      ],
    },
    highStable: {
      level: 'fair',
      title: 'Barómetro alto y estable',
      summary: 'Pesca de noche, al amanecer o al atardecer, con engaños muy naturales y buscando corrientes.',
      behaviour: 'Tras varios días de estabilidad, las lubinas se acostumbran a la presión alta y vuelven a comer, aunque de forma selectiva y cautelosa. Evitan las aguas someras a plena luz del día.',
      how: [
        'Horas clave: el alba, el ocaso y la noche.',
        'Busca zonas con corriente (bocas de rías, canales, estrechos) donde el agua se mueva aunque no haya olas.',
        'Señuelos de colores muy naturales (sardina, mújol, ayu, translúcidos) y recogidas erráticas, o topwater si el agua está en calma.',
      ],
    },
    normal: {
      level: 'neutral',
      title: 'Presión normal y sin cambios marcados',
      summary: 'La presión no da una señal clara: decide por el oleaje, la marea y la luz.',
      behaviour: 'Sin bajadas ni subidas destacables, el comportamiento de la lubina dependerá sobre todo del estado de la mar, del movimiento de la marea y de las horas de poca luz.',
      how: [
        'Aprovecha los cambios de marea y las horas del alba y el ocaso.',
        'Fíjate en la recomendación de playa según el oleaje.',
      ],
    },
  },

  /* ------------------------------------------------------
     CAMBIO 4 · Cuadro de consejos
     ------------------------------------------------------ */
  TIPS_HTML: `
    <h3>Consejos para la lubina: condiciones ideales</h3>
    <dl class="tips-ideal">
      <div><dt>Oleaje</dt><dd>entre 0,8 y 1,8 m</dd></div>
      <div><dt>Periodo de ola</dt><dd>entre 4 y 8 s</dd></div>
      <div><dt>Calado</dt><dd>máximo 1 m</dd></div>
    </dl>

    <h4>Temperatura del agua</h4>
    <ul>
      <li><b>Rango favorable:</b> 12–18 °C.</li>
      <li><b>Zona óptima:</b> 13–16 °C.</li>
      <li><b>Agua fría:</b> si el agua se enfría demasiado, busca zonas más profundas y trabaja los señuelos lentamente.</li>
    </ul>

    <h4>Elección de la playa según el oleaje</h4>
    <ul>
      <li><b>Poca mar (menos de 0,7 m):</b> busca arenales grandes. Acude desde 2 horas antes de la bajamar hasta 2 horas después de la pleamar.</li>
      <li><b>Mar moderada (0,8 a 1,4 m):</b> prioriza playas grandes (aprox. 1 km de longitud).</li>
      <li><b>Mar fuerte (1,4 a 1,8 m):</b> opta por playas medianas (300 a 400 metros).</li>
      <li><b>Mucha mar (más de 2 m):</b> busca playas pequeñas y muy resguardadas. Evita playas grandes y no pesques en bajamar por la fuerte generación de corrientes; es preferible pescar de media marea hacia arriba.</li>
      <li><b>Playas con ocle (algas):</b> suelen ofrecer mayor resguardo y son ideales para visitar durante el invierno.</li>
    </ul>

    <h4>Tipos de fondo</h4>
    <p>El escenario ideal es un fondo plano, donde se generen aguas blancas bien oxigenadas de forma constante, con periodos de ola de 6 a 8 segundos.</p>

    <h4>Profundidad de picada</h4>
    <p>Lanza en zonas donde el agua cubra entre 30 cm y 1 metro.</p>

    <h4>Según la marea</h4>
    <ul>
      <li><b>Parando la bajamar:</b> sitúa el cebo o señuelo justo por detrás de la rompiente principal.</li>
      <li><b>Subiendo la marea:</b> las lubinas pueden repartirse por distintas zonas de la playa.</li>
      <li><b>Plena pleamar:</b> el pescado tiende a moverse con libertad por casi todo el escenario.</li>
    </ul>

    <h4>¿Cuándo ir?</h4>
    <p><b>Playas muy grandes:</b> por lo general, conviene ir en bajamar. Evítalas si superan los 1,5 metros de ola, ya que se forman charcos y bajos irregulares; si decides entrar con más de 1,5 m, hazlo de media marea hacia arriba para reducir el riesgo por corrientes fuertes.</p>
  `,
};
