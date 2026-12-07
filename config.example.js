/* =========================================================
   Pesca Galicia — config.example.js (plantilla de config.js)
   Configuración externa. Se carga con <script> antes que app.js.

   ⚠ En GitHub Pages el repositorio es PÚBLICO: todo lo que pongas
   aquí lo puede leer cualquiera. Por eso la API Key de MeteoGalicia
   va vacía: pégala en cada móvil desde el engranaje (Ajustes).
   El ID de cliente de Google NO es secreto: puede ir aquí.
   ========================================================= */
window.PG_CONFIG = {
  // API Key de MeteoGalicia (MeteoSIX). Vacía = solo Open-Meteo,
  // o la que cada usuario pegue en Ajustes.
  mgApiKey: '',

  // URL base de la API de MeteoGalicia, o la de tu proxy si usas uno.
  mgBase: 'https://servizos.meteogalicia.gal/apiv5',

  // ID de cliente OAuth de Google (tipo "Aplicación web"), para
  // "Exportar previsiones" a Google Drive. Termina en .apps.googleusercontent.com
  // Vacío = la exportación avisa "Exportación no configurada" y guarda solo en el móvil.
  googleClientId: '',

  // Minutos que se suman a las horas de marea cuando vienen de Open-Meteo
  // (si MeteoGalicia falla). Su modelo global adelanta la marea unos 30 min.
  // Cada móvil puede cambiarlo en Ajustes.
  tideOffsetMin: 30,
};
