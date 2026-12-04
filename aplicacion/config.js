/* =========================================================
   Pesca Galicia — config.js
   Configuración externa. Edita solo este fichero para poner tu clave.
   Se carga con <script> (no con fetch) para que funcione también
   abriendo index.html directamente como archivo (file://).

   ⚠ No subas este fichero a un repositorio público: la clave
   quedaría a la vista. Usa config.example.js como plantilla.
   ========================================================= */
window.PG_CONFIG = {
  // API Key de MeteoGalicia (MeteoSIX). Déjala vacía para usar solo Open-Meteo.
  mgApiKey: '4uh3bgyUx14Fjk1215I0NVUODv8IicA1G84recz4TZsXs8y2fgwA4HehDR8mgKZZ',

  // URL base de la API de MeteoGalicia, o la de tu proxy si usas uno.
  mgBase: 'https://servizos.meteogalicia.gal/apiv4',
};
