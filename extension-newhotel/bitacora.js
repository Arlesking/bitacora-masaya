/*
 * En la Bitácora (Check-in → Por pasar a NH) agrega a cada huésped el botón
 * "Llenar en NewHotel". Al tocarlo, deja sus datos listos en este Chrome para
 * que la extensión los ponga en la ficha abierta de NewHotel.
 * Solo lee lo que ya se ve en pantalla. No cambia nada en la Bitácora.
 */
(function () {
  if (window.__checkinBitacora) return;
  window.__checkinBitacora = true;

  var CLAVES = {
    'HABITACION': 'habitacion', 'NOMBRES': 'nombres', 'PRIMER APELLIDO': 'primer_apellido',
    'SEGUNDO APELLIDO': 'segundo_apellido', 'TIPO DE DOCUMENTO': 'tipo_documento',
    'NUMERO DE DOCUMENTO': 'numero_documento', 'FECHA DE EXPEDICION': 'fecha_expedicion',
    'LUGAR DE EXPEDICION': 'lugar_expedicion', 'FECHA DE VENCIMIENTO': 'fecha_vencimiento',
    'NACIONALIDAD': 'nacionalidad', 'FECHA DE NACIMIENTO': 'fecha_nacimiento',
    'LUGAR DE NACIMIENTO': 'lugar_nacimiento', 'SEXO': 'sexo', 'CIUDAD (DIRECCION)': 'direccion',
    'CORREO': 'correo', 'WHATSAPP': 'whatsapp', 'PAIS DEL DOCUMENTO': 'pais_emisor'
  };
  var sinTildes = function (s) { return String(s || '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };

  var estilo = document.createElement('style');
  estilo.textContent = '.ci-nh-btn{margin:4px 0 6px;padding:6px 12px;border:0;border-radius:16px;background:#0b4f8a;color:#fff;' +
    'font:600 12px system-ui,sans-serif;cursor:pointer}.ci-nh-btn.ok{background:#1c7c3c}' +
    '#ci-nh-aviso{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;background:#1d2b3a;color:#fff;' +
    'padding:10px 16px;border-radius:10px;font:13px system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.3)}';
  document.documentElement.appendChild(estilo);

  function aviso(t) {
    var e = document.getElementById('ci-nh-aviso');
    if (!e) { e = document.createElement('div'); e.id = 'ci-nh-aviso'; document.body.appendChild(e); }
    e.textContent = t; clearTimeout(e._t); e._t = setTimeout(function () { e.remove(); }, 4500);
  }

  // Lee los huéspedes de una tarjeta: cada "p.ci-quien" seguido de sus filas.
  function huespedesDe(tarjeta) {
    var lista = [], actual = null;
    Array.prototype.forEach.call(tarjeta.querySelectorAll('p.ci-quien, .ci-fila'), function (el) {
      if (el.matches('p.ci-quien')) { actual = { titulo: el.textContent.trim(), p: el, datos: {} }; lista.push(actual); return; }
      if (!actual) return;
      var k = el.querySelector('b'), b = el.querySelector('[data-copiar]');
      var clave = k && CLAVES[sinTildes(k.textContent)];
      if (clave && b) actual.datos[clave] = b.getAttribute('data-copiar');
    });
    // Regla de Andrew: los acompañantes llevan el correo y el teléfono del titular.
    var tit = lista[0] && lista[0].datos;
    lista.forEach(function (h, i) {
      if (i && tit) { h.datos.correo = h.datos.correo || tit.correo || ''; h.datos.whatsapp = h.datos.whatsapp || tit.whatsapp || ''; h.datos.habitacion = h.datos.habitacion || tit.habitacion || ''; }
    });
    return lista;
  }

  function poner() {
    Array.prototype.forEach.call(document.querySelectorAll('.tarjeta'), function (t) {
      if (!t.querySelector('[data-copiar-todo]')) return; // solo las que faltan por pasar a NH
      huespedesDe(t).forEach(function (h) {
        if (h.p.nextElementSibling && h.p.nextElementSibling.classList.contains('ci-nh-btn')) return;
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'ci-nh-btn'; b.textContent = 'Llenar en NewHotel';
        b.onclick = function () {
          var d = huespedesDe(t).find(function (x) { return x.titulo === h.titulo; });
          var datos = (d || h).datos;
          var nombre = [datos.primer_apellido, datos.segundo_apellido].filter(Boolean).join(' ') + ', ' + (datos.nombres || '');
          chrome.storage.local.set({ pendiente: { datos: datos, nombre: nombre, titulo: h.titulo, hora: Date.now() } }, function () {
            b.classList.add('ok'); b.textContent = 'Listo para NewHotel ✓';
            aviso('Ahora abre la ficha del huésped en NewHotel y toca "Llenar desde check-in".');
          });
        };
        h.p.insertAdjacentElement('afterend', b);
      });
    });
  }

  // Copia en este Chrome la lista "Por pasar a NH" que se ve en pantalla, para que
  // NewHotel la ofrezca sola al abrir la ficha. Solo lo que falta por pasar; se
  // actualiza cuando la Bitácora se actualiza (cada 20 s) y se vacía cuando ya no hay.
  var ultima = '', guardado = 0;
  function copiarCola() {
    if (!document.getElementById('ci-actualizar')) return; // no está en "Por pasar a NH"
    var cola = [];
    Array.prototype.forEach.call(document.querySelectorAll('.tarjeta'), function (t) {
      var b = t.querySelector('[data-copiar-todo]');
      if (!b) return;
      var hs = huespedesDe(t).map(function (h) { return { titulo: h.titulo, datos: h.datos }; });
      if (hs.length) cola.push({ id: b.getAttribute('data-copiar-todo'), habitacion: (hs[0].datos.habitacion || ''), huespedes: hs });
    });
    var n = cola.reduce(function (s, c) { return s + c.huespedes.length; }, 0);
    var txt = JSON.stringify(cola);
    if (txt === ultima && Date.now() - guardado < 30000) return n;
    ultima = txt; guardado = Date.now();
    chrome.storage.local.set({ cola: { hora: Date.now(), checkins: cola } });
    return n;
  }

  // Aviso junto a "Actualizar": dice si la extensión está conectada y cuántos huéspedes pasó.
  function conectada() { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } }
  function estado(n) {
    var act = document.getElementById('ci-actualizar');
    if (!act) return;
    var caja = act.parentElement;
    var e = document.getElementById('ci-nh-estado');
    if (!e || e.parentElement !== caja) {
      if (e) e.remove();
      e = document.createElement('span'); e.id = 'ci-nh-estado';
      e.style.cssText = 'align-self:center;font:600 12px system-ui,sans-serif;padding:4px 10px;border-radius:12px';
      caja.appendChild(e);
    }
    var ok = conectada();
    e.style.background = ok ? '#e3f3e8' : '#fde7e5';
    e.style.color = ok ? '#1c7c3c' : '#b3261e';
    e.textContent = ok ? 'Extensión de NewHotel conectada · ' + n + (n === 1 ? ' huésped listo' : ' huéspedes listos')
                       : 'La extensión se desconectó: recarga esta página (F5)';
  }

  setInterval(function () {
    if (!conectada()) { estado(0); return; }
    try { poner(); var n = copiarCola(); estado(n || 0); } catch (e) { estado(0); }
  }, 1000);
})();
