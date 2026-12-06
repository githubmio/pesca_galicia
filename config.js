/* =========================================================
   Pesca Galicia — config.js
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
  mgBase: 'https://servizos.meteogalicia.gal/apiv4',

  // ID de cliente OAuth de Google (tipo "Aplicación web"), para
  // "Exportar previsiones" a Google Drive. Termina en .apps.googleusercontent.com
  // Vacío = la exportación avisa "Exportación no configurada" y guarda solo en el móvil.
  googleClientId: '897392878291-ene4rapn9vocu7iuslilub4c5pa189k2.apps.googleusercontent.com', 
};
