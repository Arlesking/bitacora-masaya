/*
 * Llenado de la ficha del huésped en NewHotel Cloud.
 * Solo escribe en la ficha que está abierta en pantalla. NUNCA guarda:
 * recepción revisa y presiona Guardar.
 *
 * window.CheckinNH.llenar(datos) → Promise<{ok:[], fallos:[]}>
 * datos = { nombres, primer_apellido, segundo_apellido, sexo ('M'|'F'),
 *           fecha_nacimiento ('dd/mm/aaaa'), nacionalidad, tipo_documento,
 *           numero_documento, fecha_expedicion, lugar_expedicion,
 *           fecha_vencimiento, pais_emisor, correo, direccion }
 *
 * Probado el 21/12/2026 en una reserva nueva sin guardar (Cayena).
 */
(function () {
  if (window.CheckinNH) return;

  var espera = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var MAY = function (s) { return String(s || '').trim().toUpperCase(); };
  var norm = function (s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  };

  // Cómo puede llamarse en NewHotel un país que la app escribe distinto.
  var PAIS_ALIAS = {
    'estados unidos': ['estados unidos', 'estados unidos de america', 'usa'],
    'reino unido': ['reino unido', 'gran bretana'],
    'paises bajos': ['paises bajos', 'holanda'],
    'corea del sur': ['corea del sur', 'corea'],
    'republica checa': ['republica checa', 'chequia']
  };
  var aliasPais = function (n) { var k = norm(n); return PAIS_ALIAS[k] || [k]; };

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
  function escribir(input, valor) {
    var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    input.focus();
    input.dispatchEvent(new FocusEvent('focus'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: '1', keyCode: 49, bubbles: true }));
    setter.call(input, valor);
    input.dispatchEvent(new Event('input', { bubbles: true }));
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
    var cal = uno(raiz, 'p-calendar#' + id);
    var inp = cal && cal.querySelector('input');
    if (!inp) return false;
    escribir(inp, valor);
    await espera(200);
    return inp.value === valor;
  }

  async function lista(raiz, id, buscado, alias) {
    if (!buscado) return false;
    var pd = uno(raiz, 'p-dropdown#' + id);
    if (!pd) return false;
    var caja = pd.querySelector('.ui-dropdown, .p-dropdown') || pd;
    caja.click();
    var panel = await esperarA(function () {
      var ab = Array.prototype.filter.call(document.querySelectorAll('.ui-dropdown-panel, .p-dropdown-panel'), visible);
      var p = ab[ab.length - 1];
      return p && p.querySelectorAll('li').length ? p : null;
    }, 2500);
    if (!panel) return false;
    var filtro = panel.querySelector('input');
    if (filtro) { escribir(filtro, String(buscado).split(' ')[0].slice(0, 6)); await espera(300); }
    var lis = Array.prototype.slice.call(panel.querySelectorAll('li')).filter(visible);
    var cand = alias || [norm(buscado)];
    var el = null;
    cand.some(function (c) { el = lis.find(function (li) { return norm(li.textContent) === c; }); return el; });
    if (!el) cand.some(function (c) { el = lis.find(function (li) { return norm(li.textContent).indexOf(c) === 0; }); return el; });
    if (!el) { document.body.click(); await espera(150); return false; }
    el.click();
    await espera(200);
    return true;
  }

  function clicTexto(raiz, selector, txt) {
    var el = Array.prototype.find.call(raiz.querySelectorAll(selector), function (e) {
      return visible(e) && norm(e.textContent) === norm(txt);
    });
    if (el) { el.click(); return true; }
    return false;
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
    // Marca "Nº Fiscal" junto al documento usado (así está en las fichas que revisé)
    var nif = p.querySelector('label[for=' + claveNif + ']');
    var caja = nif && nif.parentElement;
    for (var i = 0; i < 3 && caja && !caja.querySelector('.ui-chkbox-box'); i++) caja = caja.parentElement;
    var box = caja && caja.querySelector('.ui-chkbox-box');
    if (box && !box.classList.contains('ui-state-active')) box.click();
  }

  async function llenar(d) {
    var ok = [], fallos = [];
    var marca = function (nombre, r) { (r ? ok : fallos).push(nombre); };
    var p = document.querySelector('div.guest-form');
    if (!p) throw new Error('Abre primero la ficha del huésped (el lápiz junto al nombre).');

    // --- Perfil ---
    clicTexto(p, 'a, li, span', 'Perfil'); await espera(300);
    var sexo = MAY(d.sexo).charAt(0);
    if (sexo === 'M' || sexo === 'F') {
      // Primero el sexo: la lista de títulos cambia según el sexo.
      marca('Sexo', await lista(p, 'gender', sexo === 'M' ? 'Masculino' : 'Femenino'));
      marca('Título', await lista(p, 'title', sexo === 'M' ? 'Sr.' : 'Sra.', [sexo === 'M' ? 'sr' : 'sra']));
    } else fallos.push('Sexo');
    marca('Nombre', texto(p, 'firstName', MAY(d.nombres)));
    marca('Primer apellido', texto(p, 'lastName', MAY(d.primer_apellido)));
    if (d.segundo_apellido) marca('Segundo apellido', texto(p, 'middleName', MAY(d.segundo_apellido)));
    if (d.correo) marca('Email', texto(p, 'emailAddress', String(d.correo).trim().toLowerCase()));
    marca('Fecha de nacimiento', await fecha(p, 'birthdate', d.fecha_nacimiento));
    marca('Nacionalidad', await lista(p, 'country', MAY(d.nacionalidad), aliasPais(d.nacionalidad)));

    // --- Información ---
    if (clicTexto(p, 'a, li, span', 'Información')) {
      await espera(400);
      // Personal: la dirección según el lugar de expedición (regla de Andrew)
      clicTexto(p, 'a, li, span, div', 'Personal'); await espera(300);
      var col = esColombiano(d);
      // La Bitácora ya manda la dirección armada ("CIUDAD (DIRECCIÓN)"); si no, se arma aquí.
      var paisDir = col ? 'COLOMBIA' : MAY(d.pais_emisor || d.direccion || d.nacionalidad);
      var direccion = MAY(d.direccion) || (col ? (d.lugar_expedicion ? MAY(d.lugar_expedicion) + ', COLOMBIA' : 'COLOMBIA') : paisDir);
      marca('Dirección', texto(p, 'address1', direccion));
      marca('País de la dirección', await lista(p, 'country', paisDir, aliasPais(paisDir)));

      // Documentos
      clicTexto(p, 'a, li, span, div', 'Documentos'); await espera(400);
      if (d.numero_documento) await documento(p, d, marca);
      marca('Régimen fiscal 49', texto(p, 'fiscalRegimeTypeCode', '49'));
      marca('Responsabilidad R-99-PN', texto(p, 'fiscalResponsabilityCode', 'R-99-PN'));
    } else fallos.push('Pestaña Información');

    clicTexto(p, 'a, li, span', 'Perfil');
    return { ok: ok, fallos: fallos };
  }

  window.CheckinNH = { llenar: llenar };
})();
