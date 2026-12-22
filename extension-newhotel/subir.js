/*
 * Corre dentro de la página de NewHotel (no en el mundo aparte de la extensión) porque
 * NewHotel abre el selector de archivos con un campo que no está en la página: la única
 * forma de entregarle el PDF es atrapar ese campo cuando se abre.
 * Solo atiende el pedido de boton.js: { tipo: 'ci-subir-pdf', nombre, bytes }.
 * Sube el PDF en Cardex → Documentos → Adicionar. NO presiona Guardar.
 */
(function () {
  if (window.__ciSubir) return;
  window.__ciSubir = true;

  var espera = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var visible = function (e) { return !!(e && e.offsetParent); };
  var norm = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); };

  function filas() {
    return Array.prototype.filter.call(document.querySelectorAll('.ag-center-cols-container [role=row], tbody tr'), visible).length;
  }
  function avisoNH() {
    return Array.prototype.filter.call(document.querySelectorAll('.ui-toast, .ui-growl, .p-toast, .toast, .ui-toast-message, .ui-growl-item'), visible)
      .map(function (e) { return e.textContent.trim(); }).join(' ');
  }

  async function subir(nombre, bytes) {
    var tab = Array.prototype.find.call(document.querySelectorAll('li a, li, [role=tab]'), function (e) {
      return visible(e) && /^(documentos|documents)$/.test(norm(e.textContent));
    });
    if (!tab) return { error: 'No encontré la pestaña Documentos. ¿Estás en el Cardex del huésped?' };
    tab.click();
    await espera(700);
    var add = Array.prototype.filter.call(document.querySelectorAll('.toolbar button, button'), function (b) {
      return visible(b) && /^(adicionar|add|anadir|agregar)$/.test(norm(b.textContent)) && b.querySelector('.fa-plus');
    }).pop();
    if (!add) return { error: 'No encontré el botón Adicionar en Documentos.' };
    var antes = filas();
    var campo = null, original = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function () {
      if (this.type === 'file') { campo = this; return; }
      return original.call(this);
    };
    try { add.click(); await espera(500); } finally { HTMLInputElement.prototype.click = original; }
    if (!campo) return { error: 'NewHotel no abrió el selector de archivo.' };
    var dt = new DataTransfer();
    dt.items.add(new File([bytes], nombre, { type: 'application/pdf' }));
    campo.files = dt.files;
    campo.dispatchEvent(new Event('change', { bubbles: true }));
    for (var i = 0; i < 20; i++) {
      await espera(400);
      if (filas() > antes) return { ok: true };
      var a = avisoNH();
      if (/no entity|no se encontr|error/i.test(a)) {
        return { error: /no entity|no se encontr/i.test(a)
          ? 'NewHotel todavía no tiene creado este huésped. Guarda primero la reserva y vuelve a abrir el Cardex.'
          : 'NewHotel respondió: ' + a.slice(0, 160) };
      }
    }
    return { ok: true, sinConfirmar: true };
  }

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (e.source !== window || !d || d.tipo !== 'ci-subir-pdf') return;
    subir(String(d.nombre || 'documento.pdf'), d.bytes).then(function (r) {
      window.postMessage({ tipo: 'ci-subir-pdf-r', r: r }, location.origin);
    }, function (err) {
      window.postMessage({ tipo: 'ci-subir-pdf-r', r: { error: err.message } }, location.origin);
    });
  });
})();
