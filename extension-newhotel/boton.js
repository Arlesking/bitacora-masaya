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
    // En el Cardex no hay ficha: no cerrar su panel (antes se cerraba al segundo)
    if (!hay) { btn.hidden = true; if (panel && !panel.dataset.cardex) cerrar(); return; }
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

  // ---------------- Cardex: subir el PDF del documento ----------------
  var btnC = document.createElement('button');
  btnC.id = 'ci-btn-cardex'; btnC.hidden = true; btnC.textContent = 'Subir documento del check-in';
  btnC.style.cssText = 'position:fixed;left:18px;bottom:18px;z-index:99999;background:#0b4f8a;color:#fff;border:0;border-radius:22px;' +
    'padding:10px 16px;font:600 13px system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.25);cursor:pointer';
  document.body.appendChild(btnC);
  setInterval(function () {
    var enCardex = /cardex\//i.test(location.hash) || /cardex\//i.test(location.pathname);
    btnC.hidden = !enCardex;
    if (!enCardex && panel && panel.dataset.cardex) cerrar();
  }, 1000);

  function nombreArchivo(d) {
    var limpio = function (s) { return String(s || '').replace(/[\\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase(); };
    var nom = limpio([d.nombres, d.primer_apellido].filter(Boolean).join(' ')) || 'HUESPED';
    return (d.habitacion ? limpio(d.habitacion) + ' - ' : '') + nom + '.pdf';
  }

  async function aJpeg(f) {
    var bin = atob(f.base64), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    var blob = new Blob([u], { type: f.mime || 'image/jpeg' });
    var bmp = await createImageBitmap(blob);
    if (/jpe?g/i.test(f.mime || '')) return { bytes: u, w: bmp.width, h: bmp.height };
    var c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0);
    var j = await new Promise(function (r) { c.toBlob(r, 'image/jpeg', 0.9); });
    return { bytes: new Uint8Array(await j.arrayBuffer()), w: bmp.width, h: bmp.height };
  }

  // PDF de UNA sola hoja A4 con todas las fotos del huésped una debajo de otra
  // (frente arriba, reverso abajo), como una fotocopia. Pedido de Andrew, 22/12/2026.
  function pdfDeJpegs(imgs) {
    var enc = new TextEncoder(), partes = [], offs = [], largo = 0;
    var push = function (d) { var b = typeof d === 'string' ? enc.encode(d) : d; partes.push(b); largo += b.length; };
    var obj = function (n, cuerpo) { offs[n] = largo; push(n + ' 0 obj\n'); if (typeof cuerpo === 'string') push(cuerpo); else cuerpo(); push('\nendobj\n'); };
    var W = 595, H = 842, M = 28, G = 18;
    // Ancho común que hace caber todas las fotos en la hoja
    var anchoMax = W - 2 * M, altoMax = H - 2 * M - G * (imgs.length - 1);
    var proporciones = imgs.reduce(function (t, im) { return t + im.h / im.w; }, 0);
    var ancho = Math.min(anchoMax, altoMax / proporciones);
    var y = H - M, dibujo = '', recursos = '';
    imgs.forEach(function (im, i) {
      var alto = ancho * im.h / im.w, x = (W - ancho) / 2;
      y -= alto;
      dibujo += 'q ' + ancho.toFixed(2) + ' 0 0 ' + alto.toFixed(2) + ' ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' cm /Im' + i + ' Do Q\n';
      recursos += '/Im' + i + ' ' + (5 + i) + ' 0 R ';
      y -= G;
    });
    push('%PDF-1.4\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << ' + recursos + '>> >> /Contents 4 0 R >>');
    obj(4, '<< /Length ' + dibujo.length + ' >>\nstream\n' + dibujo + 'endstream');
    imgs.forEach(function (im, i) {
      obj(5 + i, function () {
        push('<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.bytes.length + ' >>\nstream\n');
        push(im.bytes); push('\nendstream');
      });
    });
    var total = 5 + imgs.length, xref = largo, t = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
    for (var k = 1; k < total; k++) t += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
    push(t + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(partes, { type: 'application/pdf' });
  }

  var subiendo = false;
  function subirAlCardex(d) {
    if (subiendo) return;
    var ids = (d._fotos || []).map(function (id) { return 'foto_' + id; });
    if (!ids.length) {
      abrir('<h3>Este check-in no tiene fotos guardadas</h3><p>Pasa solo con los check-ins tomados después de actualizar la ' +
        'Bitácora y el Apps Script. Los anteriores se suben a mano como siempre.</p>').dataset.cardex = 1;
      return;
    }
    abrir('<h3>Armando el PDF…</h3>').dataset.cardex = 1;
    subiendo = true;
    chrome.storage.local.get(ids, async function (r) {
      try {
        var fotos = ids.map(function (k) { return r[k]; }).filter(Boolean);
        if (fotos.length < ids.length) throw new Error('Las fotos todavía no llegan de la Bitácora. Déjala abierta en Check-in → ' +
          'Por pasar a NH hasta que diga "fotos listas" y vuelve a intentar.');
        var nombre = nombreArchivo(d), bytes;
        if (fotos.length === 1 && /pdf/i.test(fotos[0].mime || '')) {
          // Desde el 23/12/2026 Drive ya guarda el PDF del huésped (frente y reverso en una hoja): se sube tal cual
          var bin = atob(fotos[0].base64), u = new Uint8Array(bin.length);
          for (var j = 0; j < bin.length; j++) u[j] = bin.charCodeAt(j);
          bytes = u.buffer;
        } else {
          var imgs = [];
          for (var i = 0; i < fotos.length; i++) imgs.push(await aJpeg(fotos[i]));
          bytes = await pdfDeJpegs(imgs).arrayBuffer();
        }
        abrir('<h3>Subiendo ' + esc(nombre) + '…</h3><p>No toques la pantalla unos segundos.</p>').dataset.cardex = 1;
        var res = await new Promise(function (ok) {
          var fin = setTimeout(function () { window.removeEventListener('message', oir); ok({ error: 'NewHotel no respondió.' }); }, 15000);
          function oir(e) {
            if (e.source !== window || !e.data || e.data.tipo !== 'ci-subir-pdf-r') return;
            clearTimeout(fin); window.removeEventListener('message', oir); ok(e.data.r || {});
          }
          window.addEventListener('message', oir);
          window.postMessage({ tipo: 'ci-subir-pdf', nombre: nombre, bytes: bytes }, location.origin);
        });
        if (res.error) throw new Error(res.error);
        abrir('<h3 class="ci-ok">PDF subido: ' + esc(nombre) + '</h3>' +
          (res.sinConfirmar ? '<p>No vi la fila nueva todavía: revisa la lista de Documentos.</p>' : '') +
          '<p><b>Revisa y presiona Guardar</b> arriba a la derecha.</p>').dataset.cardex = 1;
      } catch (e) {
        abrir('<h3>No se pudo subir</h3><p class="ci-mal">' + esc(e.message) + '</p>').dataset.cardex = 1;
      } finally { subiendo = false; }
    });
  }

  btnC.onclick = function () {
    if (panel) { cerrar(); return; }
    chrome.storage.local.get(['ultimo', 'cola'], function (r) {
      var lista = [];
      var vigente = function (x) { return x && Date.now() - x.hora < VIGENCIA_MS; };
      if (vigente(r.ultimo)) lista.push({ datos: r.ultimo.datos, titulo: 'El último que llenaste', top: true });
      if (vigente(r.cola)) r.cola.checkins.forEach(function (ci) {
        ci.huespedes.forEach(function (h) { lista.push({ datos: h.datos, titulo: h.titulo }); });
      });
      var vistos = {};
      lista = lista.filter(function (o) { var k = JSON.stringify(o.datos); if (vistos[k]) return false; vistos[k] = 1; return true; });
      // El nombre del Cardex abierto pone primero a ese huésped
      var ap = document.querySelector('input#lastName');
      var apN = ap ? norm(ap.value) : '';
      lista.sort(function (a, b) {
        var pa = (a.top ? 2 : 0) + (apN && norm(a.datos.primer_apellido) === apN ? 4 : 0);
        var pb = (b.top ? 2 : 0) + (apN && norm(b.datos.primer_apellido) === apN ? 4 : 0);
        return pb - pa;
      });
      if (!lista.length) {
        abrir('<h3>No hay check-ins</h3><p>Llena primero la ficha con "Llenar desde check-in" o deja abierta la Bitácora en ' +
          'Por pasar a NH.</p>').dataset.cardex = 1;
        return;
      }
      var html = '<h3>¿De quién es este documento?</h3>';
      lista.forEach(function (o, n) {
        var d = o.datos || {};
        html += '<button class="ci-item' + (n === 0 ? ' ci-top' : '') + '" data-n="' + n + '"><b>' + esc(nombreArchivo(d)) +
          '</b><br><small>' + esc(o.titulo || '') + '</small></button>';
      });
      var p = abrir(html); p.dataset.cardex = 1;
      Array.prototype.forEach.call(p.querySelectorAll('.ci-item'), function (b) {
        b.onclick = function () { subirAlCardex(lista[Number(b.dataset.n)].datos); };
      });
    });
  };

  function llenar(d) {
    abrir('<h3>Llenando la ficha…</h3><p>No toques la pantalla unos segundos.</p>');
    window.CheckinNH.llenar(d).then(function (r) {
      chrome.storage.local.remove('pendiente');
      // Queda recordado para subir su documento en el Cardex
      chrome.storage.local.set({ ultimo: { datos: d, hora: Date.now() } });
      var html = '<h3 class="ci-ok">Listo: ' + r.ok.length + ' campos llenos</h3>';
      if (r.fallos.length) html += '<p class="ci-mal">Revisa a mano: ' + esc(r.fallos.join(', ')) + '</p>';
      html += '<p><b>Revisa todo y presiona Guardar.</b> Para subir el PDF del documento, abre <b>Cardex</b> (abajo en la ficha) ' +
        'y toca "Subir documento del check-in". Luego márcalo "Ya está en NH" en la Bitácora.</p>';
      abrir(html);
    }).catch(function (e) {
      abrir('<h3>No se pudo</h3><p class="ci-mal">' + esc(e.message) + '</p>');
    });
  }
})();
