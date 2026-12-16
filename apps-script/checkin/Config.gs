/**
 * CONFIGURACIÓN — lo único que hay que tocar.
 *
 * Cada hotel de la bitácora se identifica por su id (el mismo de Supabase).
 * carpetaRaizId: la carpeta de Drive de esa recepción donde se guardan los documentos
 * (se saca de la dirección de la carpeta: drive.google.com/drive/folders/ESTE_ES_EL_ID).
 * Si un hotel no está aquí o no tiene carpeta, el check-in responde que falta configurarlo.
 *
 * supabaseUrl y supabaseKey son los mismos datos públicos de js/config.js de la bitácora.
 * Sirven solo para preguntar a la bitácora quién está usando el check-in y si puede.
 */

var CONFIG = {
  supabaseUrl: 'https://suxoaodgoyempshuohfv.supabase.co',
  supabaseKey: 'sb_publishable_FL0YKNeZFjd7YK8rSIn7nw_RzsyTy6k',

  hoteles: {
    // Cayena by Masaya — carpeta "DOCUMENTOS HUESPEDES CAYENA"
    '4d333173-5315-4bf2-9a08-e9e087cbf12e': {
      nombre: 'Cayena',
      carpetaRaizId: '1nonetE99s9jM8ntCN5jUe3u79aUbp-Ap',
      mesesEnIngles: false     // sus meses se llaman "Diciembre", "Noviembre"...
    },
    // Masaya Tayrona & Beach Club — carpeta "DOCU-HUESPEDES TAYRONA"
    '713308e4-0bb2-43f8-95b3-458bb7d9549c': {
      nombre: 'Tayrona',
      carpetaRaizId: '1ZSIXDlm3ZR8VyR-la3UTV_tTN3i02aHz',
      mesesEnIngles: true      // sus meses se llaman "December", "November"...
    },
    // Hotel de pruebas — carpeta "Check-in bitácora - PRUEBAS" en el Drive de la cuenta fom
    '01bbf191-4096-458e-b174-3c7ab07e0c9a': {
      nombre: 'Pruebas',
      carpetaRaizId: '1D5EPNAe6SzFdCtU3SqAcOMermMbNfDkX',
      mesesEnIngles: false
    }
  },

  // 'ANIO/MES/DIA' = 2026 / Diciembre / 15  (así están hoy las dos recepciones)
  estructura: 'ANIO/MES/DIA',
  zonaHoraria: 'America/Bogota'
};
