/**
 * Check-in de la Bitácora Masaya — la parte que guarda en Drive.
 *
 * La pantalla está dentro de la bitácora (#/checkin). Este Apps Script solo:
 *  1. Comprueba con la bitácora quién llama y si tiene el módulo Check-in en ese hotel
 *     (el mismo inicio de sesión de la bitácora; ya no hay PIN aparte).
 *  2. Guarda las fotos en la carpeta de la recepción: AÑO / MES / DÍA.
 *  3. Lee el documento GRATIS con el OCR de Google Drive (ver Lector.gs).
 *  4. Guarda un .txt con los datos finales en la misma carpeta, como registro junto a las fotos.
 * Los datos para copiar a NewHotel viajan del celular al PC por la bitácora (tabla checkins, se borran solos).
 * En la bitácora (Supabase) no queda ningún dato ni foto del huésped.
 */

var TIPOS_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
var MAX_BYTES_ARCHIVO = 6 * 1024 * 1024; // 6 MB por archivo, ya comprimido

var MESES = [
  ['enero', 'january'], ['febrero', 'february'], ['marzo', 'march'],
  ['abril', 'april'], ['mayo', 'may'], ['junio', 'june'],
  ['julio', 'july'], ['agosto', 'august'], ['septiembre', 'september', 'setiembre'],
  ['octubre', 'october'], ['noviembre', 'november'], ['diciembre', 'december']
];
var NOMBRE_MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
                  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
var NOMBRE_MES_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                     'August', 'September', 'October', 'November', 'December'];

/* ---------------- Entrada ---------------- */

// Abrir la dirección en el navegador solo dice si está instalado.
function doGet() {
  return ContentService.createTextOutput('Check-in de la Bitácora Masaya: instalado.');
}

// La bitácora manda { accion, token, hotel, ... } como texto (así el navegador no pide permiso extra).
function doPost(e) {
  var r;
  try {
    var p = JSON.parse(e.postData.contents);
    var usuario = verificarUsuario_(p.token, p.hotel);
    var hotel = obtenerHotel_(p.hotel);
    if (p.accion === 'probar') r = { nombre: usuario.nombre, hotel: hotel.nombre };
    else if (p.accion === 'leer') r = leerDocumento_(p, hotel);
    else if (p.accion === 'guardar') r = guardar_(p, hotel, usuario);
    else if (p.accion === 'foto') r = fotoParaNH_(p, hotel);
    else if (p.accion === 'releer') r = releerGirado_(p, hotel);
    else throw new Error('Acción no válida.');
    r.ok = true;
  } catch (err) {
    r = { ok: false, error: err.message };
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- Quién llama ---------------- */

/**
 * Pregunta a la bitácora con la sesión de la persona: si la sesión es válida y si el módulo
 * Check-in está activo para ella en ese hotel (misma regla que usa la bitácora para mostrarlo).
 * La respuesta se recuerda 5 minutos para no preguntar en cada foto.
 */
function verificarUsuario_(token, hotelId) {
  if (!token || !hotelId) throw new Error('Entra a la bitácora para usar el check-in.');
  var clave = 'u_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token + '|' + hotelId));
  var cache = CacheService.getScriptCache();
  var guardado = cache.get(clave);
  if (guardado) return JSON.parse(guardado);

  var cab = { apikey: CONFIG.supabaseKey, Authorization: 'Bearer ' + token };
  var resp = UrlFetchApp.fetchAll([
    { url: CONFIG.supabaseUrl + '/auth/v1/user', headers: cab, muteHttpExceptions: true },
    { url: CONFIG.supabaseUrl + '/rest/v1/rpc/puedo_usar_modulo', method: 'post', contentType: 'application/json',
      payload: JSON.stringify({ p_hotel: hotelId, p_modulo: 'checkin' }), headers: cab, muteHttpExceptions: true }
  ]);
  if (resp[0].getResponseCode() !== 200) throw new Error('Tu sesión de la bitácora venció. Sal y vuelve a entrar.');
  if (resp[1].getResponseCode() !== 200 || resp[1].getContentText().trim() !== 'true') {
    throw new Error('No tienes el check-in activo en este hotel.');
  }
  var user = JSON.parse(resp[0].getContentText());
  var nombre = user.email || 'sin nombre';
  try {
    var pf = UrlFetchApp.fetch(CONFIG.supabaseUrl + '/rest/v1/perfiles?select=nombre&id=eq.' + encodeURIComponent(user.id),
      { headers: cab, muteHttpExceptions: true });
    var filas = JSON.parse(pf.getContentText());
    if (filas.length && filas[0].nombre) nombre = filas[0].nombre;
  } catch (e) { /* queda el correo */ }

  var usuario = { id: user.id, nombre: nombre };
  cache.put(clave, JSON.stringify(usuario), 5 * 60);
  return usuario;
}

/* ---------------- Acciones ---------------- */

/**
 * Guarda las fotos de UN huésped y lee el documento.
 * p = { habitacion, numeroHuesped, archivos: [{ lado: 'frente'|'reverso', mime, base64 }] }
 */
function leerDocumento_(p, hotel) {
  var habitacion = limpiarTexto_(p.habitacion, 30) || 'SIN HAB';
  if (!p.archivos || !p.archivos.length) throw new Error('No llegó ninguna foto.');
  if (p.archivos.length > 4) throw new Error('Máximo 4 archivos por huésped.');

  var carpeta = carpetaDelDia_(hotel, fechaDe_(p.fecha), true);
  var provisional = habitacion + ' - HUESPED ' + (Number(p.numeroHuesped) || 1);

  var blobs = [];
  var fotos = [];
  p.archivos.forEach(function (a) {
    if (TIPOS_PERMITIDOS.indexOf(a.mime) === -1) throw new Error('Tipo de archivo no permitido: ' + a.mime);
    var bytes = Utilities.base64Decode(a.base64);
    if (bytes.length > MAX_BYTES_ARCHIVO) throw new Error('Una foto pesa demasiado (más de 6 MB).');
    var lado = a.lado === 'reverso' ? 'reverso' : 'frente';
    var ext = a.mime === 'application/pdf' ? '.pdf' : '.jpg';
    var archivo = carpeta.createFile(Utilities.newBlob(bytes, a.mime, provisional + ' - ' + lado + ext));
    blobs.push({ mime: a.mime, base64: a.base64 });
    fotos.push({ id: archivo.getId(), lado: lado, ext: ext });
  });

  // Los ids de las fotos viajan con el check-in para que la extensión las suba al Cardex de NewHotel.
  var resultado = { campos: null, aviso: '', fotos: fotos.map(function (f) { return { id: f.id, lado: f.lado }; }) };
  try {
    resultado.campos = interpretarDocumento_(ocrDrive_(blobs));
  } catch (e) {
    resultado.aviso = 'Fotos guardadas, pero no se pudo leer el documento (' + e.message + '). Llena los datos a mano o toma una foto más nítida.';
    return resultado;
  }

  resultado.puntaje = puntaje_(resultado.campos);
  // Renombra las fotos: primero la habitación y luego el huésped (pedido de Andrew, 22/12/2026):
  // "CY5 - JUAN PEREZ - frente.jpg". Cada huésped queda con sus propias fotos.
  var nombre = [resultado.campos.nombres, resultado.campos.primer_apellido].join(' ').trim().toUpperCase();
  if (nombre) {
    fotos.forEach(function (f) {
      try {
        DriveApp.getFileById(f.id).setName(habitacion + ' - ' + limpiarTexto_(nombre, 60) + ' - ' + f.lado + f.ext);
      } catch (e) { /* si no se puede renombrar, queda el nombre provisional */ }
    });
  }
  return resultado;
}

/**
 * Guarda el .txt del check-in terminado junto a las fotos.
 * p = { habitacion, titular, huespedes: [{ titulo, lineas: [[rótulo, valor], ...] }] }
 */
function guardar_(p, hotel, usuario) {
  var habitacion = limpiarTexto_(p.habitacion, 30) || 'SIN HAB';
  var huespedes = (p.huespedes || []).slice(0, 12);
  if (!huespedes.length) throw new Error('No hay datos para guardar.');
  var ahora = new Date();
  var carpeta = carpetaDelDia_(hotel, fechaDe_(p.fecha), true);
  var hora = Utilities.formatDate(ahora, CONFIG.zonaHoraria, 'HHmm');
  var titular = limpiarTexto_(p.titular, 60) || 'HUESPED';
  var texto = huespedes.map(function (h) {
    return '--- ' + String(h.titulo || '').slice(0, 30) + ' ---\n' +
      (h.lineas || []).slice(0, 30).map(function (x) { return String(x[0]).slice(0, 40) + ': ' + String(x[1]).slice(0, 200); }).join('\n');
  }).join('\n\n') + '\n\nREGISTRADO POR: ' + usuario.nombre + ' · ' + Utilities.formatDate(ahora, CONFIG.zonaHoraria, 'yyyy-MM-dd HH:mm');
  var nombre = habitacion + ' - ' + titular + ' - ' + hora + '.txt';
  carpeta.createFile(nombre, texto, MimeType.PLAIN_TEXT);
  return { nombre: nombre };
}

/** Cuántos datos clave salieron (para saber si vale la pena probar la foto girada). */
function puntaje_(c) {
  if (!c) return 0;
  return ['nombres', 'primer_apellido', 'numero_documento', 'fecha_nacimiento', 'sexo', 'nacionalidad']
    .filter(function (k) { return c[k]; }).length;
}

/**
 * La foto quedó de lado y casi no se leyó: la Bitácora manda la misma foto girada a la derecha y a la
 * izquierda. Se leen las dos, se queda la que más datos da y, si mejora, reemplaza la foto guardada
 * en Drive por la derecha (así queda bien también para el Cardex) y la renombra.
 * p = { habitacion, fotos: [{ id, lado }], puntajeAntes, variantes: [{ giro, archivos: [{ lado, mime, base64 }] }] }
 */
function releerGirado_(p, hotel) {
  var habitacion = limpiarTexto_(p.habitacion, 30) || 'SIN HAB';
  var variantes = (p.variantes || []).slice(0, 3);
  if (!variantes.length) throw new Error('No llegaron las fotos giradas.');
  var planas = [], dueno = [];
  variantes.forEach(function (v, i) {
    (v.archivos || []).slice(0, 2).forEach(function (a) {
      if (TIPOS_PERMITIDOS.indexOf(a.mime) === -1 || a.mime === 'application/pdf') return;
      planas.push({ mime: a.mime, base64: a.base64 }); dueno.push(i);
    });
  });
  var textos = ocrDrive_(planas);
  var mejor = null;
  variantes.forEach(function (v, i) {
    var mios = textos.filter(function (_, k) { return dueno[k] === i; });
    if (!mios.length) return;
    var campos = interpretarDocumento_(mios);
    var pts = puntaje_(campos);
    if (!mejor || pts > mejor.puntaje) mejor = { giro: v.giro, campos: campos, puntaje: pts, archivos: v.archivos };
  });
  if (!mejor || mejor.puntaje <= (Number(p.puntajeAntes) || 0)) return { campos: null, giro: 0, puntaje: mejor ? mejor.puntaje : 0 };

  // Reemplaza las fotos guardadas por las giradas y las renombra
  var nombre = [mejor.campos.nombres, mejor.campos.primer_apellido].join(' ').trim().toUpperCase();
  var token = ScriptApp.getOAuthToken();
  (p.fotos || []).slice(0, 4).forEach(function (f) {
    var a = (mejor.archivos || []).filter(function (x) { return x.lado === f.lado; })[0];
    if (!a) return;
    try {
      var archivo = DriveApp.getFileById(String(f.id));
      if (!dentroDe_(archivo, hotel.carpetaRaizId, 4)) return;
      UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files/' + archivo.getId() + '?uploadType=media', {
        method: 'patch', contentType: a.mime, payload: Utilities.base64Decode(a.base64),
        headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
      });
      if (nombre) archivo.setName(habitacion + ' - ' + limpiarTexto_(nombre, 60) + ' - ' + f.lado + '.jpg');
    } catch (e) { /* si no se puede reemplazar, queda la foto como estaba */ }
  });
  return { campos: mejor.campos, giro: mejor.giro, puntaje: mejor.puntaje };
}

/**
 * Devuelve una foto ya guardada, para que la extensión de Chrome arme el PDF del Cardex.
 * Solo entrega archivos que están dentro de la carpeta de ese hotel (AÑO / MES / DÍA).
 * p = { id }
 */
function fotoParaNH_(p, hotel) {
  var archivo;
  try { archivo = DriveApp.getFileById(String(p.id || '')); } catch (e) { throw new Error('No encontré esa foto en Drive.'); }
  if (!dentroDe_(archivo, hotel.carpetaRaizId, 4)) throw new Error('Esa foto no es de la carpeta de ' + hotel.nombre + '.');
  var blob = archivo.getBlob();
  if (blob.getBytes().length > MAX_BYTES_ARCHIVO) throw new Error('La foto pesa demasiado.');
  return { mime: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()), nombre: archivo.getName() };
}

function dentroDe_(archivo, raizId, niveles) {
  var actuales = [archivo];
  for (var n = 0; n < niveles; n++) {
    var padres = [];
    for (var i = 0; i < actuales.length; i++) {
      var it = actuales[i].getParents();
      while (it.hasNext()) {
        var c = it.next();
        if (c.getId() === raizId) return true;
        padres.push(c);
      }
    }
    if (!padres.length) return false;
    actuales = padres;
  }
  return false;
}

/* ---------------- Carpetas ---------------- */

/**
 * La fecha que elige recepción en el check-in ("2026-12-22"): decide la carpeta del día.
 * Sin fecha, o con una que no tiene sentido (más de 60 días antes o 7 después), usa hoy.
 */
function fechaDe_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return new Date();
  var hoy = Utilities.formatDate(new Date(), CONFIG.zonaHoraria, 'yyyy-MM-dd');
  var mh = /^(\d{4})-(\d{2})-(\d{2})$/.exec(hoy);
  var dias = (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(+mh[1], +mh[2] - 1, +mh[3])) / 86400000;
  if (dias < -60 || dias > 7) return new Date();
  // Mediodía en Bogotá (UTC-5): así el día no cambia al pasarlo a la zona del hotel
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 17, 0, 0));
}

/** Busca (o crea si falta) la carpeta AÑO / MES / DÍA dentro de la raíz del hotel. */
function carpetaDelDia_(hotel, fecha, crear) {
  var anio = Utilities.formatDate(fecha, CONFIG.zonaHoraria, 'yyyy');
  var mes = Number(Utilities.formatDate(fecha, CONFIG.zonaHoraria, 'M')) - 1;
  var dia = Number(Utilities.formatDate(fecha, CONFIG.zonaHoraria, 'd'));

  var claveCache = 'dia_' + hotel.carpetaRaizId + '_' + anio + '_' + mes + '_' + dia;
  var cache = CacheService.getScriptCache();
  var idCache = cache.get(claveCache);
  if (idCache) {
    try { return DriveApp.getFolderById(idCache); } catch (e) { /* se borró: la busca de nuevo */ }
  }

  var raiz = DriveApp.getFolderById(hotel.carpetaRaizId);
  var cAnio = buscarOCrear_(raiz, function (n) { return soloDigitos_(n) === anio; }, anio, crear);
  var cMes = cAnio && buscarOCrear_(cAnio, function (n) { return coincideMes_(n, mes); }, (hotel.mesesEnIngles ? NOMBRE_MES_EN[mes] : NOMBRE_MES[mes]), crear);
  var cDia = cMes && buscarOCrear_(cMes, function (n) { return Number(soloDigitos_(n)) === dia && soloDigitos_(n) !== ''; }, String(dia), crear);
  if (!cDia) return null;   // solo pasa con crear = false

  cache.put(claveCache, cDia.getId(), 6 * 60 * 60);
  return cDia;
}

function buscarOCrear_(padre, coincide, nombreNuevo, crear) {
  var it = padre.getFolders();
  while (it.hasNext()) {
    var f = it.next();
    if (coincide(f.getName())) return f;
  }
  return crear === false ? null : padre.createFolder(nombreNuevo);
}

function coincideMes_(nombre, indiceMes) {
  var n = normalizar_(nombre).replace(/[^a-z]/g, '');
  return MESES[indiceMes].some(function (m) { return n.indexOf(m) === 0; });
}

/* ---------------- Utilidades ---------------- */

function obtenerHotel_(id) {
  var h = CONFIG.hoteles[id];
  if (!h) throw new Error('El check-in no está configurado para este hotel.');
  if (!h.carpetaRaizId || h.carpetaRaizId.indexOf('PEGAR_') === 0) {
    throw new Error('Falta poner la carpeta de ' + h.nombre + ' en Config.gs.');
  }
  return h;
}

function normalizar_(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function soloDigitos_(s) { return String(s || '').replace(/\D/g, ''); }

function limpiarTexto_(s, max) {
  return String(s || '').replace(/[\\\/:*?"<>|\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).toUpperCase();
}

/* ---------------- Prueba sin datos reales ---------------- */

/** Ejecútala desde el editor: solo revisa que la carpeta del día de cada hotel se encuentre. No sube nada. */
function probarCarpetas() {
  Object.keys(CONFIG.hoteles).forEach(function (id) {
    var h = CONFIG.hoteles[id];
    if (h.carpetaRaizId.indexOf('PEGAR_') === 0) { Logger.log(h.nombre + ': falta el ID de la carpeta'); return; }
    var c = carpetaDelDia_(h, new Date(), true);
    Logger.log(h.nombre + ' → ' + c.getName() + ' ' + c.getUrl());
  });
}
