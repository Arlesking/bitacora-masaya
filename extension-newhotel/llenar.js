/*
 * Llenado de la ficha del huésped en NewHotel Cloud.
 * Solo escribe en la ficha que está abierta en pantalla. NUNCA guarda:
 * recepción revisa y presiona Guardar.
 *
 * window.CheckinNH.llenar(datos) → Promise<{ok:[], fallos:[]}>
 * datos = { nombres, primer_apellido, segundo_apellido, sexo ('M'|'F'),
 *           fecha_nacimiento ('dd/mm/aaaa'), lugar_nacimiento, nacionalidad,
 *           tipo_documento, numero_documento, fecha_expedicion, lugar_expedicion,
 *           fecha_vencimiento, pais_emisor, correo, whatsapp, direccion }
 *
 * Reglas de Andrew (22/12/2026):
 *  - Perfil: Check-In y Check-Out iguales a Llegada y Salida de la reserva.
 *  - Información > Personal: dirección = ciudad de nacimiento si es colombiano,
 *    país del pasaporte si es extranjero. Ciudad: la de nacimiento (colombiano)
 *    o una que exista en ese país (extranjero); la provincia se llena sola.
 *    Luego el botón de copiar deja la dirección también en Fiscal.
 *  - Contactos: teléfono y móvil = el WhatsApp. Email solo si está vacío.
 *  - Documentos: cédula o pasaporte con número y país; Nº Fiscal; 49 y R-99-PN.
 * Funciona con NewHotel en español o en inglés (las pestañas se buscan por posición).
 */
(function () {
  if (window.CheckinNH) return;

  var espera = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var MAY = function (s) { return String(s || '').trim().replace(/\s+/g, ' ').toUpperCase(); };
  var norm = function (s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  };
  var titulo = function (s) { return String(s || '').toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }); };

  // Cómo puede llamarse en NewHotel (en español o en inglés) un país que la app escribe distinto.
  var PAIS_ALIAS = {
    'estados unidos': ['estados unidos', 'estados unidos de america', 'united states', 'usa'],
    'reino unido': ['reino unido', 'gran bretana', 'united kingdom'],
    'paises bajos': ['paises bajos', 'holanda', 'netherlands'],
    'corea del sur': ['corea del sur', 'corea', 'korea', 'south korea'],
    'republica checa': ['republica checa', 'chequia', 'czech republic', 'czechia'],
    'alemania': ['alemania', 'germany'], 'francia': ['francia', 'france'], 'espana': ['espana', 'spain'],
    'italia': ['italia', 'italy'], 'suiza': ['suiza', 'switzerland'], 'belgica': ['belgica', 'belgium'],
    'canada': ['canada'], 'brasil': ['brasil', 'brazil'], 'mexico': ['mexico'], 'japon': ['japon', 'japan'],
    'suecia': ['suecia', 'sweden'], 'noruega': ['noruega', 'norway'], 'dinamarca': ['dinamarca', 'denmark'],
    'irlanda': ['irlanda', 'ireland'], 'polonia': ['polonia', 'poland'], 'austria': ['austria'],
    'finlandia': ['finlandia', 'finland'], 'rusia': ['rusia', 'russia', 'russian federation'],
    'peru': ['peru'], 'panama': ['panama'], 'nueva zelanda': ['nueva zelanda', 'new zealand'],
    'israel': ['israel'], 'australia': ['australia'], 'portugal': ['portugal'], 'china': ['china']
  };
  var aliasPais = function (n) { var k = norm(n); return PAIS_ALIAS[k] || [k]; };

  // Ciudad que se puede poner cuando el extranjero no trae una que exista en su país.
  var CIUDAD_PAIS = {
    'estados unidos': ['New York', 'Miami'], 'canada': ['Toronto'], 'mexico': ['Ciudad de México', 'Mexico City', 'México'],
    'argentina': ['Buenos Aires'], 'chile': ['Santiago'], 'peru': ['Lima'], 'ecuador': ['Quito'],
    'venezuela': ['Caracas'], 'brasil': ['São Paulo', 'Sao Paulo', 'Rio de Janeiro'], 'uruguay': ['Montevideo'],
    'paraguay': ['Asunción', 'Asuncion'], 'bolivia': ['La Paz'], 'panama': ['Panamá', 'Panama'],
    'costa rica': ['San José', 'San Jose'], 'guatemala': ['Guatemala'], 'republica dominicana': ['Santo Domingo'],
    'cuba': ['La Habana', 'Havana'], 'puerto rico': ['San Juan'], 'espana': ['Madrid'], 'francia': ['Paris', 'París'],
    'alemania': ['Berlin', 'Berlín', 'München', 'Munich'], 'italia': ['Roma', 'Rome'], 'reino unido': ['London', 'Londres'],
    'paises bajos': ['Amsterdam', 'Ámsterdam'], 'belgica': ['Bruxelles', 'Brussels', 'Bruselas', 'Antwerpen'],
    'suiza': ['Zürich', 'Zurich', 'Genève', 'Bern'], 'austria': ['Wien', 'Vienna', 'Viena'], 'portugal': ['Lisboa', 'Lisbon'],
    'suecia': ['Stockholm', 'Estocolmo'], 'noruega': ['Oslo'], 'dinamarca': ['København', 'Copenhagen'],
    'finlandia': ['Helsinki'], 'irlanda': ['Dublin'], 'polonia': ['Warszawa', 'Warsaw', 'Varsovia'],
    'republica checa': ['Praha', 'Prague', 'Praga'], 'israel': ['Tel Aviv', 'Jerusalem'], 'australia': ['Sydney', 'Melbourne'],
    'nueva zelanda': ['Auckland'], 'japon': ['Tokyo', 'Tokio'], 'china': ['Beijing', 'Shanghai'], 'corea del sur': ['Seoul', 'Seúl'],
    'india': ['New Delhi', 'Mumbai'], 'rusia': ['Moscow', 'Moscú', 'Moskva'], 'turquia': ['Istanbul', 'Estambul'],
    'colombia': ['Bogotá']
  };

  // NewHotel busca la ciudad con tildes: estas se escriben bien antes de buscar.
  var TILDES = {
    'bogota': 'Bogotá', 'medellin': 'Medellín', 'cucuta': 'Cúcuta', 'ibague': 'Ibagué', 'monteria': 'Montería',
    'popayan': 'Popayán', 'quibdo': 'Quibdó', 'zipaquira': 'Zipaquirá', 'chia': 'Chía', 'fusagasuga': 'Fusagasugá',
    'facatativa': 'Facatativá', 'itagui': 'Itagüí', 'tulua': 'Tuluá', 'cienaga': 'Ciénaga', 'magangue': 'Magangué',
    'apartado': 'Apartadó', 'sahagun': 'Sahagún', 'cerete': 'Cereté', 'montelibano': 'Montelíbano', 'giron': 'Girón',
    'ocana': 'Ocaña', 'jamundi': 'Jamundí', 'san andres': 'San Andrés', 'cajica': 'Cajicá',
    'mompos': 'Mompós', 'el carmen de bolivar': 'El Carmen De Bolívar', 'san jose del guaviare': 'San José Del Guaviare',
    'puerto boyaca': 'Puerto Boyacá', 'guatape': 'Guatapé', 'sopo': 'Sopó', 'tocancipa': 'Tocancipá',
    'chiquinquira': 'Chiquinquirá'
  };

  function visible(el) { return !!(el && el.offsetParent); }

  // El mismo id puede estar en dos pestañas (ej. "country"): usa el que se ve.
  function uno(raiz, sel) {
    return Array.prototype.slice.call(raiz.querySelectorAll(sel)).find(visible) || null;
  }

  async function esperarA(fn, ms) {
    var fin = Date.now() + (ms || 3000);
    while (Date.now() < fin) { var r = fn(); if (r) return r; await espera(80); }
    return null;
  }

  // Escribe como si fuera una persona (NewHotel ignora cambios sin tecla previa).
  function escribir(input, valor, sinSalir) {
    var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    input.focus();
    input.dispatchEvent(new FocusEvent('focus'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: '1', keyCode: 49, bubbles: true }));
    setter.call(input, valor);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (sinSalir) return;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new FocusEvent('blur'));
    input.blur();
  }

  function texto(raiz, id, valor) {
    if (!valor) return false;
    var el = uno(raiz, 'input#' + id);
    if (!el) return false;
    escribir(el, valor);
    return true;
  }

  async function fecha(raiz, id, valor) {
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(String(valor || ''))) return false;
    var cal = uno(raiz, 'p-calendar#' + id) || raiz.querySelector('p-calendar#' + id);
    var inp = cal && cal.querySelector('input');
    if (!inp) return false;
    escribir(inp, valor);
    await espera(200);
    return inp.value === valor;
  }

  function panelAbierto(clase) {
    var ab = Array.prototype.filter.call(document.querySelectorAll(clase), visible);
    var p = ab[ab.length - 1];
    return p && p.querySelectorAll('li').length ? p : null;
  }

  async function lista(raiz, id, buscado, alias) {
    if (!buscado) return false;
    var pd = uno(raiz, 'p-dropdown#' + id);
    if (!pd) return false;
    var caja = pd.querySelector('.ui-dropdown, .p-dropdown') || pd;
    caja.click();
    var panel = await esperarA(function () { return panelAbierto('.ui-dropdown-panel, .p-dropdown-panel'); }, 2500);
    if (!panel) return false;
    var cand = alias || [norm(buscado)];
    var filtro = panel.querySelector('input');
    for (var i = 0; i < cand.length; i++) {
      if (filtro) { escribir(filtro, cand[i].split(' ')[0].slice(0, 6), true); await espera(300); }
      var lis = Array.prototype.slice.call(panel.querySelectorAll('li')).filter(visible);
      var c = cand[i];
      var el = lis.find(function (li) { return norm(li.textContent) === c; }) ||
               lis.find(function (li) { return norm(li.textContent).indexOf(c) === 0; });
      if (el) { el.click(); await espera(250); return true; }
    }
    document.body.click(); await espera(150);
    return false;
  }

  // ---- Ciudad (autocompletar de NewHotel) ----
  function limpiarCiudad(s) {
    var t = String(s || '').split(/[(,\/]/)[0];
    return norm(t).replace(/\b(d c|dc|d t|dt|distrito capital|distrito)\b/g, '').replace(/\s+/g, ' ').trim();
  }

  function consultas(n) {
    var q = [];
    if (TILDES[n]) q.push(TILDES[n]);
    q.push(titulo(n));
    // Sin tildes no encuentra "Bogotá" con "Bogota": prueba cortando antes de las vocales del final.
    for (var i = n.length - 1; i >= 4; i--) if ('aeiou'.indexOf(n[i]) >= 0) q.push(titulo(n.slice(0, i)));
    return q.filter(function (x, k) { return q.indexOf(x) === k; }).slice(0, 4);
  }

  async function ciudad(raiz, nombres) {
    var pa = uno(raiz, 'p-autocomplete#city');
    var inp = pa && pa.querySelector('input');
    if (!inp) return false;
    for (var a = 0; a < nombres.length; a++) {
      // {n, exacto}: la ciudad de nacimiento de un extranjero solo sirve si existe tal cual
      var exacto = typeof nombres[a] === 'object' && nombres[a].exacto;
      var n = limpiarCiudad(typeof nombres[a] === 'object' ? nombres[a].n : nombres[a]);
      if (n.length < 3) continue;
      var qs = consultas(n);
      if (exacto) qs = qs.slice(0, 2);
      for (var b = 0; b < qs.length; b++) {
        escribir(inp, qs[b], true);
        inp.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
        await espera(300);
        var panel = await esperarA(function () { return panelAbierto('.ui-autocomplete-panel, .p-autocomplete-panel'); }, 3000);
        if (!panel) continue;
        var mejor = null, puntos = 0;
        Array.prototype.forEach.call(panel.querySelectorAll('li'), function (li) {
          var partes = Array.prototype.filter.call(li.querySelectorAll('div, span'), function (e) { return !e.children.length; })
            .map(function (e) { return norm(e.textContent); });
          var cp = partes[0] || norm(li.textContent), rp = partes[1] || '';
          if (cp.indexOf(n) !== 0 || (exacto && cp !== n)) return;
          var p = 2 + (cp === n ? 2 : 0) + (rp.indexOf(n) === 0 ? 3 : 0);
          if (p > puntos) { puntos = p; mejor = li; }
        });
        if (mejor) { mejor.click(); await espera(800); return true; }
      }
    }
    escribir(inp, '');
    document.body.click(); await espera(150);
    return false;
  }

  // ---- Teléfono: indicativo + número ----
  var INDICATIVO_PAIS = { '1': ['united states', 'estados unidos'], '7': ['russia', 'russian federation', 'rusia'],
    '44': ['united kingdom', 'reino unido'], '47': ['norway', 'noruega'], '61': ['australia'], '39': ['italy', 'italia'],
    '358': ['finland', 'finlandia'] };

  async function telefono(raiz, labelFor, wa, nacionalidad) {
    var lab = raiz.querySelector('label[for=' + labelFor + ']');
    var g = lab && lab.closest('.form-group');
    var inp = g && g.querySelector('input.input-phone');
    var pd = g && g.querySelector('p-dropdown');
    if (!inp || !pd) return false;
    var crudo = String(wa || '').trim();
    var dig = crudo.replace(/\D/g, '');
    if (!dig) return false;
    // Arregla lo que recepción escriba (pedido de Andrew, 22/12/2026):
    // "00" en vez de "+", el 0 de adelante y el indicativo que falta (se toma de la nacionalidad).
    var conCodigo = /^\+/.test(crudo);
    if (!conCodigo && /^00/.test(dig)) { dig = dig.slice(2); conCodigo = true; }
    (pd.querySelector('.ui-dropdown') || pd).click();
    var panel = await esperarA(function () { return panelAbierto('.ui-dropdown-panel, .p-dropdown-panel'); }, 2500);
    if (!panel) return false;
    var todas = Array.prototype.map.call(panel.querySelectorAll('li'), function (li) {
      var m = li.textContent.trim().match(/\(\+(\d+)\)\s*$/);
      return m ? { li: li, cod: m[1], nombre: norm(li.textContent.replace(/\(.*$/, '')) } : null;
    }).filter(Boolean);
    var nac = aliasPais(nacionalidad);
    if (!conCodigo) {
      var suya = todas.find(function (o) { return nac.indexOf(o.nombre) >= 0; });
      // Si ya empieza por el indicativo de su país y queda un número completo, se deja; si no, se le pone
      if (suya && !(dig.indexOf(suya.cod) === 0 && dig.length - suya.cod.length >= 8)) dig = suya.cod + dig.replace(/^0+/, '');
      // Sin nacionalidad conocida: 10 dígitos que empiezan por 3 son un celular colombiano
      else if (!suya && /^3\d{9}$/.test(dig)) dig = '57' + dig;
    }
    var opciones = todas.filter(function (o) { return dig.indexOf(o.cod) === 0; });
    if (!opciones.length) { document.body.click(); await espera(150); return false; }
    var largo = Math.max.apply(null, opciones.map(function (o) { return o.cod.length; }));
    opciones = opciones.filter(function (o) { return o.cod.length === largo; });
    var pref = INDICATIVO_PAIS[opciones[0].cod] || [];
    var elegida = opciones.find(function (o) { return nac.indexOf(o.nombre) >= 0; }) ||
                  opciones.find(function (o) { return pref.indexOf(o.nombre) >= 0; }) || opciones[0];
    elegida.li.click();
    await espera(300);
    var resto = dig.slice(elegida.cod.length);
    // "+44 07700…": el 0 nacional sobra después del indicativo (Italia sí lo usa en fijos)
    if (elegida.cod !== '39') resto = resto.replace(/^0+/, '');
    escribir(inp, resto);
    await espera(200);
    return true;
  }

  // ---- Navegación por la ficha (por posición: sirve en español y en inglés) ----
  function clicTexto(raiz, selector, txt) {
    var el = Array.prototype.find.call(raiz.querySelectorAll(selector), function (e) {
      return visible(e) && norm(e.textContent) === norm(txt);
    });
    if (el) { el.click(); return true; }
    return false;
  }
  function pestana(p, i, nombres) {
    var li = p.querySelectorAll('li.guest-menu-item')[i];
    if (li) { li.click(); return true; }
    return nombres.some(function (n) { return clicTexto(p, 'a, li, span', n); });
  }
  function subPestana(p, i, nombres) {
    var d = p.querySelectorAll('div.info-sub-menu')[i];
    if (d) { d.click(); return true; }
    return nombres.some(function (n) { return clicTexto(p, 'a, li, span, div', n); });
  }

  function sinTildes(s) { return MAY(s).normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function esPasaporte(tipo) { return /PASAPORTE|PASSPORT/.test(sinTildes(tipo)); }
  function esColombiano(d) {
    var t = sinTildes(d.tipo_documento);
    return /CEDULA DE CIUDADANIA|TARJETA DE IDENTIDAD/.test(t) || (!esPasaporte(t) && norm(d.nacionalidad) === 'colombia');
  }

  async function documento(p, d, marca) {
    var claveDoc = esPasaporte(d.tipo_documento) ? 'passportDoc' : 'identityDoc';
    var claveNif = claveDoc === 'passportDoc' ? 'nifFromIdentityPassport' : 'nifFromIdentityDoc';
    var lab = p.querySelector('label[for=' + claveDoc + ']');
    var fila = lab && lab.closest('.form-group');
    var lupa = fila && fila.querySelector('.fa-search');
    if (!lupa) { marca('Número de documento', false); return; }
    lupa.closest('span').click();
    var dlgInput = await esperarA(function () { return uno(document, 'input#identNumber'); }, 2500);
    if (!dlgInput) { marca('Ventana del documento', false); return; }
    var dlg = dlgInput.closest('.ui-dialog, [role=dialog], .ng-trigger') || document;
    marca('Número de documento', texto(dlg, 'identNumber', String(d.numero_documento).replace(/[\s.]/g, '')));
    if (d.fecha_vencimiento) marca('Fecha de validez', await fecha(dlg, 'validUntil', d.fecha_vencimiento));
    if (d.fecha_expedicion) marca('Fecha de expedición', await fecha(dlg, 'expeditionDate', d.fecha_expedicion));
    if (d.lugar_expedicion) marca('Lugar de expedición', texto(dlg, 'expeditionPlace', MAY(d.lugar_expedicion)));
    var emisor = MAY(d.pais_emisor || (esColombiano(d) ? 'COLOMBIA' : d.nacionalidad));
    marca('País del documento', await lista(dlg, 'countryId', emisor, aliasPais(emisor)));
    var ok = Array.prototype.find.call(dlg.querySelectorAll('button'), function (b) { return visible(b) && norm(b.textContent) === 'ok'; });
    if (ok) ok.click();
    await espera(500);
    // Marca "Nº Fiscal" junto al documento usado
    var nif = p.querySelector('label[for=' + claveNif + ']');
    var caja = nif && nif.parentElement;
    for (var i = 0; i < 3 && caja && !caja.querySelector('.ui-chkbox-box'); i++) caja = caja.parentElement;
    var box = caja && caja.querySelector('.ui-chkbox-box');
    if (box && !box.classList.contains('ui-state-active')) box.click();
  }

  // Llegada y salida de la reserva (arriba de la ficha).
  function fechaReserva(id) {
    var cal = document.querySelector('p-calendar#' + id);
    var inp = cal && cal.querySelector('input');
    return inp ? inp.value : '';
  }

  async function llenar(d) {
    var ok = [], fallos = [];
    var marca = function (nombre, r) { (r ? ok : fallos).push(nombre); };
    var p = document.querySelector('div.guest-form');
    if (!p) throw new Error('Abre primero la ficha del huésped (el lápiz junto al nombre).');
    var col = esColombiano(d);
    var paisDoc = col ? 'COLOMBIA' : MAY(d.pais_emisor || d.nacionalidad);

    // --- Perfil ---
    pestana(p, 0, ['Perfil', 'Profile']); await espera(400);
    var sexo = MAY(d.sexo).charAt(0);
    if (sexo === 'M' || sexo === 'F') {
      // Primero el sexo: la lista de títulos cambia según el sexo.
      marca('Sexo', await lista(p, 'gender', sexo === 'M' ? 'Masculino' : 'Femenino', sexo === 'M' ? ['masculino', 'male'] : ['femenino', 'female']));
      marca('Título', await lista(p, 'title', sexo === 'M' ? 'Sr.' : 'Sra.', sexo === 'M' ? ['sr', 'mr'] : ['sra', 'mrs', 'ms']));
    } else fallos.push('Sexo');
    marca('Nombre', texto(p, 'firstName', MAY(d.nombres)));
    marca('Primer apellido', texto(p, 'lastName', MAY(d.primer_apellido)));
    if (d.segundo_apellido) marca('Segundo apellido', texto(p, 'middleName', MAY(d.segundo_apellido)));
    var em = uno(p, 'input#emailAddress');
    if (d.correo && em) {
      if (!String(em.value || '').trim()) marca('Email', texto(p, 'emailAddress', String(d.correo).trim().toLowerCase()));
      else ok.push('Email (ya estaba)');
    }
    marca('Fecha de nacimiento', await fecha(p, 'birthdate', d.fecha_nacimiento));
    marca('Nacionalidad', await lista(p, 'country', MAY(d.nacionalidad), aliasPais(d.nacionalidad)));
    marca('Check-in', await fecha(p, 'checkInDate', fechaReserva('arrivalDate')));
    marca('Check-out', await fecha(p, 'checkOutDate', fechaReserva('departureDate')));

    // --- Información ---
    if (pestana(p, 1, ['Información', 'Info'])) {
      await espera(500);
      // Personal
      subPestana(p, 0, ['Personal', 'Home']); await espera(400);
      var nac = limpiarCiudad(d.lugar_nacimiento);
      var direccion = col ? MAY(nac || limpiarCiudad(d.lugar_expedicion) || 'COLOMBIA') : paisDoc;
      marca('Dirección', texto(p, 'address1', direccion));
      // El país va antes que la ciudad: al cambiar el país NewHotel borra la ciudad.
      var paisOk = await lista(p, 'country', paisDoc, aliasPais(paisDoc));
      if (!paisOk) { await espera(600); paisOk = await lista(p, 'country', paisDoc, aliasPais(paisDoc)); }
      marca('País de la dirección', paisOk);
      await espera(300);
      var opciones = (col ? [d.lugar_nacimiento, d.lugar_expedicion] : [d.lugar_nacimiento && { n: d.lugar_nacimiento, exacto: true }])
        .concat(CIUDAD_PAIS[norm(paisDoc)] || []).filter(Boolean);
      // Sin el país correcto no se busca ciudad: saldría una de otro país.
      marca('Ciudad y provincia', paisOk && await ciudad(p, opciones));
      // Copiar Personal → Fiscal (botón debajo de Ciudad)
      var copiar = uno(p, '.copy-address button');
      if (copiar) { copiar.click(); await espera(600); }
      marca('Copiar a Fiscal', !!copiar);

      // Contactos
      if (d.whatsapp) {
        subPestana(p, 2, ['Contactos', 'Contacts']); await espera(400);
        marca('Teléfono', await telefono(p, 'nhHomePhoneNumber', d.whatsapp, d.nacionalidad));
        marca('Móvil', await telefono(p, 'nhCellPhoneNumber', d.whatsapp, d.nacionalidad));
      }

      // Documentos
      subPestana(p, 3, ['Documentos', 'Documents']); await espera(500);
      if (d.numero_documento) await documento(p, d, marca);
      marca('Régimen fiscal 49', texto(p, 'fiscalRegimeTypeCode', '49'));
      marca('Responsabilidad R-99-PN', texto(p, 'fiscalResponsabilityCode', 'R-99-PN'));
    } else fallos.push('Pestaña Información');

    pestana(p, 0, ['Perfil', 'Profile']);
    return { ok: ok, fallos: fallos };
  }

  window.CheckinNH = { llenar: llenar };
})();
