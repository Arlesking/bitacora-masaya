/**
 * Lectura GRATIS de documentos: OCR de Google Drive + reglas.
 * No usa claves ni servicios de pago. El texto se lee con el mismo OCR
 * que usa Drive al abrir una imagen "con Documentos de Google", y el
 * documento temporal se borra apenas se lee.
 */

/* ---------------- OCR con Drive ---------------- */

/** Recibe [{mime, base64}] y devuelve el texto OCR de cada archivo (en paralelo). */
function ocrDrive_(archivos) {
  var token = ScriptApp.getOAuthToken();
  var limite = '----checkin' + Date.now();
  var subidas = archivos.map(function (a, i) {
    var meta = JSON.stringify({ name: 'ocr-checkin-temp-' + Date.now() + '-' + i, mimeType: 'application/vnd.google-apps.document' });
    var cabeza = Utilities.newBlob('--' + limite + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta +
                 '\r\n--' + limite + '\r\nContent-Type: ' + a.mime + '\r\n\r\n').getBytes();
    var cola = Utilities.newBlob('\r\n--' + limite + '--').getBytes();
    return {
      url: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&ocrLanguage=es&fields=id',
      method: 'post',
      contentType: 'multipart/related; boundary=' + limite,
      payload: cabeza.concat(Utilities.base64Decode(a.base64)).concat(cola),
      headers: { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true
    };
  });

  var ids = UrlFetchApp.fetchAll(subidas).map(function (r) {
    if (r.getResponseCode() !== 200) return null;
    return JSON.parse(r.getContentText()).id;
  });

  var textos = [];
  try {
    var exportes = ids.map(function (id) {
      return {
        url: 'https://www.googleapis.com/drive/v3/files/' + (id || 'x') + '/export?mimeType=text/plain',
        headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true
      };
    });
    textos = UrlFetchApp.fetchAll(exportes).map(function (r, i) {
      return ids[i] && r.getResponseCode() === 200 ? r.getContentText('UTF-8') : '';
    });
  } finally {
    // Borra para siempre los documentos temporales (no quedan en la papelera).
    var borrados = ids.filter(function (id) { return id; }).map(function (id) {
      return { url: 'https://www.googleapis.com/drive/v3/files/' + id, method: 'delete',
               headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
    });
    if (borrados.length) UrlFetchApp.fetchAll(borrados);
  }
  if (!textos.some(function (t) { return t && t.trim(); })) throw new Error('el OCR no devolvió texto');
  return textos;
}

/* ---------------- Interpretar el texto ---------------- */

var PAISES_ = {
  COL: 'COLOMBIA', USA: 'ESTADOS UNIDOS', CAN: 'CANADA', MEX: 'MEXICO', ARG: 'ARGENTINA', CHL: 'CHILE',
  PER: 'PERU', ECU: 'ECUADOR', VEN: 'VENEZUELA', BRA: 'BRASIL', URY: 'URUGUAY', PRY: 'PARAGUAY', BOL: 'BOLIVIA',
  PAN: 'PANAMA', CRI: 'COSTA RICA', DOM: 'REPUBLICA DOMINICANA', CUB: 'CUBA', GTM: 'GUATEMALA', SLV: 'EL SALVADOR',
  HND: 'HONDURAS', NIC: 'NICARAGUA', PRI: 'PUERTO RICO', ESP: 'ESPAÑA', PRT: 'PORTUGAL', FRA: 'FRANCIA',
  D: 'ALEMANIA', DEU: 'ALEMANIA', ITA: 'ITALIA', NLD: 'PAISES BAJOS', BEL: 'BELGICA', CHE: 'SUIZA', AUT: 'AUSTRIA',
  GBR: 'REINO UNIDO', GBD: 'REINO UNIDO', IRL: 'IRLANDA', SWE: 'SUECIA', NOR: 'NORUEGA', DNK: 'DINAMARCA',
  FIN: 'FINLANDIA', POL: 'POLONIA', CZE: 'REPUBLICA CHECA', HUN: 'HUNGRIA', ROU: 'RUMANIA', UKR: 'UCRANIA',
  RUS: 'RUSIA', TUR: 'TURQUIA', ISR: 'ISRAEL', LUX: 'LUXEMBURGO', GRC: 'GRECIA', SVK: 'ESLOVAQUIA', SVN: 'ESLOVENIA',
  HRV: 'CROACIA', LTU: 'LITUANIA', LVA: 'LETONIA', EST: 'ESTONIA', BGR: 'BULGARIA', SRB: 'SERBIA',
  AUS: 'AUSTRALIA', NZL: 'NUEVA ZELANDA', JPN: 'JAPON', CHN: 'CHINA', KOR: 'COREA DEL SUR', IND: 'INDIA',
  ZAF: 'SUDAFRICA', MAR: 'MARRUECOS', EGY: 'EGIPTO'
};

var MESES_CORTOS_ = { ENE: 1, JAN: 1, FEB: 2, MAR: 3, ABR: 4, APR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, AUG: 8,
                      SEP: 9, SET: 9, OCT: 10, NOV: 11, DIC: 12, DEC: 12 };

/** Convierte los textos OCR (frente, reverso) en los campos del huésped. */
function interpretarDocumento_(textos) {
  var todo = textos.join('\n');
  var plano = quitarTildesMay_(todo);
  var lineas = plano.split(/\r?\n/).map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(String);

  var c = { tipo_documento: '', numero_documento: '', primer_apellido: '', segundo_apellido: '', nombres: '',
            sexo: '', fecha_nacimiento: '', lugar_nacimiento: '', nacionalidad: '', pais_emisor: '',
            fecha_expedicion: '', lugar_expedicion: '', fecha_vencimiento: '', dudas: [] };

  // Tipo por el texto impreso
  if (/CEDULA DE CIUDADANIA/.test(plano)) c.tipo_documento = 'CEDULA DE CIUDADANIA';
  else if (/CEDULA DE EXTRANJERIA/.test(plano)) c.tipo_documento = 'CEDULA DE EXTRANJERIA';
  else if (/TARJETA DE IDENTIDAD/.test(plano)) c.tipo_documento = 'TARJETA DE IDENTIDAD';
  else if (/PERMISO POR PROTECCION TEMPORAL/.test(plano)) c.tipo_documento = 'PPT';
  else if (/PASAPORTE|PASSPORT|REISEPASS|PASSEPORT/.test(plano)) c.tipo_documento = 'PASAPORTE';

  // 1) Zona MRZ (pasaportes, cédula digital y la mayoría de documentos extranjeros)
  var mrz = leerMRZ_(lineas);
  if (mrz) {
    Object.keys(mrz).forEach(function (k) { if (mrz[k] && k !== 'dudas') c[k] = mrz[k]; });
    c.dudas = c.dudas.concat(mrz.dudas || []);
  }

  // 2) Cédula colombiana (amarilla): los datos van ENCIMA de cada rótulo
  if (!mrz || c.pais_emisor === 'COLOMBIA') leerCedulaAmarilla_(lineas, plano, c);

  // NUIP de la cédula digital (en la MRZ el número puede ser el de la tarjeta)
  var nuip = plano.match(/NUIP[^\d]{0,6}([\d.\s]{8,16})/);
  if (nuip) {
    c.numero_documento = nuip[1].replace(/\D/g, '');
    c.dudas = c.dudas.filter(function (d) { return d !== 'número'; });
  }

  if (!c.tipo_documento && c.pais_emisor === 'COLOMBIA') c.tipo_documento = 'CEDULA DE CIUDADANIA';
  if (!c.tipo_documento && mrz) c.tipo_documento = mrz.esPasaporte ? 'PASAPORTE' : 'DOCUMENTO DE IDENTIDAD';
  if (/CEDULA|TARJETA DE IDENTIDAD/.test(c.tipo_documento) && !c.nacionalidad && c.tipo_documento !== 'CEDULA DE EXTRANJERIA') {
    c.nacionalidad = 'COLOMBIA'; c.pais_emisor = c.pais_emisor || 'COLOMBIA';
  }
  delete c.esPasaporte;

  // Lo que falte se marca para llenar a mano
  [['numero_documento', 'número'], ['primer_apellido', 'apellidos'], ['nombres', 'nombres'],
   ['fecha_nacimiento', 'fecha de nacimiento'], ['sexo', 'sexo']].forEach(function (p) {
    if (!c[p[0]] && c.dudas.indexOf(p[1]) === -1) c.dudas.push(p[1]);
  });
  return c;
}

/* ---- MRZ ---- */

function leerMRZ_(lineas) {
  var cand = lineas.map(function (l) {
    return l.replace(/[«‹]/g, '<').replace(/\s/g, '').toUpperCase();
  }).filter(function (l) { return /^[A-Z0-9<]{28,46}$/.test(l) && l.indexOf('<') !== -1; });

  // TD3 (pasaporte): 2 líneas de 44
  for (var i = 0; i < cand.length - 1; i++) {
    var a = cand[i], b = cand[i + 1];
    if (a.length >= 42 && b.length >= 42 && /^P/.test(a)) return td3_(rellenar_(a, 44), rellenar_(b, 44));
  }
  // TD1 (tarjetas de identidad): 3 líneas de 30
  for (var j = 0; j < cand.length - 2; j++) {
    var l1 = cand[j], l2 = cand[j + 1], l3 = cand[j + 2];
    if (l1.length >= 28 && l2.length >= 28 && l3.length >= 20 && /^[ACI]/.test(l1)) {
      return td1_(rellenar_(l1, 30), rellenar_(l2, 30), rellenar_(l3, 30));
    }
  }
  return null;
}

function td3_(a, b) {
  var r = { dudas: [], esPasaporte: true };
  var emisor = a.substr(2, 3).replace(/</g, '');
  var nombres = separarNombresMRZ_(a.substr(5));
  r.primer_apellido = nombres.apellido1; r.segundo_apellido = nombres.apellido2; r.nombres = nombres.nombres;
  var num = b.substr(0, 9).replace(/</g, '');
  if (!digitoOk_(b.substr(0, 9), b.charAt(9))) r.dudas.push('número');
  r.numero_documento = num;
  r.nacionalidad = pais_(b.substr(10, 3));
  r.pais_emisor = pais_(emisor);
  r.fecha_nacimiento = fechaMRZ_(b.substr(13, 6), true);
  if (!digitoOk_(b.substr(13, 6), b.charAt(19))) r.dudas.push('fecha de nacimiento');
  r.sexo = /[MF]/.test(b.charAt(20)) ? b.charAt(20) : '';
  r.fecha_vencimiento = fechaMRZ_(b.substr(21, 6), false);
  return r;
}

function td1_(l1, l2, l3) {
  var r = { dudas: [], esPasaporte: false };
  var emisor = l1.substr(2, 3).replace(/</g, '');
  r.pais_emisor = pais_(emisor);
  r.numero_documento = numeros_(l1.substr(5, 9).replace(/</g, ''));
  if (!digitoOk_(l1.substr(5, 9), l1.charAt(14))) r.dudas.push('número');
  r.fecha_nacimiento = fechaMRZ_(l2.substr(0, 6), true);
  if (!digitoOk_(l2.substr(0, 6), l2.charAt(6))) r.dudas.push('fecha de nacimiento');
  r.sexo = /[MF]/.test(l2.charAt(7)) ? l2.charAt(7) : '';
  r.fecha_vencimiento = fechaMRZ_(l2.substr(8, 6), false);
  r.nacionalidad = pais_(l2.substr(15, 3));
  var n = separarNombresMRZ_(l3);
  r.primer_apellido = n.apellido1; r.segundo_apellido = n.apellido2; r.nombres = n.nombres;
  return r;
}

function separarNombresMRZ_(s) {
  var partes = s.replace(/<+$/, '').split('<<');
  var apellidos = (partes[0] || '').split('<').filter(String);
  var nombres = (partes.slice(1).join(' ') || '').replace(/</g, ' ').replace(/\s+/g, ' ').trim();
  return { apellido1: limpiarLetras_(apellidos[0] || ''), apellido2: limpiarLetras_(apellidos.slice(1).join(' ')), nombres: limpiarLetras_(nombres) };
}

function digitoOk_(campo, digito) {
  var pesos = [7, 3, 1], suma = 0;
  for (var i = 0; i < campo.length; i++) {
    var ch = campo.charAt(i), v;
    if (ch === '<') v = 0;
    else if (/[0-9]/.test(ch)) v = Number(ch);
    else v = ch.charCodeAt(0) - 55;
    suma += v * pesos[i % 3];
  }
  return String(suma % 10) === numeros_(digito);
}

function fechaMRZ_(s, esNacimiento) {
  s = numeros_(s);
  if (!/^\d{6}$/.test(s)) return '';
  var yy = Number(s.substr(0, 2)), anioActual = new Date().getFullYear() % 100;
  var siglo = esNacimiento ? (yy > anioActual ? 1900 : 2000) : 2000;
  return s.substr(4, 2) + '/' + s.substr(2, 2) + '/' + (siglo + yy);
}

/* ---- Cédula amarilla ---- */

function leerCedulaAmarilla_(lineas, plano, c) {
  var num = plano.match(/N[UO]MERO[^\d]{0,4}([\d.,\s]{6,16})/);
  if (num && !c.numero_documento) c.numero_documento = num[1].replace(/\D/g, '');
  if (!c.numero_documento) {
    var suelto = plano.match(/\b\d{1,3}(?:[.,]\d{3}){2,3}\b/);
    if (suelto) c.numero_documento = suelto[0].replace(/\D/g, '');
  }

  var ape = valorEncima_(lineas, /^APELLIDOS?\b/);
  if (ape && !c.primer_apellido) {
    var p = ape.split(' ');
    c.primer_apellido = p[0];
    c.segundo_apellido = p.slice(1).join(' ');
    if (p.length > 2) c.dudas.push('apellidos');
  }
  var nom = valorEncima_(lineas, /^NOMBRES?\b/);
  if (nom && !c.nombres) c.nombres = nom;

  // Reverso: fechas tipo 15-MAR-1990
  var fechas = [];
  var re = /(\d{1,2})[\s\-\/.]*(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SET|OCT|NOV|DIC)[A-Z]*[\s\-\/.]*(\d{4})/g, m;
  while ((m = re.exec(plano)) !== null) {
    fechas.push({ texto: m[0], fecha: dos_(m[1]) + '/' + dos_(MESES_CORTOS_[m[2]]) + '/' + m[3], pos: m.index });
  }
  var posNac = plano.indexOf('NACIMIENTO');
  var posExp = plano.indexOf('EXPEDICION');
  if (fechas.length && !c.fecha_nacimiento) {
    c.fecha_nacimiento = cercana_(fechas, posNac).fecha;
  }
  if (fechas.length && posExp !== -1 && !c.fecha_expedicion) {
    var fe = cercana_(fechas, posExp);
    if (fe.fecha !== c.fecha_nacimiento && fe.fecha !== c.fecha_vencimiento) c.fecha_expedicion = fe.fecha;
  }

  // Lugar de nacimiento: líneas de texto encima de "LUGAR DE NACIMIENTO"
  if (!c.lugar_nacimiento) c.lugar_nacimiento = lugarEncima_(lineas, /LUGAR DE NACIMIENTO/);

  // Expedición: amarilla = "20-MAR-2008 SANTA MARTA" ENCIMA del rótulo;
  // digital = el valor va DEBAJO. Se prefiere la línea que trae una fecha.
  if (!c.lugar_expedicion) {
    var iExp = indice_(lineas, /LUGAR DE EXPEDICION/);
    var conFecha = /\d{1,2}[\s\-\/.]*(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SET|OCT|NOV|DIC)[A-Z]*[\s\-\/.]*\d{4}/;
    var opciones = iExp === -1 ? [] : [lineas[iExp - 1], lineas[iExp + 1]].filter(function (l) { return l && !ROTULOS_.test(l); });
    opciones.sort(function (x, y) { return (conFecha.test(y) ? 1 : 0) - (conFecha.test(x) ? 1 : 0); });
    for (var q = 0; q < opciones.length && !c.lugar_expedicion; q++) {
      var resto = opciones[q].replace(conFecha, '').trim();
      if (/[A-Z]{3,}/.test(resto)) c.lugar_expedicion = limpiarLetras_(resto);
    }
  }

  if (!c.sexo) {
    var sx = plano.match(/\b([MF])\s+SEXO\b/) || plano.match(/SEXO[^A-Z]{0,4}\b([MF])\b/);
    if (sx) c.sexo = sx[1];
    // Amarilla: "1.75 O+ M" en la línea encima de "ESTATURA G.S. RH SEXO"
    var iSx = indice_(lineas, /SEXO/);
    if (!c.sexo && iSx > 0) {
      var ult = lineas[iSx - 1].match(/\b([MF])$/);
      if (ult) c.sexo = ult[1];
    }
  }
}

/* ---- utilidades del lector ---- */

var ROTULOS_ = /^(NUIP|APELLIDOS?|NOMBRES?|FIRMA|NUMERO|REPUBLICA|IDENTIFICACION|CEDULA|FECHA|LUGAR|ESTATURA|SEXO|G\.?S|RH|INDICE|REGISTRADOR)/;

function valorEncima_(lineas, rotulo) {
  var i = indice_(lineas, rotulo);
  for (var k = i - 1; k >= 0 && k >= i - 2; k--) {
    var v = lineas[k];
    if (!ROTULOS_.test(v) && /^[A-ZÑ][A-ZÑ\s]{1,60}$/.test(v)) return limpiarLetras_(v);
  }
  return '';
}

function lugarEncima_(lineas, rotulo) {
  var i = indice_(lineas, rotulo);
  if (i <= 0) return '';
  var partes = [];
  for (var k = i - 1; k >= 0 && k >= i - 2; k--) {
    var v = lineas[k].replace(/\d{1,2}[\s\-\/.]*[A-Z]{3}[A-Z]*[\s\-\/.]*\d{4}/, '').replace(/FECHA DE NACIMIENTO/, '').trim();
    if (!v || ROTULOS_.test(v)) break;
    if (/^[A-ZÑ()\s.,\-]{3,}$/.test(v)) partes.unshift(v);
  }
  return limpiarLetras_(partes.join(' '));
}

function indice_(lineas, re) {
  for (var i = 0; i < lineas.length; i++) if (re.test(lineas[i])) return i;
  return -1;
}

function cercana_(fechas, pos) {
  if (pos < 0) return fechas[0];
  return fechas.slice().sort(function (x, y) { return Math.abs(x.pos - pos) - Math.abs(y.pos - pos); })[0];
}

function pais_(codigo) { codigo = String(codigo || '').replace(/</g, ''); return PAISES_[codigo] || codigo; }
function rellenar_(s, n) { while (s.length < n) s += '<'; return s.substr(0, n); }
function numeros_(s) { return String(s || '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2'); }
function dos_(n) { return ('0' + n).slice(-2); }
function limpiarLetras_(s) { return String(s || '').replace(/[^A-ZÑ()\s\-]/g, '').replace(/\s+/g, ' ').trim(); }
function quitarTildesMay_(s) {
  return String(s || '').toUpperCase().normalize('NFD').replace(/(?!\u0303)[\u0300-\u036f]/g, '').normalize('NFC');
}
