/*
 * Botón "Llenar desde check-in" sobre NewHotel.
 * Aparece cuando la ficha de un huésped está abierta. Ofrece los check-ins que
 * están en "Por pasar a NH" de la Bitácora (abierta en este mismo Chrome),
 * poniendo primero el de la misma habitación o el mismo apellido.
 */
(function () {
  if (window.__checkinBoton) return;
  window.__checkinBoton = true;

  var VIGENCIA_MS = 2 * 60 * 60 * 1000;

  var estilo = document.createElement('style');
  estilo.textContent =
    '#ci-btn{position:fixed;left:18px;bottom:18px;z-index:99999;background:#0b4f8a;color:#fff;border:0;border-radius:22px;' +
    'padding:10px 16px;font:600 13px system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.25);cursor:pointer}' +
    '#ci-btn[hidden]{display:none}#ci-btn .ci-n{background:#fff;color:#0b4f8a;border-radius:10px;padding:0 7px;margin-left:6px}' +
    '#ci-panel{position:fixed;left:18px;bottom:66px;z-index:99999;width:340px;max-height:65vh;overflow:auto;background:#fff;color:#1d2b3a;' +
    'border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.3);font:13px system-ui,sans-serif;padding:12px}' +
    '#ci-panel h3{margin:2px 0 8px;font-size:14px}#ci-panel p{margin:6px 0}' +
    '#ci-panel .ci-item{display:block;width:100%;text-align:left;border:1px solid #d5dde5;background:#f6f9fb;border-radius:8px;' +
    'padding:8px;margin:0 0 6px;cursor:pointer;font:13px system-ui,sans-serif;color:#1d2b3a}' +
    '#ci-panel .ci-item.ci-top{border-color:#0b4f8a;background:#e6f0f8}#ci-panel .ci-item:hover{background:#dbe9f5}' +
    '#ci-panel small{color:#5b6b7a}#ci-panel .ci-ok{color:#1c7c3c}#ci-panel .ci-mal{color:#b3261e}' +
    '#ci-panel .ci-cerrar{float:right;border:0;background:none;font-size:16px;cursor:pointer;color:#5b6b7a}';
  document.documentElement.appendChild(estilo);

  var btn = document.createElement('button');
  btn.id = 'ci-btn';
  btn.hidden = true;
  document.body.appendChild(btn);

  var panel = null;
  var norm = function (s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cerrar() { if (panel) { panel.remove(); panel = null; } }
  function abrir(html) {
    cerrar();
    panel = document.createElement('div');
    panel.id = 'ci-panel';
    panel.innerHTML = '<button class="ci-cerrar" title="Cerrar">×</button>' + html;
    panel.querySelector('.ci-cerrar').onclick = cerrar;
    document.body.appendChild(panel);
    return panel;
  }
  function visible(el) { return !!(el && el.offsetParent); }

  // Lo que la reserva abierta dice de la habitación y del huésped.
  function contextoNH() {
    var ctx = { hab: '', apellidos: [], titular: false };
    var lab = Array.prototype.find.call(document.querySelectorAll('label'), function (l) {
      return visible(l) && /alojamiento/i.test(l.textContent);
    });
    var c = lab && lab.parentElement;
    for (var i = 0; i < 3 && c && !ctx.hab; i++) {
      var inp = c.querySelector('input');
      if (inp && inp.value) ctx.hab = inp.value;
      c = c.parentElement;
    }
    var f = document.querySelector('div.guest-form');
    if (f) {
      ['lastName', 'middleName'].forEach(function (id) {
        var e = f.querySelector('input#' + id);
        if (e && e.value) ctx.apellidos.push(norm(e.value));
      });
      var sw = f.querySelector('input[role=switch]');
      ctx.titular = !!(sw && sw.getAttribute('aria-checked') === 'true');
    }
    return ctx;
  }

  // "CAY 3" y "Cayena 3" son la misma: mismo número y una empieza como la otra.
  function mismaHab(a, b) {
    var na = norm(a), nb = norm(b);
    if (!na || !nb) return false;
    var da = (na.match(/\d+/g) || []).join('-'), db = (nb.match(/\d+/g) || []).join('-');
    var la = na.replace(/[^a-z]/g, ''), lb = nb.replace(/[^a-z]/g, '');
    if (da !== db) return false;
    if (!la || !lb) return true;
    // "cy" es abreviatura de "cayena": mismas letras en orden, empezando igual
    var corta = la.length <= lb.length ? la : lb, larga = corta === la ? lb : la;
    if (corta[0] !== larga[0]) return false;
    var j = 0;
    for (var i = 0; i < larga.length && j < corta.length; i++) if (larga[i] === corta[j]) j++;
    return j === corta.length;
  }

  function opciones(cb) {
    chrome.storage.local.get(['cola', 'pendiente'], function (r) {
      var lista = [];
      var vigente = function (x) { return x && Date.now() - x.hora < VIGENCIA_MS; };
      if (vigente(r.pendiente)) lista.push({ datos: r.pendiente.datos, titulo: r.pendiente.titulo, elegido: true });
      if (vigente(r.cola)) {
        r.cola.checkins.forEach(function (ci) {
          ci.huespedes.forEach(function (h) { lista.push({ datos: h.datos, titulo: h.titulo }); });
        });
      }
      var ctx = contextoNH();
      lista.forEach(function (o) {
        var d = o.datos || {};
        o.puntos = (o.elegido ? 8 : 0) +
          (ctx.apellidos.length && ctx.apellidos.indexOf(norm(d.primer_apellido)) !== -1 ? 4 : 0) +
          (mismaHab(ctx.hab, d.habitacion) ? 2 : 0) +
          ((/TITULAR/i.test(o.titulo) ? 1 : 0) === (ctx.titular ? 1 : 0) ? 1 : 0);
      });
      lista.sort(function (a, b) { return b.puntos - a.puntos; });
      // sin repetidos (el elegido a mano también está en la cola)
      var vistos = {};
      lista = lista.filter(function (o) {
        var k = JSON.stringify(o.datos); if (vistos[k]) return false; vistos[k] = 1; return true;
      });
      cb(lista);
    });
  }

  // Muestra el botón con la ficha abierta, con cuántos check-ins hay por pasar.
  setInterval(function () {
    var hay = !!document.querySelector('div.guest-form');
    if (!hay) { btn.hidden = true; cerrar(); return; }
    opciones(function (l) {
      btn.innerHTML = 'Llenar desde check-in' + (l.length ? '<span class="ci-n">' + l.length + '</span>' : '');
      btn.hidden = false;
    });
  }, 1000);

  btn.onclick = function () {
    if (panel) { cerrar(); return; }
    opciones(function (l) {
      if (!l.length) {
        abrir('<h3>No veo check-ins de la Bitácora</h3><p>Abre la Bitácora en este mismo Chrome, en Check-in → ' +
          '<b>Por pasar a NH</b>. Junto al botón Actualizar debe decir <b>"Extensión de NewHotel conectada"</b>.</p>' +
          '<p>Si no lo dice, o dice que se desconectó, recarga la Bitácora (F5). Pasa siempre después de instalar o ' +
          'actualizar la extensión.</p>');
        return;
      }
      var html = '<h3>¿De quién es esta ficha?</h3>';
      l.forEach(function (o, n) {
        var d = o.datos || {};
        var nombre = [d.primer_apellido, d.segundo_apellido].filter(Boolean).join(' ') + ', ' + (d.nombres || '');
        html += '<button class="ci-item' + (n === 0 && o.puntos >= 2 ? ' ci-top' : '') + '" data-n="' + n + '"><b>' + esc(nombre) +
          '</b><br><small>' + esc(d.habitacion || '') + ' · ' + esc(o.titulo || '') + ' · ' + esc(d.tipo_documento || '') + '</small></button>';
      });
      var p = abrir(html);
      Array.prototype.forEach.call(p.querySelectorAll('.ci-item'), function (b) {
        b.onclick = function () { llenar(l[Number(b.dataset.n)].datos); };
      });
    });
  };

  function llenar(d) {
    abrir('<h3>Llenando la ficha…</h3><p>No toques la pantalla unos segundos.</p>');
    window.CheckinNH.llenar(d).then(function (r) {
      chrome.storage.local.remove('pendiente');
      var html = '<h3 class="ci-ok">Listo: ' + r.ok.length + ' campos llenos</h3>';
      if (r.fallos.length) html += '<p class="ci-mal">Revisa a mano: ' + esc(r.fallos.join(', ')) + '</p>';
      html += '<p><b>Revisa todo y presiona Guardar.</b> Luego márcalo "Ya está en NH" en la Bitácora.</p>';
      abrir(html);
    }).catch(function (e) {
      abrir('<h3>No se pudo</h3><p class="ci-mal">' + esc(e.message) + '</p>');
    });
  }
})();
