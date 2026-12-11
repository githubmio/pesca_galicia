/* =========================================================
   Pesca Galicia — lubina.js
   Reglas y textos para la pesca de la lubina. Todo lo que es
   "criterio de pesca" está aquí, para poder retocarlo sin tocar app.js.
   ========================================================= */
'use strict';

const LUBINA = {
  version: '14',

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
  /**
   * Consejos para el día y el horario elegidos, aplicando las reglas de
   * TIPS_HTML a las condiciones previstas. Devuelve { donde, cuando, como }:
   * listas de frases (HTML con solo <b>).
   * c = { wMax, wAvg, period, sst, wind:{v, gust, rel, dir}, tides:[{type, t, hm, coef, inWin}],
   *       phases:[{fase, desde, hasta}], sun:{sr, ss, srIn, ssIn}, month, from, to }
   */
  advice(c) {
    const donde = [], cuando = [], como = [];
    const w = c.wMax, cut = this.waveCuts;
    const low = c.tides.filter((e) => e.type === 'low'), high = c.tides.filter((e) => e.type === 'high');
    const lowIn = low.filter((e) => e.inWin), highIn = high.filter((e) => e.inWin);
    const big = w != null && w >= cut.high;

    // ---------- DÓNDE: tipo de playa según el oleaje ----------
    if (w == null) donde.push('Sin datos de oleaje para tu horario: mira la ola en la tabla antes de elegir playa.');
    else if (w < cut.calm) donde.push(`<b>Arenal grande.</b> Con poca mar (ola máx. ${this.fmt(w)} m) la lubina se acerca a las playas abiertas y largas.`);
    else if (w < cut.moderate) donde.push(`<b>Playa grande, de 1 km aprox.</b> La mar moderada (${this.fmt(w)} m) forma espuma en todo el arenal.`);
    else if (w < cut.high) donde.push(`<b>Playa mediana, de 300 a 400 m.</b> Con mar fuerte (${this.fmt(w)} m) las playas grandes rompen demasiado lejos y con corrientes.`);
    else donde.push(`<b>Playa pequeña y muy resguardada.</b> Con mucha mar (${this.fmt(w)} m) evita las playas grandes: corrientes y bajos peligrosos.`);
    if (w != null && w > 1.5 && w < cut.high) donde.push('Si vas a una playa muy grande con más de 1,5 m, se forman charcos y bajos irregulares: mejor otra más pequeña.');
    if ([11, 12, 1, 2, 3].includes(c.month)) donde.push('En invierno, las <b>playas con ocle</b> (algas) dan más resguardo y suelen tener pescado.');
    if (c.period != null) {
      if (c.period > 10) donde.push(`Mar de fondo largo (periodo ${this.fmt(c.period, 0)} s): las rompientes son potentes. Busca <b>fondos planos</b> y entradas protegidas, donde la ola llegue ya rota.`);
      else if (c.period >= 6 && c.period <= 8) donde.push(`Periodo ideal (${this.fmt(c.period, 0)} s): busca <b>fondo plano</b>, donde se forman aguas blancas oxigenadas de forma constante.`);
      else if (c.period < 4) donde.push(`Ola corta de viento (periodo ${this.fmt(c.period, 0)} s): poca espuma útil; busca la zona de la playa donde la ola rompa más ordenada.`);
    }

    // ---------- CUÁNDO: horas concretas dentro del horario ----------
    if (w != null && w < cut.calm) {
      const wins = low.map((lo) => { const hi = high.find((h) => h.t > lo.t); return hi ? [lo.t - 2 * 3600e3, hi.t + 2 * 3600e3, lo, hi] : null; })
        .filter((x) => x && x[1] > c.r0 && x[0] < c.r1);
      if (wins.length) cuando.push(`Poca mar: lo mejor es de 2 h antes de la bajamar a 2 h después de la pleamar: <b>${wins.map((x) => `${this.hm(Math.max(x[0], c.r0))}–${this.hm(Math.min(x[1], c.r1))}`).join('</b> y <b>')}</b> dentro de tu horario.`);
    }
    if (big) {
      const lowNear = low.filter((e) => e.t + 3600e3 > c.r0 && e.t - 3600e3 < c.r1);
      cuando.push(lowNear.length
        ? `<b>No pesques en bajamar</b> (${lowNear.map((e) => e.hm).join(' y ')}): con mucha mar se forman corrientes fuertes. Mejor de media marea hacia arriba.`
        : 'Con mucha mar, pesca de <b>media marea hacia arriba</b>.');
    } else if (w != null && w <= 1.5 && lowIn.length) {
      cuando.push(`En playas muy grandes conviene ir en <b>bajamar</b> (${lowIn.map((e) => e.hm).join(' y ')}).`);
    } else if (w != null && w > 1.5 && w < cut.high && low.length) {
      const mid = low.map((e) => e.t + 3 * 3600e3).filter((t) => t < c.r1);
      if (mid.length) cuando.push(`Con más de 1,5 m, en playas grandes entra <b>de media marea hacia arriba</b> (desde las ${mid.map((t) => this.hm(t)).join(' o las ')}).`);
    }
    // Línea del tiempo de tu horario: luz y tramos de marea, en orden
    const tl = [];
    if (c.sun.srIn) tl.push({ t: c.sun.sr, html: `<b>${this.hm(c.sun.sr)}, amanecer:</b> la hora y media alrededor es de las más activas.` });
    if (c.sun.ssIn) tl.push({ t: c.sun.ss, html: `<b>${this.hm(c.sun.ss)}, atardecer:</b> aprovecha la última luz.` });
    c.phases.forEach((ph) => {
      const r = `<b>${ph.desde}–${ph.hasta}`;
      if (ph.fase === 'paradaBaja') tl.push({ t: ph.t, html: big
        ? `${r}, bajamar:</b> con esta mar, <b>evítala</b> por las corrientes.`
        : `${r}, parando la bajamar:</b> pon el cebo o el señuelo justo por detrás de la rompiente principal.` });
      if (ph.fase === 'subiendo') tl.push({ t: ph.t, html: `${r}, subiendo la marea:</b> las lubinas se reparten por la playa; muévete y peina varias zonas.` });
      if (ph.fase === 'pleamar') tl.push({ t: ph.t, html: `${r}, pleamar:</b> el pescado se mueve libre por casi todo el escenario; prueba también orillas y bordes de piedra.` });
    });
    tl.sort((x, y) => x.t - y.t).forEach((x) => cuando.push(x.html));
    if (!cuando.length) cuando.push('Sin mareas ni luz especiales en tu horario: busca los cambios de marea más cercanos en la pestaña «Mareas y luna».');

    // ---------- CÓMO: calado, señuelo y lectura del agua ----------
    como.push('Lanza donde el agua cubra <b>entre 30 cm y 1 m</b>: la orilla y la primera rompiente.');
    if (c.sst != null) {
      if (c.sst < 12) como.push(`Agua fría (${this.fmt(c.sst)} °C): busca zonas <b>más profundas</b> y trabaja los señuelos <b>muy lentos</b>.`);
      else if (c.sst > 18) como.push(`Agua templada (${this.fmt(c.sst)} °C): la lubina come más al amanecer, al atardecer y de noche, y en zonas más profundas.`);
      else if (c.sst >= 13 && c.sst <= 16) como.push(`Agua en zona óptima (${this.fmt(c.sst)} °C): lubina activa; puedes recoger a ritmo normal.`);
    }
    if (c.wind && c.wind.v != null) {
      if (c.wind.v >= 38 || (c.wind.gust ?? 0) >= 60) como.push(`<b>Viento fuerte</b> (${this.fmt(c.wind.v, 0)} km/h${c.wind.gust ? `, rachas de ${this.fmt(c.wind.gust, 0)}` : ''}): cuidado en piedras y escolleras; plomos y señuelos pesados.`);
      else if (c.wind.rel === 'on' && c.wind.v >= 15) como.push(`Viento de mar (${c.wind.dir}, ${this.fmt(c.wind.v, 0)} km/h): levanta espuma y acerca el alimento a la orilla; <b>pesca las manchas de espuma</b>${c.wind.v >= 28 ? ', con plomos o señuelos algo más pesados para no perder el control' : ''}.`);
      else if (c.wind.rel === 'off' && c.wind.v >= 10) como.push(`Viento de tierra (${c.wind.dir}): aplana el agua y la aclara; lances largos y <b>señuelos naturales</b>, y aprovecha que puedes lanzar más lejos.`);
      else if (c.wind.v < 5) como.push('Sin viento: agua clara y lubina desconfiada; señuelos discretos y lances largos.');
    }
    if (w != null && w < cut.calm) como.push('Con poca mar el agua está clara: evita sombras y ruido en la orilla y aprovecha las primeras y últimas luces.');
    return { donde, cuando, como };
  },
  fmt(v, d = 1) { return v == null ? '–' : Number(v).toLocaleString('es-ES', { maximumFractionDigits: d }); },
  hm(ms) { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; },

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
