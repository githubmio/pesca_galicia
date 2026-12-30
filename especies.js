/* =========================================================
   Pesca Galicia — especies.js
   Lubina, sargo, dorada y cefalópodos (calamar, choco y pulpo): calendario, zonas de Galicia, valoración
   del día y consejos según las condiciones de tu horario.
   Basado en la «Guía completa de pesca en el mar en Galicia: lubina,
   sargo y dorada». Todo es orientativo: tendencias de pesca, no
   reglas absolutas ni estadísticas de capturas.
   Los números (pesos y cortes) se pueden retocar aquí sin tocar app.js.
   ========================================================= */
'use strict';

const ESPECIES = {
  version: '36',

  ART: { lubina: 'la lubina', sargo: 'el sargo', dorada: 'la dorada', calamar: 'el calamar', choco: 'el choco', pulpo: 'el pulpo' },
  /** Cefalópodos: se ven juntos en la subpestaña «Cefalópodos» */
  CEF: ['calamar', 'choco', 'pulpo'],
  LIST: [
    { key: 'lubina', name: 'Lubina', alt: 'Robaliza' },
    { key: 'sargo', name: 'Sargo', alt: 'Sargo común' },
    { key: 'dorada', name: 'Dorada', alt: 'Dourada' },
    { key: 'calamar', name: 'Calamar', alt: 'Lura', grupo: 'cef' },
    { key: 'choco', name: 'Choco', alt: 'Sepia', grupo: 'cef' },
    { key: 'pulpo', name: 'Pulpo', alt: 'Polbo', grupo: 'cef' },
  ],

  /* ------------------------------------------------------
     Zonas de Galicia (aproximadas, por coordenadas)
     ------------------------------------------------------ */
  ZONAS: {
    baixas: { name: 'Rías Baixas', lubina: 'Muy interesante', sargo: 'Muy interesante', dorada: 'Especialmente interesante en zonas resguardadas',
      calamar: 'Muy interesante en puertos y bocas de ría', choco: 'Excelente en el interior de las rías', pulpo: 'Muy interesante en puertos y escolleras' },
    morte: { name: 'Costa da Morte', lubina: 'Excelente potencial', sargo: 'Excelente potencial', dorada: 'Más irregular',
      calamar: 'Interesante en puertos resguardados', choco: 'Más localizado, en el fondo de las rías', pulpo: 'Muy interesante en fondos de roca' },
    artabro: { name: 'Golfo Ártabro', lubina: 'Muy interesante', sargo: 'Muy interesante', dorada: 'Interesante en playas y fondos mixtos',
      calamar: 'Muy interesante en puertos y diques', choco: 'Interesante en las rías de Ares, Betanzos y Ferrol', pulpo: 'Interesante en diques y escolleras' },
    altas: { name: 'Rías Altas', lubina: 'Muy interesante', sargo: 'Excelente potencial', dorada: 'Más localizada',
      calamar: 'Interesante en puertos', choco: 'Interesante en el interior de las rías', pulpo: 'Interesante en roca y puertos' },
    lugo: { name: 'Costa de Lugo', lubina: 'Interesante', sargo: 'Muy interesante', dorada: 'Más irregular',
      calamar: 'Interesante en puertos con luz', choco: 'Más localizado: rías de Viveiro, Foz y Ribadeo', pulpo: 'Interesante en puertos y escolleras' },
  },
  /** Zona de la costa gallega para unas coordenadas (null fuera de Galicia) */
  zona(lat, lon) {
    if (lat == null || lon == null || lat < 41.8 || lat > 43.85 || lon < -9.4 || lon > -7.0) return null;
    let k;
    if (lon >= -7.68) k = 'lugo';                           // A Mariña lucense (desde el río Sor)
    else if (lat < 42.85) k = 'baixas';                     // de Muros-Noia hacia el sur
    else if (lon < -8.5) k = 'morte';                       // de Fisterra a Malpica-Caión
    else if (lat < 43.55 && lon < -8.0) k = 'artabro';      // A Coruña, Ferrol, Betanzos, Ares
    else k = 'altas';                                       // Cedeira, Ortigueira, Cariño, Bares
    return { key: k, ...this.ZONAS[k] };
  },
  /** Sitios que estudiaría la guía para cada especie */
  SITIOS: {
    lubina: 'bajos rocosos de Oia, Cabo Silleiro, Baroña y distintos sectores de la Costa da Morte',
    sargo: 'pedreros de Bergantiños, la Costa da Morte y las zonas rocosas de las Rías Baixas',
    dorada: 'playas arenosas y zonas de ría del sur de Galicia, con fondos mixtos y desembocaduras',
    calamar: 'puertos, diques y espigones con luces que caen al agua, y bocas de ría con corriente y agua limpia',
    choco: 'fondos de arena y fango, transiciones de arena a roca, zonas con algas, canales y entradas de ría, puertos y alrededores de las bateas',
    pulpo: 'fondos rocosos naturales con grietas, agujeros y bloques, escolleras y fondos mixtos de arena y roca',
  },

  /* ------------------------------------------------------
     Calendario: valoración de cada mes (r: 1 baja … 5 excelente)
     ------------------------------------------------------ */
  MESES: ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'],
  RLAB: { 1: 'Baja', 1.5: 'Baja-media', 2: 'Media', 2.5: 'Media-alta', 3: 'Buena', 4: 'Muy buena', 5: 'Excelente' },
  CAL: {
    lubina: [
      [2, 'Variable: hay ejemplares, pero la reproducción y la temperatura condicionan su comportamiento'],
      [2, 'Variable: hay ejemplares, pero la reproducción y la temperatura condicionan su comportamiento'],
      [4, 'Recuperación progresiva de la actividad en la costa'],
      [4, 'Recuperación progresiva de la actividad en la costa'],
      [5, 'Mucha actividad alimenticia y presencia de peces pasto'],
      [5, 'Mucha actividad alimenticia y presencia de peces pasto'],
      [3, 'Actividad concentrada en amaneceres, atardeceres y noches'],
      [3, 'Actividad concentrada en amaneceres, atardeceres y noches'],
      [5, 'Alimentación intensa en muchos escenarios costeros'],
      [5, 'Alimentación intensa en muchos escenarios costeros'],
      [4, 'Muy interesante con la mar apropiada'],
      [2.5, 'Variable, con posibilidades de ejemplares grandes'],
    ],
    sargo: [
      [2, 'Actividad variable: época de reproducción'],
      [2, 'Actividad variable: época de reproducción'],
      [2.5, 'Empieza a mejorar en muchos escenarios'],
      [4, 'Mayor presencia en zonas de alimentación'],
      [4, 'Mayor presencia en zonas de alimentación'],
      [5, 'Excelente en rompientes y pedreros'],
      [5, 'Excelente en rompientes y pedreros'],
      [4, 'Muy interesante, sobre todo con agua oxigenada'],
      [5, 'Buen momento con mar movida'],
      [5, 'Buen momento con mar movida'],
      [3, 'Interesante en zonas profundas y rocosas'],
      [2, 'Puede pescarse, pero las condiciones son más exigentes'],
    ],
    dorada: [
      [1, 'Menor presencia en la costa en muchos escenarios'],
      [1, 'Menor presencia en la costa en muchos escenarios'],
      [2, 'Empieza a mejorar con el calentamiento del agua'],
      [2, 'Empieza a mejorar con el calentamiento del agua'],
      [3, 'Puede aumentar su presencia en zonas costeras'],
      [3, 'Puede aumentar su presencia en zonas costeras'],
      [4, 'Interesante en aguas templadas'],
      [4, 'Interesante en aguas templadas'],
      [5, 'Buen momento para buscarlas'],
      [5, 'Posibilidad de ejemplares grandes'],
      [3, 'Sigue siendo interesante si el agua conserva temperatura'],
      [1.5, 'Menos regular en la costa abierta gallega'],
    ],
    calamar: [
      [4, 'Pueden seguir siendo buenos; plena época de reproducción cerca de la costa'],
      [4, 'Pueden seguir siendo buenos; plena época de reproducción cerca de la costa'],
      [3, 'Sigue la reproducción: todavía interesante'],
      [2.5, 'Final de la época fuerte, pero no lo descartes'],
      [2, 'Menos habitual desde costa, pero no lo descartes'],
      [2, 'Menos habitual desde costa, pero no lo descartes'],
      [2, 'Menos habitual desde costa, pero no lo descartes'],
      [2, 'Menos habitual desde costa, pero no lo descartes'],
      [2.5, 'Empiezan a verse calamares en puertos y bocanas'],
      [4, 'Empieza una época interesante'],
      [5, 'Buen mes para probar'],
      [5, 'Buen mes para probar; empieza la reproducción intensa'],
    ],
    choco: [
      [3, 'Ya hay actividad reproductora: no descartes su presencia'],
      [3, 'Ya hay actividad reproductora: no descartes su presencia'],
      [5, 'Periodo muy interesante: se acerca a las zonas de puesta'],
      [5, 'Periodo muy interesante: se acerca a las zonas de puesta'],
      [5, 'Todavía con actividad reproductora'],
      [3, 'Todavía puede haber actividad reproductora'],
      [2, 'Menos buscado, pero no desaparece'],
      [2, 'Menos buscado, pero no desaparece'],
      [2, 'Menos buscado, pero no desaparece'],
      [2, 'Menos buscado, pero no desaparece'],
      [2, 'Menos buscado, pero no desaparece'],
      [3, 'Empieza la reproducción en Galicia: no lo descartes'],
    ],
    pulpo: [
      [3, 'Se puede buscar; actividad según la temperatura y el alimento'],
      [3, 'Se puede buscar; actividad según la temperatura y el alimento'],
      [3, 'Se puede buscar; actividad según la temperatura y el alimento'],
      [3, 'Se puede buscar; antes de la veda de primavera'],
      [1, 'Veda del pulpo (en 2026, del 1 de mayo al 1 de julio, también para la pesca recreativa)'],
      [1, 'Veda del pulpo (en 2026, del 1 de mayo al 1 de julio, también para la pesca recreativa)'],
      [4, 'Buen periodo al terminar la veda'],
      [4, 'Buen periodo con el agua templada'],
      [4, 'Buen periodo con el agua templada'],
      [4, 'Buen periodo en roca y escolleras'],
      [3, 'Se puede buscar; más irregular con los temporales'],
      [3, 'Se puede buscar; actividad según la temperatura y el alimento'],
    ],
  },
  /** { r, label, txt } del mes (1–12) */
  mes(sp, m) {
    const [r, txt] = this.CAL[sp][m - 1];
    return { r, label: this.RLAB[r], txt, name: this.MESES[m - 1] };
  },

  /* ------------------------------------------------------
     Valoración del día (0–100). Pesos máximos de cada factor:
       época 25 · mar 25 · luz 20 · marea 15 · viento 10
       + ajustes por temperatura del agua, transparencia y temporal.
     Cortes de la nota: ≥ 80 muy buen día · ≥ 65 buen día · ≥ 50 regular · < 50 difícil
     ------------------------------------------------------ */
  W: {
    mes: 5,  // puntos por cada punto de valoración del mes (5 × 5 = 25)
    // mar por clase de ola máxima en tu horario
    mar: {
      lubina: { calma: 8, poca: 18, movida: 25, fuerte: 15, peligro: 3 },
      sargo: { calma: 5, poca: 15, movida: 25, fuerte: 18, peligro: 3 },
      dorada: { calma: 22, poca: 25, movida: 8, fuerte: 3, peligro: 0 },
    },
    // luz: la mejor franja que entre en tu horario
    luz: {
      lubina: { amanecer: 20, atardecer: 20, noche: 16, madrugada: 18, mediodia: 8, dia: 10 },
      sargo: { amanecer: 16, atardecer: 16, noche: 12, madrugada: 12, mediodia: 12, dia: 12 },
      dorada: { amanecer: 12, atardecer: 16, noche: 16, madrugada: 12, mediodia: 12, dia: 10 },
    },
    // marea: el mejor tramo que entre en tu horario
    marea: {
      lubina: { subiendo: 15, antesBajamar: 13, pleamar: 10, bajamar: 8, bajando: 6 },
      sargo: { subiendo: 13, bajamar: 12, pleamar: 12, bajando: 10, antesBajamar: 10 },
      dorada: { subiendo: 15, pleamar: 8, bajando: 6, bajamar: 6, antesBajamar: 6 },
    },
  },
  /** Clase de mar por la ola máxima (m) */
  seaClass(w) {
    if (w == null || isNaN(w)) return null;
    if (w < 0.5) return 'calma';
    if (w < 1.0) return 'poca';
    if (w < 1.5) return 'movida';
    if (w < 2.0) return 'fuerte';
    return 'peligro';
  },
  SEA_TXT: { calma: 'mar en calma', poca: 'mar con algo de movimiento', movida: 'mar movida con espuma', fuerte: 'mar fuerte', peligro: 'mucha mar' },
  LUZ_TXT: { amanecer: 'el amanecer', atardecer: 'el atardecer', noche: 'la noche', madrugada: 'las horas antes del amanecer', mediodia: 'el mediodía', dia: 'pleno día' },
  MAREA_TXT: { subiendo: 'marea subiendo', antesBajamar: 'las 2 h antes de la bajamar', pleamar: 'pleamar', bajamar: 'bajamar', bajando: 'marea bajando' },

  /** Estado del agua estimado: 'turbia', 'clara' o 'normal' */
  clarity(c) {
    if ((c.prevMax ?? 0) >= 3 || (c.wMax ?? 0) >= 2.2 || (c.rain ?? 0) >= 15) return 'turbia';
    if (c.wMax != null && c.wMax < 0.8 && (c.prevMax == null || c.prevMax < 1.5) && (c.rain ?? 0) < 2) return 'clara';
    return 'normal';
  },
  /** Después de un temporal: mucha mar los dos días previos y ahora baja */
  postTemporal(c) {
    return c.prevMax != null && c.prevMax >= 2.5 && c.wMax != null && c.wMax < 2 && c.wMax <= c.prevMax * 0.7;
  },
  /** Avisos de seguridad (iguales para las tres especies) */
  safety(c) {
    const out = [];
    if (c.wMax != null && c.wMax >= 2) out.push(`Ola máxima de ${this.fmt(c.wMax)} m: no es una invitación a meterse en los pedreros. Busca un lugar protegido o no salgas.`);
    if (c.swellT != null && c.swellT >= 12 && (c.swellH ?? 0) >= 1) out.push(`Mar de fondo de periodo largo (${this.fmt(c.swellT, 0)} s): llegan series de olas mucho más potentes de lo que aparenta la superficie. No te pongas en plataformas bajas ni pedreros expuestos sin salida segura.`);
    if (c.wind?.gust != null && c.wind.gust >= 60) out.push(`Rachas de ${this.fmt(c.wind.gust, 0)} km/h: cuidado en piedras, escolleras y acantilados.`);
    return out;
  },

  /**
   * Valoración de una especie para tu horario.
   * c = condiciones (ver speciesConditions en app.js).
   * Devuelve { score, level: 'good'|'fair'|'bad', label, pros:[], cons:[] }
   */
  evaluate(sp, c) {
    if (this.CEF.includes(sp)) return this.evaluateCef(sp, c);
    const W = this.W, pros = [], cons = [];
    const add = (pts, ok, txt) => { (ok ? pros : cons).push(txt); return pts; };
    let s = 0;

    // Época
    const M = this.mes(sp, c.month);
    s += M.r * W.mes;
    if (M.r >= 4) pros.push(`<b>${M.name}:</b> época ${M.label.toLowerCase()}. ${M.txt}.`);
    else if (M.r >= 3) pros.push(`<b>${M.name}:</b> época buena. ${M.txt}.`);
    else cons.push(`<b>${M.name}:</b> época ${M.label.toLowerCase()}. ${M.txt}.`);

    // Mar
    const sc = this.seaClass(c.wMax);
    if (sc == null) { s += 12; cons.push('Sin datos de oleaje para tu horario.'); }
    else {
      const pts = W.mar[sp][sc], txt = `${this.SEA_TXT[sc].replace(/^./, (x) => x.toUpperCase())} (ola máx. ${this.fmt(c.wMax)} m)`;
      const why = {
        lubina: { calma: 'más desconfiada: amaneceres, sombras, corrientes y estructuras', poca: 'buena, sobre todo si hay corriente', movida: 'la espuma y las corrientes le crean oportunidades de caza', fuerte: 'depende muchísimo de lo expuesto que esté el pesquero', peligro: 'solo en sitios protegidos' },
        sargo: { calma: 'más desconfiado: afina bajos y cebo', poca: 'algo de espuma ayuda', movida: 'el oleaje remueve las rocas y deja expuesto su alimento', fuerte: 'mucho alimento removido, pero busca una rompiente controlable', peligro: 'zona expuesta peligrosa e impescable' },
        dorada: { calma: 'mar tranquila, la que más le gusta', poca: 'tranquila con algo de movimiento: lo ideal', movida: 'la mar movida no le favorece', fuerte: 'condiciones malas para la dorada', peligro: 'muy difícil en costa abierta' },
      }[sp][sc];
      s += add(pts, pts >= 15, `${txt}: ${why}.`);
    }

    // Luz
    const luz = (c.light || []).filter((x) => x.min >= 30).map((x) => x.cat);
    if (!luz.length) s += 12;
    else {
      const best = luz.reduce((a, b) => (W.luz[sp][b] > W.luz[sp][a] ? b : a));
      const pts = W.luz[sp][best];
      s += add(pts, pts >= 16, pts >= 16
        ? `Tu horario incluye <b>${this.LUZ_TXT[best]}</b>, de los mejores momentos para ${this.ART[sp]}.`
        : `La mejor luz de tu horario es <b>${this.LUZ_TXT[best]}</b>${sp === 'lubina' && best === 'mediodia' ? ': a mediodía la lubina es más irregular' : ''}; para ${this.ART[sp]} suelen ser mejores ${sp === 'dorada' ? 'el atardecer y las primeras horas de noche' : 'el amanecer y el atardecer'}.`);
    }

    // Marea
    const mar = (c.tideSeg || []).filter((x) => x.min >= 30).map((x) => x.estado);
    if (!c.tideSeg) { s += 8; cons.push('Sin datos de marea.'); }
    else if (mar.length) {
      const best = mar.reduce((a, b) => (W.marea[sp][b] > W.marea[sp][a] ? b : a));
      const pts = W.marea[sp][best];
      s += add(pts, pts >= 12, pts >= 12
        ? `Tu horario coge <b>${this.MAREA_TXT[best]}</b>: ${{ lubina: { subiendo: 'la subida le permite entrar en zonas someras a cazar', antesBajamar: 'de los mejores momentos a spinning', pleamar: 'interesante en bajos rocosos y rompientes', bajamar: 'mejor en canales, pozas y puntas', bajando: 'busca canales con corriente' }, sargo: { subiendo: 'pesca las piedras que se van cubriendo', bajamar: 'buena para localizar bajos y canales', pleamar: 'se acerca a zonas muy someras', bajando: 'interesante en canales con corriente', antesBajamar: 'aprovecha para localizar bajos y canales' }, dorada: { subiendo: 'la marea que probaría primero en playa', pleamar: 'aceptable', bajando: 'menos interesante', bajamar: 'menos interesante', antesBajamar: 'menos interesante' } }[sp][best]}.`
        : `Tu horario coge sobre todo <b>${this.MAREA_TXT[best]}</b>; para ${this.ART[sp]} es mejor la ${sp === 'sargo' ? 'bajamar y el inicio de la subida' : 'subida'}.`);
    }
    if (sp === 'dorada' && c.coef != null) {
      if (c.coef >= 85) { s += 3; pros.push(`Coeficiente alto (${c.coef}): más movimiento de agua, interesante para la dorada.`); }
      else if (c.coef < 50) cons.push(`Coeficiente bajo (${c.coef}): poco movimiento de agua.`);
    }

    // Viento
    if (c.wind?.v == null) s += 6;
    else {
      const v = c.wind.v, on = c.wind.rel === 'on';
      let pts, ok, txt;
      if (v < 15) { pts = sp === 'dorada' ? 10 : 8; ok = true; txt = `Viento flojo (${this.fmt(v, 0)} km/h)${sp === 'dorada' ? ': excelente para la dorada' : ''}.`; }
      else if (v < 28) {
        if (sp === 'dorada') { pts = on ? 2 : 4; ok = false; txt = `Viento ${on ? 'de mar ' : ''}moderado (${this.fmt(v, 0)} km/h): a la dorada le va mejor el viento flojo.`; }
        else { pts = on ? 10 : 8; ok = true; txt = `Viento ${on ? 'de mar ' : ''}moderado (${this.fmt(v, 0)} km/h)${on ? ': mete espuma en la costa' : ''}.`; }
      } else { pts = sp === 'dorada' ? 0 : 3; ok = false; txt = `Viento fuerte (${this.fmt(v, 0)} km/h): complica la pesca${sp === 'dorada' ? ', y el de mar es generalmente desfavorable para la dorada' : ''}.`; }
      s += add(pts, ok, txt);
    }

    // Temperatura del agua
    const t = c.sst;
    if (t != null) {
      if (sp === 'lubina') {
        const r = Math.round(t);
        if (r >= 13 && r <= 16) s += add(5, true, `Agua a ${this.fmt(t)} °C: zona óptima para la lubina.`);
        else if (r >= 12 && r <= 18) s += 2;
        else s += add(-5, false, `Agua a ${this.fmt(t)} °C: fuera del rango favorable (12–18 °C).`);
      } else if (sp === 'dorada') {
        if (t >= 16) s += add(5, true, `Agua templada (${this.fmt(t)} °C): muy favorable para la dorada.`);
        else if (t >= 14) s += 2;
        else s += add(-5, false, `Agua fría (${this.fmt(t)} °C): la dorada busca aguas relativamente templadas.`);
      }
    }

    // Transparencia y temporal
    const cl = this.clarity(c);
    if (cl === 'turbia') {
      if (sp === 'dorada') s += add(-8, false, 'Agua probablemente turbia (mar o lluvia): la arena en suspensión perjudica a la dorada.');
      else if (sp === 'lubina' && (c.wMax ?? 0) >= 2.2) s += add(-3, false, 'Agua probablemente muy turbia: comportamiento variable de la lubina.');
      else if (sp === 'sargo') pros.push('Agua probablemente turbia: el sargo sigue comiendo bien en la espuma.');
    } else if (cl === 'clara') {
      if (sp === 'dorada') s += add(3, true, 'Agua previsiblemente clara: excelente para la dorada.');
      else if (sp === 'sargo') cons.push('Agua previsiblemente clara: el sargo está más receloso.');
    }
    if (this.postTemporal(c)) {
      const t2 = `Viene de un temporal (${this.fmt(c.prevMax)} m los días previos) y la mar baja: `;
      if (sp === 'lubina') s += add(8, true, t2 + 'muy interesante en las rompientes que empiezan a ser pescables.');
      else if (sp === 'sargo' && (c.wMax ?? 0) >= 0.5) s += add(5, true, t2 + 'interesante si sigue habiendo espuma y alimento removido.');
      else if (sp === 'dorada' && (c.wMax ?? 9) < 1) s += add(5, true, t2 + 'interesante cuando el agua se aclara y se asienta.');
    }

    let score = Math.max(0, Math.min(100, Math.round(s)));
    if (sc === 'peligro' && score > 45) { score = 45; cons.push('Con más de 2 m de ola, solo en sitios protegidos: la nota no pasa de «Difícil».'); }
    const [level, label] = score >= 80 ? ['good', 'Muy buen día'] : score >= 65 ? ['good', 'Buen día'] : score >= 50 ? ['fair', 'Regular'] : ['bad', 'Difícil'];
    return { score, level, label, pros, cons };
  },

  /** Situaciones de la guía (apartado 5.1) que encajan con el día */
  scenarios(c) {
    const out = [], w = c.wMax, luz = (c.light || []).filter((x) => x.min >= 30).map((x) => x.cat);
    const pocaLuz = luz.some((x) => x === 'amanecer' || x === 'atardecer' || x === 'noche' || x === 'madrugada');
    const sube = (c.tideSeg || []).some((x) => x.estado === 'subiendo' && x.min >= 30);
    if (this.postTemporal(c)) out.push('<b>Después de un temporal, con la mar bajando:</b> lubina en las rompientes que empiezan a ser pescables; sargo si sigue habiendo espuma; dorada cuando el agua se aclare.');
    if (w != null && w >= 0.5 && w < 2 && pocaLuz) out.push('<b>Mar con espuma, oleaje moderado y poca luz:</b> primera opción, <b>lubina</b> a spinning con minnow o vinilo; segunda, <b>sargo</b> a boya o al tiento entre la espuma.');
    if (w != null && w >= 0.5 && w < 1.5 && sube) out.push('<b>Mar ligeramente movida y marea subiendo:</b> en fondo de roca, <b>sargo</b> a boya con mejillón, langostino o gamba.');
    if (w != null && w < 0.8 && this.clarity(c) !== 'turbia' && (c.sst == null || c.sst >= 15)) out.push('<b>Mar tranquila y agua clara:</b> primera opción, <b>dorada</b> a surfcasting con cangrejo, navaja o tita.');
    const osc = luz.some((x) => x === 'atardecer' || x === 'noche' || x === 'madrugada');
    if (w != null && w < 1 && this.clarity(c) !== 'turbia' && osc && this.mes('calamar', c.month).r >= 3) out.push('<b>Mar en calma, agua limpia y poca luz:</b> <b>calamar</b> a eging en puertos y espigones con luces sobre el agua, en las horas de corriente.');
    if (w != null && w < 1 && this.clarity(c) !== 'turbia' && this.mes('choco', c.month).r >= 3) out.push('<b>Agua tranquila y limpia en época de puesta:</b> <b>choco</b> a eging cerca del fondo en arena, algas y canales de la ría.');
    return out;
  },

  /* ------------------------------------------------------
     Consejos para tu horario: { donde, cuando, como } (HTML con <b>)
     Para la lubina solo añade lo de la guía a LUBINA.advice.
     ------------------------------------------------------ */
  advice(sp, c) {
    if (this.CEF.includes(sp)) return this.adviceCef(sp, c);
    const donde = [], cuando = [], como = [];
    const w = c.wMax, sc = this.seaClass(w), z = c.zona, cl = this.clarity(c), post = this.postTemporal(c);
    const v = c.wind?.v, on = c.wind?.rel === 'on', off = c.wind?.rel === 'off';
    const seg = (c.tideSeg || []).filter((x) => x.min >= 30);
    const luz = (c.light || []).filter((x) => x.min >= 30);
    const zonaTxt = z ? `<b>${z.name}:</b> ${z[sp].toLowerCase()} para ${this.ART[sp]}.` : '';

    if (sp === 'lubina') {
      if (zonaTxt) donde.push(`${zonaTxt} La guía estudiaría ${this.SITIOS.lubina}.`);
      if (sc === 'poca' || sc === 'movida') donde.push(`<b>En roca, a spinning:</b> con ${this.fmt(w)} m de ola, puntas, bajos y rompientes con espuma son muy interesantes.`);
      else if (sc === 'fuerte') donde.push(`<b>En roca:</b> con ${this.fmt(w)} m todo depende de lo expuesto que esté el pesquero y de la dirección del mar de fondo.`);
      else if (sc === 'calma') donde.push('<b>Mar plana:</b> la lubina está más desconfiada; busca zonas con sombra, corrientes y estructuras (puertos, canales, bocas de ría).');
      if (post) donde.push('Viene de un temporal: busca las <b>rompientes que empiezan a ser pescables</b> según baja la mar.');
      c.tideSeg && (c.tides || []).filter((e) => e.type === 'low').forEach((lo) => {
        const a = Math.max(lo.t - 2 * 3600e3, c.r0), b = Math.min(lo.t, c.r1);
        if (b - a >= 30 * 60000) cuando.push(`<b>${this.hm(a)}–${this.hm(b)}, dos horas antes de la bajamar:</b> de los mejores momentos para la lubina a spinning.`);
      });
      luz.filter((x) => x.cat === 'madrugada').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, antes del amanecer:</b> la guía empieza la jornada de lubina dos horas antes de que amanezca.`));
      luz.filter((x) => x.cat === 'noche').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, de noche:</b> funciona muy bien, sobre todo en playas y zonas de ría.`));
      como.push('<b>Minnow de 11–17 cm</b>, recogida lenta o moderada con pequeñas pausas. No recojas siempre rápido: la lubina caza al acecho y un movimiento horizontal natural convence más.');
      if ((w ?? 0) >= 1.5 || (v ?? 0) >= 28 || (c.coef ?? 0) >= 85) como.push('<b>Jig metálico</b> para llegar lejos, pescar con corriente o explorar distintas profundidades.');
      como.push('<b>Vinilos</b> en rías, playas y canales, cuando la lubina come cerca del fondo.');
      if (luz.some((x) => x.cat !== 'dia' && x.cat !== 'mediodia') && (w ?? 0) < 1.5) como.push('<b>Paseantes y stickbaits</b> si ves actividad en superficie con poca luz.');
      return { donde, cuando, como };
    }

    if (sp === 'sargo') {
      if (zonaTxt) donde.push(`${zonaTxt} La guía estudiaría ${this.SITIOS.sargo}.`);
      if (sc === 'calma') donde.push('<b>Mar parada:</b> puede haber sargos, pero más desconfiados. Busca bajos con algo de corriente, pozas comunicadas con el mar y la zona de transición entre roca y arena.');
      else if (sc === 'poca' || sc === 'movida' || sc === 'fuerte') donde.push(`<b>Rompiente con espuma</b> (ola máx. ${this.fmt(w)} m): pedreros con algas y mejillón, bajos cerca de canales profundos y pozas comunicadas. Busca espuma que se mantenga en la zona sin que la corriente arrastre el aparejo.`);
      else if (sc === 'peligro') donde.push('<b>Mar muy fuerte:</b> remueve mucho alimento, pero una zona expuesta es peligrosa e impescable. Solo rompientes resguardadas con salida segura, o no salgas.');
      if (v != null && v >= 15 && on) donde.push(`El viento de mar (${c.wind.dir}) mete espuma en la costa expuesta.`);
      else if (v != null && v >= 10 && off) donde.push(`Viento de tierra (${c.wind.dir}): la espuma solo quedará en puntas y bajos donde aún rompa la ola.`);
      donde.push('No pesques siempre por fuera de la rompiente: con la marea cubriendo las piedras, los sargos entran muy cerca de tierra.');
      const seg2 = [];
      seg.forEach((x) => { const e = x.estado === 'antesBajamar' ? 'bajando' : x.estado, l = seg2[seg2.length - 1];
        if (l && l.estado === e && l.hasta === x.desde) l.hasta = x.hasta; else seg2.push({ ...x, estado: e }); });
      seg2.forEach((x) => {
        const r = `<b>${x.desde}–${x.hasta}, `;
        if (x.estado === 'bajamar') cuando.push(`${r}bajamar:</b> localiza bajos, canales, piedras y pozas (te servirá para pescarlo luego con pleamar).`);
        if (x.estado === 'subiendo') cuando.push(`${r}subiendo:</b> empieza a pescar las piedras que se van cubriendo.`);
        if (x.estado === 'pleamar') cuando.push(`${r}pleamar:</b> busca sargos en zonas muy someras.`);
        if (x.estado === 'bajando') cuando.push(`${r}bajando:</b> interesante en canales donde la corriente concentra el alimento.`);
      });
      luz.filter((x) => x.cat === 'amanecer' || x.cat === 'atardecer').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, ${x.cat}:</b> muy buen momento.`));
      como.push('<b>A boya:</b> caña de 5–7 m, carrete 3000–4000, bajo de 0,22–0,28 mm y anzuelo del 1–2. Cebo cerca del fondo sin que se enganche y deja que la corriente lo lleve por la espuma; repite el recorrido por distintos canales.');
      if ((w ?? 0) >= 1.5) como.push(`Con esta mar el <b>calamar</b> aguanta mejor en el anzuelo; refuerza el bajo si hay mucha roca o corriente.`);
      como.push('<b>Cebos:</b> mejillón (sujétalo con hilo elástico si hay corriente), sardina, gamba o langostino.');
      if (sc === 'calma' || cl === 'clara') como.push('Si las picadas son pequeñas, ajusta la profundidad y baja el tamaño del cebo.');
      como.push('<b>Engodo</b> de sardina o anchoa para concentrar peces, solo donde esté permitido y sin perjudicar el entorno.');
      return { donde, cuando: this.byTime(cuando), como };
    }

    // Dorada
    if (zonaTxt) donde.push(`${zonaTxt} La guía estudiaría ${this.SITIOS.dorada}.`);
    if (sc === 'calma' || sc === 'poca') donde.push('<b>Playa arenosa con canales y barras</b>, desembocaduras y fondos mixtos (arena junto a roca). No hace falta lanzar lejos: puede comer cerca de la orilla si hay un canal o una barra de arena.');
    else if (sc === 'movida' || sc === 'fuerte') donde.push(`Con ${this.fmt(w)} m la mar está movida para la dorada: busca arenales y fondos mixtos <b>resguardados</b> dentro de las rías.`);
    else if (sc === 'peligro') donde.push('Con esta mar, la dorada lo tiene muy difícil en costa abierta: solo zonas muy resguardadas de ría.');
    if (cl === 'turbia') donde.push('Agua probablemente turbia (mar o lluvia): busca agua más limpia en el interior de la ría.');
    if (post && (w ?? 9) < 1) donde.push('Después del temporal, cuando el agua se asienta, aprovecha el alimento removido del fondo.');
    seg.filter((x) => x.estado === 'subiendo').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, subiendo:</b> la marea que probaría primero en playa.`));
    if (c.coef != null && c.coef >= 85) cuando.push(`Coeficiente alto (${c.coef}): más movimiento de agua, interesante para la dorada.`);
    luz.filter((x) => x.cat === 'atardecer' || x.cat === 'noche').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, ${x.cat === 'noche' ? 'primeras horas de noche' : 'atardecer'}:</b> muy buen momento.`));
    if (c.sst != null && c.sst < 14) cuando.push(`Agua fría (${this.fmt(c.sst)} °C): la dorada está menos presente en la costa; mejor zonas resguardadas y poco profundas de las rías.`);
    como.push('<b>Surfcasting:</b> caña de 4,20–4,50 m, línea de 0,14–0,20 mm, bajo de fluorocarbono de 0,22–0,28 mm con gameta larga (1,5–2,5 m) y plomo de 100–135 g según la mar.');
    como.push('<b>Cebos:</b> cangrejo (para doradas grandes), navaja, tita, gusano americano o mejillón, con presentación natural.');
    como.push('Una caña a media distancia y otra más lejos; cambia la distancia si no hay señales de actividad.');
    if (v != null && v >= 20 && on) como.push(`Viento de mar (${c.wind.dir}, ${this.fmt(v, 0)} km/h): generalmente desfavorable; sube el plomo para que el cebo no se mueva.`);
    como.push('No claves con prisa: espera a que la dorada tome bien el cebo.');
    return { donde, cuando: this.byTime(cuando), como };
  },

  /* ------------------------------------------------------
     Resumen de referencia de cada especie (siempre igual)
     ------------------------------------------------------ */
  FICHA: {
    lubina: {
      tipo: 'Depredadora',
      come: 'peces pequeños, camarones y crustáceos',
      fondo: 'corrientes, rompientes, espuma y cambios de profundidad',
      tecnica: 'spinning (también cebo natural)',
      clave: 'Busca alimento vivo y aprovecha las condiciones del mar para cazar.',
      cond: ['Mar ligeramente movida, con espuma y corrientes: muy favorable.', 'Mar plana: más difícil; amaneceres, sombras, corrientes y estructuras.', 'Después de un frente o temporal, cuando baja la ola y el agua recupera visibilidad: interesante.', 'Referencia en roca a spinning: 0,5–1,5 m muy interesante; 1,5–2 m según exposición; más de 2 m, sitio protegido o no salgas.', 'Viento flojo o moderado; mira más la altura y dirección del mar de fondo que el viento en tierra.'],
      marea: ['Las dos horas anteriores a la bajamar.', 'Primera y última parte de la subida.', 'Cerca de la pleamar en bajos rocosos y rompientes.', 'Bajamar en canales, pozas profundas y puntas donde se concentra la corriente.'],
      equipo: [['Minnow', '11–17 cm, recogida lenta o moderada con pausas'], ['Jig metálico', 'lejos, con corriente o a distintas profundidades'], ['Vinilos', 'rías, playas y canales, cerca del fondo'], ['Paseantes y stickbaits', 'actividad en superficie con poca luz']],
      momentos: 'Amanecer, últimas dos horas de luz, noche (playas y rías) y cambios de marea con corriente.',
      jornada: ['Octubre, desde dos horas antes del amanecer.', 'Punta rocosa o rompiente accesible.', 'Mar moderadamente movida, sin peligro, y marea empezando a subir.', 'Spinning con minnow y vinilo.'],
      talla: 36,
    },
    sargo: {
      tipo: 'Omnívoro, sobre todo de fondo',
      come: 'mejillones, percebes, erizos, gusanos y crustáceos',
      fondo: 'roca, bajos, grietas y rompientes, con agua oxigenada',
      tecnica: 'boya, al tiento y a fondo',
      clave: 'Busca comida entre las piedras y en la espuma.',
      cond: ['Mar con espuma y movimiento: muy favorable.', 'Mar completamente parada: más difícil; afina bajos y presentación del cebo.', 'Mar muy fuerte: mucho alimento removido, pero riesgo elevado.', 'Clave: una rompiente con espuma donde puedas mantener el aparejo controlado.'],
      marea: ['Bajamar: para localizar bajos, canales, piedras y zonas de alimentación.', 'Inicio de la subida: pesca las piedras que se van cubriendo.', 'Pleamar: sargos en zonas muy someras.', 'Bajada: canales donde la corriente concentra el alimento.', 'Visita el pesquero en bajamar antes de pescarlo con pleamar.'],
      equipo: [['Caña', '5–7 m (boya)'], ['Carrete', '3000–4000'], ['Bajo', '0,22–0,28 mm aprox.'], ['Anzuelo', '1–2, según cebo'], ['Flotador y plomado', 'adaptados a la corriente y repartidos'], ['Cebos', 'mejillón, sardina, gamba o langostino, calamar con mar fuerte']],
      momentos: 'Amanecer hasta media mañana y atardecer; mayo, junio y octubre son sus mejores meses.',
      jornada: ['Junio, del amanecer a media mañana.', 'Pedrero con espuma y profundidad cerca.', 'Movimiento moderado; bajamar y primeras horas de subida.', 'Boya de 6 m con mejillón y langostino; engodo de anchoa si está permitido.'],
      talla: 22,
    },
    dorada: {
      tipo: 'Come moluscos y crustáceos',
      come: 'almejas, mejillones, navajas, cangrejos y gusanos',
      fondo: 'arena, fondos mixtos y zonas de transición',
      tecnica: 'surfcasting desde playa',
      clave: 'Busca alimento enterrado o pegado al fondo, sobre todo en arena y fondos mixtos.',
      cond: ['Agua relativamente templada: muy favorable.', 'Agua clara y mar tranquila con algo de movimiento: muy favorable.', 'Viento flojo: favorable; viento fuerte de mar: generalmente desfavorable.', 'Mucha arena en suspensión: puede perjudicar.', 'Después de un temporal, cuando el agua se asienta: interesante.'],
      marea: ['Subida y periodos de movimiento de agua, sobre todo en playas.', 'Las mareas de mayor coeficiente.'],
      equipo: [['Caña', '4,20–4,50 m'], ['Carrete', 'de surfcasting con freno progresivo'], ['Línea', '0,14–0,20 mm'], ['Bajo', 'fluorocarbono 0,22–0,28 mm, gameta de 1,5–2,5 m'], ['Plomo', '100–135 g, según caña y mar'], ['Cebos', 'cangrejo, navaja, tita, gusano americano, mejillón']],
      momentos: 'Atardecer y primeras horas de noche; de junio a octubre, sobre todo septiembre y octubre.',
      jornada: ['Septiembre u octubre, al atardecer y primeras horas de noche.', 'Playa arenosa con canales y fondo mixto.', 'Mar relativamente tranquila, agua clara y marea subiendo.', 'Surfcasting con cangrejo, navaja y tita.'],
      talla: 19,
    },
    calamar: {
      tipo: 'Cefalópodo depredador (lura en gallego)',
      come: 'peces pequeños (pescadilla, jurel, sardina) y camarones',
      fondo: 'agua libre sobre arena y roca, en puertos, diques y bocas de ría',
      tecnica: 'eging (jibionera) y potera con pez bajo boya, según la normativa',
      clave: 'Caza en buena parte a la vista: el agua limpia le favorece y las luces del puerto concentran sus presas.',
      tallaTxt: '10 cm (Loligo vulgaris); cuenta en el límite de kilos',
      cond: ['Agua limpia: favorable (caza en buena parte a la vista), aunque no imprescindible.', 'Mar en calma o con poco movimiento: facilita mucho la pesca. La mar de fondo complica presentar la jibionera y pescar con seguridad, aunque el calamar no desaparezca.', 'Corriente activa (marea entrante o saliente): muchas veces más importante que la hora exacta de la pleamar.', 'Luces del puerto: concentran pequeños peces y organismos de los que se alimenta.', 'La luna no es un criterio principal: importan más las presas, la luz disponible y la corriente.', 'Viento flojo o moderado, que deje controlar la jibionera y notar la picada.', 'Lluvia fuerte: puede perjudicar en rías y desembocaduras (agua dulce, sedimentos), no en toda la costa.', 'Temperatura del agua: cambia mucho su presencia y actividad; referencia 12–18 °C.'],
      marea: ['Horas de corriente activa, tanto entrante como saliente.', 'Los repuntes (pleamar y bajamar) no son imprescindibles: suelen tener menos movimiento de agua.', 'Con mucha corriente (coeficiente muy alto), busca zonas resguardadas del puerto.'],
      equipo: [['Caña', '2,40–2,70 m de eging, acción ligera'], ['Carrete', '2500–3000'], ['Línea', 'trenzado PE 0,6–0,8 con bajo de fluorocarbono 0,20–0,25 mm'], ['Jibionera', 'talla 2,5–3,5, según el tamaño del calamar y la profundidad'], ['Colores', 'naturales y visibles de día; luminosos o UV cuando la luz lo justifique'], ['Recogida', 'tirones y pausas: muchas picadas llegan mientras la jibionera baja'], ['Potera', 'válida si se adapta al método y a la normativa'], ['Salabre o gancho', 'tiene la carne blanda y se suelta al sacarlo']],
      momentos: 'Atardecer y noche, mejor con luces y corriente; de octubre a febrero como referencia práctica (sobre todo noviembre y diciembre), sin descartar primavera y verano.',
      jornada: ['Noviembre, del atardecer a 3 h de noche.', 'Cabeza de espigón o bocana de puerto con luces sobre el agua.', 'Mar en calma, agua limpia y marea con corriente (entrante o saliente).', 'Eging: lanzar, dejar bajar contando, 2–3 tirones y pausa; atento a la bajada.'],
    },
    choco: {
      tipo: 'Cefalópodo de fondo (sepia)',
      come: 'camarones, cangrejos pequeños y peces de fondo',
      fondo: 'arena y fango, transiciones de arena a roca, zonas con algas, canales y entradas de ría',
      tecnica: 'eging cerca del fondo',
      clave: 'Caza pegado al fondo y en buena parte a la vista; en Galicia se reproduce desde el invierno hasta junio y se acerca a la costa para la puesta.',
      tallaTxt: '8 cm (Sepia officinalis; choquito 4 cm); cuenta en el límite de kilos',
      cond: ['Agua limpia: favorable; el agua turbia le resta eficacia a la jibionera.', 'Mar tranquila: facilita la pesca; la mar de fondo complica presentar el señuelo.', 'Viento flojo o moderado, para trabajar cerca del fondo.', 'Lluvia fuerte: puede perjudicar en rías y desembocaduras, no en toda la costa.', 'Temperatura del agua: influye en cuándo se acerca a la costa.', 'Pesca también de día, sobre todo con el agua relativamente clara. La profundidad de 1–6 m es solo un punto de partida desde costa, no un límite.'],
      marea: ['Preferencia por la marea entrante, sin descartar la vaciante.', 'Cuenta más que haya corriente que te deje trabajar el fondo que la hora exacta de la pleamar.'],
      equipo: [['Caña', '2,40–2,70 m de eging'], ['Línea', 'trenzado PE 0,6–0,8 con bajo de fluorocarbono 0,22–0,28 mm'], ['Jibionera', 'talla 2,5–3,0, para trabajar cerca del fondo'], ['Recogida', 'pequeños tirones sin brusquedad, dejar que vuelva a bajar y probar distintas velocidades'], ['Ojo', 'no la arrastres todo el rato por el fondo, que se engancha'], ['Colores', 'naturales con agua clara; naranja o rosa con agua tomada']],
      momentos: 'Amanecer, atardecer y también de día con agua clara; de diciembre a junio, sobre todo de marzo a mayo.',
      jornada: ['Marzo o abril, al amanecer o a media mañana con agua clara.', 'Fondo de arena con algas o una transición a roca cerca de un canal de la ría.', 'Mar en calma y marea entrante.', 'Eging cerca del fondo: tirones cortos, dejar bajar y cambiar de velocidad.'],
    },
    pulpo: {
      tipo: 'Cefalópodo de roca (polbo)',
      come: 'cangrejos, nécoras, mejillones y peces pequeños',
      fondo: 'roca natural con grietas, agujeros y bloques, escolleras y fondos mixtos de arena y roca',
      tecnica: 'pulpera desde costa (otros métodos, como desde embarcación, piden otra presentación)',
      clave: 'Vive en grietas y huecos de la roca y caza cangrejos; busca más por el tacto que el calamar y el choco.',
      tallaTxt: '1 kg de peso; respeta la veda (en 2026, del 1 de mayo al 1 de julio)',
      cond: ['Mar tranquila o con poco movimiento: facilita mantener la pulpera en el fondo.', 'Agua turbia: le afecta menos que al calamar y al choco, aunque no le beneficia.', 'Temperatura: más activo con el agua templada, pero también come y se captura con agua más fría (15 °C es solo una referencia).', 'Zonas con muchos cangrejos y otros crustáceos.', 'Lluvia fuerte: puede perjudicar en rías y desembocaduras.', 'Viento flojo o moderado para notar el peso cuando se agarra.'],
      marea: ['Entrante o vaciante: lo importante es que la corriente te deje trabajar cómodamente la pulpera.', 'Con mucha corriente, busca zonas más resguardadas.'],
      equipo: [['Caña', 'robusta, de 2,10–2,70 m'], ['Línea', 'trenzado de 0,20–0,30 mm o nylon de 0,40 mm o más'], ['Pulpera', 'con plomo y garfios; mejor con un cangrejo o pescado atado'], ['Recogida', 'arrastre lento a pequeños golpes sin despegarla del fondo'], ['Al notar peso', 'espera unos segundos y tira continuo sin dar tregua para que no se agarre a la piedra'], ['Talla', 'devuelve los de menos de 1 kg']],
      momentos: 'Horas de luz y atardecer con corriente cómoda; fuera de la veda, de julio a abril (mejor de julio a octubre).',
      jornada: ['Septiembre u octubre, por la mañana o al atardecer.', 'Fondo rocoso natural con grietas y bloques, o una escollera.', 'Mar en calma y corriente que deje trabajar la pulpera.', 'Pulpera con cangrejo atado, arrastrada despacio por el fondo.'],
    },
  },
  /** Comparativa de la guía (apartado 5), con los cefalópodos añadidos */
  //               lubina       sargo                  dorada      calamar              choco          pulpo
  COMPARA: [
    ['Mar movida', 'Excelente', 'Excelente', 'Regular', 'Difícil de pescar', 'Difícil de pescar', 'Difícil de pescar'],
    ['Mar tranquila', 'Buena', 'Regular', 'Muy buena', 'Muy buena', 'Muy buena', 'Muy buena'],
    ['Agua clara', 'Buena', 'Buena, pero recelosa', 'Excelente', 'Muy buena', 'Muy buena', 'Buena'],
    ['Agua muy turbia', 'Variable', 'Buena en espuma', 'Mala', 'Mala', 'Mala', 'Regular'],
    ['Lluvia fuerte en ría o desembocadura', 'Buena en desembocaduras', 'Regular', 'Mala', 'Regular o mala', 'Regular o mala', 'Regular o mala'],
    ['Corriente activa', 'Buena', 'Buena', 'Buena', 'Muy buena', 'Buena', 'Buena si deja trabajar la pulpera'],
    ['Viento flojo', 'Bueno', 'Bueno', 'Excelente', 'Muy bueno', 'Muy bueno', 'Bueno'],
    ['Amanecer', 'Excelente', 'Muy bueno', 'Bueno', 'Muy bueno', 'Muy bueno', 'Bueno'],
    ['Mediodía', 'Variable', 'Bueno', 'Bueno', 'Regular', 'Bueno con agua clara', 'Bueno'],
    ['Atardecer', 'Excelente', 'Muy bueno', 'Muy bueno', 'Excelente', 'Muy bueno', 'Bueno'],
    ['Noche', 'Muy buena', 'Buena', 'Muy buena', 'Excelente con luces', 'Regular', 'Regular'],
  ],

  /** HTML del resumen de referencia de una especie (m = mes elegido, 1–12) */
  summaryHtml(sp, m) {
    const F = this.FICHA[sp], i = this.LIST.findIndex((x) => x.key === sp);
    const cal = this.CAL[sp].map(([r, txt], k) => `<li class="sp-m r${String(r).replace('.', '_')}${k === m - 1 ? ' now' : ''}" title="${this.MESES[k]}: ${this.RLAB[r]}. ${txt}"><b>${this.MESES[k].slice(0, 3)}</b><span>${this.RLAB[r]}</span></li>`).join('');
    const M = this.mes(sp, m);
    const zonas = Object.values(this.ZONAS).map((z) => `<tr><th>${z.name}</th><td>${z[sp]}</td></tr>`).join('');
    const comp = this.COMPARA.map((row) => `<tr><th>${row[0]}</th><td>${row[i + 1]}</td></tr>`).join('');
    const li = (a) => `<ul>${a.map((x) => `<li>${x}</li>`).join('')}</ul>`;
    return `
      <p class="sp-clave">${F.clave}</p>
      <dl class="tips-ideal">
        <div><dt>Tipo</dt><dd>${F.tipo}</dd></div>
        <div><dt>Come</dt><dd>${F.come}</dd></div>
        <div><dt>Dónde vive</dt><dd>${F.fondo}</dd></div>
        <div><dt>Técnica</dt><dd>${F.tecnica}</dd></div>
        <div><dt>${F.tallaTxt ? 'Tamaño mínimo' : 'Talla mínima'}</dt><dd>${F.tallaTxt || `${F.talla} cm`}</dd></div>
      </dl>
      <h4>Calendario</h4>
      <ol class="sp-cal">${cal}</ol>
      <p><b>${M.name}:</b> ${M.label.toLowerCase()}. ${M.txt}.</p>
      <h4>Condiciones</h4>${li(F.cond)}
      <h4>Mareas</h4>${li(F.marea)}
      <h4>${sp === 'lubina' ? 'Señuelos' : this.CEF.includes(sp) ? 'Equipo y señuelos' : 'Equipo y cebos'}</h4>
      <table class="sp-tab-ref">${F.equipo.map(([a, b]) => `<tr><th>${a}</th><td>${b}</td></tr>`).join('')}</table>
      <p><b>Mejores momentos:</b> ${F.momentos}</p>
      <h4>Según las condiciones</h4>
      <table class="sp-tab-ref">${comp}</table>
      <h4>Zonas de Galicia</h4>
      <table class="sp-tab-ref">${zonas}</table>
      <p>Sitios que estudiaría la guía: ${this.SITIOS[sp]}.</p>
      <h4>Una jornada tipo</h4>${li(F.jornada)}
      <p class="sp-note">Valoraciones orientativas por hábitat y experiencia, no estadísticas de capturas.</p>`;
  },

  NORMATIVA_HTML: `
    <ul>
      <li><b>Tallas mínimas</b> (tabla de PescadeGalicia citada en la guía): lubina 36 cm, sargo 22 cm, dorada 19 cm.</li>
      <li>Licencia de pesca marítima recreativa en vigor.</li>
      <li>Máximo dos cañas o sedales y seis anzuelos por licencia.</li>
      <li>Límite general de cinco kilos por licencia y día, con las excepciones previstas.</li>
      <li><b>Pulpo:</b> peso mínimo de <b>1 kg</b> y <b>veda</b>. El plan gallego 2026-2027 fija la veda del <b>1 de mayo al 1 de julio de 2026</b>, también para la pesca recreativa; la de 2027 hay que consultarla cuando se publique.</li>
      <li><b>Tamaños mínimos de cefalópodos:</b> calamar 10 cm, choco 8 cm, choquito 4 cm, puntillas 6 cm y pulpo 1.000 g. Cuentan dentro del límite de kilos; la potera y los demás aparejos, según la normativa vigente.</li>
      <li>Prohibido vender las capturas; respeta especies protegidas, vedas y la distancia a playas con bañistas.</li>
    </ul>
    <p class="sp-note">Consulta siempre la normativa vigente antes de salir (PescaREC / Xunta de Galicia).</p>`,

  /* ------------------------------------------------------
     Cefalópodos: calamar, choco y pulpo
     Se valoran por separado tres cosas (no son lo mismo):
       1. Si están (época, reproducción y veda) ............ hasta 25
       2. Si están activos (luz, corriente, temperatura) .... hasta 35
       3. Si es fácil pescarlos (mar, agua, viento, lluvia) . hasta 40
     La nota es la suma (0–100). La mar de fondo y el viento cuentan como
     dificultad para presentar el señuelo y pescar con seguridad, no como
     que el animal desaparezca. La luna no puntúa. La lluvia solo resta
     como posible efecto en rías y desembocaduras.
     ------------------------------------------------------ */
  /** Vedas del pulpo conocidas [desde, hasta] (AAAA-MM-DD, ambos incluidos) */
  VEDA_PULPO: { 2026: ['2026-05-01', '2026-06-30'] },
  /** Estado de la veda del pulpo para una fecha: 'veda' | 'probable' | null */
  vedaPulpo(date) {
    if (!date) return null;
    const v = this.VEDA_PULPO[date.slice(0, 4)];
    if (v) return date >= v[0] && date <= v[1] ? 'veda' : null;
    const m = +date.slice(5, 7);
    return m === 5 || m === 6 ? 'probable' : null;
  },
  WC: {
    // Facilidad: mar (máx. 20)
    mar: {
      calamar: { calma: 20, poca: 17, movida: 8, fuerte: 3, peligro: 0 },
      choco: { calma: 20, poca: 16, movida: 7, fuerte: 2, peligro: 0 },
      pulpo: { calma: 18, poca: 20, movida: 9, fuerte: 3, peligro: 0 },
    },
    // Actividad: luz (máx. 18)
    luz: {
      calamar: { amanecer: 13, atardecer: 18, noche: 18, madrugada: 14, mediodia: 6, dia: 7 },
      choco: { amanecer: 16, atardecer: 16, noche: 9, madrugada: 9, mediodia: 13, dia: 14 },
      pulpo: { amanecer: 14, atardecer: 15, noche: 11, madrugada: 11, mediodia: 14, dia: 15 },
    },
    // Actividad: corriente según el tramo de marea (máx. 12). Repuntes = poca corriente.
    marea: {
      calamar: { subiendo: 12, bajando: 12, antesBajamar: 11, pleamar: 7, bajamar: 6 },
      choco: { subiendo: 12, bajando: 10, antesBajamar: 9, pleamar: 9, bajamar: 6 },
      pulpo: { subiendo: 11, bajando: 11, antesBajamar: 11, pleamar: 10, bajamar: 10 },
    },
  },
  /** Luna de tu horario (solo informativa) */
  moonTxt(c) { const f = c.moon?.ill; return f == null ? null : f < 0.25 ? 'noche sin luna' : f > 0.75 ? 'luna llena o casi' : 'media luna'; },

  evaluateCef(sp, c) {
    const W = this.WC, pros = [], cons = [], art = this.ART[sp];
    const P = { pres: 0, act: 0, fac: 0 };
    const add = (g, pts, ok, txt) => { P[g] += pts; if (txt) (ok ? pros : cons).push(txt); };
    const cl = this.clarity(c), rain = c.rain ?? 0;

    // 1. Si están: época y veda
    const M = this.mes(sp, c.month);
    add('pres', M.r * this.W.mes, M.r >= 3, `<b>${M.name}:</b> ${M.label.toLowerCase()}. ${M.txt}.`);
    const veda = sp === 'pulpo' ? this.vedaPulpo(c.date) : null;

    // 2. Si están activos: luz, corriente y temperatura
    const luz = (c.light || []).filter((x) => x.min >= 30).map((x) => x.cat);
    if (!luz.length) P.act += 10;
    else {
      const best = luz.reduce((a, b) => (W.luz[sp][b] > W.luz[sp][a] ? b : a)), pts = W.luz[sp][best];
      const mejor = { calamar: 'el atardecer y la noche, mejor con luces', choco: 'el amanecer, el atardecer y el día con agua clara', pulpo: 'las horas de luz y el atardecer' }[sp];
      add('act', pts, pts >= 13, pts >= 13 ? `Tu horario incluye <b>${this.LUZ_TXT[best]}</b>, buen momento para ${art}.` : `La mejor luz de tu horario es <b>${this.LUZ_TXT[best]}</b>; para ${art} suelen ir mejor ${mejor}.`);
    }
    const seg = (c.tideSeg || []).filter((x) => x.min >= 30).map((x) => x.estado);
    if (!c.tideSeg) { P.act += 7; cons.push('Sin datos de marea.'); }
    else if (seg.length) {
      const best = seg.reduce((a, b) => (W.marea[sp][b] > W.marea[sp][a] ? b : a)), pts = W.marea[sp][best];
      const corr = best === 'subiendo' || best === 'bajando' || best === 'antesBajamar';
      const t = sp === 'pulpo'
        ? (corr ? 'hay corriente; vale mientras te deje trabajar cómodamente la pulpera' : 'repunte con poca corriente: la pulpera va bien por el fondo')
        : corr ? `hay corriente${sp === 'choco' && best === 'subiendo' ? ' y el agua entra en los fondos donde caza' : ''}, que activa la alimentación y ayuda a mover la jibionera`
          : 'repunte con poca corriente; prueba también las horas de marea entrante o saliente';
      add('act', pts, pts >= 10, `Tu horario coge <b>${this.MAREA_TXT[best]}</b>: ${t}.`);
    }
    if (c.coef != null) {
      if (c.coef >= 100) cons.push(`Coeficiente muy alto (${c.coef}): mucha corriente; busca zonas resguardadas donde puedas controlar el señuelo.`);
      else if (c.coef >= 70 && sp !== 'pulpo') pros.push(`Coeficiente ${c.coef}: buena corriente en las horas de marea entrante y saliente.`);
    }
    const t = c.sst;
    if (t == null) P.act += 3;
    else if (sp === 'pulpo') {
      if (t >= 16) add('act', 5, true, `Agua a ${this.fmt(t)} °C: templada, el pulpo suele estar más activo.`);
      else if (t >= 13) add('act', 3, true, null);
      else add('act', 1, false, `Agua fría (${this.fmt(t)} °C): algo menos activo, pero sigue comiendo y se puede capturar.`);
    } else if (sp === 'calamar') {
      if (t >= 12 && t <= 18) add('act', 5, true, `Agua a ${this.fmt(t)} °C: dentro del rango habitual del calamar.`);
      else add('act', 1, false, `Agua a ${this.fmt(t)} °C: fuera del rango habitual del calamar (12–18 °C); puede cambiar dónde está.`);
    } else {
      if (t >= 13 && t <= 18) add('act', 5, true, `Agua a ${this.fmt(t)} °C: buena para el choco.`);
      else add('act', 2, false, `Agua a ${this.fmt(t)} °C: puede estar más profundo o disperso.`);
    }

    // 3. Si es fácil pescarlos: mar, visibilidad, viento y lluvia
    const sc = this.seaClass(c.wMax);
    if (sc == null) { P.fac += 10; cons.push('Sin datos de oleaje para tu horario.'); }
    else {
      const pts = W.mar[sp][sc], txt = `${this.SEA_TXT[sc].replace(/^./, (x) => x.toUpperCase())} (ola máx. ${this.fmt(c.wMax)} m)`;
      const sen = sp === 'pulpo' ? 'la pulpera' : 'la jibionera';
      const why = { calma: `fácil presentar ${sen}`, poca: `se puede trabajar bien ${sen}`, movida: `cuesta presentar ${sen}; mejor dentro de puertos y rías`, fuerte: `muy difícil presentar ${sen} y pescar con seguridad, aunque ${art} siga ahí`, peligro: 'impescable en costa abierta; solo puertos muy resguardados' }[sc];
      add('fac', pts, pts >= 14, `${txt}: ${why}.`);
    }
    if (cl === 'clara') add('fac', 10, true, sp === 'pulpo' ? 'Agua previsiblemente clara: buena.' : `Agua previsiblemente clara: favorable, ${art} caza en buena parte a la vista.`);
    else if (cl === 'normal') P.fac += 7;
    else if (sp === 'pulpo') add('fac', 5, false, 'Agua probablemente turbia: al pulpo le afecta menos que al calamar y al choco, aunque no le beneficia.');
    else add('fac', 1, false, `Agua probablemente turbia: resta eficacia a la jibionera, porque ${art} localiza a sus presas sobre todo a la vista.`);
    if (c.wind?.v == null) P.fac += 5;
    else {
      const v = c.wind.v;
      if (v < 15) add('fac', 10, true, `Viento flojo (${this.fmt(v, 0)} km/h): se controla bien el señuelo y se nota la picada.`);
      else if (v < 25) add('fac', 7, true, `Viento moderado (${this.fmt(v, 0)} km/h): todavía se controla el señuelo; mejor al abrigo.`);
      else if (v < 35) add('fac', 3, false, `Viento de ${this.fmt(v, 0)} km/h: complica la presentación y notar las picadas.`);
      else add('fac', 0, false, `Viento fuerte (${this.fmt(v, 0)} km/h): muy difícil controlar el señuelo.`);
    }
    if (rain >= 15) add('fac', -5, false, `Mucha lluvia (${this.fmt(rain, 0)} mm): en rías y cerca de desembocaduras, el agua dulce y los sedimentos pueden empeorar el sitio (aunque a veces arrastran alimento). En costa abierta afecta menos.`);
    else if (rain >= 5) add('fac', -2, false, `Lluvia (${this.fmt(rain, 0)} mm): puede notarse en el interior de las rías y en las desembocaduras.`);
    if (this.postTemporal(c)) cons.push(`Viene de un temporal (${this.fmt(c.prevMax)} m): ${sp === 'pulpo' ? 'el fondo removido puede dejar comida, pero espera a que la mar deje trabajar' : 'el agua puede seguir turbia los primeros días'}.`);

    const clamp = (v, m) => Math.max(0, Math.min(m, Math.round(v)));
    P.pres = clamp(P.pres, 25); P.act = clamp(P.act, 35); P.fac = clamp(P.fac, 40);
    let score = P.pres + P.act + P.fac;
    if (M.r <= 2 && score > 64) { score = 64; cons.push('Fuera de su época más interesante: puede haber, pero aunque el día acompañe la nota no pasa de 64.'); }
    const tope = sc === 'peligro' ? 30 : sc === 'fuerte' ? 40 : 100;
    if (score > tope) { score = tope; cons.push(`Con ${this.fmt(c.wMax)} m de ola es muy difícil pescar desde costa: la nota no pasa de ${tope}.`); }
    if (veda === 'probable' && score > 40) score = 40;
    if (veda === 'veda') { score = 0; cons.unshift('<b>Pulpo en veda</b> (en 2026, del 1 de mayo al 1 de julio, también para la pesca recreativa): no se puede pescar.'); }
    else if (veda === 'probable') cons.unshift(`<b>Posible veda del pulpo:</b> en 2026 fue del 1 de mayo al 1 de julio. Consulta la veda de ${c.date.slice(0, 4)} antes de salir.`);
    const [level, label] = veda === 'veda' ? ['bad', 'En veda'] : veda === 'probable' ? ['bad', 'Posible veda'] : score >= 80 ? ['good', 'Muy buen día'] : score >= 65 ? ['good', 'Buen día'] : score >= 50 ? ['fair', 'Regular'] : ['bad', 'Difícil'];
    const parts = [
      { k: 'Están', sub: 'época y reproducción', v: veda === 'veda' ? 0 : P.pres, max: 25 },
      { k: 'Activos', sub: 'luz, corriente y temperatura', v: P.act, max: 35 },
      { k: 'Fáciles de pescar', sub: 'mar, agua, viento y lluvia', v: P.fac, max: 40 },
    ];
    return { score, level, label, pros, cons, parts };
  },

  adviceCef(sp, c) {
    const donde = [], cuando = [], como = [];
    const w = c.wMax, sc = this.seaClass(w), z = c.zona, cl = this.clarity(c), rain = c.rain ?? 0;
    const v = c.wind?.v;
    const seg = (c.tideSeg || []).filter((x) => x.min >= 30), luz = (c.light || []).filter((x) => x.min >= 30);
    const veda = sp === 'pulpo' ? this.vedaPulpo(c.date) : null;
    if (veda === 'veda') donde.push('<b>Pulpo en veda:</b> en 2026, del 1 de mayo al 1 de julio, también para la pesca recreativa.');
    if (z) donde.push(`<b>${z.name}:</b> ${z[sp].charAt(0).toLowerCase() + z[sp].slice(1)}. Sitios típicos: ${this.SITIOS[sp]}.`);
    if (sc === 'movida' || sc === 'fuerte' || sc === 'peligro') donde.push(`Con ${this.fmt(w)} m de ola cuesta presentar el señuelo y pescar con seguridad: busca el <b>interior de puertos y rías</b> bien resguardados.`);
    if (rain >= 10) donde.push('Con mucha lluvia, evita la boca de ríos y el fondo de las rías; busca agua más salada y limpia.');
    else if (cl === 'turbia' && sp !== 'pulpo') donde.push('Agua previsiblemente turbia: busca la zona con el agua más limpia que puedas pescar con seguridad.');
    if (v != null && v >= 15) donde.push(`Viento de ${this.fmt(v, 0)} km/h (${c.wind.dir}): ponte de espaldas al viento, al abrigo de un muelle o espigón, para controlar el señuelo.`);
    const corr = seg.filter((x) => x.estado === 'subiendo' || x.estado === 'bajando' || x.estado === 'antesBajamar');
    const corrTxt = (x) => (x.estado === 'subiendo' ? 'marea entrante' : 'marea saliente');

    if (sp === 'calamar') {
      donde.push('<b>Busca la luz:</b> farolas del puerto que caen al agua concentran pequeños peces y organismos; el calamar caza en el borde entre la luz y la sombra.');
      luz.filter((x) => x.cat === 'atardecer').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, atardecer:</b> muy buen momento; sigue cuando se encienden las luces del puerto.`));
      luz.filter((x) => x.cat === 'noche').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, de noche:</b> muy bueno bajo las luces.`));
      luz.filter((x) => x.cat === 'madrugada' || x.cat === 'amanecer').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, ${x.cat === 'amanecer' ? 'amanecer' : 'antes del amanecer'}:</b> buen rato hasta que la luz es plena.`));
      corr.forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, ${corrTxt(x)}:</b> corriente activa, de lo más interesante.`));
      if (!luz.some((x) => x.cat !== 'dia' && x.cat !== 'mediodia')) cuando.push('Tu horario es de pleno día: el calamar suele estar más profundo. Si puedes, alarga hasta el anochecer.');
      como.push('<b>Eging:</b> lanza, deja bajar la jibionera contando, da 2–3 tirones y haz pausas. <b>Muchas picadas llegan mientras baja</b>: vigila el hilo en la caída.');
      como.push(`<b>Jibionera 2,5–3,5</b>, según el tamaño del calamar y la profundidad. ${luz.some((x) => x.cat === 'noche' || x.cat === 'madrugada') ? 'Con poca luz, colores luminosos o UV' : 'De día, colores naturales con buena visibilidad'}${cl !== 'clara' ? '; con agua tomada, colores más visibles' : ''}.`);
      como.push('<b>Potera</b> con jurel o sardina bajo boya, cerca de la luz, siempre según la normativa.');
      como.push('Cuando lo notes, recoge <b>con tensión constante</b>, sin tirones, y sácalo con salabre: tiene la carne blanda.');
    } else if (sp === 'choco') {
      donde.push('<b>Arena y fango, transiciones de arena a roca, zonas con algas</b>, canales y entradas de ría, en sitios resguardados con peces pequeños y camarones. La profundidad de 1–6 m es solo un punto de partida desde costa.');
      corr.forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, ${corrTxt(x)}:</b> ${x.estado === 'subiendo' ? 'la marea que probaría primero' : 'no la descartes'}.`));
      luz.filter((x) => x.cat === 'amanecer' || x.cat === 'atardecer').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, ${x.cat}:</b> buen momento.`));
      if (cl !== 'turbia' && luz.some((x) => x.cat === 'dia' || x.cat === 'mediodia')) cuando.push('De día, con el agua relativamente clara, también merece la pena.');
      como.push('<b>Trabaja cerca del fondo:</b> pequeños tirones sin brusquedad y deja que la jibionera vuelva a bajar.');
      como.push('Prueba <b>distintas velocidades</b> de recogida hasta dar con la que funciona.');
      como.push('No la arrastres todo el rato por el fondo: se engancha.');
      if (cl !== 'clara') como.push('Con agua algo tomada, colores naranja o rosa.');
    } else {
      donde.push('<b>Roca natural con grietas, agujeros y bloques</b>, escolleras y fondos mixtos de arena y roca, con cangrejos. Los fondos rocosos naturales suelen ser más interesantes que los muelles.');
      if (seg.length) cuando.push('Entrante o vaciante: lo importante es el tramo en el que la corriente te deje trabajar cómodamente la pulpera.');
      seg.filter((x) => x.estado === 'bajamar' || x.estado === 'pleamar').forEach((x) => cuando.push(`<b>${x.desde}–${x.hasta}, ${x.estado}:</b> repunte con poca corriente: la pulpera va bien por el fondo.`));
      como.push('<b>Desde costa, con pulpera</b> de plomo y garfios, mejor con un cangrejo o un trozo de caballa atado. Desde embarcación la presentación es distinta.');
      como.push('Arrástrala <b>despacio y a pequeños golpes</b> sin despegarla del fondo.');
      como.push('Al notar peso, espera unos segundos y <b>tira continuo sin dar tregua</b>: si se agarra a la piedra, mantén la tensión.');
      como.push('<b>Peso mínimo 1 kg</b>: devuelve los pequeños. Respeta la veda.');
    }
    return { donde, cuando: this.byTime(cuando), como };
  },

  /** Frases que empiezan por una hora («<b>08:00…»), en orden; el resto, detrás */
  byTime(a) {
    const t = (x) => /^<b>\d\d:\d\d/.test(x);
    return [...a.filter(t).sort((x, y) => x.slice(3, 8).localeCompare(y.slice(3, 8))), ...a.filter((x) => !t(x))];
  },
  fmt(v, d = 1) { return v == null ? '–' : Number(v).toLocaleString('es-ES', { maximumFractionDigits: d }); },
  hm(ms) { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; },
};
