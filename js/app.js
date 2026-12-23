import { sb } from "./sb.js";
import { FOTOS_ACTIVAS, CHECKIN_URL } from "./config.js";
import { medirPantalla, medirContexto } from "./medicion.js";

// ===== Utilidades =====
const ORDEN = ["operador", "jefe_servicio", "lider", "gerente", "admin"];
const ROL = { operador: "Operador", jefe_servicio: "Jefe de servicio", lider: "Líder", gerente: "Gerente", admin: "Administrador" };
const URG = { baja: "Baja", media: "Media", alta: "Alta", critica: "Crítica" };
const EST_N = { abierta: "Abierta", seguimiento: "En seguimiento", cerrada: "Cerrada", anulada: "Anulada" };
const EST_T = { pendiente: "Pendiente", en_curso: "En curso", hecha: "Hecha", cancelada: "Cancelada" };
const TABLA = { perfiles: "persona", novedades: "novedad", tareas: "tarea", comentarios: "comentario", membresias: "acceso", areas: "área", turnos: "turno", tipos_novedad: "tipo de novedad", hoteles: "hotel",
  avisos: "aviso", modulos_hotel: "módulo", checklist_plantillas: "lista de checklist", checklist_items: "punto de checklist", checklist_registros: "checklist del turno", checklist_marcas: "marca de checklist",
  equipos: "equipo", equipo_registros: "registro de equipo", fotos: "foto" };
// Módulos que el administrador enciende por hotel y para ciertas áreas
const MODULOS = {
  checklist: { nombre: "Checklist", desc: "Listas de puntos por área y turno que el personal marca en su turno.", areas: "Áreas que lo usan" },
  equipos: { nombre: "Equipos (QR)", desc: "Ficha de cada aparato con código QR, daños, mantenimientos y avisos de preventivo.", areas: "Área que arregla (Mantenimiento)" },
  checkin: { nombre: "Check-in", desc: "Foto del documento del huésped, lectura automática y datos listos para copiar a NewHotel. Las fotos se guardan en el Drive de recepción, no en la bitácora.", areas: "Áreas que lo usan (Recepción)" },
};
const ACCION = { INSERT: "creó", UPDATE: "cambió", DELETE: "eliminó" };

const app = document.getElementById("app");
const MIN_INACTIVIDAD = 10;
function leer(k) { try { return localStorage.getItem(k); } catch { return null; } }
function guardar(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } }
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nivel = (rol) => ORDEN.indexOf(rol);
const alMenos = (min) => nivel(S.rol) >= nivel(min);
const esAdmin = () => S.rol === "admin";
// Gerente y administrador manejan todo el hotel; el resto, solo sus áreas (la base de datos aplica lo mismo)
const todoElHotel = () => alMenos("gerente");
const esMia = (areaId) => !!areaId && S.misAreas.includes(areaId);
const rolEnArea = (areaId) => (todoElHotel() || esMia(areaId) ? S.rol : null);
// Áreas cuyos turnos y checklists configuro: las del líder, o todas si soy administrador
const areasQueLidero = () => S.areas.filter((a) => a.activa && (esAdmin() || (S.rol === "lider" && esMia(a.id))));
// Áreas a las que puedo mandar avisos: todas (gerente) o las mías si soy jefe o líder
const areasParaAvisar = () => S.areas.filter((a) => a.activa && (todoElHotel() || (alMenos("jefe_servicio") && esMia(a.id))));
const puedoAvisar = (areas) => (areas?.length ? todoElHotel() || (alMenos("jefe_servicio") && areas.every(esMia)) : todoElHotel());
const areasTexto = (ids) => (ids ?? []).map((id) => areaDe(id)).join(", ");

function aviso(msg, error = false) {
  const el = document.getElementById("aviso");
  el.textContent = msg;
  el.className = "aviso" + (error ? " error" : "");
  el.hidden = false;
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => (el.hidden = true), error ? 6000 : 3000);
}

// Lanza un error legible si la consulta falla
async function q(promesa) {
  const { data, error, count } = await promesa;
  if (error) {
    console.error(error);
    const m = error.message || "";
    if (/row-level security|permission denied/i.test(m)) throw new Error("No tienes permiso para hacer esto.");
    if (esDeRed(error, 1)) throw new Error("Sin señal. Lo que ya cargaste se puede ver; intenta de nuevo cuando vuelva la señal.");
    throw new Error(m || "Algo salió mal.");
  }
  return count !== undefined && count !== null ? { data, count } : data;
}

const fmtFecha = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
function fecha(ts) {
  if (!ts) return "";
  const d = new Date(ts), min = Math.round((Date.now() - d) / 60000);
  if (min >= 0 && min < 1) return "ahora";
  if (min >= 0 && min < 60) return `hace ${min} min`;
  return fmtFecha.format(d);
}
function aLocalInput(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function pinAleatorio() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, "0");
}

function dialogo(html, alAbrir) {
  const d = document.createElement("dialog");
  d.innerHTML = html;
  document.body.appendChild(d);
  d.addEventListener("close", () => d.remove());
  d.querySelectorAll("[data-cerrar]").forEach((b) => b.addEventListener("click", () => d.close()));
  d.showModal();
  alAbrir?.(d);
  return d;
}

function confirmar(texto, { boton = "Confirmar", peligro = false, pedir = null } = {}) {
  return new Promise((res) => {
    const d = dialogo(`<form method="dialog">
      <p>${esc(texto)}</p>
      ${pedir ? `<label for="dlg-txt">${esc(pedir)}</label><textarea id="dlg-txt" required></textarea>` : ""}
      <div class="acciones"><button class="btn ${peligro ? "peligro" : ""}" value="si">${esc(boton)}</button>
      <button class="btn sec" type="button" data-cerrar>Volver</button></div></form>`);
    d.querySelector("form").addEventListener("submit", (e) => {
      const t = d.querySelector("#dlg-txt");
      if (t && !t.value.trim()) { e.preventDefault(); t.focus(); return; }
      res(pedir ? t.value.trim() : true);
    });
    d.addEventListener("close", () => res(false));
  });
}

// Ejecuta una acción de un botón mostrando errores
function alClic(sel, fn, raiz = app) {
  raiz.querySelectorAll(sel).forEach((el) =>
    el.addEventListener("click", async (e) => {
      e.preventDefault();
      el.disabled = true;
      try { await fn(el, e); } catch (err) { aviso(err.message, true); } finally { el.disabled = false; }
    }));
}
function alEnviar(form, fn) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = form.querySelector("button[type=submit], button:not([type])");
    if (b) b.disabled = true;
    try { await fn(new FormData(form)); } catch (err) { aviso(err.message, true); } finally { if (b) b.disabled = false; }
  });
}

// ===== Estado =====
const S = {
  user: null, perfil: null, membresias: [], hotel: null, rol: null, area: null, misAreas: [],
  areas: [], tipos: [], personas: [], turnos: [], grupo: [], modulos: [], sinSenal: !navigator.onLine,
};
// Un módulo se ve si está encendido en el hotel y la persona es gerente o de un área que lo usa.
// La base de datos aplica la misma regla, así que ocultarlo aquí es solo para el menú.
function usaModulo(modulo) {
  const m = S.modulos.find((x) => x.modulo === modulo);
  return !!m?.activo && (todoElHotel() || S.misAreas.some((a) => m.areas.includes(a)));
}
const areasDelModulo = (modulo) => {
  const m = S.modulos.find((x) => x.modulo === modulo);
  return S.areas.filter((a) => a.activa && m?.areas.includes(a.id));
};
const nombreDe = (id) => S.personas.find((p) => p.id === id)?.nombre ?? "—";
const areaDe = (id) => S.areas.find((a) => a.id === id)?.nombre ?? "—";
const hotelDe = (id) => S.grupo.find((h) => h.id === id)?.nombre ?? S.membresias.find((m) => m.hotel_id === id)?.hotel?.nombre ?? "otro hotel";

// ===== Sin señal =====
// Las novedades, los comentarios y las marcas del checklist se intentan enviar en el momento.
// Si no hay señal quedan guardados en este celular como "pendientes de enviar" y salen solos,
// en el mismo orden, cuando vuelve. Cada cosa lleva su id desde aquí: reintentar nunca la duplica.
const uuid = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
  (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
const colas = {};
const colaClave = () => "pendientes:" + S.user?.id;
function cola() {
  const k = colaClave();
  if (!colas[k]) { try { colas[k] = JSON.parse(localStorage.getItem(k) ?? "[]"); } catch { colas[k] = []; } }
  return colas[k];
}
function guardarCola(c) {
  colas[colaClave()] = c;
  guardar(colaClave(), c.length ? JSON.stringify(c) : null);
  pintarSenal();
}
const porEnviar = () => (S.user ? cola().filter((op) => !op.fallo) : []);

// Fallas que se arreglan solas reintentando: sin señal, señal débil, sesión por renovar o el servidor caído un momento
const esDeRed = (error, status) => !status || status === 401 || status >= 500 || /fetch|network|load failed|abort/i.test(error?.message ?? "");

async function ejecutar(op) {
  const paso = async (consulta, yaExisteOk = false) => {
    const { data, error, status } = await consulta;
    if (!error || (yaExisteOk && error.code === "23505")) return data;
    throw Object.assign(new Error(error.message), { reintentar: esDeRed(error, status), status });
  };
  const d = op.datos;
  // Lo que salió con retraso conserva la hora en que se escribió
  const hora = op.guardada ? op.en : undefined;
  if (op.tipo === "novedad") {
    await paso(sb.from("novedades").insert({ ...d, creado_en: hora }), true);
    await paso(sb.from("novedad_lecturas").upsert({ novedad_id: d.id, perfil_id: S.user.id }, { onConflict: "novedad_id,perfil_id" }));
  } else if (op.tipo === "comentario") {
    await paso(sb.from("comentarios").insert({ id: d.id, novedad_id: d.novedad_id ?? null, tarea_id: d.tarea_id ?? null, autor_id: S.user.id, texto: d.texto, creado_en: hora }), true);
    if (d.seguimiento) await paso(sb.from("novedades").update({ estado: "seguimiento" }).eq("id", d.novedad_id).eq("estado", "abierta"));
  } else if (op.tipo === "marca") {
    // El registro del día se crea con la primera marca
    await paso(sb.from("checklist_registros").upsert({ plantilla_id: d.plantilla_id, fecha: d.fecha, turno_id: d.turno_id, abierto_por: S.user.id },
      { onConflict: "plantilla_id,fecha,turno_id", ignoreDuplicates: true }));
    const c = sb.from("checklist_registros").select("id").eq("plantilla_id", d.plantilla_id).eq("fecha", d.fecha);
    const reg = await paso((d.turno_id ? c.eq("turno_id", d.turno_id) : c.is("turno_id", null)).single());
    return paso(sb.from("checklist_marcas").upsert({ registro_id: reg.id, item_id: d.item_id, hecho: d.hecho, marcado_en: hora },
      { onConflict: "registro_id,item_id" }).select("*").single());
  } else if (op.tipo === "foto") {
    await subirFoto(d, hora, paso);
  }
}

// Envía ya si se puede; si no hay señal, lo deja guardado. Un error de permisos o de datos sí se muestra.
// Si ya hay cosas esperando, lo nuevo va detrás de ellas para respetar el orden (p. ej. un comentario de una novedad sin enviar).
async function enviarOGuardar(op) {
  Object.assign(op, { id: uuid(), en: new Date().toISOString() });
  if (!porEnviar().length && !S.sinSenal) {
    try { return { resultado: await ejecutar(op) }; } catch (err) { if (!err.reintentar) throw err; }
  }
  op.guardada = true;
  // Del mismo punto del checklist solo cuenta la última marca
  const mismo = (x) => op.tipo === "marca" && x.tipo === "marca" && !x.fallo && ["plantilla_id", "fecha", "turno_id", "item_id"].every((k) => x.datos[k] === op.datos[k]);
  guardarCola([...cola().filter((x) => !mismo(x)), op]);
  S.sinSenal = true;
  pintarSenal();
  setTimeout(enviarPendientes, 0);
  return { pendiente: true };
}

let enviando = null;
function enviarPendientes() {
  if (!S.user || enviando || !porEnviar().length) return enviando ?? Promise.resolve(0);
  enviando = (async () => {
    let enviadas = 0;
    pintarSenal();
    try {
      // Sin sesión vigente (no se pudo renovar sin señal) todo saldría rechazado: se espera
      const { data } = await sb.auth.getSession();
      if (!data.session) return 0;
      for (let op; (op = porEnviar()[0]);) {
        try {
          await ejecutar(op);
          guardarCola(cola().filter((x) => x.id !== op.id));
          enviadas++;
        } catch (err) {
          if (err.reintentar) { S.sinSenal = true; break; }
          guardarCola(cola().map((x) => (x.id === op.id ? { ...x, fallo: err.message } : x)));
        }
      }
    } catch { /* se reintenta en el próximo intento */ } finally { enviando = null; pintarSenal(); }
    if (enviadas) {
      aviso(enviadas === 1 ? "Listo: se envió lo que estaba pendiente." : `Listo: se enviaron las ${enviadas} cosas que estaban pendientes.`);
      repintarSiSePuede();
    }
    return enviadas;
  })();
  return enviando;
}

// Tras enviar se vuelve a pintar la vista para quitar los "pendiente", salvo si la persona está escribiendo
function repintarSiSePuede() {
  const vista = location.hash.replace(/^#\/?/, "").split(/[/?]/)[0];
  const escribiendo = [...app.querySelectorAll("textarea, input[type=text]")].some((el) => el.value.trim());
  if (["inicio", "novedades", "novedad", "tarea", "checklist"].includes(vista) && !escribiendo && !document.querySelector("dialog")) enrutar();
}

const QUE = { novedad: "Novedad", comentario: "Comentario", marca: "Checklist", foto: "Foto" };
function pintarSenal() {
  const el = document.getElementById("senal");
  const n = porEnviar().length, fallas = S.user ? cola().filter((op) => op.fallo).length : 0;
  el.hidden = !S.user || (!n && !fallas && !S.sinSenal);
  if (el.hidden) return;
  const cosas = (k) => (k === 1 ? "1 cosa" : `${k} cosas`);
  el.className = "senal" + (fallas ? " error" : "");
  el.innerHTML = `<span class="senal-ico" aria-hidden="true">${enviando ? "↻" : fallas ? "!" : n ? "⏳" : "⚡"}</span>
    <span>${fallas ? `<strong>${cosas(fallas)} no se pudo enviar.</strong> Toca para ver.`
      : enviando ? `<strong>Enviando ${cosas(n)}…</strong>`
      : n ? `<strong>${cosas(n)} por enviar.</strong> Está guardado en este celular y se envía solo cuando vuelva la señal.`
      : `<strong>Sin señal.</strong> Puedes seguir anotando: se guarda en este celular.`}</span>`;
}

function abrirPendientes() {
  const lista = cola();
  if (!lista.length) { enviarPendientes(); return; }
  const fila = (op) => `<div class="pend ${op.fallo ? "fallo" : ""}">
      <div><strong>${QUE[op.tipo]}</strong> · ${fecha(op.en)}<div class="desc">${esc(op.resumen ?? "")}</div>
      ${op.fallo ? `<div class="error-txt">No se pudo enviar: ${esc(op.fallo)}</div>` : ""}</div>
      ${op.fallo ? `<div class="acciones"><button class="btn sec chico" data-reintentar="${op.id}">Reintentar</button>
        <button class="btn peligro chico" data-descartar="${op.id}">Descartar</button></div>` : ""}
    </div>`;
  const d = dialogo(`<div><h2 style="margin-top:0">Guardado en este celular</h2>
    <p class="ayuda">Se envía solo cuando vuelve la señal. No cierres sesión hasta que se envíe.</p>
    ${lista.map(fila).join("")}
    <div class="acciones"><button class="btn" id="p-enviar">Intentar enviar ahora</button><button class="btn sec" data-cerrar>Cerrar</button></div></div>`);
  alClic("#p-enviar", async () => {
    S.sinSenal = false;
    await enviarPendientes();
    d.close();
    if (porEnviar().length) aviso("Todavía no hay señal. Se intentará otra vez solo.", true);
  }, d);
  alClic("[data-reintentar]", (b) => {
    guardarCola(cola().map((x) => (x.id === b.dataset.reintentar ? { ...x, fallo: undefined } : x)));
    d.close(); S.sinSenal = false; enviarPendientes();
  }, d);
  alClic("[data-descartar]", async (b) => {
    if (!(await confirmar("Se borrará de este celular y no se enviará. No se puede deshacer.", { boton: "Descartar", peligro: true }))) return;
    guardarCola(cola().filter((x) => x.id !== b.dataset.descartar));
    d.close();
  }, d);
}

// Lo escrito sin señal también se ve en la página mientras espera
const novedadesPendientes = () => cola().filter((op) => op.tipo === "novedad" && op.datos.hotel_id === S.hotel.id).map((op) => ({
  ...op.datos, creado_en: op.en, estado: "abierta", pendiente: true,
  tipo: S.tipos.find((t) => t.id === op.datos.tipo_id), autor: { nombre: S.perfil.nombre },
}));
const comentariosPendientes = (campo, id) => cola().filter((op) => op.tipo === "comentario" && op.datos[campo] === id)
  .map((op) => ({ ...op.datos, creado_en: op.en, autor: { nombre: S.perfil.nombre }, pendiente: true }));

// ===== Fotos =====
// Se achican en el celular (lado largo 1600 px, JPEG, unos 150 KB) y así pierden la ubicación GPS.
// Cada foto se guarda primero en este celular (IndexedDB) y sale como "pendiente": con señal sube
// en el momento; sin señal, detrás de la novedad o el comentario al que pertenece.
const MAX_FOTOS = 3, FOTO_LADO = 1600, FOTO_META = 220000;
const LIMITE_FOTOS = 1024 ** 3;   // 1 GB gratis de Supabase Storage
let bdFotos = null;
function bdLocal() {
  bdFotos ??= new Promise((ok, mal) => {
    const r = indexedDB.open("bitacora-fotos", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("fotos");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
  return bdFotos;
}
async function fotoLocal(modo, id, blob) {
  try {
    const bd = await bdLocal();
    return await new Promise((ok, mal) => {
      const t = bd.transaction("fotos", modo === "leer" ? "readonly" : "readwrite").objectStore("fotos");
      const r = modo === "leer" ? t.get(id) : modo === "guardar" ? t.put(blob, id) : t.delete(id);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => mal(r.error);
    });
  } catch (err) {
    if (modo === "guardar") throw new Error("Este celular no deja guardar la foto. Revisa el espacio libre.");
    return null;
  }
}

async function comprimir(archivo) {
  let img;
  try { img = await createImageBitmap(archivo, { imageOrientation: "from-image" }); } catch {
    img = await new Promise((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error("No se pudo abrir esa foto. Prueba con otra."));
      i.src = URL.createObjectURL(archivo);
    });
  }
  const escala = Math.min(1, FOTO_LADO / Math.max(img.width, img.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(img.width * escala);
  lienzo.height = Math.round(img.height * escala);
  lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
  img.close?.();
  let blob;
  for (const calidad of [0.72, 0.6, 0.5, 0.4]) {
    blob = await new Promise((ok) => lienzo.toBlob(ok, "image/jpeg", calidad));
    if (blob && blob.size <= FOTO_META) break;
  }
  if (!blob) throw new Error("No se pudo preparar la foto.");
  return blob;
}

// Botón "Agregar foto" con miniaturas. Devuelve { fotos } para leer lo elegido al guardar.
function selectorFotos(caja, { max = MAX_FOTOS, chico = false } = {}) {
  const sel = { fotos: [] };
  // Fotos apagadas en config.js: se esconden el botón, su título y su nota
  if (!FOTOS_ACTIVAS) {
    caja.hidden = true;
    if (caja.previousElementSibling?.matches("label")) caja.previousElementSibling.hidden = true;
    if (caja.nextElementSibling?.matches(".nota-foto")) caja.nextElementSibling.hidden = true;
    return sel;
  }
  const pintar = () => {
    caja.innerHTML = `${sel.fotos.length ? `<div class="fotos ${chico ? "mini" : ""}">${sel.fotos.map((f, i) =>
      `<span class="foto"><img src="${f.url}" alt="Foto ${i + 1}"><button type="button" class="quitar" data-quitar="${i}" aria-label="Quitar foto">×</button></span>`).join("")}</div>` : ""}
      ${sel.fotos.length < max ? `<label class="agregar-foto ${chico ? "chico" : ""}">
        <input type="file" accept="image/*" ${max - sel.fotos.length > 1 ? "multiple" : ""} hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
        ${chico ? "Foto" : "Agregar foto"}${sel.fotos.length && !chico ? ` <span class="cuenta">${sel.fotos.length} de ${max}</span>` : ""}</label>` : ""}`;
    caja.querySelector("input[type=file]")?.addEventListener("change", async (e) => {
      const archivos = [...e.target.files].slice(0, max - sel.fotos.length);
      const etiqueta = caja.querySelector(".agregar-foto");
      if (etiqueta) etiqueta.classList.add("cargando-foto");
      try {
        for (const a of archivos) {
          const blob = await comprimir(a);
          sel.fotos.push({ blob, url: URL.createObjectURL(blob) });
        }
      } catch (err) { aviso(err.message, true); }
      pintar();
    });
    caja.querySelectorAll("[data-quitar]").forEach((b) => b.addEventListener("click", () => {
      URL.revokeObjectURL(sel.fotos[b.dataset.quitar].url);
      sel.fotos.splice(Number(b.dataset.quitar), 1);
      pintar();
    }));
  };
  pintar();
  return sel;
}

// Guarda las fotos elegidas para una novedad, tarea, comentario o cierre. destino: { hotel_id, novedad_id | tarea_id, comentario_id?, de_cierre? }
async function guardarFotos(sel, destino) {
  let pendiente = false;
  for (const f of sel?.fotos ?? []) {
    const id = uuid();
    await fotoLocal("guardar", id, f.blob);
    const { hotel_id, ...resto } = destino;
    const r = await enviarOGuardar({ tipo: "foto", resumen: "Foto",
      datos: { id, ...resto, ruta: `${hotel_id}/${id}.jpg`, bytes: f.blob.size } });
    pendiente ||= !!r.pendiente;
  }
  return pendiente;
}

async function subirFoto(d, hora, paso) {
  const blob = await fotoLocal("leer", d.id);
  if (!blob) throw Object.assign(new Error("La foto ya no está en este celular."), { reintentar: false });
  const { error } = await sb.storage.from("fotos").upload(d.ruta, blob, { contentType: "image/jpeg", upsert: false });
  // Si ya había subido (se cortó la señal antes de terminar), se sigue
  if (error && !/exist|duplicate/i.test(error.message)) {
    const status = Number(error.status ?? error.statusCode) || 0;
    throw Object.assign(new Error(error.message), { reintentar: esDeRed(error, status) });
  }
  await paso(sb.from("fotos").insert({ id: d.id, novedad_id: d.novedad_id ?? null, tarea_id: d.tarea_id ?? null,
    ...(d.equipo_id ? { equipo_id: d.equipo_id } : {}), ...(d.equipo_registro_id ? { equipo_registro_id: d.equipo_registro_id } : {}),
    comentario_id: d.comentario_id ?? null, de_cierre: !!d.de_cierre, ruta: d.ruta, bytes: d.bytes, creado_en: hora }), true);
  fotoLocal("borrar", d.id);
}

// Fotos que todavía esperan en este celular, para mostrarlas con "por subir"
const fotosPendientes = (campo, id) => cola().filter((op) => op.tipo === "foto" && op.datos[campo] === id)
  .map((op) => ({ ...op.datos, pendiente: true }));

// Miniaturas: el archivo se pide cuando ya están en pantalla (enlaces firmados de 1 hora)
const fotosHtml = (fotos, chico = false) => fotos.length ? `<div class="fotos ${chico ? "mini" : ""}">${fotos.map((f) => f.borrada_en
  ? `<span class="foto borrada" title="Se borró para liberar espacio">Foto borrada</span>`
  : `<button type="button" class="foto" data-foto="${esc(f.id)}" data-ruta="${esc(f.ruta)}" ${f.pendiente ? "data-local" : ""} aria-label="Ver foto">
      ${f.pendiente ? `<span class="por-subir">por subir</span>` : ""}</button>`).join("")}</div>` : "";

async function cargarFotos(raiz = app) {
  const botones = [...raiz.querySelectorAll("[data-foto]")];
  if (!botones.length) return;
  const urls = {};
  for (const b of botones.filter((x) => x.hasAttribute("data-local"))) {
    const blob = await fotoLocal("leer", b.dataset.foto);
    if (blob) urls[b.dataset.ruta] = URL.createObjectURL(blob);
  }
  const remotas = botones.filter((x) => !x.hasAttribute("data-local")).map((x) => x.dataset.ruta);
  if (remotas.length) {
    const { data } = await sb.storage.from("fotos").createSignedUrls(remotas, 3600).catch(() => ({ data: null }));
    for (const r of data ?? []) if (r.signedUrl) urls[r.path] = r.signedUrl;
  }
  for (const b of botones) {
    const url = urls[b.dataset.ruta];
    if (!url) { b.classList.add("sin-cargar"); b.title = "Sin señal: la foto se verá cuando vuelva"; continue; }
    const img = document.createElement("img");
    img.src = url; img.alt = "Foto"; img.loading = "lazy";
    b.prepend(img);
    b.addEventListener("click", () => {
      const d = dialogo(`<div class="ver-foto"><img src="${url}" alt="Foto"><button class="btn sec ancho" data-cerrar>Cerrar</button></div>`);
      d.classList.add("dlg-foto");
      d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    });
  }
}

const iconoFotos = (n) => {
  const c = n?.fotos?.[0]?.count ?? 0;
  return c ? `<span class="con-fotos" aria-label="${c} ${c === 1 ? "foto" : "fotos"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>${c}</span>` : "";
};

window.addEventListener("senal", (e) => {
  const antes = S.sinSenal;
  S.sinSenal = !e.detail;
  if (antes !== S.sinSenal) pintarSenal();
  if (antes && !S.sinSenal) enviarPendientes();
});
window.addEventListener("online", () => { S.sinSenal = false; enviarPendientes(); });
window.addEventListener("offline", () => { S.sinSenal = true; pintarSenal(); });
setInterval(() => { if (porEnviar().length) enviarPendientes(); }, 30000);

async function cargarUsuario() {
  const { data: { session } } = await sb.auth.getSession();
  // Sin señal la sesión no se puede renovar, pero sigue guardada: se usa para leer lo guardado y anotar
  S.user = session?.user ?? sesionGuardada()?.user ?? null;
  if (!S.user) return false;
  S.perfil = await q(sb.from("perfiles").select("*").eq("id", S.user.id).single());
  if (S.perfil.es_admin_global) {
    const hoteles = await q(sb.from("hoteles").select("id, nombre, grupo_id, es_prueba").eq("activo", true).order("nombre"));
    const propias = await q(sb.from("membresias").select("*").eq("perfil_id", S.user.id).eq("activa", true));
    S.membresias = hoteles.map((h) => ({ ...(propias.find((m) => m.hotel_id === h.id) ?? {}), hotel_id: h.id, rol: "admin", hotel: h }));
  } else {
    S.membresias = await q(sb.from("membresias").select("*, hotel:hoteles(id, nombre, grupo_id, es_prueba)")
      .eq("perfil_id", S.user.id).eq("activa", true));
    S.membresias = S.membresias.filter((m) => m.hotel);
  }
  return true;
}

async function entrarAlHotel(id) {
  const m = S.membresias.find((x) => x.hotel_id === id);
  if (!m) return false;
  S.hotel = m.hotel; S.rol = m.rol; S.area = m.area_id ?? null;
  medirContexto(S.hotel, S.rol);
  S.misAreas = m.areas?.length ? m.areas : S.area ? [S.area] : [];
  try { localStorage.setItem("hotel", id); } catch { /* sin almacenamiento */ }
  const [areas, tipos, personas, grupo, modulos] = await Promise.all([
    q(sb.from("areas").select("*").eq("hotel_id", id).order("nombre")),
    q(sb.from("tipos_novedad").select("*").eq("hotel_id", id).order("nombre")),
    q(sb.from("membresias").select("id, rol, area_id, areas, activa, perfil:perfiles(id, nombre, correo)").eq("hotel_id", id)),
    q(sb.rpc("hoteles_del_grupo", { p_hotel: id })),
    q(sb.from("modulos_hotel").select("*").eq("hotel_id", id)),
  ]);
  S.areas = areas; S.tipos = tipos; S.grupo = grupo ?? []; S.modulos = modulos;
  S.personas = personas.filter((p) => p.perfil).map((p) => ({ ...p.perfil, rol: p.rol, area_id: p.area_id, areas: p.areas ?? [], activa: p.activa, membresia: p.id }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  S.turnos = areas.length ? await q(sb.from("turnos").select("*").in("area_id", areas.map((a) => a.id)).order("hora_inicio")) : [];
  pintarBarra();
  return true;
}

// Lo que se ve en este hotel: lo propio y lo compartido por hoteles del grupo.
// La base de datos ya oculta lo que no te corresponde; quien trabaja en dos hoteles
// vería también lo privado del otro, por eso se filtra otra vez con soloVisibles().
function visibles(consulta) {
  const ids = [...new Set([S.hotel.id, ...S.grupo.map((h) => h.id)])];
  return ids.length > 1 ? consulta.in("hotel_id", ids) : consulta.eq("hotel_id", S.hotel.id);
}
const soloVisibles = (filas) => filas.filter((r) => r.hotel_id === S.hotel.id || r.compartida_grupo);

function turnoActual(areaId) {
  const ahora = new Date().toTimeString().slice(0, 5);
  const dentro = (t) => t.hora_inicio.slice(0, 5) <= t.hora_fin.slice(0, 5)
    ? ahora >= t.hora_inicio.slice(0, 5) && ahora < t.hora_fin.slice(0, 5)
    : ahora >= t.hora_inicio.slice(0, 5) || ahora < t.hora_fin.slice(0, 5);
  return S.turnos.find((t) => t.activo && t.area_id === areaId && dentro(t)) ?? null;
}

function pintarBarra() {
  document.getElementById("barra").hidden = false;
  document.getElementById("menu").hidden = false;
  document.getElementById("hotel-nombre").textContent = S.hotel.nombre + (S.hotel.es_prueba ? " (pruebas)" : "");
  document.getElementById("hotel-rol").textContent = `${S.perfil.nombre} · ${ROL[S.rol]}${S.misAreas.length && !todoElHotel() ? " · " + areasTexto(S.misAreas) : ""}`;
}
function ocultarBarra() {
  document.getElementById("barra").hidden = true;
  document.getElementById("franja").hidden = true;
  document.getElementById("menu").hidden = true;
}

// ===== Rutas =====
const RUTAS = {
  entrar: vEntrar, hotel: vElegirHotel, inicio: vInicio, novedades: vNovedades, novedad: vNovedad,
  "nueva-novedad": vNuevaNovedad, tareas: vTareas, tarea: vTarea, "nueva-tarea": vNuevaTarea,
  admin: vAdmin, log: vLog, checklist: vChecklist,
  e: vEquipo, equipo: vEquipo, reportar: vReportar, mantenimiento: vMantenimiento, equipos: vEquipos,
  "equipo-nuevo": vEquipoForm, "equipo-editar": vEquipoForm, etiquetas: vEtiquetas, checkin: vCheckin,
};

function ir(ruta) { location.hash = "#/" + ruta; }

async function enrutar() {
  const [camino, consulta] = location.hash.replace(/^#\/?/, "").split("?");
  const [nombre, ...args] = camino.split("/");
  const params = new URLSearchParams(consulta ?? "");
  const vista = RUTAS[nombre];

  // La página del QR (#/e/...) se ve sin entrar. Si se pide reportar o registrar sin sesión,
  // se vuelve a ese aparato después de entrar.
  if (!S.user && nombre !== "entrar") {
    if (RUTAS_EQUIPO.includes(nombre)) { try { sessionStorage.setItem("volver", location.hash); } catch { /* sin almacenamiento */ } }
    return ir("entrar");
  }
  if (S.user && !S.hotel && !["entrar", "hotel", ...RUTAS_EQUIPO].includes(nombre)) return ir("hotel");
  if (!vista) return ir(S.user ? "inicio" : "entrar");

  document.querySelectorAll("#menu [data-ruta]").forEach((a) => a.classList.toggle("activo",
    a.dataset.ruta === nombre || (a.dataset.ruta === "novedades" && nombre === "novedad")
    || (a.dataset.ruta === "tareas" && nombre === "tarea")
    || (a.dataset.ruta === "nueva-novedad" && nombre === "nueva-tarea")
    || (a.dataset.ruta === "mas" && ["checkin", "checklist", "admin", "log", "equipos", "equipo", "equipo-nuevo", "equipo-editar", "etiquetas", "mantenimiento", "reportar"].includes(nombre))));
  medirPantalla(nombre);
  document.body.classList.remove("modo-huesped");
  if (S.hotel && nombre !== "inicio") refrescarInsignias();
  app.innerHTML = `<p class="cargando">Cargando…</p>`;
  try {
    await vista(args, params);
  } catch (err) {
    console.error(err);
    app.innerHTML = `<p class="vacio">${esc(err.message)}</p><div class="acciones"><a class="btn sec" href="#/inicio">Volver al inicio</a></div>`;
  }
  app.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  if (S.hotel && !["entrar", "hotel"].includes(nombre)) {
    cargarAvisos().then(() => { if (rutaActual() !== nombre) return; pintarFranja(nombre); antesDeEmpezar(); }).catch(() => {});
  } else pintarFranja(nombre);
}

// ===== Entrada =====
async function vEntrar() {
  ocultarBarra();
  if (S.user) return ir("inicio");
  app.innerHTML = `<div class="entrada">
    <div class="logo"><svg viewBox="0 0 24 24"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 9h6M9 13h6"/></svg>Bitácora Masaya</div>
    <form id="f-entrar" novalidate>
      <label for="correo">Correo</label>
      <div class="con-x">
        <input id="correo" name="correo" type="email" autocomplete="username" list="correos-recordados" required>
        <button type="button" class="borrar-x" id="borrar-correo" aria-label="Borrar correo" hidden><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <datalist id="correos-recordados">${correosRecordados().map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
      <label for="pin">PIN <span class="ayuda">(6 dígitos)</span></label>
      <input id="pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="current-password" class="pin" required>
      <label class="check"><input type="checkbox" id="ver-pin"> Mostrar el PIN mientras lo escribo</label>
      <label class="check"><input type="checkbox" name="recordar" ${leer("correo") ? "checked" : ""}> Recordar mi correo en este dispositivo</label>
      <p class="ayuda">Por seguridad, la sesión se cierra sola tras ${MIN_INACTIVIDAD} minutos sin uso.</p>
      <button class="btn ancho" type="submit">Entrar</button>
      <p class="error-txt" id="err" hidden></p>
    </form>
    <p class="ayuda" style="margin-top:20px">¿Olvidaste tu PIN? Pídele a tu líder que te asigne uno nuevo.</p>
  </div>`;
  const f = document.getElementById("f-entrar");
  f.correo.value = leer("correo") ?? "";
  const borrarX = f.querySelector("#borrar-correo");
  const verX = () => (borrarX.hidden = !f.correo.value);
  f.correo.addEventListener("input", verX);
  verX();
  borrarX.addEventListener("click", () => {
    f.correo.value = "";
    f.pin.value = "";
    verX();
    f.correo.focus();
  });
  f.querySelector("#ver-pin").addEventListener("change", (e) => (f.pin.type = e.target.checked ? "text" : "password"));
  (f.correo.value ? f.pin : f.correo).focus();
  alEnviar(f, async (d) => {
    const err = document.getElementById("err");
    err.hidden = true;
    const correo = String(d.get("correo")).trim().toLowerCase(), pin = String(d.get("pin")).trim();
    if (!correo || !/^\d{6}$/.test(pin)) { err.textContent = "Escribe tu correo y un PIN de 6 dígitos."; err.hidden = false; return; }
    const recordar = d.get("recordar") === "on";
    guardar("correo", recordar ? correo : null);
    const otros = correosRecordados().filter((c) => c !== correo);
    guardar("correos", JSON.stringify((recordar ? [correo, ...otros] : otros).slice(0, 4)));
    const { data, error } = await sb.auth.signInWithPassword({ email: correo, password: pin });
    if (error && esDeRed(error, error.status)) {
      // Sin señal solo puede volver a entrar quien ya estaba en este celular, con su mismo PIN
      const r = await entrarSinSenal(correo, pin);
      if (r === true) { guardar("bloqueada", null); return arrancar(); }
      err.textContent = r;
      err.hidden = false;
      return;
    }
    if (error) {
      err.textContent = /invalid/i.test(error.message) ? "Correo o PIN incorrecto." : "No se pudo entrar: " + error.message;
      err.hidden = false;
      return;
    }
    await recordarPin(data.user, correo, pin);
    guardar("bloqueada", null);
    await arrancar();
  });
}

// Correos que se marcaron para recordar en este dispositivo (el navegador los sugiere al escribir).
function correosRecordados() {
  try {
    const lista = JSON.parse(leer("correos") ?? "[]");
    if (Array.isArray(lista) && lista.length) return lista;
  } catch { /* valor dañado */ }
  return leer("correo") ? [leer("correo")] : [];
}

async function vElegirHotel() {
  if (!S.membresias.length) {
    ocultarBarra();
    app.innerHTML = `<div class="entrada"><h1>Sin hoteles asignados</h1>
      <p>Tu usuario existe, pero todavía no tiene acceso a ningún hotel. Pídele a tu líder que te agregue.</p>
      <button class="btn sec" id="salir">Salir</button></div>`;
    alClic("#salir", salir);
    return;
  }
  if (S.membresias.length === 1) { await entrarAlHotel(S.membresias[0].hotel_id); return ir("inicio"); }
  ocultarBarra();
  app.innerHTML = `<div class="entrada"><h1>¿A qué hotel entras?</h1>
    ${S.membresias.map((m) => `<button class="tarjeta" style="width:100%;text-align:left;cursor:pointer" data-h="${m.hotel_id}">
      <div class="titulo">${esc(m.hotel.nombre)}${m.hotel.es_prueba ? " (pruebas)" : ""}</div>
      <div class="meta">${ROL[m.rol]}</div></button>`).join("")}
    <div class="acciones"><button class="btn sec" id="salir">Salir</button></div></div>`;
  alClic("[data-h]", async (b) => { await entrarAlHotel(b.dataset.h); ir("inicio"); });
  alClic("#salir", salir);
}

// Cerrar sesión borra todo de este celular: la sesión, el PIN para entrar sin señal y los datos guardados.
// Lo que quedó por enviar no se borra: sale cuando esa persona vuelva a entrar con señal.
async function salir() {
  await borrarBorradores().catch(() => {});
  guardar("actividad", null); guardar("bloqueada", null); guardar("pin_local", null);
  const { error } = await sb.auth.signOut();
  if (error) { try { localStorage.removeItem(sb.auth.storageKey); } catch { /* sin almacenamiento */ } }
  await borrarDatosGuardados();
  borrarCheckin();
  Object.assign(S, { user: null, perfil: null, membresias: [], hotel: null, rol: null });
  pintarSenal();
  ir("entrar");
}

// Tras los minutos sin uso se pide el PIN otra vez, pero la sesión queda guardada en el celular
// para poder volver a entrar aunque no haya señal (entrarSinSenal). Con señal, entrar la renueva.
function bloquear() {
  guardar("bloqueada", "1"); guardar("actividad", null);
  borrarCheckin();
  Object.assign(S, { user: null, perfil: null, membresias: [], hotel: null, rol: null });
  pintarSenal();
  ir("entrar");
}

const sesionGuardada = () => { try { return JSON.parse(localStorage.getItem(sb.auth.storageKey)); } catch { return null; } };
const borrarDatosGuardados = () => (window.caches ? caches.delete("bitacora-datos").catch(() => {}) : Promise.resolve());
const aB64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
async function huellaPin(pin, sal) {
  const clave = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const sal8 = Uint8Array.from(atob(sal), (c) => c.charCodeAt(0));
  return aB64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal8, iterations: 200000 }, clave, 256));
}
// Solo se guarda una huella del PIN (no el PIN) para comprobarlo sin señal
async function recordarPin(user, correo, pin) {
  try {
    const antes = JSON.parse(leer("pin_local") ?? "null");
    // Si entra otra persona en este celular, no debe ver lo que quedó guardado de la anterior
    if (antes?.uid !== user.id) await borrarDatosGuardados();
    const sal = aB64(crypto.getRandomValues(new Uint8Array(16)));
    guardar("pin_local", JSON.stringify({ uid: user.id, correo, sal, huella: await huellaPin(pin, sal), fallos: 0 }));
  } catch { /* sin almacenamiento o sin cifrado: entrar sin señal no estará disponible */ }
}
async function entrarSinSenal(correo, pin) {
  const local = JSON.parse(leer("pin_local") ?? "null");
  const sesion = sesionGuardada();
  if (!local || !sesion?.user || sesion.user.id !== local.uid || local.correo !== correo) {
    return "No hay señal. Sin señal solo puede entrar quien entró por última vez en este celular. Intenta cuando vuelva la señal.";
  }
  if ((await huellaPin(pin, local.sal)) === local.huella) {
    guardar("pin_local", JSON.stringify({ ...local, fallos: 0 }));
    return true;
  }
  // Tras 5 intentos fallidos ya no se puede entrar sin señal: hay que esperar la señal
  const fallos = (local.fallos ?? 0) + 1;
  guardar("pin_local", fallos >= 5 ? null : JSON.stringify({ ...local, fallos }));
  return fallos >= 5 ? "PIN incorrecto. Por seguridad, ahora hay que entrar con señal." : "PIN incorrecto.";
}

// ===== Tarjetas =====
const SEL_NOV = "*, tipo:tipos_novedad(nombre, color), autor:perfiles!novedades_autor_id_fkey(nombre), para_perfil:perfiles!novedades_para_perfil_id_fkey(nombre), fotos(count)";
const SEL_TAR = "*, asignado:perfiles!tareas_asignada_a_fkey(nombre), creador:perfiles!tareas_creado_por_fkey(nombre), fotos(count)";
const URGENTE = ["alta", "critica"];

// Ícono de cada tipo de novedad, adivinado por palabras de su nombre (los tipos los edita el líder)
const ICONOS = [
  [/huesped|queja|solicitud|cliente/, `<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>`],
  [/dano|manten|repar|averia/, `<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17v3h3l5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>`],
  [/objeto|perdid|encontr|olvid/, `<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>`],
  [/pendiente|turno/, `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`],
  [/llegada|vip|especial|celebra/, `<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>`],
  [/segur|robo|vigil/, `<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/>`],
  [/accident|salud|medic|herid/, `<path d="M12 5v14M5 12h14"/>`],
  [/insumo|inventario|faltante|bodega/, `<path d="M4 7h16l-1.5 12h-13z"/><path d="M9 7V5h6v2"/>`],
  [/ruido|music/, `<path d="M4 10v4h4l5 4V6L8 10z"/><path d="M16 9a4 4 0 0 1 0 6"/>`],
  [/limpi|housekeeping|aseo/, `<path d="M12 3v10M7 21l1-8h8l1 8z"/>`],
];
const sinTildes = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
function iconoTipo(nombre) {
  const n = sinTildes(nombre);
  const trazo = ICONOS.find(([re]) => re.test(n))?.[1] ?? `<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>`;
  return `<span class="ico" aria-hidden="true"><svg viewBox="0 0 24 24">${trazo}</svg></span>`;
}
// "204" se lee como habitación; cualquier otro texto se deja como está
const lugarTexto = (l) => (/^\d{2,4}[a-z]?$/i.test(l.trim()) ? "Hab. " + l.trim() : l);

function paraTexto(n) {
  if (n.para_perfil_id) return "Para " + (n.para_perfil?.nombre ?? nombreDe(n.para_perfil_id));
  const areas = n.para_areas?.length ? n.para_areas : n.para_area_id ? [n.para_area_id] : [];
  if (areas.length) return "Para " + areas.map(areaDe).join(", ");
  return "Todo el hotel";
}

// Hace cuánto, corto: "hace 20 min", "hace 3 h", "hace 2 días"
function haceTexto(ts) {
  const min = Math.max(0, Math.round((Date.now() - new Date(ts)) / 60000));
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "hace 1 día" : `hace ${d} días`;
}
const ESTADO_HIZO = { abierta: "la reabrió", seguimiento: "la pasó a En seguimiento", cerrada: "la cerró", anulada: "la anuló" };
// Lo último que pasó con la novedad, para verlo sin abrirla (migración 023 lo guarda en mov_*)
function ultimoMovimiento(n) {
  if (!n.mov_en || n.mov_que === "creada" || n.pendiente) return "";
  const quien = n.mov_por === S.user.id ? "Tú" : nombreDe(n.mov_por);
  const que = n.mov_que === "estado" ? `${quien} ${ESTADO_HIZO[n.estado] ?? "cambió el estado"}` : quien;
  return `<div class="ult ${n.nuevoSeg ? "nuevo" : ""}"><b>${esc(que)}, ${haceTexto(n.mov_en)}${n.mov_texto ? ":" : ""}</b> ${esc(n.mov_texto ?? "")}</div>`;
}
// Alerta de olvido: abierta y sin ninguna respuesta desde hace 2 h, o un día sin movimiento
function alertaOlvido(n) {
  if (n.pendiente || !["abierta", "seguimiento"].includes(n.estado)) return "";
  const horas = (Date.now() - new Date(n.mov_en ?? n.creado_en)) / 36e5;
  if (n.estado === "abierta" && !n.seguimientos && horas >= 2) return `<div class="ult olvido">Sin respuesta ${haceTexto(n.creado_en)}</div>`;
  if (horas >= 24) return `<div class="ult olvido">Sin movimiento ${haceTexto(n.mov_en)}</div>`;
  return "";
}

// Solo se muestra lo que se sale de lo normal: urgencia alta o crítica, y estado distinto de "Abierta"
function tarjetaNovedad(n, noLeida = false) {
  const color = n.tipo?.color ?? "#6b7280", tipo = n.tipo?.nombre ?? "Novedad";
  const urgente = URGENTE.includes(n.urgencia);
  const segs = n.seguimientos ?? 0;
  return `<a class="tarjeta nov ${urgente ? "urg-" + n.urgencia : ""} ${noLeida ? "no-leida" : ""} ${n.estado === "anulada" ? "anulada" : ""}" style="--tipo:${esc(color)}" href="#/novedad/${n.id}">
    ${iconoTipo(tipo)}
    <div class="cuerpo">
      <div class="fila entre"><span class="titulo">${noLeida ? `<span class="punto" title="Sin leer"></span>` : ""}${esc(n.lugar ? lugarTexto(n.lugar) : tipo)}</span>
        <span class="fila">${urgente ? `<span class="urg">${URG[n.urgencia]}</span>` : ""}
        ${n.pendiente ? `<span class="chip pend-chip">Pendiente de enviar</span>` : noLeida && n.nuevoSeg ? `<span class="chip nuevo-seg">Nuevo seguimiento</span>`
          : n.estado !== "abierta" ? `<span class="chip estado">${EST_N[n.estado]}</span>` : ""}
        ${n.hotel_id !== S.hotel.id ? `<span class="chip grupo">${esc(hotelDe(n.hotel_id))}</span>` : n.compartida_grupo ? `<span class="chip grupo">Compartida</span>` : ""}</span></div>
      <p class="desc">${esc(n.descripcion.length > 160 ? n.descripcion.slice(0, 160) + "…" : n.descripcion)}</p>
      <div class="meta">${iconoFotos(n)}${n.lugar ? esc(tipo) + " · " : ""}${esc(n.autor?.nombre ?? "Alguien")} · ${fecha(n.creado_en)} · ${esc(paraTexto(n))}${segs ? ` · ${segs} ${segs === 1 ? "seguimiento" : "seguimientos"}` : ""}</div>
      ${ultimoMovimiento(n)}${alertaOlvido(n)}
    </div>
  </a>`;
}

function vencida(t) {
  return t.fecha_limite && !["hecha", "cancelada"].includes(t.estado) && new Date(t.fecha_limite) < new Date();
}
function asignadoTexto(t) {
  if (t.asignada_a) return t.asignado?.nombre ?? nombreDe(t.asignada_a);
  if (t.siguiente_turno) return "Siguiente turno" + (t.area_id ? " · " + areaDe(t.area_id) : "");
  if (t.area_id) return "Bandeja de " + areaDe(t.area_id);
  return "Sin asignar";
}
// Horas que lleva una tarea en la bandeja sin que nadie la tome (se marca desde las 2 horas)
function horasSinTomar(t) {
  if (t.asignada_a || t.estado !== "pendiente") return 0;
  const h = Math.floor((Date.now() - new Date(t.creado_en)) / 36e5);
  return h >= 2 ? h : 0;
}
const sinTomarTexto = (h) => "Sin tomar hace " + (h < 48 ? h + " h" : Math.floor(h / 24) + " días");
function tarjetaTarea(t) {
  const urgente = URGENTE.includes(t.urgencia), sinTomar = horasSinTomar(t);
  return `<a class="tarjeta tar ${urgente ? "urg-" + t.urgencia : ""}" href="#/tarea/${t.id}">
    <div class="fila entre"><span class="titulo">${esc(t.titulo)}</span>
      <span class="fila">${urgente ? `<span class="urg">${URG[t.urgencia]}</span>` : ""}${t.estado !== "pendiente" ? `<span class="chip estado">${EST_T[t.estado]}</span>` : ""}</span></div>
    <div class="fila" style="margin-top:4px">${vencida(t) ? `<span class="chip vencida">Vencida</span>` : ""}${sinTomar ? `<span class="chip vencida">${sinTomarTexto(sinTomar)}</span>` : ""}
      ${t.hotel_id !== S.hotel.id ? `<span class="chip grupo">${esc(hotelDe(t.hotel_id))}</span>` : ""}
      <span class="meta">${iconoFotos(t)}${esc(asignadoTexto(t))}${t.fecha_limite ? " · vence " + fecha(t.fecha_limite) : ""}</span></div>
  </a>`;
}

// ===== Contadores del menú =====
const HACE_3_DIAS = () => new Date(Date.now() - 3 * 864e5).toISOString();
// Por leer: lo que otra persona escribió o movió (un seguimiento, un cambio de estado) después de la
// última vez que la abrí. Entran las movidas en los últimos 3 días y las que sigo de las últimas 2 semanas.
// n.nuevoSeg marca las que ya había leído y vuelven por un movimiento nuevo.
async function novedadesSinLeer() {
  const desde = HACE_3_DIAS(), sigoDesde = new Date(Date.now() - 14 * 864e5).toISOString();
  const sigo = await misSeguidas().catch(() => []);
  const [recientes, seguidas] = await Promise.all([
    q(visibles(sb.from("novedades").select(SEL_NOV)).gte("mov_en", desde).neq("estado", "anulada")
      .order("mov_en", { ascending: false }).limit(150)),
    sigo.length ? q(sb.from("novedades").select(SEL_NOV).in("id", sigo.slice(0, 150)).gte("mov_en", sigoDesde).neq("estado", "anulada")) : [],
  ]);
  const porId = new Map([...recientes, ...seguidas].map((n) => [n.id, n]));
  const novs = soloVisibles([...porId.values()]).filter((n) => n.mov_por !== S.user.id);
  if (!novs.length) return [];
  const lect = await q(sb.from("novedad_lecturas").select("novedad_id, leido_en").eq("perfil_id", S.user.id).in("novedad_id", novs.map((n) => n.id)));
  const leida = new Map(lect.map((l) => [l.novedad_id, l.leido_en]));
  return novs.filter((n) => !leida.has(n.id) || new Date(leida.get(n.id)) < new Date(n.mov_en))
    .map((n) => ({ ...n, nuevoSeg: leida.has(n.id) }))
    .sort((x, y) => new Date(y.mov_en) - new Date(x.mov_en));
}
// Ids de las novedades que sigo (las que escribí, las dirigidas a mí, las que comenté o seguí a mano)
const misSeguidas = () => q(sb.from("novedad_seguidas").select("novedad_id").eq("perfil_id", S.user.id).eq("sigue", true)
  .order("desde", { ascending: false }).limit(500)).then((r) => r.map((x) => x.novedad_id));
// Marca como leídas (o vuelve a marcar: guarda la hora de esta lectura)
const marcarLeidas = (ids) => q(sb.from("novedad_lecturas").upsert(ids.map((id) => ({ novedad_id: id, perfil_id: S.user.id })), { onConflict: "novedad_id,perfil_id" }));
const misTareas = () => q(visibles(sb.from("tareas").select(SEL_TAR)).eq("asignada_a", S.user.id)
  .in("estado", ["pendiente", "en_curso"]).order("fecha_limite", { nullsFirst: false }));

function pintarInsignias(sinLeer, mias) {
  const poner = (id, n) => { const el = document.getElementById(id); el.hidden = !n; el.textContent = n > 99 ? "99+" : n; };
  poner("insignia-nov", sinLeer);
  poner("insignia-tar", mias);
}
async function refrescarInsignias() {
  try {
    const [sinLeer, mias] = await Promise.all([novedadesSinLeer(), misTareas()]);
    pintarInsignias(sinLeer.length, soloVisibles(mias).length);
  } catch { /* los contadores son una ayuda; si fallan no se interrumpe la vista */ }
}

// ===== Menú "Más" =====
function abrirMas() {
  if (!S.hotel) return;
  const it = (ruta, icono, texto) => `<a class="hoja-it" href="#/${ruta}" data-cerrar><svg viewBox="0 0 24 24" aria-hidden="true">${icono}</svg>${texto}</a>`;
  const d = dialogo(`<div class="hoja-asa" data-cerrar></div><nav aria-label="Más opciones">
    ${usaCheckin() ? it("checkin", CI_ICONO, "Check-in") : ""}
    ${usaModulo("checklist") ? it("checklist", `<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8l1.5 1.5L12 7M8 14l1.5 1.5L12 13M14 8.5h3M14 14.5h3"/>`, "Checklist") : ""}
    ${S.modulos.length && veoEquipos() ? it("equipos", `<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.1-.4-.4-2.1z"/>`, "Equipos") : ""}
    ${alMenos("lider") ? it("log", `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`, "Registro de actividad") : ""}
    ${pestanasAjustes().length ? it("admin", `<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>`, "Ajustes") : ""}
    <button class="hoja-it" type="button" id="mas-cuenta"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>Mi cuenta y PIN</button>
    ${S.membresias.length > 1 ? `<button class="hoja-it" type="button" id="mas-hotel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/></svg>Cambiar de hotel</button>` : ""}
  </nav>`);
  d.classList.add("hoja");
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.querySelector("#mas-cuenta").addEventListener("click", () => { d.close(); abrirCuenta(); });
  d.querySelector("#mas-hotel")?.addEventListener("click", () => { d.close(); S.hotel = null; ir("hotel"); });
}

// "Nueva": todos eligen novedad o tarea.
function abrirNueva(e) {
  if (!S.hotel) return;
  e.preventDefault();
  const it = (ruta, icono, texto, ayuda) => `<a class="hoja-it" href="#/${ruta}" data-cerrar><svg viewBox="0 0 24 24" aria-hidden="true">${icono}</svg><span>${texto}<br><small class="meta">${ayuda}</small></span></a>`;
  const d = dialogo(`<div class="hoja-asa" data-cerrar></div><nav aria-label="Nueva">
    ${it("nueva-novedad", `<path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h5"/>`, "Novedad", "Contar algo que pasó")}
    ${it("nueva-tarea", `<path d="M4 6l2 2 4-4M4 14l2 2 4-4"/><path d="M13 7h7M13 15h7"/>`, "Tarea", "Para tu área u otra área")}
  </nav>`);
  d.classList.add("hoja");
  d.addEventListener("click", (ev) => { if (ev.target === d) d.close(); });
}

// ===== Tener en cuenta =====
// Avisos cortos con fecha de fin, para todo el hotel o para ciertas áreas.
// El gerente avisa a todo el hotel o a cualquier área; el jefe y el líder, solo a sus áreas.
// "desde" y "hasta" son días: el aviso empieza a verse ese "desde" (programado) y desaparece solo al terminar el "hasta".
const diaLocal = (d = new Date()) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const masDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return diaLocal(d); };
const fmtHasta = new Intl.DateTimeFormat("es-CO", { weekday: "short", day: "numeric", month: "short" });
function hastaTexto(f) {
  if (f === diaLocal()) return "Solo hoy";
  if (f === masDias(1)) return "Hasta mañana";
  return "Hasta el " + fmtHasta.format(new Date(f + "T12:00")).replace(/[.,]/g, "");
}
const diaTexto = (f) => f === masDias(1) ? "mañana" : "el " + fmtHasta.format(new Date(f + "T12:00")).replace(/[.,]/g, "");
// Un aviso programado (empieza después de hoy) solo lo ve quien puede cambiarlo
const empezo = (a) => (a.desde ?? diaLocal()) <= diaLocal();
function cuandoTexto(a) {
  if (empezo(a)) return hastaTexto(a.hasta);
  return a.desde === a.hasta ? "Programado: solo " + diaTexto(a.desde) : `Programado: desde ${diaTexto(a.desde)} hasta ${diaTexto(a.hasta)}`;
}
const avisosVigentes = () => q(sb.from("avisos").select("*").eq("hotel_id", S.hotel.id).is("quitado_en", null)
  .gte("hasta", diaLocal()).order("hasta").order("creado_en"));

function tarjetaAviso(a, info) {
  const puede = puedoAvisar(a.areas);
  return `<${puede ? `button type="button" data-aviso="${a.id}"` : "div"} class="aviso-t${empezo(a) ? "" : " programado"}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z"/></svg>
    <span><span class="aviso-txt">${esc(a.texto)}</span><small>${cuandoTexto(a)}${a.areas?.length ? " · Para " + esc(areasTexto(a.areas)) : ""}</small>${quienVioHtml(info)}</span></${puede ? "button" : "div"}>`;
}

function abrirAviso(a, alGuardar) {
  const opciones = [["Hoy", diaLocal()], ["Mañana", masDias(1)], ["Esta semana", masDias((7 - new Date().getDay()) % 7)]];
  const marcada = a ? opciones.find(([, f]) => f === a.hasta)?.[1] ?? "otra" : null;
  // ¿Desde cuándo? Por defecto hoy. Un aviso que ya se está viendo no cambia su inicio.
  const yaSeVe = a && empezo(a);
  let desde = a?.desde && !yaSeVe ? a.desde : diaLocal();
  const desdeMarcada = desde === diaLocal() ? "hoy" : desde === masDias(1) ? "manana" : "otra";
  // Para quién: el gerente empieza en "Todo el hotel"; el jefe o líder, en todas sus áreas
  const posibles = areasParaAvisar();
  let para = a ? (a.areas ?? []) : todoElHotel() ? [] : posibles.map((x) => x.id);
  const paraHtml = todoElHotel() || posibles.length > 1
    ? `<label>¿Para quién?</label><div class="fichas envolver" role="group" aria-label="Para quién">
        ${todoElHotel() ? `<button type="button" class="ficha ${para.length ? "" : "activa"}" data-para="">Todo el hotel</button>` : ""}
        ${posibles.map((x) => `<button type="button" class="ficha ${para.includes(x.id) ? "activa" : ""}" data-para="${x.id}">${esc(x.nombre)}</button>`).join("")}
      </div>`
    : `<p class="meta">Para: <strong>${esc(areasTexto(para))}</strong></p>`;
  const d = dialogo(`<form id="f-aviso">
      <h2 style="margin-top:0">${a ? "Cambiar aviso" : "Nuevo aviso"}</h2>
      <label for="aviso-texto">¿Qué hay que tener en cuenta?</label>
      <textarea id="aviso-texto" name="texto" maxlength="300" required placeholder="Ej: Piscina pequeña cerrada por arreglo">${esc(a?.texto ?? "")}</textarea>
      ${paraHtml}
      ${yaSeVe ? "" : `<label>¿Desde cuándo?</label>
      <div class="fichas envolver" role="group" aria-label="Desde cuándo">
        <button type="button" class="ficha ${desdeMarcada === "hoy" ? "activa" : ""}" data-desde="${diaLocal()}">Desde hoy</button>
        <button type="button" class="ficha ${desdeMarcada === "manana" ? "activa" : ""}" data-desde="${masDias(1)}">Desde mañana</button>
        <button type="button" class="ficha ${desdeMarcada === "otra" ? "activa" : ""}" data-desde="otra">Elegir fecha</button>
      </div>
      <input type="date" name="fecha-desde" min="${diaLocal()}" value="${desdeMarcada === "otra" ? desde : ""}" ${desdeMarcada === "otra" ? "" : "hidden"} aria-label="Desde">`}
      <label>¿Hasta cuándo?</label>
      <div class="fichas envolver" role="group" aria-label="Hasta cuándo">
        ${opciones.map(([t, f]) => `<button type="button" class="ficha ${marcada === f ? "activa" : ""}" data-hasta="${f}" ${f < desde ? "hidden" : ""}>${t}</button>`).join("")}
        <button type="button" class="ficha ${marcada === "otra" ? "activa" : ""}" data-hasta="otra">Elegir fecha</button>
      </div>
      <input type="date" name="fecha" min="${diaLocal()}" value="${marcada === "otra" ? a.hasta : ""}" ${marcada === "otra" ? "" : "hidden"} aria-label="Fecha">
      <div class="acciones"><button class="btn" type="submit">Guardar aviso</button><button class="btn sec" type="button" data-cerrar>Volver</button></div>
      ${a ? `<div class="acciones"><button class="btn peligro sec" type="button" id="aviso-quitar">${yaSeVe ? "Quitar ya" : "Cancelar este aviso"}</button></div>` : `<p class="meta">Si empieza otro día, solo tú y quienes manejan avisos lo ven antes. Se quita solo cuando pasa la fecha.</p>`}
    </form>`);
  d.classList.add("hoja");
  let hasta = marcada === "otra" ? a.hasta : marcada;
  const fecha = d.querySelector("[name=fecha]");
  d.querySelectorAll("[data-hasta]").forEach((b) => b.addEventListener("click", () => {
    d.querySelectorAll("[data-hasta]").forEach((x) => x.classList.toggle("activa", x === b));
    fecha.hidden = b.dataset.hasta !== "otra";
    hasta = b.dataset.hasta === "otra" ? fecha.value || null : b.dataset.hasta;
    if (!fecha.hidden) fecha.focus();
  }));
  fecha.addEventListener("change", () => (hasta = fecha.value || null));
  // Cambiar el inicio esconde las opciones de "hasta" que quedarían antes y suelta la que ya no sirve
  const fechaDesde = d.querySelector("[name=fecha-desde]");
  const ponerDesde = (f) => {
    desde = f || null;
    const min = desde || diaLocal();
    fecha.min = min;
    d.querySelectorAll("[data-hasta]").forEach((b) => {
      if (b.dataset.hasta === "otra") return;
      b.hidden = b.dataset.hasta < min;
      if (b.hidden && b.classList.contains("activa")) { b.classList.remove("activa"); hasta = null; }
    });
    if (hasta && hasta < min) { hasta = null; fecha.value = ""; }
  };
  d.querySelectorAll("[data-desde]").forEach((b) => b.addEventListener("click", () => {
    d.querySelectorAll("[data-desde]").forEach((x) => x.classList.toggle("activa", x === b));
    fechaDesde.hidden = b.dataset.desde !== "otra";
    ponerDesde(b.dataset.desde === "otra" ? fechaDesde.value : b.dataset.desde);
    if (!fechaDesde.hidden) fechaDesde.focus();
  }));
  fechaDesde?.addEventListener("change", () => ponerDesde(fechaDesde.value));
  if (!yaSeVe) ponerDesde(desde);
  // Tocar un área la suma o la quita; "Todo el hotel" quita las áreas, y sin áreas vuelve a "Todo el hotel"
  const fichasPara = [...d.querySelectorAll("[data-para]")];
  const pintarPara = () => fichasPara.forEach((b) => b.classList.toggle("activa", b.dataset.para ? para.includes(b.dataset.para) : !para.length));
  fichasPara.forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.para;
    if (!id) para = [];
    else para = para.includes(id) ? para.filter((x) => x !== id) : [...para, id];
    if (!para.length && !todoElHotel()) para = [id];   // jefe y líder siempre avisan al menos a un área
    pintarPara();
  }));
  alEnviar(d.querySelector("form"), async (f) => {
    const texto = String(f.get("texto")).trim();
    if (!texto) throw new Error("Escribe el aviso.");
    if (!hasta) throw new Error("Elige hasta cuándo.");
    if (hasta < diaLocal()) throw new Error("La fecha ya pasó.");
    if (!yaSeVe) {
      if (!desde) throw new Error("Elige desde cuándo.");
      if (desde < diaLocal()) throw new Error("La fecha de inicio ya pasó.");
      if (hasta < desde) throw new Error("La fecha de fin no puede ser antes del inicio.");
    }
    const areas = para.length ? para : null;
    const datos = yaSeVe ? { texto, hasta, areas } : { texto, desde, hasta, areas };
    if (a) await q(sb.from("avisos").update(datos).eq("id", a.id));
    else await q(sb.from("avisos").insert({ hotel_id: S.hotel.id, ...datos, autor_id: S.user.id }));
    const quien = areas ? "la gente de " + areasTexto(areas) : "todo el hotel";
    const msg = !yaSeVe && desde > diaLocal() ? `Aviso programado. ${quien[0].toUpperCase() + quien.slice(1)} lo verá desde ${diaTexto(desde)}.`
      : a ? "Aviso cambiado." : `Aviso guardado. Ya lo ve ${quien}.`;
    d.close(); aviso(msg); alGuardar();
  });
  alClic("#aviso-quitar", async () => {
    await q(sb.from("avisos").update({ quitado_en: new Date().toISOString(), quitado_por: S.user.id }).eq("id", a.id));
    d.close(); aviso(yaSeVe ? "Aviso quitado." : "Aviso cancelado."); alGuardar();
  }, d);
}

// ===== Avisos en todas las pantallas =====
// La franja de arriba muestra el aviso más importante que la persona no ha marcado como "Entendido".
// Al entrar al hotel, los avisos sin ver salen primero en "Antes de empezar".
// Quien creó el aviso, el jefe o líder de sus áreas y el gerente ven quién lo vio y quién falta.
const PIN_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z"/></svg>`;
const claveVistos = () => "vistos:" + S.user.id;
const vistosLocales = () => { try { return JSON.parse(leer(claveVistos()) ?? "[]"); } catch { return []; } };
async function marcarVistos(ids) {
  ids.forEach((id) => S.vistos.add(id));
  try {
    await q(sb.from("aviso_vistos").upsert(ids.map((id) => ({ aviso_id: id, perfil_id: S.user.id })), { onConflict: "aviso_id,perfil_id", ignoreDuplicates: true }));
  } catch {
    // Sin señal: se recuerda en el celular y se envía la próxima vez
    guardar(claveVistos(), JSON.stringify([...new Set([...vistosLocales(), ...ids])]));
  }
}
async function cargarAvisos() {
  const todos = await avisosVigentes().catch(() => null);
  if (!todos) return;  // sin señal: queda lo que ya estaba
  S.avisos = todos.filter(empezo);
  const ids = S.avisos.map((a) => a.id);
  const vistos = ids.length ? await q(sb.from("aviso_vistos").select("aviso_id").eq("perfil_id", S.user.id).in("aviso_id", ids)).catch(() => []) : [];
  const locales = vistosLocales();
  S.vistos = new Set([...vistos.map((v) => v.aviso_id), ...locales]);
  if (locales.length) { guardar(claveVistos(), null); marcarVistos(locales.filter((id) => ids.includes(id))); }
}
const avisosSinVer = () => (S.avisos ?? []).filter((a) => !S.vistos?.has(a.id));
// En Mi turno no hace falta la franja: ahí está "Tener en cuenta" completo
function pintarFranja(ruta) {
  const el = document.getElementById("franja");
  const avisos = S.avisos ?? [];
  el.hidden = !S.hotel || !avisos.length || ["inicio", "entrar", "hotel"].includes(ruta);
  if (el.hidden) return;
  const sinVer = avisosSinVer();
  el.classList.toggle("chica", !sinVer.length);
  el.innerHTML = `${PIN_SVG}<span class="franja-txt">${sinVer.length ? esc(sinVer[0].texto)
    : avisos.length === 1 ? "1 aviso vigente" : `${avisos.length} avisos vigentes`}</span>${sinVer.length ? `<b>${avisos.length === 1 ? "1 aviso" : avisos.length + " avisos"}</b>` : ""}`;
  el.setAttribute("aria-label", `Tener en cuenta: ${avisos.length} ${avisos.length === 1 ? "aviso" : "avisos"}. Toca para verlos.`);
}
document.getElementById("franja").addEventListener("click", () => abrirAvisos());

// ¿Puedo ver quién vio este aviso? Quien lo creó, quien maneja avisos de esas áreas y el gerente
const veQuienVio = (a) => a.autor_id === S.user.id || puedoAvisar(a.areas) || todoElHotel();
// Para quién es: las personas activas del hotel de esas áreas (o todas), más gerentes; sin contar a quien lo creó
const destinatarios = (a) => S.personas.filter((p) => p.activa && p.id !== a.autor_id && (!a.areas?.length
  || ["gerente", "admin"].includes(p.rol) || p.areas?.some((x) => a.areas.includes(x)) || a.areas.includes(p.area_id)));
async function quienVio(avisos) {
  const mios = avisos.filter(veQuienVio);
  if (!mios.length) return {};
  const filas = await q(sb.from("aviso_vistos").select("aviso_id, perfil_id").in("aviso_id", mios.map((a) => a.id))).catch(() => null);
  if (!filas) return {};
  return Object.fromEntries(mios.map((a) => {
    const vieron = new Set(filas.filter((f) => f.aviso_id === a.id).map((f) => f.perfil_id));
    const para = destinatarios(a);
    return [a.id, { vieron: para.filter((p) => vieron.has(p.id)).length, total: para.length, faltan: para.filter((p) => !vieron.has(p.id)).map((p) => p.nombre) }];
  }));
}
function quienVioHtml(info) {
  if (!info || !info.total) return "";
  const pct = Math.round(info.vieron / info.total * 100);
  return `<div class="vistos"><div class="fila entre"><span>Lo vieron</span><b>${info.vieron} de ${info.total}</b></div>
    <span class="barra-prog"><i style="width:${pct}%"></i></span>
    ${info.faltan.length ? `<small>Faltan: ${esc(info.faltan.join(", "))}</small>` : `<small>Lo vieron todos.</small>`}</div>`;
}

async function abrirAvisos() {
  const avisos = S.avisos ?? [];
  const sinVer = avisosSinVer();
  const info = await quienVio(avisos);
  const d = dialogo(`<div class="hoja-asa" data-cerrar></div><h2 style="margin-top:0">Tener en cuenta</h2>
    ${avisos.map((a) => `<div class="aviso-t ${S.vistos?.has(a.id) ? "" : "sin-ver"}">${PIN_SVG}
      <span><span class="aviso-txt">${esc(a.texto)}</span><small>${cuandoTexto(a)}${a.areas?.length ? " · Para " + esc(areasTexto(a.areas)) : ""} · ${esc(nombreDe(a.autor_id))}</small>
      ${quienVioHtml(info[a.id])}</span></div>`).join("") || `<p class="vacio">No hay avisos vigentes.</p>`}
    <div class="acciones">${sinVer.length ? `<button class="btn ancho" id="entendido">Entendido</button>` : `<button class="btn sec ancho" data-cerrar>Cerrar</button>`}</div>`);
  d.classList.add("hoja");
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.querySelector("[data-cerrar]:not(.hoja-asa)")?.addEventListener("click", () => d.close());
  d.querySelector("#entendido")?.addEventListener("click", async () => {
    await marcarVistos(sinVer.map((a) => a.id));
    d.close(); pintarFranja(rutaActual());
  });
}

// Al entrar al hotel: los avisos que la persona no ha visto, antes que nada (una vez por sesión)
function antesDeEmpezar() {
  const sinVer = avisosSinVer();
  if (!sinVer.length || S.antesMostrado === S.hotel.id || document.querySelector("dialog[open]")) return;
  S.antesMostrado = S.hotel.id;
  const d = dialogo(`<h2 style="margin-top:0;color:var(--texto)">Antes de empezar</h2>
    ${sinVer.map((a) => `<div class="aviso-t">${PIN_SVG}<span><span class="aviso-txt">${esc(a.texto)}</span>
      <small>${cuandoTexto(a)}${a.areas?.length ? " · Para " + esc(areasTexto(a.areas)) : " · Todo el hotel"} · ${esc(nombreDe(a.autor_id))}</small></span></div>`).join("")}
    <div class="acciones"><button class="btn ancho" id="entendido">Entendido</button></div>`);
  d.classList.add("hoja", "antes");
  d.querySelector("#entendido").addEventListener("click", async () => {
    await marcarVistos(sinVer.map((a) => a.id));
    d.close(); pintarFranja(rutaActual());
    if (rutaActual() === "inicio") vInicio();
  });
}
const rutaActual = () => location.hash.replace(/^#\/?/, "").split(/[/?]/)[0];

// ===== Mi turno =====
async function vInicio() {
  const [avisosTodos, sinLeer, misT, bandeja, urgentesTodas] = await Promise.all([
    avisosVigentes().catch(() => []),
    novedadesSinLeer(),
    misTareas(),
    S.misAreas.length || todoElHotel()
      ? q((todoElHotel() ? sb.from("tareas").select(SEL_TAR).eq("hotel_id", S.hotel.id) : sb.from("tareas").select(SEL_TAR).in("area_id", S.misAreas))
        .is("asignada_a", null).eq("estado", "pendiente").order("creado_en").limit(50))
      : Promise.resolve([]),
    q(visibles(sb.from("novedades").select(SEL_NOV)).in("estado", ["abierta", "seguimiento"]).in("urgencia", URGENTE)
      .order("creado_en", { ascending: false }).limit(20)),
  ]);
  const avisos = avisosTodos.filter(empezo);
  const vioInfo = await quienVio(avisos);
  const programados = avisosTodos.filter((a) => !empezo(a) && puedoAvisar(a.areas))
    .sort((x, y) => x.desde.localeCompare(y.desde) || x.hasta.localeCompare(y.hasta));
  const checklist = S.area && usaModulo("checklist") ? await checklistDelTurno(S.area) : null;
  const turno = S.area ? turnoActual(S.area) : null;
  const mias = soloVisibles(misT);
  const urgentes = soloVisibles(urgentesTodas);
  // Lo urgente sin leer va primero en la entrega; abajo solo se repiten las urgentes ya leídas
  const sinLeerIds = new Set(sinLeer.map((n) => n.id));
  sinLeer.sort((a, b) => URGENTE.includes(b.urgencia) - URGENTE.includes(a.urgencia));
  const urgentesLeidas = urgentes.filter((n) => !sinLeerIds.has(n.id));
  pintarInsignias(sinLeer.length, mias.length);

  const total = checklist?.listas.reduce((n, p) => n + p.items.length, 0) ?? 0;
  const hechos = checklist?.listas.reduce((n, p) => n + hechosDe(p), 0) ?? 0;
  const hora = (h) => h.slice(0, 5);
  const pendientes = novedadesPendientes();
  if (S.perfil.es_admin_global && !S.espacioFotos) S.espacioFotos = await q(sb.rpc("espacio_fotos")).catch(() => null);
  const pctFotos = S.espacioFotos ? Math.round(S.espacioFotos.bytes / LIMITE_FOTOS * 100) : 0;
  const equiposHtml = await lineaEquipos().catch(() => "");
  app.innerHTML = `<h1>Hola, ${esc(S.perfil.nombre.split(" ")[0])}</h1>
    ${usaCheckin() ? `<a class="btn ancho ci-atajo" href="#/checkin"><svg viewBox="0 0 24 24" aria-hidden="true">${CI_ICONO}</svg>Check-in</a>` : ""}
    ${S.perfil.es_admin_global && pctFotos >= 80 ? `<a class="tarjeta franja-fotos" href="#/admin?ver=fotos">El espacio para fotos va en ${pctFotos} %. Toca para revisarlo.</a>` : ""}
    ${equiposHtml}
    ${pendientes.length ? `<h2>Por enviar (${pendientes.length})</h2>${pendientes.map((n) => tarjetaNovedad(n)).join("")}` : ""}
    ${turno || total ? `<div class="turno-banda">
      <span>${turno ? `Turno <strong>${esc(turno.nombre)}</strong> · ${hora(turno.hora_inicio)} a ${hora(turno.hora_fin)}` : "Checklist del turno"}</span>
      ${total ? `<a href="#/checklist" class="progreso" aria-label="Checklist: ${hechos} de ${total}">${hechos}/${total}<span class="barra-prog"><i style="width:${Math.round(hechos / total * 100)}%"></i></span></a>` : ""}
    </div>` : ""}
    ${avisos.length || areasParaAvisar().length ? `<div class="fila entre"><h2>Tener en cuenta</h2>
      ${areasParaAvisar().length ? `<button class="btn sec chico" id="aviso-nuevo">+ Agregar</button>` : ""}</div>
      ${avisos.map((a) => tarjetaAviso(a, vioInfo[a.id])).join("") || `<p class="vacio chico">Nada por ahora. Agrega lo que el equipo deba recordar por unos días.</p>`}
      ${programados.length ? `<details class="programados"><summary>Programados (${programados.length})</summary>${programados.map((a) => tarjetaAviso(a)).join("")}</details>` : ""}` : ""}
    <div class="contadores">
      <button type="button" class="contador ${sinLeer.length ? "ambar" : ""}" data-ir="sec-leer"><b>${sinLeer.length}</b><span>Por leer</span></button>
      <button type="button" class="contador ${mias.length ? "verde" : ""}" data-ir="sec-tareas"><b>${mias.length}</b><span>Mis tareas</span></button>
      <a class="contador ${urgentes.length ? "rojo" : ""}" href="#/novedades?ver=urgentes"><b>${urgentes.length}</b><span>${urgentes.length === 1 ? "Urgente" : "Urgentes"}</span></a>
    </div>
    <div class="fila entre" id="sec-leer"><h2>Entrega de turno: por leer (${sinLeer.length})</h2>
      ${sinLeer.length ? `<button class="btn sec chico" id="leer-todo">Marcar todo como leído</button>` : ""}</div>
    ${sinLeer.length ? sinLeer.map((n) => tarjetaNovedad(n, true)).join("") : `<p class="vacio">Estás al día. No hay novedades ni seguimientos nuevos de los últimos 3 días.</p>`}
    ${alMenos("jefe_servicio") && urgentesLeidas.length ? `<h2>Urgentes abiertas</h2>${urgentesLeidas.map((n) => tarjetaNovedad(n)).join("")}` : ""}
    <h2 id="sec-tareas">Mis tareas (${mias.length})</h2>
    ${mias.length ? mias.map(tarjetaTarea).join("") : `<p class="vacio">No tienes tareas pendientes.</p>`}
    ${S.misAreas.length || todoElHotel() ? `<h2>${todoElHotel() ? "Tareas sin asignar" : "Bandeja de " + esc(areasTexto(S.misAreas))} (${bandeja.length})</h2>
      ${bandeja.length ? bandeja.map(tarjetaTarea).join("") : `<p class="vacio">No hay tareas esperando.</p>`}` : ""}`;

  app.querySelectorAll("[data-ir]").forEach((b) => b.addEventListener("click", () =>
    document.getElementById(b.dataset.ir).scrollIntoView({ behavior: "smooth", block: "start" })));
  alClic("#aviso-nuevo", () => abrirAviso(null, vInicio));
  app.querySelectorAll("[data-aviso]").forEach((b) => b.addEventListener("click", () =>
    abrirAviso(avisosTodos.find((a) => a.id === b.dataset.aviso), vInicio)));
  alClic("#leer-todo", async () => {
    await marcarLeidas(sinLeer.map((n) => n.id));
    aviso("Listo, todo leído.");
    vInicio();
  });
}

// ===== Novedades =====
// Fichas de arriba: cada una es una vista lista para usar. "Más filtros" afina dentro de ella.
// Esperan respuesta: abiertas sin ningún seguimiento. En seguimiento: alguien ya la está moviendo.
const inicioDeHoy = () => new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
const VISTAS = {
  espera: { nombre: "Esperan respuesta", aplicar: (c) => c.eq("estado", "abierta").eq("seguimientos", 0) },
  curso: { nombre: "En seguimiento", aplicar: (c) => c.in("estado", ["abierta", "seguimiento"]).or("estado.eq.seguimiento,seguimientos.gt.0") },
  cerradas: { nombre: "Cerradas hoy", aplicar: (c) => c.eq("estado", "cerrada").gte("mov_en", inicioDeHoy()) },
  // Las cerradas salen solas de aquí (si alguien la reabre, vuelve); no hace falta dejar de seguirlas
  sigo: { nombre: "Las que sigo", aplicar: (c) => c.in("id", S.sigo?.length ? S.sigo.slice(0, 150) : ["00000000-0000-0000-0000-000000000000"]).in("estado", ["abierta", "seguimiento"]) },
  urgentes: { nombre: "Urgentes", aplicar: (c) => c.in("estado", ["abierta", "seguimiento"]).in("urgencia", URGENTE) },
  area: { nombre: "Mi área", aplicar: (c) => c.in("estado", ["abierta", "seguimiento"]).overlaps("para_areas", S.misAreas), solo: () => !!S.misAreas.length && !todoElHotel() },
  todas: { nombre: "Todas", aplicar: (c) => c },
};
// Igual que soloVisibles(), pero en la consulta, para que los conteos salgan bien
const deEsteHotel = (c) => c.or(`hotel_id.eq.${S.hotel.id},compartida_grupo.eq.true`);
function diaDe(ts) {
  const d = new Date(ts), hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dias = Math.round((hoy - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  if (dias === 0) return "Hoy";
  if (dias === 1) return "Ayer";
  return new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "short" }).format(d);
}

async function vNovedades(_, params) {
  VISTAS.area.nombre = S.misAreas.length > 1 ? "Mis áreas" : "Mi área";
  const vistas = Object.entries(VISTAS).filter(([, v]) => !v.solo || v.solo());
  const f = {
    ver: VISTAS[params.get("ver")] ? params.get("ver") : params.get("ver") === "abiertas" ? "curso" : "espera", tipo: params.get("tipo") ?? "", area: params.get("area") ?? "",
    estado: params.get("estado") ?? "", texto: params.get("texto") ?? "", n: Number(params.get("n") ?? 50),
  };
  S.sigo = await misSeguidas().catch(() => S.sigo ?? []);
  let c = VISTAS[f.ver].aplicar(deEsteHotel(visibles(sb.from("novedades").select(SEL_NOV, { count: "exact" }))))
    .order("mov_en", { ascending: false }).limit(f.n);
  if (f.estado) c = c.eq("estado", f.estado);
  if (f.tipo) c = c.eq("tipo_id", f.tipo);
  if (f.area) c = c.contains("para_areas", [f.area]);
  if (f.texto) {
    // También busca en los seguimientos
    const t = f.texto.replace(/[%,()*]/g, " ").trim();
    const enComs = t ? await q(sb.from("comentarios").select("novedad_id").not("novedad_id", "is", null).ilike("texto", `%${t}%`).limit(200)).catch(() => []) : [];
    const ids = [...new Set(enComs.map((x) => x.novedad_id))];
    c = c.or(`descripcion.ilike.*${t}*,lugar.ilike.*${t}*${ids.length ? `,id.in.(${ids.join(",")})` : ""}`);
  }
  const [{ data: todas, count }, ...conteos] = await Promise.all([q(c),
    ...vistas.map(([, v]) => q(v.aplicar(deEsteHotel(visibles(sb.from("novedades").select("id", { count: "exact", head: true }))))).then((r) => r.count ?? 0))]);
  const novs = soloVisibles(todas);
  const pendientes = novedadesPendientes();
  const opt = (v, txt, sel) => `<option value="${esc(v)}" ${v === sel ? "selected" : ""}>${esc(txt)}</option>`;
  const finos = [f.tipo, f.area, f.estado].filter(Boolean).length;
  let dia = "";
  const lista = novs.map((n) => {
    const d = diaDe(n.mov_en ?? n.creado_en), cab = d !== dia ? `<h3 class="dia">${esc(d)}</h3>` : "";
    dia = d;
    // En "Las que sigo", cada una se deja de seguir desde la lista, sin abrirla
    return cab + (f.ver === "sigo" ? `<div class="sigo-fila">${tarjetaNovedad(n)}<button type="button" class="dejar" data-dejar="${n.id}">Dejar de seguir</button></div>` : tarjetaNovedad(n));
  }).join("");

  app.innerHTML = `<h1>Novedades</h1>
    <form id="filtros">
      <input type="search" name="texto" class="buscar" placeholder="Buscar: 305, aire, cargador…" value="${esc(f.texto)}" aria-label="Buscar">
      <div class="fichas" role="group" aria-label="Ver">
        ${vistas.map(([k, v], i) => `<button type="button" class="ficha ${k === f.ver ? "activa" : ""}" data-ver="${k}" aria-pressed="${k === f.ver}">${v.nombre}${k !== "todas" ? ` · ${conteos[i]}` : ""}</button>`).join("")}
      </div>
      <details class="mas-filtros" ${finos ? "open" : ""}><summary>Más filtros${finos ? ` (${finos})` : ""}</summary>
        <div class="filtros">
          <select name="tipo" aria-label="Tipo">${opt("", "Todos los tipos", f.tipo)}${S.tipos.map((t) => opt(t.id, t.nombre, f.tipo)).join("")}</select>
          <select name="area" aria-label="Área">${opt("", "Todas las áreas", f.area)}${S.areas.map((a) => opt(a.id, a.nombre, f.area)).join("")}</select>
          <select name="estado" aria-label="Estado">${opt("", "Cualquier estado", f.estado)}${Object.entries(EST_N).map(([k, v]) => opt(k, v, f.estado)).join("")}</select>
          ${finos ? `<a class="btn sec chico" href="#/novedades?ver=${f.ver}">Quitar filtros</a>` : ""}
        </div>
      </details>
    </form>
    ${pendientes.length ? `<h3 class="dia">Por enviar</h3>${pendientes.map((n) => tarjetaNovedad(n)).join("")}` : ""}
    ${novs.length ? lista : pendientes.length ? "" : `<p class="vacio">No hay novedades aquí.</p>`}
    ${count > todas.length ? `<div class="acciones"><button class="btn sec ancho" id="mas">Ver más (${count - todas.length})</button></div>` : ""}`;

  const form = document.getElementById("filtros");
  const aplicar = (extra = {}) => {
    const p = new URLSearchParams({ ver: f.ver });
    for (const [k, v] of new FormData(form)) if (v) p.set(k, v);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    ir("novedades?" + p);
  };
  form.querySelectorAll("select").forEach((s) => s.addEventListener("change", () => aplicar()));
  form.querySelectorAll("[data-ver]").forEach((b) => b.addEventListener("click", () => aplicar({ ver: b.dataset.ver })));
  form.addEventListener("submit", (e) => { e.preventDefault(); aplicar(); });
  alClic("#mas", () => aplicar({ n: f.n + 50 }));
  alClic("[data-dejar]", async (b) => {
    await q(sb.from("novedad_seguidas").upsert({ novedad_id: b.dataset.dejar, perfil_id: S.user.id, sigue: false }, { onConflict: "novedad_id,perfil_id" }));
    b.closest(".sigo-fila").remove();
    S.sigo = (S.sigo ?? []).filter((x) => x !== b.dataset.dejar);
    aviso("Ya no la sigues.");
  });
}

// Nueva novedad en 2 pasos: qué pasó (tipo) y el detalle, con el lugar opcional.
// Urgencia y destino ya vienen puestos; se cambian en el último paso si hace falta.
async function vNuevaNovedad() {
  const activos = S.tipos.filter((t) => t.activo);
  const enGrupo = S.grupo.length > 1;

  app.innerHTML = `<form id="f-nov" class="pasos-form">
      <div class="pasos-cab">
        <button type="button" class="btn sec chico" id="atras">← Atrás</button>
        <span class="meta" id="paso-txt">Paso 1 de 2</span>
      </div>
      <div class="pasos" aria-hidden="true"><i class="on"></i><i></i></div>

      <section data-paso="1">
        <h1>¿Qué pasó?</h1>
        <div class="grid-tipos">${activos.map((t) => `<label class="tipo-b" style="--tipo:${esc(t.color)}">
          <input type="radio" name="tipo" value="${t.id}" required>${iconoTipo(t.nombre)}<span>${esc(t.nombre)}</span></label>`).join("")}</div>
      </section>

      <section data-paso="2" hidden>
        <h1>Cuéntalo</h1>
        <div class="resumen-nov" id="resumen"></div>
        <label for="lugar">Habitación o lugar <span class="ayuda">(opcional)</span></label>
        <input id="lugar" name="lugar" type="text" maxlength="80" placeholder="Ej: 204, piscina, cocina">
        <label for="descripcion">¿Qué pasó? <span class="ayuda">(puedes dictar con el micrófono del teclado)</span></label>
        <textarea id="descripcion" name="descripcion" required maxlength="4000"></textarea>
        <p class="nota-datos">Del huésped anota solo lo necesario. Cédula o teléfono, únicamente si hacen falta para resolver.</p>
        <label>Fotos <span class="ayuda">(opcional, hasta ${MAX_FOTOS})</span></label>
        <div id="fotos-nov"></div>
        <p class="nota-datos nota-foto">No fotografíes documentos ni la cara del huésped.</p>
        <label>Urgencia</label>
        <div class="opciones" role="radiogroup">${Object.entries(URG).map(([k, v]) => `<label><input type="radio" name="urgencia" value="${k}"><span>${v}</span></label>`).join("")}</div>
        <label>¿Quién debe enterarse? <span class="ayuda">(puedes tocar varias)</span></label>
        <div class="opciones" id="destino">
          <label><input type="checkbox" name="todos" checked><span>Todo el hotel</span></label>
          ${S.areas.filter((a) => a.activa).map((a) => `<label><input type="checkbox" name="areas" value="${a.id}"><span>${esc(a.nombre)}</span></label>`).join("")}
        </div>
        <button type="button" class="enlace" id="a-persona">Enviar solo a una persona</button>
        <div id="para-persona" hidden><label for="persona">Persona</label>
          <select id="persona" name="persona"><option value="">Nadie en particular</option>${S.personas.filter((p) => p.activa).map((p) => `<option value="${p.id}">${esc(p.nombre)}${p.area_id ? " · " + esc(areaDe(p.area_id)) : ""}</option>`).join("")}</select></div>
        ${enGrupo ? `<label class="check"><input type="checkbox" name="grupo"> Compartir con ${esc(S.grupo.filter((h) => h.id !== S.hotel.id).map((h) => h.nombre).join(", "))}</label>` : ""}
        <div class="acciones"><button class="btn ancho" type="submit">Guardar novedad</button></div>
      </section>
    </form>`;
  const f = document.getElementById("f-nov");
  const selFotos = selectorFotos(document.getElementById("fotos-nov"));
  let paso = 1;
  const mostrar = (n) => {
    paso = n;
    f.querySelectorAll("[data-paso]").forEach((s) => (s.hidden = Number(s.dataset.paso) !== n));
    f.querySelectorAll(".pasos i").forEach((b, i) => b.classList.toggle("on", i < n));
    document.getElementById("paso-txt").textContent = `Paso ${n} de 2`;
    document.getElementById("atras").textContent = n === 1 ? "Cancelar" : "← Atrás";
    if (n === 2) {
      const t = activos.find((x) => x.id === f.tipo.value);
      const r = document.getElementById("resumen");
      r.style.setProperty("--tipo", t?.color ?? "");
      r.innerHTML = `${iconoTipo(t?.nombre)}<div><strong>${esc(t?.nombre ?? "")}</strong></div>
        <button type="button" class="btn sec chico" data-volver="1">Cambiar</button>`;
      document.querySelector("[data-volver]").addEventListener("click", () => mostrar(1));
      f.descripcion.focus();
    }
    window.scrollTo(0, 0);
  };
  document.getElementById("atras").addEventListener("click", () => (paso === 1 ? ir("inicio") : mostrar(paso - 1)));
  f.querySelectorAll("input[name=tipo]").forEach((r) => r.addEventListener("change", () => {
    const t = activos.find((x) => x.id === r.value);
    const u = f.querySelector(`input[name=urgencia][value=${t?.urgencia_defecto ?? "media"}]`);
    if (u) u.checked = true;
    mostrar(2);
  }));
  // "Todo el hotel" y las áreas se excluyen: marcar un área quita "Todo el hotel" y al quitar todas vuelve
  const cajasArea = [...f.querySelectorAll("input[name=areas]")];
  const marcarAreas = (ids) => { cajasArea.forEach((c) => (c.checked = ids.includes(c.value))); f.todos.checked = !ids.length; };
  cajasArea.forEach((c) => c.addEventListener("change", () => (f.todos.checked = !cajasArea.some((x) => x.checked))));
  f.todos.addEventListener("change", () => marcarAreas([]));
  document.getElementById("a-persona").addEventListener("click", (e) => {
    e.target.hidden = true;
    document.getElementById("para-persona").hidden = false;
    f.persona.focus();
  });
  f.persona.addEventListener("change", () => document.getElementById("destino").classList.toggle("apagado", !!f.persona.value));
  alEnviar(f, async (d) => {
    const desc = String(d.get("descripcion")).trim();
    if (!d.get("tipo")) { mostrar(1); throw new Error("Elige qué pasó."); }
    if (!desc) throw new Error("Escribe qué pasó.");
    const persona = d.get("persona") || null;
    const areas = persona ? [] : d.getAll("areas");
    const turno = turnoActual(S.area ?? areas[0] ?? null);
    const fila = {
      id: uuid(), hotel_id: S.hotel.id, autor_id: S.user.id, tipo_id: d.get("tipo"), urgencia: d.get("urgencia"),
      para_area_id: areas[0] ?? null, para_areas: areas.length ? areas : null, para_perfil_id: persona,
      lugar: String(d.get("lugar") ?? "").trim() || null, descripcion: desc, compartida_grupo: d.get("grupo") === "on",
      turno_id: turno?.id ?? null,
    };
    const r = await enviarOGuardar({ tipo: "novedad", datos: fila, resumen: desc.slice(0, 120) });
    const fotosPend = await guardarFotos(selFotos, { hotel_id: fila.hotel_id, novedad_id: fila.id }).catch((err) => { aviso(err.message, true); return false; });
    aviso(r.pendiente ? "Sin señal: la novedad quedó guardada en este celular y se enviará sola."
      : fotosPend ? "Novedad guardada. Las fotos se enviarán solas cuando haya señal." : "Novedad guardada.");
    ir("novedad/" + fila.id);
  });
}

// ===== Historial de cada novedad y tarea =====
// Junta lo que guarda el registro de actividad (creación y cambios) con los comentarios, en orden.
// Lo ve todo el que ve esa novedad o tarea (migración 020); si el registro no responde, quedan los comentarios.
async function registroDe(tabla, id) {
  try { return await q(sb.from("log_auditoria").select("en, perfil_id, accion, antes, despues").eq("tabla", tabla).eq("registro_id", id).order("en")); }
  catch { return []; }
}
const quienHizo = (id) => (id ? (S.personas.find((p) => p.id === id)?.nombre ?? "Alguien") : "Sistema");
const limiteTexto = (v) => (v ? fmtFecha.format(new Date(v)) : "sin fecha");

// Cada fila del registro se vuelve uno o varios renglones: { q: qué pasó, est: cambio de estado, ok: terminó, texto: nota }
function cambiosTarea(r) {
  const d = r.despues ?? {}, a = r.antes ?? {};
  if (r.accion === "INSERT") {
    const para = d.asignada_a ? "para " + quienHizo(d.asignada_a) : d.siguiente_turno ? "para el siguiente turno" : d.area_id ? "para la bandeja de " + areaDe(d.area_id) : "";
    return [{ q: "Creada por " + quienHizo(r.perfil_id), extra: [para, d.fecha_limite ? "vence " + limiteTexto(d.fecha_limite) : ""].filter(Boolean).join(" · ") }];
  }
  if (r.accion !== "UPDATE") return [];
  const c = [], cambio = (k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(d[k] ?? null);
  if (cambio("asignada_a")) c.push({ q: !d.asignada_a ? "Quedó sin asignar" : d.asignada_a === r.perfil_id && !a.asignada_a ? "La tomó " + quienHizo(d.asignada_a) : "Asignada a " + quienHizo(d.asignada_a), est: true });
  else if (cambio("area_id")) c.push({ q: `Área: ${areaDe(a.area_id)} → ${areaDe(d.area_id)}` });
  if (cambio("siguiente_turno") && d.siguiente_turno) c.push({ q: "Pasó al siguiente turno" });
  if (cambio("estado")) c.push({ q: `${EST_T[a.estado] ?? a.estado} → ${EST_T[d.estado] ?? d.estado}`, est: true, ok: d.estado === "hecha", texto: d.estado === "hecha" ? d.nota_cierre : null });
  if (cambio("urgencia")) c.push({ q: `Urgencia: ${URG[a.urgencia]} → ${URG[d.urgencia]}` });
  if (cambio("fecha_limite")) c.push({ q: `Fecha límite: ${limiteTexto(a.fecha_limite)} → ${limiteTexto(d.fecha_limite)}` });
  if (cambio("titulo")) c.push({ q: "Cambió el título", texto: d.titulo });
  if (cambio("descripcion")) c.push({ q: "Cambió el detalle" });
  return c;
}
function cambiosNovedad(r) {
  const d = r.despues ?? {}, a = r.antes ?? {};
  if (r.accion === "INSERT") return [{ q: "Escrita por " + quienHizo(r.perfil_id), extra: paraTexto(d) }];
  if (r.accion !== "UPDATE") return [];
  const c = [], cambio = (k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(d[k] ?? null);
  if (cambio("estado")) c.push(d.estado === "anulada" ? { q: "Anulada", est: true, texto: d.motivo_anulacion }
    : { q: `${EST_N[a.estado] ?? a.estado} → ${EST_N[d.estado] ?? d.estado}`, est: true, ok: d.estado === "cerrada" });
  if (cambio("urgencia")) c.push({ q: `Urgencia: ${URG[a.urgencia]} → ${URG[d.urgencia]}` });
  if (["para_areas", "para_area_id", "para_perfil_id"].some(cambio)) c.push({ q: "Ahora es " + paraTexto(d).toLowerCase() });
  if (cambio("tipo_id")) c.push({ q: "Cambió el tipo" });
  if (cambio("lugar")) c.push({ q: "Lugar: " + (d.lugar || "sin lugar") });
  if (cambio("descripcion")) c.push({ q: "Cambió el texto" });
  return c;
}

// creacion: el renglón de "creada/escrita" armado con la propia fila, por si el registro no lo trae
function historialHtml(registro, coms, convertir, creacion) {
  const ev = registro.flatMap((r) => convertir(r).map((x) => ({ ...x, en: r.en, por: r.accion === "INSERT" ? "" : quienHizo(r.perfil_id) })));
  if (!registro.some((r) => r.accion === "INSERT")) ev.unshift(creacion);
  for (const c of coms) ev.push({ q: (c.autor?.nombre ?? "Alguien") + " comentó", en: c.creado_en, pendiente: c.pendiente, com: c });
  ev.sort((x, y) => (!!x.pendiente - !!y.pendiente) || (new Date(x.en) - new Date(y.en)));
  return `<div class="linea">${ev.map((e) => `<div class="ev ${e.ok ? "ok" : e.est ? "est" : ""}">
      <div class="q">${esc(e.q)}</div>
      <div class="meta">${e.pendiente ? `<span class="chip pend-chip">Pendiente de enviar</span>` : fmtFecha.format(new Date(e.en))}${e.por ? " · " + esc(e.por) : ""}${e.extra ? " · " + esc(e.extra) : ""}</div>
      ${e.com ? `<div class="com">${e.com.texto ? `<div class="desc">${esc(e.com.texto)}</div>` : ""}${fotosHtml(e.com.fotos ?? [], true)}</div>` : e.texto ? `<div class="com"><div class="desc">${esc(e.texto)}</div></div>` : ""}
    </div>`).join("")}</div>`;
}

// Barra de pasos con el estado actual (Pendiente → En curso → Hecha; Abierta → En seguimiento → Cerrada)
function pasosEstado(pasos, nombres, actual) {
  const i = pasos.indexOf(actual);
  if (i < 0) return "";
  return `<div class="estados" role="img" aria-label="Estado: ${esc(nombres[actual])}">${pasos.map((p, j) => `<div class="${j <= i ? "on" : ""}"><i></i>${esc(nombres[p])}</div>`).join("")}</div>`;
}

// Seguimiento de una novedad como conversación: cada comentario es una burbuja; los cambios
// (estado, urgencia, a quién va) son rayitas en medio. Una línea marca lo nuevo desde mi última visita.
function conversacionHtml(registro, coms, desde) {
  const ev = registro.filter((r) => r.accion === "UPDATE")
    .flatMap((r) => cambiosNovedad(r).map((x) => ({ ...x, en: r.en, por: r.perfil_id,
      hizo: x.est && r.antes?.estado !== r.despues?.estado ? ESTADO_HIZO[r.despues?.estado] : null })));
  for (const c of coms) ev.push({ com: c, en: c.creado_en, por: c.autor_id, pendiente: c.pendiente });
  ev.sort((x, y) => (!!x.pendiente - !!y.pendiente) || (new Date(x.en) - new Date(y.en)));
  if (!ev.length) return `<p class="vacio chico">Nadie ha hecho seguimiento todavía.</p>`;
  const iNuevo = desde ? ev.findIndex((e) => !e.pendiente && e.por !== S.user.id && new Date(e.en) > new Date(desde)) : -1;
  return `<div class="conversa">${ev.map((e, i) => {
    const raya = i === iNuevo ? `<div class="raya nuevo">Nuevo desde tu última visita</div>` : "";
    const quien = e.por === S.user.id ? "Tú" : quienHizo(e.por);
    if (!e.com) return raya + `<div class="raya ${e.ok ? "ok" : ""}">${esc(e.hizo ? `${quien} ${e.hizo}` : `${quien} · ${e.q}`)} · ${fecha(e.en)}${e.texto ? `<br>${esc(e.texto)}` : ""}</div>`;
    const yo = e.por === S.user.id;
    return raya + `<div class="burbuja ${yo ? "yo" : ""}"><small>${yo ? "Tú" : esc(e.com.autor?.nombre ?? nombreDe(e.por))} · ${e.pendiente ? `<span class="chip pend-chip">Pendiente de enviar</span>` : fecha(e.en)}</small>
      ${e.com.texto ? `<div class="desc">${esc(e.com.texto)}</div>` : ""}${fotosHtml(e.com.fotos ?? [], true)}</div>`;
  }).join("")}</div>`;
}

async function vNovedad([id]) {
  // Una novedad escrita sin señal se muestra desde este celular hasta que se envíe
  const local = novedadesPendientes().find((x) => x.id === id);
  const [n, comsServidor, lecturas, tareas, fotosServidor, registro, seguida] = local ? [local, [], [], [], [], [], null] : await Promise.all([
    q(sb.from("novedades").select(SEL_NOV + ", turno:turnos(nombre)").eq("id", id).maybeSingle()),
    q(sb.from("comentarios").select("*, autor:perfiles(nombre)").eq("novedad_id", id).order("creado_en")),
    q(sb.from("novedad_lecturas").select("perfil_id, leido_en, perfil:perfiles(nombre)").eq("novedad_id", id).order("leido_en")),
    q(sb.from("tareas").select(SEL_TAR).eq("novedad_id", id)),
    q(sb.from("fotos").select("id, ruta, comentario_id, borrada_en").eq("novedad_id", id).order("creado_en")),
    registroDe("novedades", id),
    q(sb.from("novedad_seguidas").select("sigue").eq("novedad_id", id).eq("perfil_id", S.user.id).maybeSingle()).catch(() => null),
  ]);
  if (!n) throw new Error("Esta novedad no existe o no tienes acceso a ella.");
  const fotos = [...fotosServidor, ...fotosPendientes("novedad_id", id)];
  const coms = [...comsServidor, ...comentariosPendientes("novedad_id", id)]
    .map((c) => ({ ...c, fotos: fotos.filter((f) => f.comentario_id === c.id) }));
  // La última vez que la abrí marca dónde empieza lo nuevo; luego se guarda esta lectura
  const miLectura = lecturas.find((l) => l.perfil_id === S.user.id)?.leido_en ?? null;
  if (!local) marcarLeidas([id]).catch(() => {});
  const propia = n.hotel_id === S.hotel.id;
  const puedeEditar = !local && propia && (n.autor_id === S.user.id || alMenos("jefe_servicio"));
  // El operador cambia el estado de lo que le toca: sus áreas, lo dirigido a él y lo de todo el hotel
  const areasNov = n.para_areas?.length ? n.para_areas : n.para_area_id ? [n.para_area_id] : [];
  const meToca = n.para_perfil_id === S.user.id || areasNov.some(esMia) || (!areasNov.length && !n.para_perfil_id);
  const puedeEstado = puedeEditar || (!local && propia && meToca);
  const color = n.tipo?.color ?? "#6b7280";
  const tareasAbiertas = tareas.filter((t) => ["pendiente", "en_curso"].includes(t.estado)).length;
  const sigo = seguida ? seguida.sigue : false;
  const viva = n.estado !== "anulada";
  const puedeResolver = puedeEstado && n.estado !== "cerrada" && !tareasAbiertas;
  const puedeAyuda = puedeEstado && n.estado !== "cerrada";

  app.innerHTML = `<div class="fila entre"><a href="#/novedades">← Novedades</a>
      ${local ? "" : `<button type="button" class="chip seguir ${sigo ? "on" : ""}" id="seguir" aria-pressed="${sigo}">${sigo ? "Siguiendo ✓" : "Seguir"}</button>`}</div>
    <div class="tarjeta borde-tipo ${n.estado === "anulada" ? "anulada" : ""}" style="--tipo:${esc(color)};margin-top:10px">
      <div class="fila"><span class="chip tipo">${esc(n.tipo?.nombre ?? "")}</span><span class="chip u-${n.urgencia}">${URG[n.urgencia]}</span>
        ${local ? `<span class="chip pend-chip">Pendiente de enviar</span>` : n.estado === "anulada" ? `<span class="chip estado">${EST_N[n.estado]}</span>` : ""}
        ${!propia ? `<span class="chip grupo">${esc(hotelDe(n.hotel_id))}</span>` : n.compartida_grupo ? `<span class="chip grupo">Compartida con el grupo</span>` : ""}</div>
      ${pasosEstado(["abierta", "seguimiento", "cerrada"], EST_N, local ? "" : n.estado)}
      <p class="desc" style="font-size:1.05rem">${esc(n.descripcion)}</p>
      ${fotosHtml(fotos.filter((f) => !f.comentario_id))}
      <div class="meta">${esc(n.autor?.nombre ?? "")} · ${fmtFecha.format(new Date(n.creado_en))}${n.turno ? " · turno " + esc(n.turno.nombre) : ""}</div>
      <div class="meta">${esc(paraTexto(n))}${n.lugar ? " · " + esc(n.lugar) : ""}</div>
      ${n.estado === "anulada" ? `<p class="error-txt">Anulada: ${esc(n.motivo_anulacion)}</p>` : ""}
    </div>
    ${puedeEstado && viva ? `<div class="acciones">
      ${n.estado !== "seguimiento" && n.estado !== "cerrada" ? `<button class="btn sec chico" data-estado="seguimiento">En seguimiento</button>` : ""}
      ${n.estado === "cerrada" ? `<button class="btn sec chico" data-estado="abierta">Reabrir</button>`
        : !tareasAbiertas ? `<button class="btn sec chico" data-estado="cerrada">Cerrar</button>` : ""}
      ${puedeEditar ? `<a class="btn sec chico" href="#/nueva-tarea?novedad=${n.id}">Convertir en tarea</a>
      <button class="btn peligro chico" id="anular">Anular</button>` : ""}</div>
      ${tareasAbiertas && n.estado !== "cerrada" ? `<p class="ayuda">No se puede cerrar todavía: tiene ${tareasAbiertas} ${tareasAbiertas === 1 ? "tarea abierta" : "tareas abiertas"}. Se cerrará sola cuando se terminen.</p>` : ""}` : ""}
    ${tareas.length ? `<h2>Tareas creadas desde esta novedad</h2>${tareas.map(tarjetaTarea).join("")}` : ""}
    ${local ? `<p class="ayuda">Guardada en este celular. Se enviará sola cuando vuelva la señal; después podrás cambiarle el estado o convertirla en tarea.</p>` : ""}
    <h2>Seguimiento${coms.length ? ` (${coms.length})` : ""}</h2>
    ${conversacionHtml(registro, coms, miLectura)}
    ${alMenos("jefe_servicio") && propia ? `<details class="leida-por"><summary>Leída por ${lecturas.length}</summary>
      <p class="meta">${lecturas.map((l) => `${esc(l.perfil?.nombre ?? "")} (${fecha(l.leido_en)})`).join(", ") || "Nadie todavía."}</p></details>` : ""}
    ${viva ? `<div class="escribir-caja">
      ${local ? "" : `<div class="rapidos" role="group" aria-label="Respuestas rápidas">
        <button type="button" class="rapido" id="r-igual">Sigue igual</button>
        ${puedeResolver ? `<button type="button" class="rapido" id="r-resuelto">Ya se resolvió</button>` : ""}
        ${puedeAyuda ? `<button type="button" class="rapido" id="r-ayuda">Necesito ayuda</button>` : ""}</div>`}
      <form id="f-com" class="escribir"><label for="texto" class="oculto">Escribe un seguimiento</label>
        <textarea id="texto" name="texto" maxlength="2000" rows="1" placeholder="Escribe aquí…"></textarea>
        <div id="fotos-com"></div><button class="btn" type="submit">Enviar</button></form>
      </div>` : ""}`;

  alClic("[data-estado]", async (b) => {
    await q(sb.from("novedades").update({ estado: b.dataset.estado }).eq("id", id));
    aviso("Estado actualizado."); vNovedad([id]);
  });
  alClic("#anular", async () => {
    const motivo = await confirmar("La novedad quedará tachada pero visible en el registro. No se puede deshacer.", { boton: "Anular", peligro: true, pedir: "Motivo" });
    if (!motivo) return;
    await q(sb.from("novedades").update({ estado: "anulada", motivo_anulacion: motivo }).eq("id", id));
    aviso("Novedad anulada."); vNovedad([id]);
  });
  alClic("#seguir", async () => {
    await q(sb.from("novedad_seguidas").upsert({ novedad_id: id, perfil_id: S.user.id, sigue: !sigo }, { onConflict: "novedad_id,perfil_id" }));
    aviso(sigo ? "Ya no la sigues." : "La sigues: sus movimientos te llegarán a Por leer."); vNovedad([id]);
  });
  // Un seguimiento escrito (o rápido). Sin señal queda guardado y se envía solo.
  const comentar = async (texto, { seguimiento = puedeEstado && n.estado === "abierta", sel = null } = {}) => {
    const comId = uuid();
    const r = await enviarOGuardar({ tipo: "comentario", resumen: texto.slice(0, 120) || "Foto", datos: { id: comId, novedad_id: id, texto, seguimiento } });
    const fotosPend = sel ? await guardarFotos(sel, { hotel_id: n.hotel_id, novedad_id: id, comentario_id: comId }).catch((err) => { aviso(err.message, true); return false; }) : false;
    if (r.pendiente || fotosPend) aviso("Sin señal: quedó guardado en este celular y se enviará solo.");
    return r;
  };
  alClic("#r-igual", async () => { await comentar("Sigue igual."); vNovedad([id]); });
  alClic("#r-resuelto", async () => {
    const nota = await confirmar("Se cerrará la novedad. Cuenta en pocas palabras qué se hizo.", { boton: "Cerrar novedad", pedir: "¿Qué se hizo?" });
    if (!nota) return;
    const r = await comentar("Resuelto: " + nota, { seguimiento: false });
    if (r.pendiente) throw new Error("Sin señal: la nota quedó guardada, pero para cerrarla hace falta señal.");
    await q(sb.from("novedades").update({ estado: "cerrada" }).eq("id", id));
    aviso("Novedad cerrada."); vNovedad([id]);
  });
  alClic("#r-ayuda", async () => {
    const que = await confirmar(URGENTE.includes(n.urgencia) ? "Quedará anotado en el seguimiento para que el equipo lo vea."
      : "La novedad subirá a urgencia Alta y quedará anotado en el seguimiento.", { boton: "Pedir ayuda", pedir: "¿Qué necesitas?" });
    if (!que) return;
    const r = await comentar("Necesito ayuda: " + que);
    if (!URGENTE.includes(n.urgencia)) {
      if (r.pendiente) throw new Error("Sin señal: el pedido quedó guardado, pero la urgencia se sube cuando haya señal.");
      await q(sb.from("novedades").update({ urgencia: "alta" }).eq("id", id));
    }
    aviso("Listo, pediste ayuda."); vNovedad([id]);
  });
  cargarFotos();
  const fc = document.getElementById("f-com");
  const selCom = fc && selectorFotos(document.getElementById("fotos-com"), { chico: true });
  if (fc) {
    // El cuadro crece con el texto, hasta unas 6 líneas
    const crecer = () => { fc.texto.style.height = "auto"; fc.texto.style.height = Math.min(fc.texto.scrollHeight, 160) + "px"; };
    fc.texto.addEventListener("input", crecer);
    alEnviar(fc, async (d) => {
      const texto = String(d.get("texto")).trim();
      if (!texto && !selCom.fotos.length) { fc.texto.focus(); return; }
      await comentar(texto, { sel: selCom });
      vNovedad([id]);
    });
  }
}

// ===== Tareas =====
async function vTareas(_, params) {
  const tab = params.get("ver") ?? "mias";
  const estado = params.get("estado") ?? "activas";
  let c = visibles(sb.from("tareas").select(SEL_TAR)).order("creado_en", { ascending: false }).limit(100);
  if (tab === "mias") c = c.eq("asignada_a", S.user.id);
  else if (tab === "area") c = S.misAreas.length && !todoElHotel() ? c.in("area_id", S.misAreas) : c.eq("hotel_id", S.hotel.id).is("asignada_a", null);
  else if (tab === "creadas") c = c.eq("creado_por", S.user.id);
  if (estado === "activas") c = c.in("estado", ["pendiente", "en_curso"]);
  else if (estado !== "todas") c = c.eq("estado", estado);
  const tareas = soloVisibles(await q(c));
  tareas.sort((a, b) => (vencida(b) - vencida(a)) || ((a.fecha_limite ?? "9") < (b.fecha_limite ?? "9") ? -1 : 1));

  const pest = [["mias", "Mías"], ["area", todoElHotel() || !S.misAreas.length ? "Sin asignar" : S.misAreas.length > 1 ? "Mis áreas" : areaDe(S.misAreas[0])], ["creadas", "Creadas por mí"], ...(alMenos("jefe_servicio") ? [["todas", "Todas"]] : [])];
  const enlace = (v, e) => `#/tareas?ver=${v}&estado=${e}`;
  app.innerHTML = `<div class="fila entre"><h1>Tareas</h1><a class="btn chico" href="#/nueva-tarea">+ Tarea</a></div>
    <nav class="pestanas">${pest.map(([k, v]) => `<a href="${enlace(k, estado)}" class="${k === tab ? "activo" : ""}">${esc(v)}</a>`).join("")}</nav>
    <div class="filtros"><select id="estado" aria-label="Estado">
      ${[["activas", "Pendientes y en curso"], ["todas", "Todas"], ...Object.entries(EST_T)].map(([k, v]) => `<option value="${k}" ${k === estado ? "selected" : ""}>${v}</option>`).join("")}
    </select></div>
    ${tareas.length ? tareas.map(tarjetaTarea).join("") : `<p class="vacio">No hay tareas aquí.</p>`}`;
  document.getElementById("estado").addEventListener("change", (e) => (location.hash = enlace(tab, e.target.value)));
}

async function vNuevaTarea(_, params) {
  const novId = params.get("novedad");
  const nov = novId ? await q(sb.from("novedades").select("id, descripcion, lugar, urgencia, para_area_id, para_areas, tipo:tipos_novedad(nombre)").eq("id", novId).maybeSingle()) : null;
  // Toda tarea va a un área. Cualquiera la manda a la bandeja de cualquier área del hotel.
  // Elegir a la persona es del jefe, líder o gerente de esa área; "Yo" solo en mis áreas. La base de datos aplica lo mismo (021).
  const areas = S.areas.filter((a) => a.activa);
  const areaInicial = nov?.para_areas?.[0] ?? nov?.para_area_id ?? S.area ?? S.misAreas.find((x) => areas.some((a) => a.id === x)) ?? areas[0]?.id;
  const delArea = (areaId) => S.personas.filter((p) => p.activa && (p.area_id === areaId || p.areas.includes(areaId)));

  app.innerHTML = `<h1>Nueva tarea</h1>
    ${nov ? `<p class="meta">Desde la novedad: ${esc(nov.tipo?.nombre ?? "")} · ${esc(nov.descripcion.slice(0, 90))}</p>` : ""}
    <form id="f-tar">
      <label for="titulo">¿Qué hay que hacer?</label>
      <input id="titulo" name="titulo" type="text" required maxlength="140" value="${esc(nov ? (nov.tipo?.nombre ?? "") + (nov.lugar ? " · " + nov.lugar : "") : "")}">
      <label for="area">¿Para qué área?</label>
      <select id="area" name="area">${areas.map((a) => `<option value="${a.id}" ${a.id === areaInicial ? "selected" : ""}>${esc(a.nombre)}${esMia(a.id) ? "" : " (otra área)"}</option>`).join("")}</select>
      <label>¿Quién la hace?</label>
      <div class="opciones" id="quien"></div>
      <div id="sel-persona" hidden><label for="persona">Persona</label><select id="persona" name="persona"></select></div>
      <label for="descripcion">Detalle <span class="ayuda">(opcional)</span></label>
      <textarea id="descripcion" name="descripcion" maxlength="4000" style="min-height:80px">${esc(nov?.descripcion ?? "")}</textarea>
      <label>Fotos <span class="ayuda">(opcional, hasta ${MAX_FOTOS})</span></label>
      <div id="fotos-tar"></div>
      <label>Urgencia</label>
      <div class="opciones">${Object.entries(URG).map(([k, v]) => `<label><input type="radio" name="urgencia" value="${k}" ${k === (nov?.urgencia ?? "media") ? "checked" : ""}><span>${v}</span></label>`).join("")}</div>
      <label for="limite">Fecha límite <span class="ayuda">(opcional)</span></label>
      <input id="limite" name="limite" type="datetime-local">
      ${S.grupo.length > 1 ? `<label class="check"><input type="checkbox" name="grupo"> Compartir con el grupo</label>` : ""}
      <div class="acciones"><button class="btn" type="submit">Crear tarea</button><a class="btn sec" href="${nov ? "#/novedad/" + nov.id : "#/tareas"}">Cancelar</a></div>
    </form>`;
  const f = document.getElementById("f-tar");
  const selFotos = selectorFotos(document.getElementById("fotos-tar"));
  // Las opciones de "¿Quién la hace?" dependen del área elegida
  const opcionesQuien = () => {
    const area = f.area.value, jefeArea = nivel(rolEnArea(area)) >= nivel("jefe_servicio");
    const gente = jefeArea ? delArea(area) : [];
    const ops = [["area", "Alguien del área la toma"], ...(rolEnArea(area) ? [["yo", "Yo"], ["siguiente", "Siguiente turno"]] : []), ...(gente.length ? [["persona", "Una persona"]] : [])];
    document.getElementById("quien").innerHTML = ops.map(([k, v], i) => `<label><input type="radio" name="a" value="${k}" ${i ? "" : "checked"}><span>${v}</span></label>`).join("");
    f.persona.innerHTML = gente.map((p) => `<option value="${p.id}">${esc(p.nombre)} · ${ROL[p.rol]}</option>`).join("");
    document.getElementById("sel-persona").hidden = true;
    f.querySelectorAll("input[name=a]").forEach((r) => r.addEventListener("change", () => (document.getElementById("sel-persona").hidden = f.a.value !== "persona")));
  };
  f.area.addEventListener("change", opcionesQuien);
  opcionesQuien();
  f.titulo.focus();
  alEnviar(f, async (d) => {
    const a = d.get("a");
    const persona = a === "persona" ? d.get("persona") : a === "yo" ? S.user.id : null;
    if (!d.get("area")) throw new Error("Elige el área de la tarea.");
    const fila = {
      hotel_id: S.hotel.id, creado_por: S.user.id, titulo: String(d.get("titulo")).trim(),
      descripcion: String(d.get("descripcion") ?? "").trim() || null,
      area_id: d.get("area"),
      asignada_a: persona, asignada_por: persona ? S.user.id : null, siguiente_turno: a === "siguiente",
      urgencia: d.get("urgencia"), fecha_limite: d.get("limite") ? new Date(d.get("limite")).toISOString() : null,
      novedad_id: nov?.id ?? null, compartida_grupo: d.get("grupo") === "on",
    };
    if (!fila.titulo) throw new Error("Escribe qué hay que hacer.");
    const t = await q(sb.from("tareas").insert(fila).select("id").single());
    const fotosPend = await guardarFotos(selFotos, { hotel_id: fila.hotel_id, tarea_id: t.id }).catch((err) => { aviso(err.message, true); return false; });
    aviso(fotosPend ? "Tarea creada. Las fotos se enviarán solas cuando haya señal." : "Tarea creada.");
    ir("tarea/" + t.id);
  });
}

async function vTarea([id]) {
  const [t, comsServidor, fotosServidor, registro] = await Promise.all([
    q(sb.from("tareas").select(SEL_TAR + ", novedad:novedades(id, descripcion)").eq("id", id).maybeSingle()),
    q(sb.from("comentarios").select("*, autor:perfiles(nombre)").eq("tarea_id", id).order("creado_en")),
    q(sb.from("fotos").select("id, ruta, comentario_id, de_cierre, borrada_en").eq("tarea_id", id).order("creado_en")),
    registroDe("tareas", id),
  ]);
  if (!t) throw new Error("Esta tarea no existe o no tienes acceso a ella.");
  const fotos = [...fotosServidor, ...fotosPendientes("tarea_id", id)];
  const coms = [...comsServidor, ...comentariosPendientes("tarea_id", id)]
    .map((c) => ({ ...c, fotos: fotos.filter((f) => f.comentario_id === c.id) }));
  const fotosCierre = fotos.filter((f) => f.de_cierre);
  const propia = t.hotel_id === S.hotel.id;
  // Asigna y cancela el jefe o líder del área de la tarea, o el gerente
  const jefe = propia && nivel(rolEnArea(t.area_id)) >= nivel("jefe_servicio");
  const mia = t.asignada_a === S.user.id;
  const abierta = ["pendiente", "en_curso"].includes(t.estado);
  const puedeTomar = propia && abierta && !t.asignada_a && (jefe || esMia(t.area_id));
  const puedeMover = propia && (jefe || mia || t.creado_por === S.user.id);
  const candidatos = S.personas.filter((p) => p.activa && (!t.area_id || p.area_id === t.area_id || p.areas.includes(t.area_id) || nivel(p.rol) >= nivel("gerente")));
  // Quien tiene la tarea la puede pasar a un compañero del área o devolverla a la bandeja, hasta 2 veces (021)
  const puedePasar = propia && mia && !jefe && abierta && (t.pases ?? 0) < 2;
  const companeros = candidatos.filter((p) => p.id !== S.user.id && (p.area_id === t.area_id || p.areas.includes(t.area_id)));

  app.innerHTML = `<p><a href="#/tareas">← Tareas</a></p>
    <div class="tarjeta">
      <div class="fila entre"><span class="titulo" style="font-size:1.1rem">${esc(t.titulo)}</span>${t.estado === "cancelada" ? `<span class="chip estado">${EST_T[t.estado]}</span>` : ""}</div>
      ${pasosEstado(["pendiente", "en_curso", "hecha"], EST_T, t.estado)}
      <div class="fila" style="margin-top:8px"><span class="chip u-${t.urgencia}">${URG[t.urgencia]}</span>${vencida(t) ? `<span class="chip vencida">Vencida</span>` : ""}
        ${!propia ? `<span class="chip grupo">${esc(hotelDe(t.hotel_id))}</span>` : ""}</div>
      ${t.descripcion ? `<p class="desc">${esc(t.descripcion)}</p>` : ""}
      ${fotosHtml(fotos.filter((f) => !f.comentario_id && !f.de_cierre))}
      <div class="meta">Asignada: <strong>${esc(asignadoTexto(t))}</strong>${t.asignada_por && t.asignada_por !== t.asignada_a ? " (por " + esc(nombreDe(t.asignada_por)) + ")" : ""}${t.pases ? ` · <strong>pasada ${t.pases} ${t.pases === 1 ? "vez" : "veces"}</strong>` : ""}</div>
      ${horasSinTomar(t) ? `<div class="meta"><span class="chip vencida">${sinTomarTexto(horasSinTomar(t))}</span></div>` : ""}
      <div class="meta">Creada por ${esc(t.creador?.nombre ?? "")} · ${fecha(t.creado_en)}${t.fecha_limite ? " · vence " + fmtFecha.format(new Date(t.fecha_limite)) : ""}</div>
      ${t.novedad ? `<div class="meta">Origen: <a href="#/novedad/${t.novedad.id}">${esc(t.novedad.descripcion.slice(0, 80))}</a></div>
        ${abierta ? `<div class="ayuda">Cuando se terminen todas las tareas de esa novedad, la novedad se cierra sola.</div>` : ""}` : ""}
      ${t.equipo_id ? `<div class="meta">Aparato: <a href="#/equipo/${t.equipo_id}">ver la ficha</a>${abierta && soyMant() ? " · al registrar el mantenimiento en la ficha, esta tarea se cierra sola" : ""}</div>` : ""}
      ${t.estado === "hecha" ? `<p class="meta">Hecha ${fecha(t.completada_en)}${t.nota_cierre ? ": " + esc(t.nota_cierre) : ""}</p>` : ""}
      ${fotosCierre.length ? `<div class="meta">Cómo quedó:</div>${fotosHtml(fotosCierre, true)}` : ""}
    </div>
    <div class="acciones">
      ${puedeTomar ? `<button class="btn" id="tomar">Tomarla yo</button>` : ""}
      ${puedeMover && t.estado === "pendiente" && t.asignada_a ? `<button class="btn sec" data-estado="en_curso">Empezar</button>` : ""}
      ${puedeMover && abierta ? `<button class="btn" id="hecha">Marcar hecha</button>` : ""}
      ${puedePasar ? `<button class="btn sec" id="pasar">Pasar a otro</button>` : ""}
      ${propia && mia && !jefe && abierta && !puedePasar ? `<p class="ayuda">Ya se pasó 2 veces: si no puedes terminarla, habla con tu jefe o líder.</p>` : ""}
      ${jefe && abierta ? `<button class="btn sec" id="asignar">${t.asignada_a ? "Reasignar" : "Asignar"}</button>` : ""}
      ${(jefe || t.creado_por === S.user.id) && propia && abierta ? `<button class="btn peligro chico" data-estado="cancelada">Cancelar tarea</button>` : ""}
      ${puedeMover && !abierta ? `<button class="btn sec" data-estado="pendiente">Reabrir</button>` : ""}
    </div>
    <h2>Historial</h2>
    ${historialHtml(registro, coms, cambiosTarea, { q: "Creada por " + (t.creador?.nombre ?? "Alguien"), en: t.creado_en, extra: asignadoTexto(t) })}
    <form id="f-com"><label for="texto">Agregar comentario</label><textarea id="texto" name="texto" maxlength="2000" style="min-height:80px"></textarea>
      <div class="acciones"><button class="btn" type="submit">Comentar</button><div id="fotos-com"></div></div></form>`;
  cargarFotos();

  const actualizar = async (cambios, msg) => {
    await q(sb.from("tareas").update(cambios).eq("id", id));
    aviso(cambios.estado === "hecha" && t.novedad ? msg + " Si era la última tarea, la novedad quedó cerrada." : msg); vTarea([id]);
  };
  alClic("#tomar", () => actualizar({ asignada_a: S.user.id, asignada_por: S.user.id, estado: "en_curso" }, "La tarea es tuya."));
  alClic("[data-estado]", (b) => actualizar(
    { estado: b.dataset.estado, ...(b.dataset.estado === "pendiente" ? { completada_en: null, nota_cierre: null } : {}) },
    "Estado actualizado."));
  alClic("#hecha", async () => {
    const nota = await new Promise((res) => {
      const d = dialogo(`<form method="dialog"><h2 style="margin-top:0">Marcar como hecha</h2>
        <label for="nota">Nota de cierre <span class="ayuda">(opcional)</span></label><textarea id="nota" style="min-height:80px"></textarea>
        <label>Foto de cómo quedó <span class="ayuda">(opcional)</span></label><div id="fotos-cierre"></div>
        <div class="acciones"><button class="btn" value="si">Marcar hecha</button><button class="btn sec" type="button" data-cerrar>Volver</button></div></form>`);
      const sel = selectorFotos(d.querySelector("#fotos-cierre"), { chico: true });
      d.querySelector("form").addEventListener("submit", () => res({ nota: d.querySelector("#nota").value.trim(), sel }));
      d.addEventListener("close", () => res(null));
    });
    if (!nota) return;
    await q(sb.from("tareas").update({ estado: "hecha", completada_en: new Date().toISOString(), nota_cierre: nota.nota || null }).eq("id", id));
    const fotosPend = await guardarFotos(nota.sel, { hotel_id: t.hotel_id, tarea_id: id, de_cierre: true }).catch((err) => { aviso(err.message, true); return false; });
    aviso((t.novedad ? "Tarea hecha. Si era la última tarea, la novedad quedó cerrada." : "Tarea hecha.")
      + (fotosPend ? " La foto se enviará sola cuando haya señal." : ""));
    vTarea([id]);
  });
  alClic("#asignar", async () => {
    const elegido = await new Promise((res) => {
      const d = dialogo(`<form method="dialog"><h2 style="margin-top:0">Asignar tarea</h2>
        <label for="quien">Persona</label><select id="quien">${candidatos.map((p) => `<option value="${p.id}" ${p.id === t.asignada_a ? "selected" : ""}>${esc(p.nombre)} · ${ROL[p.rol]}</option>`).join("")}</select>
        <div class="acciones"><button class="btn" value="si">Asignar</button><button class="btn sec" type="button" data-cerrar>Volver</button></div></form>`);
      d.querySelector("form").addEventListener("submit", () => res(d.querySelector("#quien").value));
      d.addEventListener("close", () => res(null));
    });
    if (!elegido) return;
    await actualizar({ asignada_a: elegido, asignada_por: S.user.id, siguiente_turno: false }, "Tarea asignada a " + nombreDe(elegido) + ".");
  });
  alClic("#pasar", async () => {
    const r = await new Promise((res) => {
      const d = dialogo(`<form method="dialog"><h2 style="margin-top:0">Pasar la tarea</h2>
        <label for="a-quien">¿A quién?</label><select id="a-quien">
          ${companeros.map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join("")}
          <option value="">Devolverla a la bandeja de ${esc(areaDe(t.area_id))}</option></select>
        <label for="motivo">¿Por qué la pasas?</label><textarea id="motivo" required maxlength="500" style="min-height:70px" placeholder="Ej: se acabó mi turno, falta pintar la pared"></textarea>
        <p class="ayuda">${(t.pases ?? 0) === 1 ? "Es la última vez que se puede pasar: después solo el jefe o el líder la mueve." : "Una tarea se puede pasar hasta 2 veces."} Queda en el historial.</p>
        <div class="acciones"><button class="btn" value="si">Pasar</button><button class="btn sec" type="button" data-cerrar>Volver</button></div></form>`);
      d.querySelector("form").addEventListener("submit", () => res({ a: d.querySelector("#a-quien").value || null, motivo: d.querySelector("#motivo").value.trim() }));
      d.addEventListener("close", () => res(null));
    });
    if (!r || !r.motivo) return;
    await q(sb.from("tareas").update({ asignada_a: r.a, asignada_por: r.a ? S.user.id : null, estado: "pendiente" }).eq("id", id));
    const destino = r.a ? "a " + nombreDe(r.a) : "a la bandeja de " + areaDe(t.area_id);
    await enviarOGuardar({ tipo: "comentario", resumen: "Pasó la tarea", datos: { id: uuid(), tarea_id: id, texto: `Pasó la tarea ${destino}. Motivo: ${r.motivo}` } });
    aviso("Tarea pasada " + destino + ".");
    ir("tareas");
  });
  const fc = document.getElementById("f-com");
  const selCom = selectorFotos(document.getElementById("fotos-com"), { chico: true });
  alEnviar(fc, async (d) => {
    const texto = String(d.get("texto")).trim();
    if (!texto && !selCom.fotos.length) { fc.texto.focus(); return; }
    const comId = uuid();
    const r = await enviarOGuardar({ tipo: "comentario", resumen: texto.slice(0, 120) || "Foto", datos: { id: comId, tarea_id: id, texto } });
    const fotosPend = await guardarFotos(selCom, { hotel_id: t.hotel_id, tarea_id: id, comentario_id: comId }).catch((err) => { aviso(err.message, true); return false; });
    if (r.pendiente || fotosPend) aviso("Sin señal: quedó guardado en este celular y se enviará solo.");
    vTarea([id]);
  });
}

// ===== Checklist =====
// Día en que empezó el turno: el de noche que cruza la medianoche cuenta como del día anterior
function fechaTurno(turno) {
  const d = new Date();
  if (turno && turno.hora_fin.slice(0, 5) < turno.hora_inicio.slice(0, 5) && d.toTimeString().slice(0, 5) < turno.hora_fin.slice(0, 5)) d.setDate(d.getDate() - 1);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
const turnoDe = (id) => (id ? S.turnos.find((t) => t.id === id)?.nombre ?? "—" : "Todos los turnos");
const quien = (id) => (id === S.user.id ? S.perfil.nombre : nombreDe(id));
const fmtDia = new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "long" });
const dia = (f) => fmtDia.format(new Date(f + "T12:00"));
const puntosActivos = (p) => (p?.items ?? []).filter((i) => i.activo).sort((a, b) => a.orden - b.orden);

// Las listas del turno que corre ahora en un área, con sus puntos y lo ya marcado
async function checklistDelTurno(areaId) {
  const turno = turnoActual(areaId);
  const fecha = fechaTurno(turno);
  const todas = await q(sb.from("checklist_plantillas").select("*, items:checklist_items(*)").eq("area_id", areaId).eq("activa", true).order("nombre"));
  const listas = todas.filter((p) => !p.turno_id || p.turno_id === turno?.id)
    .map((p) => ({ ...p, turnoReg: p.turno_id ?? turno?.id ?? null, items: puntosActivos(p) }));
  const regs = listas.length
    ? await q(sb.from("checklist_registros").select("*, marcas:checklist_marcas(*)").in("plantilla_id", listas.map((p) => p.id)).eq("fecha", fecha))
    : [];
  for (const p of listas) p.registro = regs.find((r) => r.plantilla_id === p.id && r.turno_id === p.turnoReg) ?? null;
  // Las marcas hechas sin señal se ven como hechas mientras esperan
  for (const op of porEnviar()) {
    const d = op.datos, p = op.tipo === "marca" && d.fecha === fecha && listas.find((x) => x.id === d.plantilla_id && x.turnoReg === d.turno_id);
    if (!p) continue;
    p.registro ??= { marcas: [] };
    p.registro.marcas = [...p.registro.marcas.filter((m) => m.item_id !== d.item_id), { item_id: d.item_id, hecho: d.hecho, marcado_por: S.user.id, marcado_en: op.en, pendiente: true }];
  }
  return { turno, fecha, listas };
}
const hechosDe = (p) => p.items.filter((i) => p.registro?.marcas.some((m) => m.item_id === i.id && m.hecho)).length;

async function vChecklist(_, params) {
  if (!usaModulo("checklist")) throw new Error("El checklist no está activo para tu área.");
  const areas = areasDelModulo("checklist").filter((a) => todoElHotel() || esMia(a.id));
  const areaId = areas.some((a) => a.id === params.get("area")) ? params.get("area") : (areas.find((a) => a.id === S.area) ?? areas[0])?.id;
  const ver = params.get("ver") ?? "turno";
  const enlace = (extra = {}) => "#/checklist?" + new URLSearchParams({ area: areaId ?? "", ver, ...extra });
  if (!areaId) {
    app.innerHTML = `<h1>Checklist</h1><p class="vacio">Ninguna área usa el checklist todavía. ${S.perfil.es_admin_global ? "Elígelas en Ajustes → Módulos." : "Pídele al administrador que las elija."}</p>`;
    return;
  }
  app.innerHTML = `<h1>Checklist</h1>
    ${areas.length > 1 ? `<select id="cl-area" aria-label="Área" style="margin-bottom:12px">${areas.map((a) => `<option value="${a.id}" ${a.id === areaId ? "selected" : ""}>${esc(a.nombre)}</option>`).join("")}</select>`
      : `<p class="meta">Área: <strong>${esc(areaDe(areaId))}</strong></p>`}
    <nav class="pestanas"><a href="${enlace({ ver: "turno" })}" class="${ver === "turno" ? "activo" : ""}">Turno actual</a>
      <a href="${enlace({ ver: "historial" })}" class="${ver === "historial" ? "activo" : ""}">Historial</a></nav>
    <div id="cl"></div>`;
  document.getElementById("cl-area")?.addEventListener("change", (e) => (location.hash = enlace({ area: e.target.value })));
  const cl = document.getElementById("cl");
  if (ver === "historial") return params.get("registro") ? clRegistro(cl, params.get("registro"), enlace) : clHistorial(cl, areaId, enlace);
  return clTurno(cl, areaId);
}

function textoMarca(m) {
  if (m?.pendiente) return `${m.hecho ? "Hecho" : "Desmarcado"} por ti · <span class="chip pend-chip">Pendiente de enviar</span>`;
  return m ? `${m.hecho ? "Hecho" : "Desmarcado"} por ${esc(quien(m.marcado_por))} · ${fecha(m.marcado_en)}` : "";
}

async function clTurno(cl, areaId) {
  const { turno, fecha: f, listas } = await checklistDelTurno(areaId);
  const tarjeta = (p) => {
    const hechos = hechosDe(p);
    return `<div class="tarjeta" data-lista="${p.id}">
      <div class="fila entre"><span class="titulo">${esc(p.nombre)}</span>
        <span class="chip ${p.items.length && hechos === p.items.length ? "listo" : "estado"}" data-progreso>${hechos} de ${p.items.length}</span></div>
      ${p.items.map((i) => { const m = p.registro?.marcas.find((x) => x.item_id === i.id); return `<label class="punto-check">
        <input type="checkbox" data-item="${i.id}" ${m?.hecho ? "checked" : ""}>
        <span><span class="txt">${esc(i.texto)}</span><span class="meta" data-quien>${textoMarca(m)}</span></span></label>`; }).join("")
        || `<p class="meta">Esta lista no tiene puntos.</p>`}
    </div>`;
  };
  cl.innerHTML = `<p class="meta">${turno ? "Turno <strong>" + esc(turno.nombre) + "</strong> · " : ""}${esc(dia(f))}</p>
    ${listas.length ? listas.map(tarjeta).join("")
      : `<p class="vacio">${areasQueLidero().some((a) => a.id === areaId) ? "No hay listas para este turno. Créalas en Ajustes → Checklists." : "El líder del área aún no ha creado listas para este turno."}</p>`}`;

  cl.querySelectorAll("[data-item]").forEach((cb) => cb.addEventListener("change", async () => {
    const caja = cb.closest("[data-lista]");
    const p = listas.find((x) => x.id === caja.dataset.lista);
    cb.disabled = true;
    try {
      const punto = p.items.find((i) => i.id === cb.dataset.item);
      const r = await enviarOGuardar({ tipo: "marca", resumen: `${cb.checked ? "Marcó" : "Desmarcó"} "${punto?.texto ?? ""}" en ${p.nombre}`,
        datos: { plantilla_id: p.id, fecha: f, turno_id: p.turnoReg, item_id: cb.dataset.item, hecho: cb.checked } });
      const m = r.resultado ?? { item_id: cb.dataset.item, hecho: cb.checked, marcado_por: S.user.id, marcado_en: new Date().toISOString(), pendiente: true };
      p.registro ??= { marcas: [] };
      p.registro.marcas = [...p.registro.marcas.filter((x) => x.item_id !== m.item_id), m];
      cb.closest(".punto-check").querySelector("[data-quien]").innerHTML = textoMarca(m);
      const hechos = hechosDe(p), prog = caja.querySelector("[data-progreso]");
      prog.textContent = `${hechos} de ${p.items.length}`;
      prog.className = "chip " + (hechos === p.items.length ? "listo" : "estado");
      if (hechos === p.items.length) aviso(`Lista "${p.nombre}" completa.`);
    } catch (err) {
      cb.checked = !cb.checked;
      aviso(err.message, true);
    } finally { cb.disabled = false; }
  }));
}

async function clHistorial(cl, areaId, enlace) {
  const d = new Date(Date.now() - 30 * 864e5);
  const desde = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const regs = await q(sb.from("checklist_registros")
    .select("*, plantilla:checklist_plantillas(nombre, items:checklist_items(id, activo)), marcas:checklist_marcas(hecho)")
    .eq("area_id", areaId).gte("fecha", desde).order("fecha", { ascending: false }).order("creado_en", { ascending: false }).limit(200));
  cl.innerHTML = `<p class="meta">Últimos 30 días. Se guarda una lista por día y turno desde la primera marca.</p>
    ${regs.map((r) => {
      const total = Math.max(r.plantilla?.items.filter((i) => i.activo).length ?? 0, r.marcas.length);
      const hechos = r.marcas.filter((m) => m.hecho).length;
      return `<a class="tarjeta" href="${enlace({ ver: "historial", registro: r.id })}">
        <div class="fila entre"><span class="titulo">${esc(r.plantilla?.nombre ?? "Lista")}</span>
          <span class="chip ${total && hechos === total ? "listo" : "estado"}">${hechos} de ${total}</span></div>
        <div class="meta">${esc(dia(r.fecha))} · ${esc(r.turno_id ? turnoDe(r.turno_id) : "Sin turno")} · abrió ${esc(quien(r.abierto_por))}</div></a>`;
    }).join("") || `<p class="vacio">Todavía no hay checklists registrados en esta área.</p>`}`;
}

async function clRegistro(cl, id, enlace) {
  const r = await q(sb.from("checklist_registros")
    .select("*, plantilla:checklist_plantillas(nombre, items:checklist_items(*)), marcas:checklist_marcas(*)").eq("id", id).maybeSingle());
  if (!r) throw new Error("Este checklist no existe o no tienes acceso a él.");
  const puntos = puntosActivos(r.plantilla);
  const sueltas = r.marcas.filter((m) => !puntos.some((i) => i.id === m.item_id));   // puntos que ya se quitaron de la lista
  const fila = (texto, m) => `<div class="punto-hist ${m?.hecho ? "hecho" : ""}"><span class="marca" aria-hidden="true">${m?.hecho ? "✓" : "○"}</span>
    <span><span class="txt">${esc(texto)}</span><span class="meta">${m ? textoMarca(m) : "Sin marcar"}</span></span></div>`;
  cl.innerHTML = `<p><a href="${enlace({ ver: "historial" })}">← Historial</a></p>
    <div class="tarjeta"><div class="titulo">${esc(r.plantilla?.nombre ?? "Lista")}</div>
      <div class="meta">${esc(dia(r.fecha))} · ${esc(r.turno_id ? turnoDe(r.turno_id) : "Sin turno")} · abrió ${esc(quien(r.abierto_por))}</div>
      ${puntos.map((i) => fila(i.texto, r.marcas.find((m) => m.item_id === i.id))).join("")}
      ${sueltas.map((m) => fila(m.texto ?? "Punto eliminado", m)).join("")}
    </div>
    <p class="ayuda">Los checklists de días anteriores quedan como historial y ya no se pueden cambiar.</p>`;
}

// ===== Equipos (mantenimiento con QR, migración 024) =====
// Cada aparato tiene su ficha. El QR abre "#/e/<id>": una página pública con lo básico (sin entrar).
// Reportar daño: cualquiera con usuario. Registrar mantenimiento: solo Mantenimiento (las áreas del módulo).
// Ven las fichas Mantenimiento, los líderes de las áreas responsables y el gerente; editan el líder de
// Mantenimiento y el gerente. La base de datos aplica las mismas reglas: aquí solo se ocultan botones.
const EST_EQ = { funciona: "Funciona", falla: "Con falla", fuera: "Fuera de servicio" };
const CLASE_EQ = { funciona: "ok", falla: "falla", fuera: "fuera" };
const REG_EQ = { dano: "Daño reportado", preventivo: "Mantenimiento preventivo", correctivo: "Mantenimiento correctivo", baja: "Dado de baja" };
const RUTAS_EQUIPO = ["e", "equipo", "reportar", "mantenimiento"];
const modEquipos = () => S.modulos.find((m) => m.modulo === "equipos");
const equiposActivo = () => !!modEquipos()?.activo;
const soyMant = () => esAdmin() || (equiposActivo() && (modEquipos().areas ?? []).some((a) => S.misAreas.includes(a)));
const veoEquipos = () => esAdmin() || (equiposActivo() && (todoElHotel() || soyMant() || alMenos("lider")));
const editoEquipos = () => esAdmin() || (equiposActivo() && (todoElHotel() || (alMenos("lider") && soyMant())));
const enlaceQR = (id) => location.origin + location.pathname + "#/e/" + id;
const fmtDiaEq = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric" });
const diaTxt = (f) => (f ? fmtDiaEq.format(new Date(f + "T12:00")).replace(/\./g, "") : "—");
const diasHasta = (f) => Math.round((new Date(f + "T12:00") - new Date(diaLocal() + "T12:00")) / 864e5);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const haceDias = (f) => { const d = -diasHasta(f); return d <= 0 ? "hoy" : d === 1 ? "ayer" : "hace " + d + " días"; };
function proximoTexto(f) {
  if (!f) return "Sin definir";
  const d = diasHasta(f);
  if (d < 0) return "Vencido hace " + plural(-d, "día", "días");
  if (d === 0) return "Hoy";
  if (d <= 7) return "En " + plural(d, "día", "días");
  return diaTxt(f);
}
const proximoClase = (f) => (!f ? "" : diasHasta(f) < 0 ? "rojo" : diasHasta(f) <= 7 ? "ambar" : "");
const estadoClase = (e) => CLASE_EQ[e.estado] ?? "sin";
const estadoTexto = (e) => EST_EQ[e.estado] ?? "Sin confirmar";
function instaladoTexto(e) {
  if (!e.instalado) return "No se sabe";
  const anios = Math.floor((Date.now() - new Date(e.instalado + "T12:00")) / (365.25 * 864e5));
  const desde = e.instalado_aprox ? e.instalado.slice(0, 4) + " (aprox.)" : diaTxt(e.instalado);
  return `${desde} · ${anios < 1 ? "menos de 1 año" : "lleva " + plural(anios, "año", "años")}`;
}

// Si el aparato es de otro hotel al que la persona tiene acceso, se cambia a ese hotel
async function asegurarHotel(hotelId) {
  if (S.hotel?.id === hotelId) return true;
  if (!S.membresias.some((m) => m.hotel_id === hotelId)) return false;
  await entrarAlHotel(hotelId);
  return true;
}
async function equipoPublico(id) {
  const pub = await q(sb.rpc("equipo_publico", { p_id: id }));
  if (!pub) throw new Error("Este código no corresponde a ningún aparato activo. Si ves una falla, avísanos en recepción.");
  return pub;
}

function cajaEstado(e, pub) {
  const falla = e.estado && e.estado !== "funciona" && e.falla_desde;
  const quien = pub?.tomada ? "ya la está revisando Mantenimiento" : "Mantenimiento ya tiene el aviso";
  return `<div class="estado-eq ${estadoClase(e)}"><span class="bola" aria-hidden="true"></span><div>${estadoTexto(e)}
    ${falla ? `<small>Reportada ${haceTexto(e.falla_desde)} · ${quien}</small>` : !e.estado ? `<small>Mantenimiento todavía no lo ha revisado</small>` : ""}</div></div>`;
}
const filaDato = (k, v, clase = "") => (v ? `<div><span>${esc(k)}</span><b class="${clase}">${esc(v)}</b></div>` : "");
function datosPublicos(e) {
  return filaDato("Último mantenimiento", e.ultimo_mant ? `${e.ultimo_mant_tipo === "preventivo" ? "Preventivo" : "Correctivo"} · ${diaTxt(e.ultimo_mant)} · ${haceDias(e.ultimo_mant)}` : "Sin registro")
    + filaDato("Próximo preventivo", proximoTexto(e.proximo_preventivo), proximoClase(e.proximo_preventivo));
}

// Página del QR. Sin sesión (o sin permiso para ver la ficha) muestra solo lo público.
async function vEquipo([id]) {
  const pub = await equipoPublico(id);
  if (S.user) await asegurarHotel(pub.hotel_id);
  const conSesion = !!S.user && S.hotel?.id === pub.hotel_id;
  const e = conSesion ? await q(sb.from("equipos").select("*").eq("id", id).maybeSingle()) : null;
  if (!S.user) ocultarBarra();
  if (!e) return pintarEquipoPublico(pub, conSesion);

  const [regs, fotosAparato, tareas] = await Promise.all([
    q(sb.from("equipo_registros").select("*, autor:perfiles(nombre)").eq("equipo_id", id).order("fecha", { ascending: false }).order("creado_en", { ascending: false })),
    q(sb.from("fotos").select("id, ruta, equipo_id, borrada_en").eq("equipo_id", id).order("creado_en")),
    q(sb.from("tareas").select(SEL_TAR).eq("equipo_id", id).in("estado", ["pendiente", "en_curso"]).order("creado_en")),
  ]);
  const fotosRegs = regs.length ? await q(sb.from("fotos").select("id, ruta, equipo_registro_id, borrada_en").in("equipo_registro_id", regs.map((r) => r.id)).order("creado_en")) : [];
  const fotosEq = [...fotosAparato, ...fotosPendientes("equipo_id", id)];
  const fotosDe = (rid) => [...fotosRegs.filter((f) => f.equipo_registro_id === rid), ...fotosPendientes("equipo_registro_id", rid)];
  const tareaDano = (r) => r.tarea_id ? ` · <a href="#/tarea/${r.tarea_id}">ver tarea</a>` : "";
  const quienReg = (r) => {
    if (r.tipo === "dano") return `Reportó: ${esc(r.autor?.nombre ?? "—")}${r.afecta_huesped ? " · <strong>afectaba a un huésped</strong>" : ""}`;
    if (!r.autor_id) return "Cargado de la hoja de vida en papel";
    const reg = esc(r.autor?.nombre ?? "—");
    return r.externo_nombre ? `Hizo: <strong>${esc(r.externo_nombre)}</strong>${r.externo_empresa ? " (" + esc(r.externo_empresa) + ")" : ""}${r.externo_tel ? " · " + esc(r.externo_tel) : ""} · Registró: ${reg}` : `Hizo y registró: ${reg}`;
  };
  const baja = e.baja_en && e.reemplazado_por ? await q(sb.rpc("equipo_publico", { p_id: e.reemplazado_por })).catch(() => null) : null;

  app.innerHTML = `${veoEquipos() ? `<p><a href="#/equipos">← Equipos</a></p>` : ""}
    <div class="eq-cab"><div class="meta">${esc(e.codigo)}</div><h1>${esc(e.tipo)}</h1><div class="eq-lugar">${esc(e.lugar)}</div></div>
    ${e.baja_en ? `<div class="tarjeta baja-eq"><strong>Dado de baja el ${diaTxt(e.baja_en)}</strong>: ${esc(e.baja_motivo ?? "")}
      ${baja ? `<br>Lo reemplazó <a href="#/equipo/${baja.id}">${esc(baja.codigo)} · ${esc(baja.lugar)}</a>` : ""}</div>` : cajaEstado(e, pub)}
    <div class="datos-eq">
      ${datosPublicos(e)}
      ${filaDato("Preventivo cada", e.frecuencia_dias ? plural(e.frecuencia_dias, "día", "días") : "Aún no se sabe")}
      ${filaDato("Marca", e.marca)}${filaDato("Modelo", e.modelo)}${filaDato("Capacidad", e.capacidad)}${filaDato("Serie", e.serie)}
      ${filaDato("Proveedor o técnico", e.proveedor)}
      ${filaDato("Instalado", instaladoTexto(e))}
      ${filaDato("En la bitácora desde", diaTxt(e.creado_en.slice(0, 10)))}
      ${filaDato("Áreas responsables", areasTexto(e.areas) || "Ninguna")}
    </div>
    ${e.notas ? `<p class="desc">${esc(e.notas)}</p>` : ""}
    ${fotosHtml(fotosEq)}
    ${e.baja_en ? "" : `<div class="acciones">
      <a class="btn rojo" href="#/reportar/${e.id}">Reportar daño</a>
      ${soyMant() ? `<a class="btn" href="#/mantenimiento/${e.id}">Registrar mantenimiento</a>` : ""}
    </div>`}
    ${editoEquipos() ? `<div class="acciones">
      <a class="btn sec chico" href="#/equipo-editar/${e.id}">Editar ficha</a>
      <a class="btn sec chico" href="#/etiquetas?ids=${e.id}">Imprimir etiqueta</a>
      ${e.baja_en ? "" : `<button class="btn peligro chico" id="baja">Dar de baja</button>`}
    </div>` : ""}
    ${tareas.length ? `<h2>Tareas abiertas</h2>${tareas.map(tarjetaTarea).join("")}` : ""}
    <h2>Hoja de vida</h2>
    ${regs.length ? `<div class="linea">${regs.map((r) => `<div class="ev ${r.tipo === "dano" ? "" : r.tipo === "baja" ? "est" : "ok"}">
        <div class="q">${REG_EQ[r.tipo]}${r.incluye_preventivo ? " + limpieza/preventivo" : ""} · ${diaTxt(r.fecha)}${r.queda && r.tipo !== "dano" ? ` · <span class="chip est-${CLASE_EQ[r.queda]}">Queda: ${EST_EQ[r.queda]}</span>` : ""}</div>
        <div class="meta">${quienReg(r)}${tareaDano(r)}</div>
        ${r.texto ? `<p class="desc">${esc(r.texto)}</p>` : ""}${fotosHtml(fotosDe(r.id), true)}</div>`).join("")}</div>`
      : `<p class="vacio chico">Todavía no hay daños ni mantenimientos registrados.</p>`}`;
  cargarFotos();
  alClic("#baja", () => darDeBaja(e));
}

function pintarEquipoPublico(pub, conSesion) {
  const mant = !S.user || soyMant();
  app.innerHTML = `<div class="eq-pub">
    ${S.user ? "" : `<div class="pub-cab"><b>${esc(pub.hotel)}</b><small>Bitácora · Equipos</small></div>`}
    <div class="eq-cab"><div class="meta">${esc(pub.codigo)}</div><h1>${esc(pub.tipo)}</h1><div class="eq-lugar">${esc(pub.lugar)}</div></div>
    ${pub.baja_en ? `<div class="tarjeta baja-eq"><strong>Dado de baja</strong> el ${diaTxt(pub.baja_en)}.
        ${pub.reemplazo ? `<br>Lo reemplazó <a href="#/e/${pub.reemplazo.id}">${esc(pub.reemplazo.codigo)} · ${esc(pub.reemplazo.lugar)}</a>` : ""}</div>`
      : `${cajaEstado(pub, pub)}
    <div class="datos-eq">${datosPublicos(pub)}</div>
    <div class="acciones col">
      <a class="btn rojo ancho" href="#/reportar/${pub.id}">Reportar daño</a>
      ${mant ? `<a class="btn sec ancho" href="#/mantenimiento/${pub.id}">Registrar mantenimiento</a>` : ""}
    </div>`}
    ${S.user ? (conSesion ? "" : `<p class="ayuda">Este aparato es de ${esc(pub.hotel)}.</p>`)
      : `<p class="ayuda centro">Para reportar o registrar debes entrar con tu correo y PIN.<br>¿Eres huésped? Avísanos en recepción.</p>`}
  </div>`;
}

async function vReportar([id]) {
  const pub = await equipoPublico(id);
  if (!(await asegurarHotel(pub.hotel_id))) throw new Error("Este aparato es de un hotel al que no tienes acceso.");
  if (pub.baja_en) return ir("e/" + id);
  const yaReportado = pub.estado && pub.estado !== "funciona" && pub.falla_desde;
  app.innerHTML = `<p><a href="#/e/${id}">← ${esc(pub.codigo)}</a></p>
    <div class="meta">${esc(pub.codigo)} · ${esc(pub.lugar)}</div><h1>Reportar daño</h1>
    ${yaReportado ? `<div class="aviso-t"><span>Ya se reportó una falla ${haceTexto(pub.falla_desde)}. Si es lo mismo, no hace falta reportarlo otra vez.</span></div>` : ""}
    <form id="f-dano">
      <label for="texto">¿Qué le pasa?</label>
      <textarea id="texto" name="texto" required maxlength="2000" placeholder="Qué le pasa, desde cuándo y si ya probaste algo (por ejemplo, el control)"></textarea>
      <label>¿Se puede usar?</label>
      <div class="opciones"><label><input type="radio" name="usable" value="si" checked><span>Sí, con falla</span></label>
        <label><input type="radio" name="usable" value="no"><span>No, fuera de servicio</span></label></div>
      <label>¿Afecta a un huésped ahora mismo?</label>
      <div class="opciones"><label><input type="radio" name="huesped" value="si"><span>Sí</span></label>
        <label><input type="radio" name="huesped" value="no" checked><span>No</span></label></div>
      <p class="ayuda">Si afecta a un huésped, le llega a Mantenimiento como urgente.</p>
      <label>Fotos <span class="ayuda">(opcional, hasta ${MAX_FOTOS})</span></label>
      <div id="fotos-dano"></div>
      <div class="acciones"><button class="btn rojo" type="submit">Enviar a Mantenimiento</button><a class="btn sec" href="#/e/${id}">Cancelar</a></div>
    </form>`;
  const f = document.getElementById("f-dano");
  const sel = selectorFotos(document.getElementById("fotos-dano"));
  f.texto.focus();
  alEnviar(f, async (d) => {
    const texto = String(d.get("texto")).trim();
    if (!texto) { f.texto.focus(); throw new Error("Cuenta qué le pasa al aparato."); }
    const tarea = await q(sb.rpc("reportar_dano", { p_equipo: id, p_texto: texto, p_se_puede_usar: d.get("usable") === "si", p_afecta_huesped: d.get("huesped") === "si" }));
    const pend = await guardarFotos(sel, { hotel_id: pub.hotel_id, tarea_id: tarea }).catch((err) => { aviso(err.message, true); return false; });
    aviso("Listo, Mantenimiento ya lo tiene en su bandeja." + (pend ? " Las fotos se enviarán solas cuando haya señal." : ""));
    ir("e/" + id);
  });
}

async function vMantenimiento([id]) {
  const pub = await equipoPublico(id);
  if (!(await asegurarHotel(pub.hotel_id))) throw new Error("Este aparato es de un hotel al que no tienes acceso.");
  if (!soyMant()) {
    app.innerHTML = `<p><a href="#/e/${id}">← ${esc(pub.codigo)}</a></p><h1>Registrar mantenimiento</h1>
      <p class="vacio">Solo el área de Mantenimiento registra mantenimientos. Si ves un problema, usa "Reportar daño".</p>
      <div class="acciones"><a class="btn rojo" href="#/reportar/${id}">Reportar daño</a></div>`;
    return;
  }
  if (pub.baja_en) return ir("e/" + id);
  app.innerHTML = `<p><a href="#/e/${id}">← ${esc(pub.codigo)}</a></p>
    <div class="meta">${esc(pub.codigo)} · ${esc(pub.lugar)}</div><h1>Registrar mantenimiento</h1>
    <form id="f-mant">
      <label>Tipo</label>
      <div class="opciones"><label><input type="radio" name="tipo" value="preventivo" ${pub.estado === "funciona" ? "checked" : ""}><span>Preventivo</span></label>
        <label><input type="radio" name="tipo" value="correctivo" ${pub.estado === "funciona" ? "" : "checked"}><span>Correctivo</span></label></div>
      <div id="incluye-prev" ${pub.estado === "funciona" ? "hidden" : ""}>
        <label>¿También se hizo limpieza/preventivo?</label>
        <div class="opciones"><label><input type="radio" name="incluye" value="no" checked><span>No</span></label>
          <label><input type="radio" name="incluye" value="si"><span>Sí</span></label></div>
        <p class="ayuda">Si dices que sí, el conteo para el próximo preventivo vuelve a empezar desde esta fecha.</p>
      </div>
      <label for="fecha">¿Cuándo se hizo?</label>
      <input id="fecha" name="fecha" type="date" required value="${diaLocal()}" max="${diaLocal()}">
      <label for="texto">¿Qué se hizo?</label>
      <textarea id="texto" name="texto" required maxlength="2000" placeholder="Ej: limpieza de filtros y drenaje, recarga de gas"></textarea>
      <label>¿Quién lo hizo?</label>
      <div class="opciones"><label><input type="radio" name="quien" value="yo" checked><span>Lo hice yo</span></label>
        <label><input type="radio" name="quien" value="externo"><span>Técnico externo</span></label></div>
      <div id="externo" hidden>
        <label for="ext-nombre">Nombre del técnico</label><input id="ext-nombre" name="ext_nombre" type="text" maxlength="80">
        <label for="ext-empresa">Empresa <span class="ayuda">(opcional)</span></label><input id="ext-empresa" name="ext_empresa" type="text" maxlength="80">
        <label for="ext-tel">Teléfono <span class="ayuda">(opcional)</span></label><input id="ext-tel" name="ext_tel" type="text" inputmode="tel" maxlength="30">
      </div>
      <p class="ayuda">Queda registrado a tu nombre: <strong>${esc(S.perfil.nombre)}</strong>.</p>
      <label>¿Cómo queda?</label>
      <div class="opciones"><label><input type="radio" name="queda" value="funciona" checked><span>Funciona</span></label>
        <label><input type="radio" name="queda" value="falla"><span>Sigue con falla</span></label>
        <label><input type="radio" name="queda" value="fuera"><span>Fuera de servicio</span></label></div>
      <label>Fotos <span class="ayuda">(opcional, hasta ${MAX_FOTOS})</span></label>
      <div id="fotos-mant"></div>
      <div class="acciones"><button class="btn" type="submit">Guardar</button><a class="btn sec" href="#/e/${id}">Cancelar</a></div>
      <p class="ayuda">Si queda funcionando, las tareas abiertas de este aparato se cierran solas.</p>
    </form>`;
  const f = document.getElementById("f-mant");
  const sel = selectorFotos(document.getElementById("fotos-mant"));
  f.querySelectorAll("input[name=tipo]").forEach((r) => r.addEventListener("change", () => {
    document.getElementById("incluye-prev").hidden = f.tipo.value !== "correctivo";
  }));
  f.querySelectorAll("input[name=quien]").forEach((r) => r.addEventListener("change", () => {
    const ext = f.quien.value === "externo";
    document.getElementById("externo").hidden = !ext;
    f.ext_nombre.required = ext;
  }));
  alEnviar(f, async (d) => {
    const texto = String(d.get("texto")).trim();
    if (!texto) { f.texto.focus(); throw new Error("Cuenta qué se hizo."); }
    const externo = d.get("quien") === "externo";
    if (externo && !String(d.get("ext_nombre")).trim()) throw new Error("Escribe el nombre del técnico.");
    const regId = uuid();
    await q(sb.rpc("registrar_mantenimiento", { p_id: regId, p_equipo: id, p_tipo: d.get("tipo"), p_fecha: d.get("fecha"), p_texto: texto, p_queda: d.get("queda"),
      p_incluye_preventivo: d.get("tipo") === "correctivo" && d.get("incluye") === "si",
      p_externo_nombre: externo ? d.get("ext_nombre") : null, p_externo_empresa: externo ? d.get("ext_empresa") : null, p_externo_tel: externo ? d.get("ext_tel") : null }));
    const pend = await guardarFotos(sel, { hotel_id: pub.hotel_id, equipo_registro_id: regId }).catch((err) => { aviso(err.message, true); return false; });
    aviso("Mantenimiento registrado." + (pend ? " Las fotos se enviarán solas cuando haya señal." : ""));
    ir("equipo/" + id);
  });
}

async function darDeBaja(e) {
  const otros = await q(sb.from("equipos").select("id, codigo, lugar").eq("hotel_id", e.hotel_id).is("baja_en", null).neq("id", e.id).order("codigo"));
  const r = await new Promise((res) => {
    const d = dialogo(`<form method="dialog"><h2 style="margin-top:0">Dar de baja ${esc(e.codigo)}</h2>
      <p class="meta">Sale de las listas y de los avisos. Su hoja de vida queda guardada.</p>
      <label>Motivo</label>
      <div class="opciones">${["Sin arreglo", "Reemplazado", "Trasladado", "Otro"].map((m, i) => `<label><input type="radio" name="m" value="${m}" ${i ? "" : "checked"}><span>${m}</span></label>`).join("")}</div>
      <label for="b-det">Detalle <span class="ayuda">(opcional)</span></label><input id="b-det" type="text" maxlength="200">
      <label for="b-fecha">Fecha</label><input id="b-fecha" type="date" value="${diaLocal()}" max="${diaLocal()}">
      <label for="b-reemp">Lo reemplaza <span class="ayuda">(opcional)</span></label>
      <select id="b-reemp"><option value="">Ninguno</option>${otros.map((o) => `<option value="${o.id}">${esc(o.codigo)} · ${esc(o.lugar)}</option>`).join("")}</select>
      <div class="acciones"><button class="btn peligro" value="si">Dar de baja</button><button class="btn sec" type="button" data-cerrar>Volver</button></div></form>`);
    d.querySelector("form").addEventListener("submit", () => {
      const m = d.querySelector("input[name=m]:checked").value, det = d.querySelector("#b-det").value.trim();
      res({ motivo: det ? `${m}: ${det}` : m, fecha: d.querySelector("#b-fecha").value, reemplazo: d.querySelector("#b-reemp").value || null });
    });
    d.addEventListener("close", () => res(null));
  });
  if (!r) return;
  await q(sb.rpc("dar_de_baja_equipo", { p_equipo: e.id, p_fecha: r.fecha, p_motivo: r.motivo, p_reemplazo: r.reemplazo }));
  aviso(e.codigo + " quedó dado de baja.");
  vEquipo([e.id]);
}

// Resumen: contadores que filtran, lo que tiene falla, los próximos preventivos y el resto
function tarjetaEquipo(e) {
  const prox = e.proximo_preventivo && !e.baja_en ? `<span class="chip ${proximoClase(e.proximo_preventivo) === "rojo" ? "vencida" : proximoClase(e.proximo_preventivo) === "ambar" ? "est-falla" : ""}">Preventivo: ${proximoTexto(e.proximo_preventivo)}</span>` : "";
  return `<a class="tarjeta eq est-borde-${e.baja_en ? "sin" : estadoClase(e)}" href="#/equipo/${e.id}">
    <div class="fila entre"><span class="titulo">${esc(e.codigo)} · ${esc(e.lugar)}</span>
      ${e.baja_en ? `<span class="chip estado">Dado de baja</span>` : `<span class="chip est-${estadoClase(e)}">${estadoTexto(e)}</span>`}</div>
    <div class="fila" style="margin-top:4px"><span class="meta">${esc(e.tipo)}${e.falla_desde && e.estado !== "funciona" ? " · falla " + haceTexto(e.falla_desde) : ""}</span>${prox}</div></a>`;
}

async function vEquipos(_, params) {
  if (!veoEquipos()) throw new Error("Esta sección es para Mantenimiento, los líderes y el gerente.");
  const todos = await q(sb.from("equipos").select("*").eq("hotel_id", S.hotel.id).order("codigo"));
  const ver = params.get("ver") ?? "", tipo = params.get("tipo") ?? "", area = params.get("area") ?? "", buscar = sinTildes(params.get("q") ?? "");
  const activos = todos.filter((e) => !e.baja_en);
  const semana = (e) => e.proximo_preventivo && diasHasta(e.proximo_preventivo) >= 0 && diasHasta(e.proximo_preventivo) <= 7;
  const vencido = (e) => e.proximo_preventivo && diasHasta(e.proximo_preventivo) < 0;
  const FILTROS = {
    funciona: ["Funcionan", (e) => e.estado === "funciona", "verde"], falla: ["Con falla", (e) => e.estado === "falla", "ambar"],
    fuera: ["Fuera de servicio", (e) => e.estado === "fuera", "rojo"], sin: ["Sin confirmar", (e) => !e.estado, ""],
    semana: ["Preventivo esta semana", semana, "ambar"], vencido: ["Preventivo vencido", vencido, "rojo"],
  };
  const base = (ver === "bajas" ? todos.filter((e) => e.baja_en) : activos)
    .filter((e) => (!tipo || e.tipo === tipo) && (!area || e.areas.includes(area))
      && (!buscar || sinTildes(`${e.codigo} ${e.lugar} ${e.tipo} ${e.marca ?? ""}`).includes(buscar)));
  const lista = FILTROS[ver] ? base.filter(FILTROS[ver][1]) : base;
  const tipos = [...new Set(todos.map((e) => e.tipo))].sort();
  const areasUsadas = S.areas.filter((a) => todos.some((e) => e.areas.includes(a.id)));
  const enlace = (extra) => "#/equipos?" + new URLSearchParams({ ...Object.fromEntries(params), ...extra });
  const contador = (k) => {
    const [nombre, fn, color] = FILTROS[k], n = activos.filter(fn).length;
    if (k === "sin" && !n) return "";
    return `<a class="contador ${n ? color : ""} ${ver === k ? "elegido" : ""}" href="${enlace({ ver: ver === k ? "" : k })}"><b>${n}</b><span>${nombre}</span></a>`;
  };
  const conFalla = lista.filter((e) => e.estado && e.estado !== "funciona").sort((a, b) => (b.estado === "fuera") - (a.estado === "fuera") || (a.falla_desde ?? "").localeCompare(b.falla_desde ?? ""));
  const proximos = lista.filter((e) => e.proximo_preventivo).sort((a, b) => a.proximo_preventivo.localeCompare(b.proximo_preventivo));
  const nBajas = todos.length - activos.length;

  app.innerHTML = `<div class="fila entre"><h1>Equipos</h1>${editoEquipos() ? `<a class="btn chico" href="#/equipo-nuevo">+ Equipo</a>` : ""}</div>
    ${!equiposActivo() ? `<p class="aviso-t">El módulo está apagado en ${esc(S.hotel.nombre)}: solo tú lo ves. Se enciende en Ajustes → Módulos.</p>` : ""}
    ${ver === "bajas" ? "" : `<div class="contadores">${contador("funciona")}${contador("falla")}${contador("fuera")}</div>
      <div class="contadores dos">${contador("semana")}${contador("vencido")}${contador("sin")}</div>`}
    <form class="filtros" id="filtros-eq">
      <input type="search" name="q" value="${esc(params.get("q") ?? "")}" placeholder="Buscar código o lugar" aria-label="Buscar">
      <select name="tipo" aria-label="Tipo"><option value="">Todos los tipos</option>${tipos.map((t) => `<option ${t === tipo ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
      ${areasUsadas.length > 1 ? `<select name="area" aria-label="Área"><option value="">Todas las áreas</option>${areasUsadas.map((a) => `<option value="${a.id}" ${a.id === area ? "selected" : ""}>${esc(a.nombre)}</option>`).join("")}</select>` : ""}
      <input type="hidden" name="ver" value="${esc(ver)}">
    </form>
    ${ver ? `<div class="fila entre"><h2>${ver === "bajas" ? "Dados de baja" : FILTROS[ver]?.[0] ?? ""} (${lista.length})</h2><a href="${enlace({ ver: "" })}">Ver todos</a></div>
        ${lista.map(tarjetaEquipo).join("") || `<p class="vacio">No hay aparatos aquí.</p>`}`
      : !todos.length ? `<p class="vacio">${editoEquipos() ? "Todavía no hay aparatos. Agrega el primero con “+ Equipo”." : "No hay aparatos de tus áreas."}</p>`
      : `${conFalla.length ? `<h2>Con falla o fuera de servicio (${conFalla.length})</h2>${conFalla.map(tarjetaEquipo).join("")}` : ""}
        ${proximos.length ? `<h2>Próximos preventivos</h2>${proximos.slice(0, 10).map(tarjetaEquipo).join("")}` : ""}
        <h2>Todos (${lista.length})</h2>${lista.map(tarjetaEquipo).join("") || `<p class="vacio">Nada coincide con el filtro.</p>`}`}
    <div class="acciones">
      ${activos.length ? `<a class="btn sec chico" href="#/etiquetas">Imprimir etiquetas QR</a>` : ""}
      ${nBajas && ver !== "bajas" ? `<a class="btn sec chico" href="${enlace({ ver: "bajas" })}">Dados de baja (${nBajas})</a>` : ""}
    </div>`;
  const form = document.getElementById("filtros-eq");
  form.querySelectorAll("select").forEach((el) => el.addEventListener("change", () => (location.hash = "#/equipos?" + new URLSearchParams(new FormData(form)))));
  form.q.addEventListener("change", () => (location.hash = "#/equipos?" + new URLSearchParams(new FormData(form))));
  form.addEventListener("submit", (ev) => { ev.preventDefault(); location.hash = "#/equipos?" + new URLSearchParams(new FormData(form)); });
}

// Agregar o editar la ficha. Lo dudoso se deja vacío para que lo complete el líder de Mantenimiento.
async function vEquipoForm([id]) {
  if (!editoEquipos()) throw new Error("Agregan y editan aparatos el líder de Mantenimiento, el gerente y el administrador.");
  const e = id ? await q(sb.from("equipos").select("*").eq("id", id).maybeSingle()) : null;
  if (id && !e) throw new Error("Ese aparato no existe o no tienes acceso.");
  const [tipos, fotosEq] = await Promise.all([
    q(sb.from("equipos").select("tipo").eq("hotel_id", S.hotel.id)).then((r) => [...new Set(r.map((x) => x.tipo))]),
    id ? q(sb.from("fotos").select("id, ruta, borrada_en").eq("equipo_id", id).is("borrada_en", null)) : [],
  ]);
  const areas = S.areas.filter((a) => a.activa);
  const FREC = [30, 60, 90, 180];
  const frec = e?.frecuencia_dias ?? null, frecOtro = frec && !FREC.includes(frec);
  const inst = !e?.instalado ? "no" : e.instalado_aprox ? "anio" : "fecha";
  const campo = (nombre, etiqueta, valor, extra = "") => `<label for="eq-${nombre}">${etiqueta}</label>
    <input id="eq-${nombre}" name="${nombre}" type="text" maxlength="80" value="${esc(valor ?? "")}" ${extra}>`;
  const quedan = MAX_FOTOS - fotosEq.length;
  app.innerHTML = `<p><a href="${e ? "#/equipo/" + e.id : "#/equipos"}">← ${e ? esc(e.codigo) : "Equipos"}</a></p>
    <h1>${e ? "Editar " + esc(e.codigo) : "Agregar equipo"}</h1>
    <form id="f-eq">
      ${campo("codigo", "Código", e?.codigo, `required maxlength="20" placeholder="Ej: AA-CY12" autocapitalize="characters"`)}
      <label for="eq-tipo">Qué es</label>
      <input id="eq-tipo" name="tipo" type="text" required maxlength="80" list="tipos-eq" value="${esc(e?.tipo ?? (tipos[0] ?? "Aire acondicionado"))}">
      <datalist id="tipos-eq">${[...new Set([...tipos, "Aire acondicionado", "Nevera", "Ventilador", "Caja fuerte"])].map((t) => `<option value="${esc(t)}">`).join("")}</datalist>
      ${campo("lugar", "Dónde está", e?.lugar, `required placeholder="Ej: Cy 12, Recepción, Cocina"`)}
      <label>Áreas responsables <span class="ayuda">(sus líderes reciben los avisos; Mantenimiento lo ve y lo arregla siempre)</span></label>
      ${areas.map((a) => `<label class="check"><input type="checkbox" name="areas" value="${a.id}" ${e?.areas.includes(a.id) ? "checked" : ""}> ${esc(a.nombre)}</label>`).join("")}
      ${e ? `<label for="eq-estado">Estado</label><select id="eq-estado" name="estado">
        ${[["funciona", "Funciona"], ["falla", "Con falla"], ["fuera", "Fuera de servicio"], ["", "Sin confirmar"]].map(([k, v]) => `<option value="${k}" ${(e.estado ?? "") === k ? "selected" : ""}>${v}</option>`).join("")}</select>
        <p class="ayuda">Normalmente cambia solo al reportar un daño o registrar un mantenimiento.</p>` : ""}
      ${campo("marca", `Marca <span class="ayuda">(opcional)</span>`, e?.marca)}
      ${campo("modelo", `Modelo <span class="ayuda">(opcional)</span>`, e?.modelo)}
      ${campo("capacidad", `Capacidad <span class="ayuda">(opcional, ej: 12.000 BTU)</span>`, e?.capacidad)}
      ${campo("serie", `Número de serie <span class="ayuda">(opcional)</span>`, e?.serie)}
      ${campo("proveedor", `Proveedor o técnico <span class="ayuda">(opcional)</span>`, e?.proveedor)}
      <label>Instalado</label>
      <div class="opciones">${[["no", "No se sabe"], ["anio", "Solo el año"], ["fecha", "Fecha exacta"]].map(([k, v]) => `<label><input type="radio" name="inst" value="${k}" ${inst === k ? "checked" : ""}><span>${v}</span></label>`).join("")}</div>
      <div id="inst-anio" hidden><label for="eq-anio">Año</label><input id="eq-anio" name="anio" type="number" min="1990" max="${new Date().getFullYear()}" value="${e?.instalado?.slice(0, 4) ?? ""}"></div>
      <div id="inst-fecha" hidden><label for="eq-instalado">Fecha</label><input id="eq-instalado" name="instalado" type="date" max="${diaLocal()}" value="${e?.instalado && !e.instalado_aprox ? e.instalado : ""}"></div>
      <label>Preventivo cada…</label>
      <div class="opciones">${FREC.map((n) => `<label><input type="radio" name="frec" value="${n}" ${frec === n ? "checked" : ""}><span>${n} días</span></label>`).join("")}
        <label><input type="radio" name="frec" value="otro" ${frecOtro ? "checked" : ""}><span>Otro</span></label>
        <label><input type="radio" name="frec" value="" ${!frec ? "checked" : ""}><span>Aún no sé</span></label></div>
      <div id="frec-otro" hidden><label for="eq-dias">Cada cuántos días</label><input id="eq-dias" name="dias" type="number" min="1" max="3650" value="${frecOtro ? frec : ""}"></div>
      <div id="frec-prox" hidden><label for="eq-prox">Próximo preventivo <span class="ayuda">(vacío = se calcula solo)</span></label>
        <input id="eq-prox" name="proximo" type="date" value="${e?.proximo_preventivo ?? ""}"></div>
      <p class="ayuda" id="frec-nota">Con "Aún no sé" no se crean avisos de preventivo para este aparato.</p>
      <label for="eq-notas">Notas <span class="ayuda">(opcional)</span></label>
      <textarea id="eq-notas" name="notas" maxlength="2000" style="min-height:80px">${esc(e?.notas ?? "")}</textarea>
      <label>Fotos del aparato <span class="ayuda">(opcional, hasta ${MAX_FOTOS}${fotosEq.length ? `; ya tiene ${fotosEq.length}` : ""})</span></label>
      ${fotosHtml(fotosEq, true)}
      <div id="fotos-eq"></div>
      <div class="acciones"><button class="btn" type="submit">Guardar</button><a class="btn sec" href="${e ? "#/equipo/" + e.id : "#/equipos"}">Cancelar</a></div>
    </form>`;
  cargarFotos();
  const f = document.getElementById("f-eq");
  const sel = quedan > 0 ? selectorFotos(document.getElementById("fotos-eq"), { max: quedan }) : { fotos: [] };
  const mostrar = () => {
    document.getElementById("inst-anio").hidden = f.inst.value !== "anio";
    document.getElementById("inst-fecha").hidden = f.inst.value !== "fecha";
    document.getElementById("frec-otro").hidden = f.frec.value !== "otro";
    document.getElementById("frec-prox").hidden = !f.frec.value;
    document.getElementById("frec-nota").hidden = !!f.frec.value;
  };
  f.querySelectorAll("input[name=inst], input[name=frec]").forEach((r) => r.addEventListener("change", mostrar));
  mostrar();
  alEnviar(f, async (d) => {
    const txt = (k) => String(d.get(k) ?? "").trim() || null;
    const frecV = d.get("frec") === "otro" ? Number(d.get("dias")) || null : Number(d.get("frec")) || null;
    if (d.get("frec") === "otro" && !frecV) throw new Error("Escribe cada cuántos días toca el preventivo.");
    let instalado = null, aprox = false;
    if (d.get("inst") === "anio") {
      const a = Number(d.get("anio"));
      if (!(a >= 1990 && a <= new Date().getFullYear())) throw new Error("Escribe el año de instalación.");
      instalado = `${a}-01-01`; aprox = true;
    } else if (d.get("inst") === "fecha") {
      instalado = txt("instalado");
      if (!instalado) throw new Error("Elige la fecha de instalación.");
    }
    const fila = {
      codigo: txt("codigo"), tipo: txt("tipo"), lugar: txt("lugar"), areas: d.getAll("areas"),
      marca: txt("marca"), modelo: txt("modelo"), capacidad: txt("capacidad"), serie: txt("serie"), proveedor: txt("proveedor"), notas: txt("notas"),
      instalado, instalado_aprox: aprox, frecuencia_dias: frecV,
      proximo_preventivo: frecV ? txt("proximo") : null,
    };
    if (!fila.codigo || !fila.tipo || !fila.lugar) throw new Error("Faltan el código, qué es o dónde está.");
    if (e) fila.estado = d.get("estado") || null;
    // Si cambió la frecuencia y no se tocó la fecha, la base de datos recalcula el próximo preventivo
    if (e && frecV !== e.frecuencia_dias && fila.proximo_preventivo === e.proximo_preventivo) delete fila.proximo_preventivo;
    let guardado;
    try {
      guardado = e ? await q(sb.from("equipos").update(fila).eq("id", e.id).select("id").single())
        : await q(sb.from("equipos").insert({ id: uuid(), hotel_id: S.hotel.id, estado: "funciona", ...fila }).select("id").single());
    } catch (err) {
      if (/duplicate|unique/i.test(err.message)) throw new Error("Ya hay un aparato con el código " + fila.codigo.toUpperCase() + " en este hotel.");
      throw err;
    }
    const pend = await guardarFotos(sel, { hotel_id: S.hotel.id, equipo_id: guardado.id }).catch((err) => { aviso(err.message, true); return false; });
    aviso((e ? "Ficha guardada." : "Aparato agregado.") + (pend ? " Las fotos se enviarán solas cuando haya señal." : ""));
    ir("equipo/" + guardado.id);
  });
}

// Etiquetas para imprimir: uno o varios en hoja carta (6 × 6 cm, 12 por hoja)
async function vEtiquetas(_, params) {
  if (!veoEquipos()) throw new Error("Esta sección es para Mantenimiento, los líderes y el gerente.");
  const pedidos = (params.get("ids") ?? "").split(",").filter(Boolean);
  const [todos, { default: qrcode }] = await Promise.all([
    q(sb.from("equipos").select("id, codigo, lugar, tipo").eq("hotel_id", S.hotel.id).is("baja_en", null).order("codigo")),
    import("./qrcode.js"),
  ]);
  const elegido = (e) => !pedidos.length || pedidos.includes(e.id);
  const svg = (id) => { const c = qrcode(0, "M"); c.addData(enlaceQR(id)); c.make(); return c.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); };
  app.innerHTML = `<p><a href="${pedidos.length === 1 ? "#/equipo/" + pedidos[0] : "#/equipos"}">← Volver</a></p>
    <h1>Etiquetas QR</h1>
    <p class="meta">Marca las que quieres imprimir. Salen en hoja carta, 12 por hoja, de 6 × 6 cm. También puedes guardarlas como PDF desde la ventana de imprimir.</p>
    <div class="acciones" style="margin-top:0"><button class="btn" id="imprimir">Imprimir</button>
      <button class="btn sec chico" id="todas">Marcar todas</button><button class="btn sec chico" id="ninguna">Ninguna</button></div>
    <div class="elegir-etq">${todos.map((e) => `<label class="check"><input type="checkbox" value="${e.id}" ${elegido(e) ? "checked" : ""}> ${esc(e.codigo)} · ${esc(e.lugar)}</label>`).join("")}</div>
    <div class="hoja-etiquetas" id="hoja-etq">${todos.map((e) => `<div class="etq" data-id="${e.id}" ${elegido(e) ? "" : "hidden"}>
        ${svg(e.id)}<b>${esc(e.codigo)}</b><small>${esc(S.hotel.nombre)} · ${esc(e.lugar)}</small><small>Escanéame para ver o reportar</small></div>`).join("")}</div>`;
  const sinc = () => app.querySelectorAll(".elegir-etq input").forEach((c) => (app.querySelector(`.etq[data-id="${c.value}"]`).hidden = !c.checked));
  app.querySelectorAll(".elegir-etq input").forEach((c) => c.addEventListener("change", sinc));
  alClic("#todas", () => { app.querySelectorAll(".elegir-etq input").forEach((c) => (c.checked = true)); sinc(); });
  alClic("#ninguna", () => { app.querySelectorAll(".elegir-etq input").forEach((c) => (c.checked = false)); sinc(); });
  alClic("#imprimir", () => {
    if (!app.querySelector(".etq:not([hidden])")) throw new Error("Marca al menos una etiqueta.");
    window.print();
  });
}

// Mi turno: aviso corto para Mantenimiento y los líderes de las áreas responsables
async function lineaEquipos() {
  if (!equiposActivo() || !(soyMant() || alMenos("lider"))) return "";
  const lista = await q(sb.from("equipos").select("id, estado, proximo_preventivo").eq("hotel_id", S.hotel.id).is("baja_en", null)).catch(() => []);
  const fallas = lista.filter((e) => e.estado === "falla" || e.estado === "fuera").length;
  const vencidos = lista.filter((e) => e.proximo_preventivo && diasHasta(e.proximo_preventivo) < 0).length;
  const semana = lista.filter((e) => e.proximo_preventivo && diasHasta(e.proximo_preventivo) >= 0 && diasHasta(e.proximo_preventivo) <= 7).length;
  const partes = [fallas && plural(fallas, "con falla", "con falla"), vencidos && plural(vencidos, "preventivo vencido", "preventivos vencidos"),
    semana && plural(semana, "preventivo esta semana", "preventivos esta semana")].filter(Boolean);
  if (!partes.length) return "";
  return `<a class="tarjeta franja-eq ${fallas || vencidos ? "rojo" : ""}" href="#/equipos${vencidos ? "?ver=vencido" : fallas ? "" : "?ver=semana"}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.1-.4-.4-2.1z"/></svg>
    <span>Equipos: ${partes.join(" · ")}</span></a>`;
}

// ===== Ajustes =====
// Gerente: personas. Líder: la gente, los turnos y los checklists de sus áreas. Administrador: todo.
function pestanasAjustes() {
  const lidera = areasQueLidero().length > 0;
  return [
    ...(todoElHotel() || lidera ? [["personas", "Personas"]] : []),
    ...(esAdmin() ? [["areas", "Áreas"]] : []),
    ...(lidera ? [["turnos", "Turnos"]] : []),
    ...(esAdmin() ? [["tipos", "Tipos de novedad"]] : []),
    ...(lidera && usaModulo("checklist") ? [["checklists", "Checklists"]] : []),
    ...(S.perfil.es_admin_global ? [["todas", "Todas las personas"], ["modulos", "Módulos"], ["hoteles", "Hoteles"], ["fotos", "Fotos"]] : [])];
}

async function vAdmin(_, params) {
  const pest = pestanasAjustes();
  if (!pest.length) throw new Error("Esta sección es solo para gerentes, líderes y administradores.");
  const tab = pest.some(([k]) => k === params.get("ver")) ? params.get("ver") : pest[0][0];
  const hotelesLider = S.membresias.filter((m) => nivel(m.rol) >= nivel("lider"));
  app.innerHTML = `<h1>Ajustes</h1>
    ${hotelesLider.length > 1 ? `<label for="ajuste-hotel">Hotel que estás configurando</label>
      <select id="ajuste-hotel">${hotelesLider.map((m) => `<option value="${m.hotel_id}" ${m.hotel_id === S.hotel.id ? "selected" : ""}>${esc(m.hotel.nombre)}${m.hotel.es_prueba ? " (pruebas)" : ""}</option>`).join("")}</select>`
      : `<p class="meta">Hotel: <strong>${esc(S.hotel.nombre)}</strong></p>`}
    <p class="ayuda">${esAdmin() ? "Personas, áreas, turnos y tipos son propios de cada hotel." : todoElHotel() ? "Como gerente agregas y cambias a las personas de tu hotel." : "Como líder de " + esc(areasTexto(S.misAreas)) + " agregas a su gente y configuras sus turnos y checklists."}</p>
    <nav class="pestanas">${pest.map(([k, v]) => `<a href="#/admin?ver=${k}" class="${k === tab ? "activo" : ""}">${v}</a>`).join("")}</nav>
    <div id="panel"></div>`;
  const panel = document.getElementById("panel");
  document.getElementById("ajuste-hotel")?.addEventListener("change", async (e) => {
    await entrarAlHotel(e.target.value);
    aviso("Ahora configuras " + S.hotel.nombre + ".");
    vAdmin(_, params);
  });
  const recargar = async () => { await entrarAlHotel(S.hotel.id); vAdmin(_, params); };
  ({ personas: aPersonas, areas: aAreas, turnos: aTurnos, tipos: aTipos, checklists: aChecklists, modulos: aModulos, hoteles: aHoteles, todas: aTodas, fotos: aFotos }[tab])(panel, recargar);
}

// Rol y área: operador y jefe tienen una área; el líder, una o varias; el gerente maneja todo el hotel.
// Devuelve el HTML y, con conectarRolArea(), una función que lee lo elegido.
// soloAreas: el líder solo puede elegir entre las áreas que lidera, y siempre una
function camposRolArea(pre, roles, p = {}, soloAreas = null) {
  const activas = soloAreas ?? S.areas.filter((a) => a.activa);
  const areas = p.areas?.length ? p.areas : p.area_id ? [p.area_id] : [];
  return `<label for="${pre}-rol">Rol</label><select id="${pre}-rol">${roles.map((r) => `<option value="${r}" ${r === p.rol ? "selected" : ""}>${ROL[r]}</option>`).join("")}</select>
    <div data-una><label for="${pre}-area">Área</label><select id="${pre}-area">${soloAreas ? "" : `<option value="">Sin área (todo el hotel)</option>`}
      ${activas.map((a) => `<option value="${a.id}" ${a.id === p.area_id ? "selected" : ""}>${esc(a.nombre)}</option>`).join("")}</select></div>
    <div data-varias><label>Áreas que lidera <span class="ayuda">(toca una o varias)</span></label><div class="opciones">
      ${activas.map((a) => `<label><input type="checkbox" data-area-lider value="${a.id}" ${areas.includes(a.id) ? "checked" : ""}><span>${esc(a.nombre)}</span></label>`).join("")}</div>
      <p class="ayuda">Ve lo de estas áreas, les manda avisos y arma sus turnos y checklists.</p></div>
    <p class="ayuda" data-hotel>Maneja todo el hotel: avisos para todos, agrega personas y ve el registro. No cambia los ajustes.</p>`;
}
function conectarRolArea(raiz, pre) {
  const rol = raiz.querySelector(`#${pre}-rol`), una = raiz.querySelector(`#${pre}-area`);
  const cajas = [...raiz.querySelectorAll("[data-area-lider]")];
  const pintar = () => {
    const r = rol.value;
    raiz.querySelector("[data-una]").hidden = r === "lider" || nivel(r) >= nivel("gerente");
    raiz.querySelector("[data-varias]").hidden = r !== "lider";
    raiz.querySelector("[data-hotel]").hidden = nivel(r) < nivel("gerente");
    // Al pasar a líder se marca el área que ya tenía
    if (r === "lider" && !cajas.some((c) => c.checked) && una.value) cajas.find((c) => c.value === una.value).checked = true;
  };
  rol.addEventListener("change", pintar);
  pintar();
  return () => {
    const r = rol.value, areas = cajas.filter((c) => c.checked).map((c) => c.value);
    if (r === "lider" && !areas.length) throw new Error("Elige al menos un área para el líder.");
    if (r === "lider") return { rol: r, area_id: areas[0], areas };
    if (nivel(r) >= nivel("gerente")) return { rol: r, area_id: null, areas: [] };
    return { rol: r, area_id: una.value || null, areas: una.value ? [una.value] : [] };
  };
}
const areaPersona = (p) => (nivel(p.rol) >= nivel("gerente") ? "Todo el hotel" : p.rol === "lider" && p.areas.length ? areasTexto(p.areas) : p.area_id ? areaDe(p.area_id) : "—");

async function aPersonas(panel, recargar) {
  // Una persona tiene un solo correo y PIN para todos sus hoteles: se muestra dónde más trabaja
  const { data: enOtros } = await sb.rpc("otros_hoteles_de_personas", { p_hotel: S.hotel.id });
  const otros = Object.fromEntries((enOtros ?? []).map((o) => [o.perfil_id, o.hoteles]));
  // El gerente agrega hasta líderes; a los gerentes los crea el administrador.
  // El líder solo agrega operadores y jefes de servicio, y solo en sus áreas (la base de datos aplica lo mismo, 022).
  const soyLider = !todoElHotel();
  const misAreasLider = soyLider ? areasQueLidero() : null;
  const roles = soyLider ? ["operador", "jefe_servicio"] : ORDEN.filter((r) => r !== "admin" && (S.perfil.es_admin_global || nivel(r) < nivel("gerente")));
  const deMiArea = (p) => nivel(p.rol) < nivel("lider") && misAreasLider.some((a) => a.id === p.area_id);
  const lista = soyLider ? S.personas.filter(deMiArea) : S.personas;
  const editable = (p) => p.id !== S.user.id && (soyLider ? deMiArea(p) : S.perfil.es_admin_global || nivel(p.rol) < nivel("gerente"));
  panel.innerHTML = `<div class="acciones" style="margin-top:0"><button class="btn" id="nueva">+ Persona nueva</button><button class="btn sec" id="traer">Traer de otro hotel</button></div>
    ${soyLider ? `<p class="ayuda">Aquí está la gente de tus áreas. Puedes agregar operadores y jefes de servicio.</p>` : ""}
    <div class="tabla-scroll" style="margin-top:14px"><table><thead><tr><th>Nombre</th><th>Rol</th><th>Área</th><th>Estado</th><th></th></tr></thead><tbody>
    ${lista.map((p) => `<tr><td>${esc(p.nombre)}<div class="meta">${esc(p.correo)}</div>${otros[p.id] ? `<div class="meta">También en ${esc(otros[p.id])}</div>` : ""}</td><td>${ROL[p.rol]}</td>
      <td>${esc(areaPersona(p))}</td><td>${p.activa ? "Activa" : "Sin acceso"}</td>
      <td>${editable(p) ? `<button class="btn sec chico" data-p="${p.id}">Editar</button>` : ""}</td></tr>`).join("")
      || `<tr><td colspan="5" class="meta">Todavía no hay nadie en tus áreas. Toca "+ Persona nueva".</td></tr>`}
    </tbody></table></div>
    <p class="ayuda">Cada persona tiene un solo correo y PIN para entrar a todos sus hoteles. ¿Ya trabaja en otro de tus hoteles? Usa "Traer de otro hotel".</p>`;

  // Persona nueva: si el correo ya tiene usuario, se ofrece darle acceso con su mismo PIN en vez de crear otro
  alClic("#nueva", async () => {
    const pin = pinAleatorio();
    const d = dialogo(`<form method="dialog"><h2 style="margin-top:0">Persona nueva</h2>
      <label for="p-nombre">Nombre</label><input id="p-nombre" name="nombre" type="text" required>
      <label for="p-correo">Correo <span class="ayuda">(con el que entrará)</span></label><input id="p-correo" name="correo" type="email" required>
      <label for="p-pin">PIN inicial <span class="ayuda">(díselo en persona; puede cambiarlo después)</span></label>
      <input id="p-pin" name="pin" type="text" inputmode="numeric" maxlength="6" class="pin" value="${pin}" required>
      ${camposRolArea("p", roles, { rol: "operador", area_id: misAreasLider?.[0]?.id }, misAreasLider)}
      <div class="acciones"><button class="btn" type="submit">Crear</button><button class="btn sec" type="button" data-cerrar>Cancelar</button></div></form>`);
    const leerRol = conectarRolArea(d, "p");
    alEnviar(d.querySelector("form"), async (f) => {
      const ra = leerRol();
      const correo = String(f.get("correo")).trim().toLowerCase();
      const { data } = await sb.rpc("persona_por_correo", { p_hotel: S.hotel.id, p_correo: correo });
      const ya = data?.[0];
      if (ya?.en_este_hotel) throw new Error(soyLider ? `${ya.nombre} ya está en este hotel. Si está en otra área, pídele al gerente que la pase a la tuya.` : `${ya.nombre} ya está en este hotel. Para cambiar su rol o área, usa Editar en la lista.`);
      if (ya && !(await confirmar(`${ya.nombre} ya tiene usuario con ese correo. ¿Darle acceso a este hotel? Entrará con el mismo PIN que ya usa.`, { boton: "Dar acceso" }))) return;
      if (!ya && !/^\d{6}$/.test(f.get("pin"))) throw new Error("El PIN debe tener 6 dígitos.");
      await llamarFuncion({ accion: "crear", hotel_id: S.hotel.id, nombre: ya ? ya.nombre : f.get("nombre"), correo, pin: ya ? undefined : f.get("pin"), ...ra });
      d.close();
      if (ya) aviso(`Listo: ${ya.nombre} ya tiene acceso a este hotel y entra con su PIN de siempre.`);
      else mostrarAcceso(f.get("nombre"), correo, f.get("pin"));
      recargar();
    });
  }, panel);

  // Traer de otro hotel: se elige de la lista de gente de tus otros hoteles; conserva su correo y su PIN
  alClic("#traer", async () => {
    const gente = await q(sb.rpc("personas_de_otros_hoteles", { p_hotel: S.hotel.id }));
    const d = dialogo(`<div><h2 style="margin-top:0">Traer de otro hotel</h2><div id="t-cuerpo"></div></div>`);
    const cuerpo = d.querySelector("#t-cuerpo");
    const lista = (filtro = "") => {
      const f = filtro.trim().toLowerCase();
      const vis = gente.filter((g) => !f || g.nombre.toLowerCase().includes(f) || g.correo.includes(f));
      return vis.map((g) => `<button class="tarjeta" style="width:100%;text-align:left;cursor:pointer" data-g="${g.perfil_id}">
        <span class="titulo">${esc(g.nombre)}</span><span class="meta" style="display:block">${esc(g.hoteles)} · ${ROL[g.rol]}${g.area ? " · " + esc(g.area) : ""}</span></button>`).join("")
        || `<p class="meta">Nadie coincide con "${esc(filtro)}".</p>`;
    };
    const elegir = (g) => {
      const area = S.areas.find((a) => a.activa && g.area && a.nombre.toLowerCase() === g.area.toLowerCase());
      cuerpo.innerHTML = `<form method="dialog"><p class="titulo" style="margin:0">${esc(g.nombre)}</p>
        <p class="meta" style="margin:4px 0 0">${esc(g.correo)} · trabaja en ${esc(g.hoteles)}</p>
        ${camposRolArea("t", roles, { rol: roles.includes(g.rol) ? g.rol : roles[0], area_id: area?.id ?? misAreasLider?.[0]?.id ?? null }, misAreasLider)}
        <p class="ayuda">Entrará con el mismo correo y PIN que ya usa en ${esc(g.hoteles)}.</p>
        <div class="acciones"><button class="btn" type="submit">Agregar a este hotel</button><button class="btn sec" type="button" id="t-volver">Volver</button></div></form>`;
      alClic("#t-volver", async () => pintar(), cuerpo);
      const leerRol = conectarRolArea(cuerpo, "t");
      alEnviar(cuerpo.querySelector("form"), async () => {
        await llamarFuncion({ accion: "crear", hotel_id: S.hotel.id, nombre: g.nombre, correo: g.correo, ...leerRol() });
        d.close(); aviso(`Listo: ${g.nombre} ya tiene acceso a este hotel.`); recargar();
      });
    };
    const pintar = () => {
      if (!gente.length) {
        cuerpo.innerHTML = `<p class="meta">No hay nadie de tus otros hoteles que falte aquí. Para alguien que no tiene usuario, usa "Persona nueva".</p>
          <div class="acciones"><button class="btn sec" type="button" data-cerrar>Cerrar</button></div>`;
        cuerpo.querySelector("[data-cerrar]").addEventListener("click", () => d.close());
        return;
      }
      cuerpo.innerHTML = `${gente.length > 6 ? `<input type="search" id="t-buscar" placeholder="Buscar por nombre o correo" aria-label="Buscar persona">` : ""}
        <div id="t-lista" style="display:grid;gap:8px;margin-top:10px">${lista()}</div>
        <div class="acciones"><button class="btn sec" type="button" data-cerrar>Cancelar</button></div>`;
      cuerpo.querySelector("[data-cerrar]").addEventListener("click", () => d.close());
      const conectar = () => alClic("[data-g]", async (b) => elegir(gente.find((g) => g.perfil_id === b.dataset.g)), cuerpo.querySelector("#t-lista"));
      cuerpo.querySelector("#t-buscar")?.addEventListener("input", (e) => { cuerpo.querySelector("#t-lista").innerHTML = lista(e.target.value); conectar(); });
      conectar();
    };
    pintar();
  }, panel);

  alClic("[data-p]", async (b) => {
    const p = S.personas.find((x) => x.id === b.dataset.p);
    const d = dialogo(`<form method="dialog"><h2 style="margin-top:0">Editar persona</h2>
      <label for="e-nombre">Nombre</label><input id="e-nombre" type="text" value="${esc(p.nombre)}" required>
      <label for="e-correo">Correo <span class="ayuda">(con el que entra)</span></label><input id="e-correo" type="email" value="${esc(p.correo)}" required>
      ${otros[p.id] ? `<p class="ayuda">También trabaja en ${esc(otros[p.id])}. Su correo y su PIN son los mismos en todos sus hoteles.</p>` : ""}
      ${camposRolArea("e", roles, p, misAreasLider)}
      <label class="check"><input type="checkbox" id="e-activa" ${p.activa ? "checked" : ""}> Tiene acceso a este hotel</label>
      <div class="acciones"><button class="btn" id="e-guardar" type="button">Guardar</button><button class="btn sec" type="button" id="e-pin">Asignar PIN nuevo</button>
      <button class="btn sec" type="button" data-cerrar>Cerrar</button></div>
      <div class="acciones"><button class="btn peligro chico" type="button" id="e-eliminar">Eliminar persona</button></div>
      <p class="ayuda">Eliminar solo funciona si la persona aún no ha registrado nada. Si ya tiene historial, desmarca "Tiene acceso".</p></form>`);
    const leerRol = conectarRolArea(d, "e");
    alClic("#e-guardar", async () => {
      const nombre = d.querySelector("#e-nombre").value.trim(), correo = d.querySelector("#e-correo").value.trim().toLowerCase();
      if (!nombre || !correo.includes("@")) throw new Error("Revisa el nombre y el correo.");
      if (nombre !== p.nombre || correo !== p.correo) {
        await llamarFuncion({ accion: "editar", hotel_id: S.hotel.id, perfil_id: p.id, nombre, correo });
      }
      const cambios = { ...leerRol(), activa: d.querySelector("#e-activa").checked };
      if (cambios.rol !== p.rol || cambios.area_id !== (p.area_id ?? null) || cambios.activa !== p.activa
        || [...cambios.areas].sort().join() !== [...p.areas].sort().join()) {
        await q(sb.from("membresias").update(cambios).eq("id", p.membresia));
      }
      d.close(); aviso(correo !== p.correo ? `Cambios guardados. Ahora entra con ${correo}.` : "Cambios guardados."); recargar();
    }, d);
    alClic("#e-eliminar", async () => {
      if (!(await confirmar(`¿Eliminar a ${p.nombre}? Se borra su usuario y ya no podrá entrar. No se puede deshacer.`, { boton: "Eliminar", peligro: true }))) return;
      const r = await llamarFuncion({ accion: "eliminar", hotel_id: S.hotel.id, perfil_id: p.id });
      d.close();
      aviso(r.soloEsteHotel ? `${p.nombre} ya no está en este hotel; sigue en sus otros hoteles.` : `${p.nombre} fue eliminada.`);
      recargar();
    }, d);
    alClic("#e-pin", async () => {
      const pin = pinAleatorio();
      if (!(await confirmar(`El PIN de ${p.nombre} pasará a ser ${pin}${otros[p.id] ? `, también para entrar en ${otros[p.id]}` : ""}. Díselo en persona.`, { boton: "Cambiar PIN" }))) return;
      await llamarFuncion({ accion: "resetear_pin", hotel_id: S.hotel.id, perfil_id: p.id, pin });
      d.close();
      mostrarAcceso(p.nombre, p.correo, pin);
    }, d);
  }, panel);
}

// Los datos de acceso quedan a la vista hasta que se cierren, para anotarlos sin prisa
function mostrarAcceso(nombre, correo, pin) {
  const texto = `Bitácora Masaya\n${location.origin}${location.pathname}\nCorreo: ${correo}\nPIN: ${pin}`;
  const d = dialogo(`<div><h2 style="margin-top:0">Datos de acceso de ${esc(nombre)}</h2>
    <p class="meta">Entrégaselos en persona. Es el mismo PIN para todos los hoteles donde trabaje; puede cambiarlo después en Mi cuenta.</p>
    <label>Correo</label><p class="titulo" style="margin:0;overflow-wrap:anywhere">${esc(correo)}</p>
    <label>PIN</label><p class="pin" style="font-size:2rem;font-weight:700;margin:0;text-align:left">${esc(pin)}</p>
    <div class="acciones"><button class="btn sec" id="copiar">Copiar datos</button><button class="btn" data-cerrar>Ya lo anoté</button></div></div>`);
  alClic("#copiar", async () => {
    try { await navigator.clipboard.writeText(texto); aviso("Datos copiados. Puedes pegarlos en un mensaje."); }
    catch { aviso("No se pudo copiar; anótalos a mano.", true); }
  }, d);
}

async function llamarFuncion(body) {
  const { data, error } = await sb.functions.invoke("gestionar-usuario", { body });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error ?? msg; } catch { /* respuesta sin JSON */ }
    throw new Error(msg);
  }
  return data;
}

function listaEditable(panel, { filas, columnas, nueva, guardar, alternar }) {
  panel.innerHTML = `<div class="tabla-scroll"><table><thead><tr>${columnas.map((c) => `<th>${c}</th>`).join("")}<th></th></tr></thead>
    <tbody>${filas}</tbody></table></div>
    <h2>Agregar</h2><form id="f-nuevo" class="filtros">${nueva}<button class="btn" type="submit">Agregar</button></form>`;
  alEnviar(panel.querySelector("#f-nuevo"), guardar);
  alClic("[data-alt]", alternar, panel);
}

function aAreas(panel, recargar) {
  listaEditable(panel, {
    columnas: ["Área", "Estado"],
    filas: S.areas.map((a) => `<tr><td>${esc(a.nombre)}</td><td>${a.activa ? "Activa" : "Inactiva"}</td>
      <td><button class="btn sec chico" data-alt="${a.id}">${a.activa ? "Desactivar" : "Activar"}</button></td></tr>`).join(""),
    nueva: `<input class="todo" name="nombre" type="text" placeholder="Nombre del área" required aria-label="Nombre del área">`,
    guardar: async (f) => { await q(sb.from("areas").insert({ hotel_id: S.hotel.id, nombre: String(f.get("nombre")).trim() })); aviso("Área agregada."); recargar(); },
    alternar: async (b) => { const a = S.areas.find((x) => x.id === b.dataset.alt); await q(sb.from("areas").update({ activa: !a.activa }).eq("id", a.id)); recargar(); },
  });
}

function aTurnos(panel, recargar) {
  const mias = areasQueLidero();
  listaEditable(panel, {
    columnas: ["Área", "Turno", "Horario", "Estado"],
    filas: S.turnos.filter((t) => mias.some((a) => a.id === t.area_id)).map((t) => `<tr><td>${esc(areaDe(t.area_id))}</td><td>${esc(t.nombre)}</td><td>${t.hora_inicio.slice(0, 5)} a ${t.hora_fin.slice(0, 5)}</td>
      <td>${t.activo ? "Activo" : "Inactivo"}</td><td><button class="btn sec chico" data-alt="${t.id}">${t.activo ? "Desactivar" : "Activar"}</button></td></tr>`).join("")
      || `<tr><td colspan="5" class="meta">${esc(S.hotel.nombre)} aún no tiene turnos. Agrega los de cada área, por ejemplo Mañana de 06:00 a 14:00.</td></tr>`,
    nueva: `<select name="area" aria-label="Área">${mias.map((a) => `<option value="${a.id}">${esc(a.nombre)}</option>`).join("")}</select>
      <input name="nombre" type="text" placeholder="Nombre (Mañana)" required aria-label="Nombre del turno">
      <input name="inicio" type="time" required aria-label="Hora de inicio" value="06:00"><input name="fin" type="time" required aria-label="Hora de fin" value="14:00">`,
    guardar: async (f) => {
      await q(sb.from("turnos").insert({ area_id: f.get("area"), nombre: String(f.get("nombre")).trim(), hora_inicio: f.get("inicio"), hora_fin: f.get("fin") }));
      aviso("Turno agregado."); recargar();
    },
    alternar: async (b) => { const t = S.turnos.find((x) => x.id === b.dataset.alt); await q(sb.from("turnos").update({ activo: !t.activo }).eq("id", t.id)); recargar(); },
  });
}

function aTipos(panel, recargar) {
  listaEditable(panel, {
    columnas: ["Tipo", "Urgencia por defecto", "Estado"],
    filas: S.tipos.map((t) => `<tr><td><span class="chip tipo" style="--tipo:${esc(t.color)}">${esc(t.nombre)}</span></td><td>${URG[t.urgencia_defecto]}</td>
      <td>${t.activo ? "Activo" : "Inactivo"}</td><td><button class="btn sec chico" data-alt="${t.id}">${t.activo ? "Desactivar" : "Activar"}</button></td></tr>`).join(""),
    nueva: `<input name="nombre" type="text" placeholder="Nombre del tipo" required aria-label="Nombre del tipo">
      <select name="urgencia" aria-label="Urgencia por defecto">${Object.entries(URG).map(([k, v]) => `<option value="${k}" ${k === "media" ? "selected" : ""}>${v}</option>`).join("")}</select>
      <input name="color" type="color" value="#2563eb" aria-label="Color">`,
    guardar: async (f) => {
      await q(sb.from("tipos_novedad").insert({ hotel_id: S.hotel.id, nombre: String(f.get("nombre")).trim(), urgencia_defecto: f.get("urgencia"), color: f.get("color") }));
      aviso("Tipo agregado."); recargar();
    },
    alternar: async (b) => { const t = S.tipos.find((x) => x.id === b.dataset.alt); await q(sb.from("tipos_novedad").update({ activo: !t.activo }).eq("id", t.id)); recargar(); },
  });
}

// Solo el administrador enciende módulos y elige las áreas que los usan
function aModulos(panel, recargar) {
  const areas = S.areas.filter((a) => a.activa);
  panel.innerHTML = Object.entries(MODULOS).map(([k, def]) => {
    const m = S.modulos.find((x) => x.modulo === k) ?? { activo: false, areas: [] };
    return `<form class="tarjeta" data-mod="${k}"><div class="titulo">${esc(def.nombre)}</div><p class="meta">${esc(def.desc)}</p>
      <label class="check"><input type="checkbox" name="activo" ${m.activo ? "checked" : ""}> Activo en ${esc(S.hotel.nombre)}</label>
      <label>${esc(def.areas)} <span class="ayuda">(el gerente lo ve siempre que esté activo)</span></label>
      ${areas.map((a) => `<label class="check"><input type="checkbox" name="area" value="${a.id}" ${m.areas.includes(a.id) ? "checked" : ""}> ${esc(a.nombre)}</label>`).join("")}
      <div class="acciones"><button class="btn" type="submit">Guardar</button></div></form>`;
  }).join("") + `<p class="ayuda">Pruébalo primero en el Hotel de pruebas. Apagar un módulo lo oculta, pero no borra lo que ya se registró.</p>`;
  panel.querySelectorAll("[data-mod]").forEach((f) => alEnviar(f, async (d) => {
    await q(sb.from("modulos_hotel").upsert({ hotel_id: S.hotel.id, modulo: f.dataset.mod, activo: d.get("activo") === "on", areas: d.getAll("area") },
      { onConflict: "hotel_id,modulo" }));
    aviso("Módulo guardado."); recargar();
  }));
}

function opcionesTurno(areaId, sel) {
  return `<option value="">Todos los turnos</option>` + S.turnos.filter((t) => t.area_id === areaId && t.activo)
    .map((t) => `<option value="${t.id}" ${t.id === sel ? "selected" : ""}>${esc(t.nombre)} (${t.hora_inicio.slice(0, 5)} a ${t.hora_fin.slice(0, 5)})</option>`).join("");
}

function camposLista(pre, areas, p) {
  return `${p ? `<p class="meta">Área: <strong>${esc(areaDe(p.area_id))}</strong></p>`
      : `<label for="${pre}-area">Área</label><select id="${pre}-area" name="area">${areas.map((a) => `<option value="${a.id}">${esc(a.nombre)}</option>`).join("")}</select>`}
    <label for="${pre}-turno">Turno</label><select id="${pre}-turno" name="turno">${opcionesTurno(p?.area_id ?? areas[0]?.id, p?.turno_id)}</select>
    <label for="${pre}-nombre">Nombre de la lista</label>
    <input id="${pre}-nombre" name="nombre" type="text" required maxlength="80" placeholder="Apertura de turno" value="${esc(p?.nombre ?? "")}">
    <label for="${pre}-puntos">Puntos <span class="ayuda">(uno por línea, en el orden en que se hacen)</span></label>
    <textarea id="${pre}-puntos" name="puntos" required maxlength="6000" placeholder="Contar la base de caja&#10;Revisar llegadas del día">${esc(puntosActivos(p).map((i) => i.texto).join("\n"))}</textarea>`;
}

// Los puntos se escriben uno por línea. Los que se quitan quedan inactivos para no perder el historial.
async function guardarPuntos(plantillaId, items, texto) {
  const lineas = [...new Set(String(texto).split("\n").map((t) => t.trim()).filter(Boolean))];
  const libres = [...items].sort((a, b) => b.activo - a.activo);
  const cambios = [], nuevos = [];
  lineas.forEach((t, orden) => {
    const i = libres.findIndex((x) => x.texto === t);
    if (i < 0) return nuevos.push({ plantilla_id: plantillaId, texto: t, orden });
    const [it] = libres.splice(i, 1);
    if (it.orden !== orden || !it.activo) cambios.push(q(sb.from("checklist_items").update({ orden, activo: true }).eq("id", it.id)));
  });
  for (const it of libres) if (it.activo) cambios.push(q(sb.from("checklist_items").update({ activo: false }).eq("id", it.id)));
  if (nuevos.length) cambios.push(q(sb.from("checklist_items").insert(nuevos)));
  await Promise.all(cambios);
}
const sinPuntos = (texto) => !String(texto).split("\n").some((t) => t.trim());

async function aChecklists(panel, recargar) {
  const lidero = areasQueLidero();
  const areas = areasDelModulo("checklist").filter((a) => lidero.some((x) => x.id === a.id));
  const listas = (await q(sb.from("checklist_plantillas").select("*, items:checklist_items(*)").eq("hotel_id", S.hotel.id).order("nombre")))
    .filter((p) => lidero.some((x) => x.id === p.area_id)).sort((a, b) => areaDe(a.area_id).localeCompare(areaDe(b.area_id)));
  panel.innerHTML = `${areas.length ? "" : `<p class="vacio">${esAdmin() ? "Ninguna área usa el checklist." : "Ninguna de tus áreas usa el checklist."} ${S.perfil.es_admin_global ? "Elígelas en la pestaña Módulos." : "Pídele al administrador que las elija."}</p>`}
    <div class="tabla-scroll"><table><thead><tr><th>Área</th><th>Lista</th><th>Turno</th><th>Puntos</th><th>Estado</th><th></th></tr></thead><tbody>
    ${listas.map((p) => `<tr><td>${esc(areaDe(p.area_id))}</td><td>${esc(p.nombre)}</td><td>${esc(turnoDe(p.turno_id))}</td>
      <td>${puntosActivos(p).length}</td><td>${p.activa ? "Activa" : "Inactiva"}</td><td><button class="btn sec chico" data-l="${p.id}">Editar</button></td></tr>`).join("")
      || `<tr><td colspan="6" class="meta">Aún no hay listas. Crea la primera abajo.</td></tr>`}
    </tbody></table></div>
    ${areas.length ? `<h2>Nueva lista</h2><form id="f-lista">${camposLista("nl", areas, null)}
      <div class="acciones"><button class="btn" type="submit">Crear lista</button></div></form>` : ""}
    <p class="ayuda">Cada área puede tener listas distintas para cada turno. Una lista de "Todos los turnos" aparece en cualquier turno del área.
      Los turnos se configuran en la pestaña Turnos.</p>`;

  const f = panel.querySelector("#f-lista");
  if (f) {
    f.area.addEventListener("change", () => (f.turno.innerHTML = opcionesTurno(f.area.value)));
    alEnviar(f, async (d) => {
      const nombre = String(d.get("nombre")).trim();
      if (!nombre || sinPuntos(d.get("puntos"))) throw new Error("Escribe el nombre y al menos un punto.");
      const p = await q(sb.from("checklist_plantillas").insert({ hotel_id: S.hotel.id, area_id: d.get("area"), turno_id: d.get("turno") || null, nombre }).select("id").single());
      await guardarPuntos(p.id, [], d.get("puntos"));
      aviso("Lista creada."); recargar();
    });
  }

  alClic("[data-l]", async (b) => {
    const p = listas.find((x) => x.id === b.dataset.l);
    const d = dialogo(`<form method="dialog"><h2 style="margin-top:0">Editar lista</h2>${camposLista("el", areas, p)}
      <label class="check"><input type="checkbox" name="activa" ${p.activa ? "checked" : ""}> Lista activa</label>
      <p class="ayuda">Cambiar los puntos no altera lo que ya se marcó en turnos anteriores.</p>
      <div class="acciones"><button class="btn" type="submit">Guardar</button><button class="btn sec" type="button" data-cerrar>Cancelar</button></div></form>`);
    alEnviar(d.querySelector("form"), async (fd) => {
      const nombre = String(fd.get("nombre")).trim();
      if (!nombre || sinPuntos(fd.get("puntos"))) throw new Error("Escribe el nombre y al menos un punto.");
      await q(sb.from("checklist_plantillas").update({ nombre, turno_id: fd.get("turno") || null, activa: fd.get("activa") === "on" }).eq("id", p.id));
      await guardarPuntos(p.id, p.items, fd.get("puntos"));
      d.close(); aviso("Lista guardada."); recargar();
    });
  }, panel);
}

// Solo el administrador: cada persona con los hoteles donde trabaja, su rol y su área en cada uno
// Espacio de las fotos (todos los hoteles comparten 1 GB). Nada se borra solo: el Administrador decide.
const mb = (b) => (b / 1024 ** 2).toLocaleString("es-CO", { maximumFractionDigits: b < 10 * 1024 ** 2 ? 1 : 0 }) + " MB";
async function aFotos(panel) {
  const e = await q(sb.rpc("espacio_fotos"));
  S.espacioFotos = e;
  const pct = Math.min(100, Math.round(e.bytes / LIMITE_FOTOS * 100));
  const promedio = e.fotos ? e.bytes / e.fotos : 150000;
  const quedan = Math.max(0, Math.floor((LIMITE_FOTOS - e.bytes) / promedio));
  panel.innerHTML = `<div class="tarjeta"><strong>Espacio para fotos</strong>
      <div class="medidor ${pct >= 80 ? "lleno" : ""}"><i style="width:${pct}%"></i></div>
      <div class="meta">${mb(e.bytes)} de 1 GB usados (${pct} %) · ${e.fotos.toLocaleString("es-CO")} ${e.fotos === 1 ? "foto" : "fotos"}</div>
      <div class="meta">Quedan para unas ${quedan.toLocaleString("es-CO")} fotos más.</div>
      <p class="ayuda">Es el total de todos los hoteles. Cuando pase del 80 %, te aparece un aviso en Mi turno.</p></div>
    <div class="tarjeta"><strong>Fotos de más de 6 meses</strong>
      <div class="meta">${e.viejas.toLocaleString("es-CO")} ${e.viejas === 1 ? "foto" : "fotos"} · ${mb(e.viejas_bytes)}</div>
      <button class="btn sec chico" id="borrar-viejas" style="margin-top:8px" ${e.viejas ? "" : "disabled"}>Borrar fotos viejas…</button>
      <p class="ayuda">Solo se borra la foto; la novedad, la tarea y su texto quedan, con la nota "Foto borrada".</p></div>`;
  alClic("#borrar-viejas", async () => {
    if (!(await confirmar(`Se borrarán ${e.viejas} fotos de más de 6 meses (${mb(e.viejas_bytes)}) en todos los hoteles. Las novedades y tareas quedan. No se puede deshacer.`,
      { boton: "Borrar fotos", peligro: true }))) return;
    const antes = new Date(Date.now() - 182 * 864e5).toISOString();
    let borradas = 0;
    for (;;) {
      const lote = await q(sb.from("fotos").select("id, ruta").is("borrada_en", null).lt("creado_en", antes).limit(100));
      if (!lote.length) break;
      const { error } = await sb.storage.from("fotos").remove(lote.map((f) => f.ruta));
      if (error) throw new Error("No se pudieron borrar: " + error.message);
      await q(sb.from("fotos").update({ borrada_en: new Date().toISOString() }).in("id", lote.map((f) => f.id)));
      borradas += lote.length;
    }
    aviso(`Listo: se borraron ${borradas} fotos.`);
    aFotos(panel);
  }, panel);
}

async function aTodas(panel) {
  const [perfiles, membs] = await Promise.all([
    q(sb.from("perfiles").select("id, nombre, correo, es_admin_global").order("nombre")),
    q(sb.from("membresias").select("perfil_id, rol, activa, hotel:hoteles(nombre, es_prueba), area:areas(nombre)")),
  ]);
  const tarjeta = (p) => {
    const suyas = membs.filter((m) => m.perfil_id === p.id && m.hotel).sort((a, b) => a.hotel.nombre.localeCompare(b.hotel.nombre));
    const lineas = p.es_admin_global ? `<li>Administrador de todos los hoteles</li>`
      : suyas.map((m) => `<li><strong>${esc(m.hotel.nombre)}</strong>${m.hotel.es_prueba ? " (pruebas)" : ""} · ${ROL[m.rol]}${m.area ? " · " + esc(m.area.nombre) : ""}${m.activa ? "" : ` · <span class="chip vencida">Sin acceso</span>`}</li>`).join("")
        || `<li class="meta">No está en ningún hotel</li>`;
    return `<div class="tarjeta" data-buscar="${esc((p.nombre + " " + p.correo).toLowerCase())}"><span class="titulo">${esc(p.nombre)}</span>
      <span class="meta" style="display:block">${esc(p.correo)}</span><ul style="margin:8px 0 0;padding-left:18px">${lineas}</ul></div>`;
  };
  panel.innerHTML = `<p class="ayuda" style="margin-top:0">Cada persona entra con un solo correo y PIN a todos sus hoteles. Para darle acceso a otro hotel, entra a ese hotel y usa "Traer de otro hotel".</p>
    <input type="search" id="todas-buscar" placeholder="Buscar por nombre o correo" aria-label="Buscar persona">
    <p class="meta" id="todas-n">${perfiles.length} personas</p>
    <div id="todas-lista" style="display:grid;gap:8px">${perfiles.map(tarjeta).join("")}</div>`;
  panel.querySelector("#todas-buscar").addEventListener("input", (e) => {
    const f = e.target.value.trim().toLowerCase();
    let n = 0;
    panel.querySelectorAll("#todas-lista > [data-buscar]").forEach((t) => { const ve = !f || t.dataset.buscar.includes(f); t.style.display = ve ? "" : "none"; if (ve) n++; });
    panel.querySelector("#todas-n").textContent = `${n} ${n === 1 ? "persona" : "personas"}`;
  });
}

async function aHoteles(panel) {
  const [hoteles, grupos] = await Promise.all([
    q(sb.from("hoteles").select("*").order("nombre")),
    q(sb.from("grupos").select("*").order("nombre")),
  ]);
  const gNombre = (id) => grupos.find((g) => g.id === id)?.nombre ?? "Sin grupo";
  panel.innerHTML = `<div class="tabla-scroll"><table><thead><tr><th>Hotel</th><th>Grupo</th><th>Estado</th></tr></thead><tbody>
    ${hoteles.map((h) => `<tr><td>${esc(h.nombre)}${h.es_prueba ? " (pruebas)" : ""}</td><td>${esc(gNombre(h.grupo_id))}</td><td>${h.activo ? "Activo" : "Inactivo"}</td></tr>`).join("")}
    </tbody></table></div>
    <h2>Agregar hotel</h2>
    <form id="f-hotel">
      <label for="h-nombre">Nombre</label><input id="h-nombre" name="nombre" type="text" required>
      <label for="h-grupo">Grupo <span class="ayuda">(los hoteles de un grupo pueden compartir novedades y tareas)</span></label>
      <select id="h-grupo" name="grupo"><option value="">Sin grupo (aislado)</option>${grupos.map((g) => `<option value="${g.id}">${esc(g.nombre)}</option>`).join("")}<option value="nuevo">Nuevo grupo…</option></select>
      <div id="h-nuevo" hidden><label for="h-gnombre">Nombre del grupo nuevo</label><input id="h-gnombre" name="gnombre" type="text"></div>
      <p class="ayuda">Se crea con las áreas y tipos de novedad de ${esc(S.hotel.nombre)}, que luego puedes cambiar.</p>
      <div class="acciones"><button class="btn" type="submit">Crear hotel</button></div>
    </form>`;
  const f = panel.querySelector("#f-hotel");
  f.grupo.addEventListener("change", () => (panel.querySelector("#h-nuevo").hidden = f.grupo.value !== "nuevo"));
  alEnviar(f, async (d) => {
    let grupo = d.get("grupo") || null;
    if (grupo === "nuevo") {
      const nombre = String(d.get("gnombre")).trim();
      if (!nombre) throw new Error("Escribe el nombre del grupo.");
      grupo = (await q(sb.from("grupos").insert({ nombre }).select("id").single())).id;
    }
    const h = await q(sb.from("hoteles").insert({ nombre: String(d.get("nombre")).trim(), grupo_id: grupo }).select("*").single());
    await q(sb.from("areas").insert(S.areas.filter((a) => a.activa).map((a) => ({ hotel_id: h.id, nombre: a.nombre }))));
    await q(sb.from("tipos_novedad").insert(S.tipos.filter((t) => t.activo).map((t) => ({ hotel_id: h.id, nombre: t.nombre, color: t.color, urgencia_defecto: t.urgencia_defecto }))));
    await cargarUsuario();
    aviso("Hotel creado. Ya aparece al cambiar de hotel.");
    aHoteles(panel);
  });
}

// ===== Registro (log) =====
function describir(r) {
  const cosa = TABLA[r.tabla] ?? r.tabla;
  const d = r.despues ?? {}, a = r.antes ?? {};
  let detalle = "";
  if (r.accion === "INSERT" && r.tabla === "equipos") detalle = `${d.codigo} · ${d.lugar} (${d.tipo})`;
  else if (r.accion === "INSERT" && r.tabla === "equipo_registros") detalle = `${REG_EQ[d.tipo] ?? d.tipo}${d.externo_nombre ? " por " + d.externo_nombre : ""}${d.texto ? ": " + d.texto : ""}`;
  else if (r.accion === "INSERT") detalle = d.titulo ?? d.descripcion ?? d.texto ?? d.nombre ?? (r.tabla === "checklist_registros" ? `${d.fecha} · ${turnoDe(d.turno_id)}` : null) ?? (r.tabla === "modulos_hotel" ? MODULOS[d.modulo]?.nombre : null) ?? (r.tabla === "membresias" ? `${nombreDe(d.perfil_id)} como ${ROL[d.rol] ?? d.rol}` : "");
  else if (r.accion === "UPDATE") {
    const cambios = Object.keys(d).filter((k) => JSON.stringify(d[k]) !== JSON.stringify(a[k]));
    const nombres = { hecho: "hecho", nombre: "nombre", texto: "texto", areas: "áreas", turno_id: "turno", estado: "estado", asignada_a: "asignada a", rol: "rol", area_id: "área", activa: "acceso", activo: "activo", descripcion: "descripción", urgencia: "urgencia", motivo_anulacion: "motivo",
      codigo: "código", lugar: "lugar", tipo: "tipo", marca: "marca", modelo: "modelo", capacidad: "capacidad", serie: "serie", proveedor: "proveedor", notas: "notas",
      frecuencia_dias: "preventivo cada (días)", proximo_preventivo: "próximo preventivo", ultimo_mant: "último mantenimiento", instalado: "instalado", baja_en: "dado de baja", baja_motivo: "motivo de baja" };
    const val = (k, v) => k === "asignada_a" ? nombreDe(v) : k === "area_id" ? areaDe(v) : k === "estado" ? (EST_N[v] ?? EST_T[v] ?? EST_EQ[v] ?? v ?? "sin confirmar") : k === "rol" ? ROL[v]
      : k === "hecho" ? (v ? "sí" : "no") : k === "turno_id" ? turnoDe(v) : k === "areas" ? (v ?? []).map(areaDe).join(", ") || "ninguna" : String(v ?? "—");
    detalle = cambios.filter((k) => nombres[k]).map((k) => `${nombres[k]}: ${val(k, a[k])} → ${val(k, d[k])}`).join("; ");
    if (r.tabla === "membresias") detalle = nombreDe(d.perfil_id) + (detalle ? " · " + detalle : "");
    if (r.tabla === "checklist_marcas" || r.tabla === "modulos_hotel") detalle = (d.texto ?? MODULOS[d.modulo]?.nombre ?? "") + (detalle ? " · " + detalle : "");
    if (r.tabla === "perfiles") detalle = d.pin ? `PIN de ${nombreDe(r.registro_id)}` : ["nombre", "correo"].filter((k) => a[k] !== d[k]).map((k) => `${k}: ${a[k]} → ${d[k]}`).join("; ");
  } else if (r.accion === "DELETE") detalle = a.nombre ? `${a.nombre} (${a.correo ?? ""})` : r.tabla === "membresias" ? `acceso de ${nombreDe(a.perfil_id)}` : (a.titulo ?? a.nombre ?? "");
  // A qué se refiere el registro y adónde lleva al tocarlo (novedad, tarea, o donde se escribió el comentario)
  const x = r.accion === "DELETE" ? {} : d;
  const enlace = r.tabla === "novedades" ? "novedad/" + r.registro_id : r.tabla === "tareas" ? "tarea/" + r.registro_id
    : r.tabla === "equipos" ? (r.accion === "DELETE" ? null : "equipo/" + r.registro_id) : x.equipo_id && r.tabla !== "fotos" ? "equipo/" + x.equipo_id
    : x.novedad_id ? "novedad/" + x.novedad_id : x.tarea_id ? "tarea/" + x.tarea_id : null;
  const sobre = r.accion === "UPDATE" && ["novedades", "tareas"].includes(r.tabla) ? (x.titulo ?? x.descripcion ?? "")
    : r.accion === "UPDATE" && r.tabla === "equipos" ? `${x.codigo} · ${x.lugar}` : "";
  return { cosa, detalle: String(detalle ?? "").slice(0, 200), sobre: sobre.length > 90 ? sobre.slice(0, 90) + "…" : sobre, enlace };
}

async function vLog(_, params) {
  if (!alMenos("lider")) throw new Error("El registro de actividad es solo para líderes, gerentes y administradores.");
  const hoy = new Date().toISOString().slice(0, 10);
  const f = { desde: params.get("desde") ?? new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10), hasta: params.get("hasta") ?? hoy, tabla: params.get("tabla") ?? "", persona: params.get("persona") ?? "",
    equipo: params.get("equipo") ?? "", area: params.get("area") ?? "" };
  // "Equipos (todo)": fichas, daños, mantenimientos y sus tareas; se puede acotar a un aparato o a un área responsable
  const soloEq = f.tabla === "equipos*";
  const equipos = soloEq ? await q(sb.from("equipos").select("id, codigo, lugar, areas").eq("hotel_id", S.hotel.id).order("codigo")) : [];
  let idsEq = null;
  if (soloEq && (f.equipo || f.area)) {
    const elegidos = equipos.filter((e) => (!f.equipo || e.id === f.equipo) && (!f.area || e.areas.includes(f.area))).map((e) => e.id);
    const [regs, tars] = elegidos.length ? await Promise.all([
      q(sb.from("equipo_registros").select("id").in("equipo_id", elegidos)),
      q(sb.from("tareas").select("id").in("equipo_id", elegidos))]) : [[], []];
    idsEq = [...elegidos, ...regs.map((x) => x.id), ...tars.map((x) => x.id)];
  }
  const consulta = (lim) => {
    let c = sb.from("log_auditoria").select("*").eq("hotel_id", S.hotel.id)
      .gte("en", new Date(f.desde + "T00:00").toISOString()).lt("en", new Date(new Date(f.hasta + "T00:00").getTime() + 864e5).toISOString())
      .order("en", { ascending: false }).limit(lim);
    if (soloEq) c = idsEq ? c.in("registro_id", idsEq.length ? idsEq : [uuid()]) : c.in("tabla", ["equipos", "equipo_registros"]);
    else if (f.tabla) c = c.eq("tabla", f.tabla);
    if (f.persona) c = c.eq("perfil_id", f.persona);
    return c;
  };
  const filas = await q(consulta(300));
  const opt = (v, t, s) => `<option value="${esc(v)}" ${v === s ? "selected" : ""}>${esc(t)}</option>`;
  app.innerHTML = `<h1>Registro de actividad</h1>
    <p class="meta">Todo lo que se crea o cambia queda aquí automáticamente y no se puede editar.${todoElHotel() ? "" : ` Ves lo que toca a ${esc(areasTexto(S.misAreas))}.`}</p>
    <form class="filtros" id="filtros">
      <input type="date" name="desde" value="${f.desde}" aria-label="Desde"><input type="date" name="hasta" value="${f.hasta}" aria-label="Hasta">
      <select name="tabla" aria-label="Qué">${opt("", "Todo", f.tabla)}${S.modulos.some((m) => m.modulo === "equipos") && veoEquipos() ? opt("equipos*", "Equipos (todo)", f.tabla) : ""}${Object.entries(TABLA).map(([k, v]) => opt(k, v[0].toUpperCase() + v.slice(1), f.tabla)).join("")}</select>
      <select name="persona" aria-label="Persona">${opt("", "Todas las personas", f.persona)}${S.personas.map((p) => opt(p.id, p.nombre, f.persona)).join("")}</select>
      ${soloEq ? `<select name="equipo" aria-label="Aparato o lugar">${opt("", "Todos los aparatos", f.equipo)}${equipos.map((e) => opt(e.id, `${e.codigo} · ${e.lugar}`, f.equipo)).join("")}</select>
        <select name="area" aria-label="Área responsable">${opt("", "Todas las áreas", f.area)}${S.areas.filter((a) => equipos.some((e) => e.areas.includes(a.id))).map((a) => opt(a.id, a.nombre, f.area)).join("")}</select>` : ""}
    </form>
    <div class="acciones" style="margin-top:0;margin-bottom:12px"><button class="btn sec chico" id="csv">Descargar para Excel (CSV)</button></div>
    ${filas.length ? filas.map((r) => { const x = describir(r); const et = x.enlace ? "a" : "div"; return `<${et} class="tarjeta log ${x.enlace ? "con-enlace" : ""}" ${x.enlace ? `href="#/${esc(x.enlace)}"` : ""}>
        <div class="meta">${fmtFecha.format(new Date(r.en))} · ${esc(r.perfil_id ? nombreDe(r.perfil_id) : "Sistema")}</div>
        <div><strong>${ACCION[r.accion] ?? r.accion} ${esc(x.cosa)}</strong>${x.detalle ? ": " + esc(x.detalle) : ""}</div>
        ${x.sobre ? `<div class="sobre">${esc(x.sobre)}</div>` : ""}${x.enlace ? `<span class="ir" aria-hidden="true">›</span>` : ""}</${et}>`; }).join("")
      + (filas.length === 300 ? `<p class="ayuda">Se muestran los 300 más recientes. Acota las fechas o descarga el CSV para ver todo.</p>` : "")
    : `<p class="vacio">No hay actividad en estas fechas.</p>`}`;

  const form = document.getElementById("filtros");
  form.querySelectorAll("input, select").forEach((el) => el.addEventListener("change", () => ir("log?" + new URLSearchParams(new FormData(form)))));
  alClic("#csv", async () => {
    const todas = await q(consulta(5000));
    const celda = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lineas = [["Fecha", "Persona", "Acción", "Qué", "Detalle", "Sobre", "Id"].map(celda).join(";")];
    for (const r of todas) {
      const x = describir(r);
      lineas.push([new Date(r.en).toLocaleString("es-CO"), r.perfil_id ? nombreDe(r.perfil_id) : "Sistema", ACCION[r.accion] ?? r.accion, x.cosa, x.detalle, x.sobre, r.registro_id].map(celda).join(";"));
    }
    const blob = new Blob(["﻿" + lineas.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `registro-${S.hotel.nombre.replace(/\W+/g, "-")}-${f.desde}-a-${f.hasta}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

// ===== Mi cuenta =====
function abrirCuenta() {
  if (!S.user) return;
  const d = dialogo(`<div><h2 style="margin-top:0">${esc(S.perfil.nombre)}</h2><p class="meta">${esc(S.perfil.correo)}</p>
    <form id="f-pin"><label for="nuevo-pin">Cambiar mi PIN</label>
      <input id="nuevo-pin" name="pin" type="password" inputmode="numeric" maxlength="6" class="pin" autocomplete="new-password" placeholder="Nuevo PIN">
      <label class="check"><input type="checkbox" id="ver-nuevo-pin"> Mostrar el PIN</label>
      <div class="acciones"><button class="btn sec" type="submit">Guardar PIN</button></div></form>
    <div class="acciones">${S.membresias.length > 1 ? `<button class="btn sec" id="c-hotel">Cambiar de hotel</button>` : ""}
      <button class="btn peligro" id="c-salir">Cerrar sesión</button><button class="btn sec" data-cerrar>Cerrar</button></div></div>`);
  d.querySelector("#ver-nuevo-pin").addEventListener("change", (e) => (d.querySelector("#nuevo-pin").type = e.target.checked ? "text" : "password"));
  alEnviar(d.querySelector("#f-pin"), async (f) => {
    const pin = String(f.get("pin"));
    if (!/^\d{6}$/.test(pin)) throw new Error("El PIN debe tener 6 dígitos.");
    const { error } = await sb.auth.updateUser({ password: pin });
    if (error) throw new Error(/different/i.test(error.message) ? "Ese ya es tu PIN." : esDeRed(error, error.status) ? "Para cambiar el PIN hace falta señal." : error.message);
    await recordarPin(S.user, S.perfil.correo, pin);
    d.close(); aviso("PIN cambiado.");
  });
  alClic("#c-hotel", () => { d.close(); S.hotel = null; ir("hotel"); }, d);
  alClic("#c-salir", async () => {
    const n = porEnviar().length;
    if (n && !(await confirmar(`Tienes ${n === 1 ? "1 cosa" : n + " cosas"} sin enviar. Quedan guardadas en este celular y se enviarán cuando vuelvas a entrar con señal.`, { boton: "Cerrar sesión igual" }))) return;
    d.close(); await salir();
  }, d);
}

// La sesión se cierra tras MIN_INACTIVIDAD minutos sin uso, en cualquier dispositivo.
// La última actividad se guarda para que también aplique si se cerró la pestaña o el celular se bloqueó.
function marcarActividad() {
  if (S.user && Date.now() - (Number(leer("actividad")) || 0) > 15000) guardar("actividad", String(Date.now()));
}
function inactivo() {
  const ultima = Number(leer("actividad")) || 0;
  return ultima > 0 && Date.now() - ultima > MIN_INACTIVIDAD * 60000;
}
async function revisarInactividad() {
  if (S.user && inactivo()) {
    document.querySelectorAll("dialog").forEach((d) => d.close());
    bloquear();
    aviso(`Se pidió el PIN otra vez tras ${MIN_INACTIVIDAD} minutos sin uso.`);
  }
}
["click", "keydown", "touchstart", "scroll"].forEach((ev) => document.addEventListener(ev, marcarActividad, { passive: true }));
document.addEventListener("visibilitychange", () => { if (!document.hidden) revisarInactividad(); });
setInterval(revisarInactividad, 20000);
// ===== Check-in (fotos del documento del huésped) =====
// En el celular: fotos del documento, lectura automática, el huésped escribe su correo y WhatsApp
// ("Pasar al huésped") y se envía. En el PC: "Por pasar a NH" con botones Copiar y "Ya está en NH".
// Las fotos van por un Apps Script (apps-script/checkin) a la carpeta de Drive de la recepción, que
// también lee el documento con el OCR gratis de Drive y guarda un .txt. En la bitácora (tabla checkins)
// quedan solo los datos para copiar, y se borran solos: 1 día después de "Ya está en NH" o a los 3 días.
// Lo que se escribe en el celular solo vive en la memoria de esta pestaña hasta que se envía.
const HABITACIONES = (() => {
  const serie = (pre, desde, hasta, saltar = []) => Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i)
    .filter((n) => !saltar.includes(n)).map((n) => pre + n);
  const camas = (dorm) => "ABCDEFGH".split("").map((l) => `${dorm} ${l}`);
  const cayena = serie("CY", 1, 11);
  const tayrona = [...serie("S", 1, 19, [13]), ...serie("NBH", 1, 4), ...serie("MP", 1, 5),
    ...["ARHUACO", "KANKUAMO", "WIWA", "KOGUI"].flatMap(camas)];
  return {
    "4d333173-5315-4bf2-9a08-e9e087cbf12e": cayena,     // Cayena by Masaya
    "713308e4-0bb2-43f8-95b3-458bb7d9549c": tayrona,    // Masaya Tayrona & Beach Club
    "01bbf191-4096-458e-b174-3c7ab07e0c9a": [...cayena, ...tayrona],   // Hotel de pruebas: las de los dos hoteles
  };
})();
// Lo que acepta el huésped en su pantalla. PENDIENTE: confirmar el texto con Masaya.
const CI_AUTORIZACION = "Autorizo a Masaya a usar mis datos para el registro de mi estadía y para contactarme sobre ella.";
const CAMPOS_CI = [
  ["nombres", "Nombres"], ["primer_apellido", "Primer apellido"], ["segundo_apellido", "Segundo apellido"],
  ["tipo_documento", "Tipo de documento"], ["numero_documento", "Número de documento"],
  ["sexo", "Sexo (M/F)"], ["fecha_nacimiento", "Fecha de nacimiento"], ["lugar_nacimiento", "Lugar de nacimiento"],
  ["nacionalidad", "Nacionalidad"], ["pais_emisor", "País emisor"],
  ["fecha_expedicion", "Fecha de expedición"], ["lugar_expedicion", "Lugar de expedición"],
  ["fecha_vencimiento", "Fecha de vencimiento"],
];
const CI_ICONO = `<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M14 10h4M14 14h3"/>`;
const CAMARA = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>`;
const CI_LADO = 1600;   // la lectura necesita más detalle que las fotos de novedades
let CI = null;
let ciLista = null;     // lo último que llegó de "Por pasar a NH"
// Fotos tomadas seguidas, antes de repartirlas por habitación. Solo en la memoria de esta pestaña.
let CI_LOTE = null;
// Lo nuevo (varias fotos, fotos fijas, girar, contacto escrito por recepción) se prueba primero
// solo en el Hotel de pruebas. Para encenderlo en todos: que ciNuevo() devuelva true.
const CI_HOTEL_PRUEBAS = "01bbf191-4096-458e-b174-3c7ab07e0c9a";
// Encendido en todos los hoteles el 22/12/2026 (Andrew lo pidió para Cayena y Masaya Tayrona).
const ciNuevo = () => true;
// Fecha del check-in (decide la carpeta del día en Drive). Arranca en hoy y recepción la puede cambiar.
const hoyBogota = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
let ciFecha = { valor: hoyBogota(), puesta: false };
const fechaCheckin = () => (ciFecha.puesta ? ciFecha.valor : (ciFecha.valor = hoyBogota()));
let ciCamara = null;    // { stream, el } mientras la cámara de "Tomar fotos seguidas" está abierta
const loteNuevo = () => ({ hotel: S.hotel.id, fotos: [], sel: [], hab: "", pares: true, cola: [] });
function agregarAlLote(fotos) {
  if (!CI_LOTE || CI_LOTE.hotel !== S.hotel.id) CI_LOTE = loteNuevo();
  fotos.forEach((f) => CI_LOTE.fotos.push({ ...f, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), hab: "", reverso: false }));
}
// Gira una foto 90° a la derecha (la imagen misma, así la lectura también la recibe derecha)
async function girarFoto(a) {
  if (!a?.vista || a.mime === "application/pdf") return a;
  const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error("No se pudo girar la foto.")); i.src = a.vista; });
  const c = document.createElement("canvas");
  c.width = img.height; c.height = img.width;
  const g = c.getContext("2d");
  g.translate(c.width / 2, c.height / 2); g.rotate(Math.PI / 2); g.drawImage(img, -img.width / 2, -img.height / 2);
  const vista = c.toDataURL("image/jpeg", 0.85);
  return { ...a, mime: "image/jpeg", vista, base64: vista.split(",")[1] };
}
function cerrarCamara() {
  if (!ciCamara) return;
  ciCamara.stream.getTracks().forEach((t) => t.stop());
  ciCamara.el.remove();
  ciCamara = null;
}
const huespedNuevo = () => ({ archivos: { frente: null, reverso: null }, campos: {}, leido: false, leyendo: false, aviso: "" });
const checkinNuevo = (pestana) => ({ hotel: S.hotel.id, pestana, habitacion: "", otra: false, correo: "", whatsapp: "", autoriza: false,
  huesped: false, enviando: false, huespedes: [huespedNuevo()] });
function borrarCheckin() { cerrarCamara(); CI = null; ciLista = null; CI_LOTE = null; document.body.classList.remove("modo-huesped"); }
// Borrador del check-in en este celular (pedido de Andrew, 22/12/2026): si la Bitácora se bloquea por
// los minutos sin uso, se recarga o se cierra, al volver a entrar siguen las fotos y lo ya leído.
// Es por persona y hotel; se borra al enviar, al descartar, al cerrar sesión o a las 12 horas.
const CI_BORRADOR_H = 12;
const claveBorrador = (hotel) => (S.user ? `ci-borrador:${S.user.id}:${hotel}` : null);
let ciTimerBorrador = null;
function guardarBorrador() {
  const k = CI && claveBorrador(CI.hotel);
  if (!k) return;
  const lote = CI_LOTE && CI_LOTE.hotel === CI.hotel && CI_LOTE.fotos.length ? CI_LOTE : null;
  const hay = lote || CI.habitacion || CI.huespedes.some((h) => h.archivos.frente || h.archivos.reverso || h.leido);
  const foto = hay ? { hora: Date.now(), lote, fecha: ciFecha.puesta ? { ...ciFecha } : null,
    ci: { ...CI, enviando: false, huesped: false, huespedes: CI.huespedes.map((h) => ({ ...h, leyendo: false })) } } : null;
  clearTimeout(ciTimerBorrador);
  ciTimerBorrador = setTimeout(() => {
    (foto ? fotoLocal("guardar", k, foto) : fotoLocal("borrar", k)).catch(() => { /* sin espacio: queda solo en memoria */ });
  }, 500);
}
async function leerBorrador(hotel) {
  const k = claveBorrador(hotel);
  if (!k) return null;
  const b = await fotoLocal("leer", k);
  if (!b?.ci) return null;
  if (Date.now() - b.hora > CI_BORRADOR_H * 3600000) { fotoLocal("borrar", k); return null; }
  return b;
}
async function borrarBorradores() {
  clearTimeout(ciTimerBorrador);
  if (!S.user) return;
  for (const h of S.membresias ?? []) { const id = h.hotel_id ?? h.hotel?.id ?? h.id; if (id) await fotoLocal("borrar", claveBorrador(id)); }
  if (S.hotel?.id) await fotoLocal("borrar", claveBorrador(S.hotel.id));
}
const usaCheckin = () => !!CHECKIN_URL && usaModulo("checkin");

// La extensión de Chrome de NewHotel pide aquí las fotos de un huésped (para el PDF del Cardex).
// Solo responde a la misma página y solo con fotos de la carpeta de este hotel (lo revisa el Apps Script).
window.addEventListener("message", async (e) => {
  const d = e.data;
  if (e.source !== window || e.origin !== location.origin || !d || d.tipo !== "ci-foto-pedir") return;
  const responder = (x) => window.postMessage({ tipo: "ci-foto", id: d.id, ...x }, location.origin);
  try {
    if (!S.hotel || !usaCheckin()) throw new Error("El check-in no está activo aquí.");
    const r = await llamarCheckin({ accion: "foto", id: String(d.id).slice(0, 80) });
    responder({ mime: r.mime, base64: r.base64 });
  } catch (err) { responder({ error: err.message }); }
});

async function llamarCheckin(datos) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error("Tu sesión venció. Sal y vuelve a entrar.");
  let res;
  try {
    // Como texto, para que el navegador no pida un permiso previo que Apps Script no contesta
    res = await fetch(CHECKIN_URL, { method: "POST", body: JSON.stringify({ ...datos, token: session.access_token, hotel: S.hotel.id }) });
  } catch { throw new Error("Sin señal: no se pudo conectar. Inténtalo de nuevo."); }
  let r;
  try { r = await res.json(); } catch { throw new Error("El check-in no respondió bien. Inténtalo de nuevo."); }
  if (!r.ok) throw new Error(r.error || "No se pudo.");
  return r;
}

async function fotoDocumento(archivo) {
  const aB64Url = (blob) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = mal; r.readAsDataURL(blob); });
  if (archivo.type === "application/pdf") {
    if (archivo.size > 5 * 1024 * 1024) throw new Error("El PDF pesa más de 5 MB.");
    return { mime: "application/pdf", base64: (await aB64Url(archivo)).split(",")[1], vista: "" };
  }
  let img;
  try { img = await createImageBitmap(archivo, { imageOrientation: "from-image" }); } catch {
    img = await new Promise((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error("No se pudo abrir esa foto. Prueba con otra."));
      i.src = URL.createObjectURL(archivo);
    });
  }
  const k = Math.min(1, CI_LADO / Math.max(img.width, img.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(img.width * k); lienzo.height = Math.round(img.height * k);
  lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
  img.close?.();
  let url = lienzo.toDataURL("image/jpeg", 0.72);
  if (url.length > 900000) url = lienzo.toDataURL("image/jpeg", 0.55);
  return { mime: "image/jpeg", base64: url.split(",")[1], vista: url };
}

const MAY = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toUpperCase();
// Los datos de un huésped en el orden en que se pasan a NewHotel. El contacto va solo con el titular.
function lineasHuesped(c, titular) {
  const sexo = MAY(c.sexo).charAt(0);
  const tipo = sinTildes(c.tipo_documento);
  const colombiano = tipo.startsWith("cedula de ciudadania") || tipo.startsWith("tarjeta de identidad");
  // Dirección en NewHotel (regla de Andrew, 22/12): colombiano → ciudad donde nació; extranjero → país del pasaporte.
  const soloCiudad = (s) => MAY(String(s ?? "").split(/[(,\/]/)[0]);
  const ciudad = colombiano ? (soloCiudad(c.lugar_nacimiento) || soloCiudad(c.lugar_expedicion) || "COLOMBIA") : MAY(c.pais_emisor || c.nacionalidad);
  let wa = titular ? String(CI.whatsapp || "").replace(/[^\d+]/g, "") : "";
  if (/^3\d{9}$/.test(wa)) wa = "+57" + wa;
  return [
    ["HABITACIÓN", MAY(CI.habitacion)],
    ["TÍTULO", sexo === "M" ? "SR." : sexo === "F" ? "SRA." : ""],
    ["NOMBRES", MAY(c.nombres)],
    ["PRIMER APELLIDO", MAY(c.primer_apellido)],
    ["SEGUNDO APELLIDO", MAY(c.segundo_apellido)],
    ["TIPO DE DOCUMENTO", MAY(c.tipo_documento)],
    ["NÚMERO DE DOCUMENTO", MAY(c.numero_documento)],
    ["FECHA DE EXPEDICIÓN", MAY(c.fecha_expedicion)],
    ["LUGAR DE EXPEDICIÓN", MAY(c.lugar_expedicion)],
    ["FECHA DE VENCIMIENTO", MAY(c.fecha_vencimiento)],
    ["PAÍS DEL DOCUMENTO", colombiano ? "" : MAY(c.pais_emisor)],
    ["NACIONALIDAD", MAY(c.nacionalidad)],
    ["FECHA DE NACIMIENTO", MAY(c.fecha_nacimiento)],
    ["LUGAR DE NACIMIENTO", MAY(c.lugar_nacimiento)],
    ["SEXO", sexo],
    ["CIUDAD (DIRECCIÓN)", ciudad],
    ["CORREO", titular ? String(CI.correo || "").trim().toLowerCase() : ""],
    ["WHATSAPP", wa],
    ["AUTORIZA DATOS", titular && CI.autoriza ? "SÍ" : ""],
  ].filter((x) => x[1]);
}

async function vCheckin() {
  if (!CHECKIN_URL) throw new Error("El check-in todavía no está instalado.");
  if (!usaCheckin()) throw new Error("El check-in es para Recepción y no está activo para ti en este hotel.");
  // En el PC se abre en la lista para copiar; en el celular, en tomar el documento
  if (!CI || CI.hotel !== S.hotel.id) {
    const b = await leerBorrador(S.hotel.id).catch(() => null);
    if (b) {
      CI = b.ci;
      if (b.lote) CI_LOTE = b.lote;
      if (b.fecha) ciFecha = b.fecha;
      setTimeout(() => aviso("Retomé el check-in que quedó a medias."), 0);
    } else CI = checkinNuevo(matchMedia("(min-width: 800px)").matches ? "nh" : "tomar");
  }
  if (!ciLista || ciLista.hotel !== S.hotel.id) ciLista = { hotel: S.hotel.id, checkins: null, error: "", cargando: false };
  document.body.classList.toggle("modo-huesped", CI.huesped);
  const lista = HABITACIONES[S.hotel.id] ?? [];
  app.innerHTML = `<div id="ci"></div>`;
  const raiz = app.querySelector("#ci");
  const ahi = () => CI && rutaActual() === "checkin" && raiz.isConnected;

  const fila = ([k, v]) => `<div class="ci-fila"><span><b>${esc(k)}</b>${esc(v)}</span><button class="btn sec chico" type="button" data-copiar="${esc(v)}">Copiar</button></div>`;
  const pestanas = () => `<div class="ci-pestanas" role="tablist">
    <button type="button" role="tab" data-pestana="tomar" aria-selected="${CI.pestana === "tomar"}">Tomar documento</button>
    <button type="button" role="tab" data-pestana="nh" aria-selected="${CI.pestana === "nh"}">Por pasar a NH${ciLista.checkins ? ` (${ciLista.checkins.filter((c) => !c.enNH).length})` : ""}</button></div>`;

  // ----- Celular: tomar el documento -----
  const caja = (i, lado, rotulo, h) => {
    const a = h.archivos[lado];
    return `<div class="ci-foto-caja"><label class="foto ci-foto">${a ? (a.vista ? `<img src="${a.vista}" alt="${rotulo}">` : "<span>PDF listo</span>") : `<span>${CAMARA}${rotulo}</span>`}
      <input class="oculto" type="file" accept="image/*,application/pdf" data-foto="${i}" data-lado="${lado}"></label>
      ${a?.vista ? `<button type="button" class="btn sec chico" data-girar-foto="${i}" data-lado="${lado}">↻ Girar</button>` : ""}</div>`;
  };
  const huesped = (h, i) => `<div class="tarjeta">
    <div class="titulo">${i ? "Acompañante " + i : "Titular"}${i ? ` <button class="btn sec chico" type="button" data-quitar="${i}" style="float:right">Quitar</button>` : ""}</div>
    ${ciNuevo() && (h.leido || h.leyendo)
      ? `<div class="ci-fotos-fijas">${["frente", "reverso"].filter((l) => h.archivos[l]?.vista).map((l) => `<button type="button" class="ci-ver" data-ver="${i}" data-lado="${l}" aria-label="Ampliar ${l}"><img src="${h.archivos[l].vista}" alt="${l}"></button>`).join("")}</div>
         <p class="ayuda">Toca una foto para ampliarla o girarla. Si la giras, toca “Volver a leer”.</p>`
      : `<div class="fotos">${caja(i, "frente", "Frente", h)}${caja(i, "reverso", "Reverso (si tiene)", h)}</div>`}
    <button class="btn ancho" type="button" data-leer="${i}" ${h.archivos.frente && !h.leyendo ? "" : "disabled"}>${h.leyendo ? "Leyendo y guardando…" : h.leido ? "Volver a leer" : "Leer documento"}</button>
    ${h.aviso ? `<p class="ci-aviso">${esc(h.aviso)}</p>` : ""}
    ${h.campos.dudas?.length ? `<p class="ci-aviso">Revisa o completa: ${esc(h.campos.dudas.join(", "))}.</p>` : ""}
    ${h.leido ? `<div class="ci-campos">${CAMPOS_CI.map(([k, t]) => `<div class="${["nombres", "tipo_documento"].includes(k) ? "ancho" : ""}">
      <label for="ci-${i}-${k}">${t}</label><input id="ci-${i}-${k}" type="text" data-h="${i}" data-c="${k}" class="${h.campos[k] ? "" : "ci-vacio"}" value="${esc(h.campos[k] ?? "")}" autocomplete="off"></div>`).join("")}</div>` : ""}
  </div>`;
  // ----- Celular: varias fotos seguidas, repartidas por habitación -----
  const lotePanel = () => {
    const L = CI_LOTE && CI_LOTE.hotel === S.hotel.id ? CI_LOTE : null;
    const sueltas = L ? L.fotos.filter((f) => !f.hab) : [];
    const habs = L ? [...new Set(L.fotos.filter((f) => f.hab).map((f) => f.hab))] : [];
    const img = (f) => f.vista ? `<img src="${f.vista}" alt="Foto del documento">` : "<span>PDF</span>";
    const elegir = lista.length
      ? `<select id="ci-lote-hab"><option value="">Habitación…</option>${lista.map((n) => `<option ${n === L?.hab ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>`
      : `<input id="ci-lote-hab" type="text" placeholder="Habitación" maxlength="30" autocapitalize="characters" value="${esc(L?.hab ?? "")}">`;
    return `<div class="tarjeta ci-lote"><div class="titulo">Varias habitaciones</div>
      <p class="meta">Toma todas las fotos seguidas y después pasa cada una a su habitación.</p>
      <div class="ci-lote-botones"><button class="btn sec" type="button" id="ci-camara">${CAMARA}Tomar fotos seguidas</button>
        <label class="btn sec">Elegir de la galería<input class="oculto" type="file" accept="image/*" multiple id="ci-lote-galeria"></label></div>
      ${sueltas.length ? `<p class="ci-quien">Sin habitación (${sueltas.length}): toca las de una misma habitación</p>
        <div class="ci-minis">${sueltas.map((f) => { const n = L.sel.indexOf(f.id) + 1;
          return `<div class="ci-mini-caja"><button type="button" class="ci-mini ${n ? "sel" : ""}" data-lote-foto="${f.id}" aria-pressed="${!!n}">${img(f)}${n ? `<span class="ci-num">${n}</span>` : ""}</button>
            <button type="button" class="btn sec chico" data-lote-girar="${f.id}">↻ Girar</button></div>`; }).join("")}</div>
        <label class="check ci-pares"><input type="checkbox" id="ci-lote-pares" ${L.pares ? "checked" : ""}> Van de a dos: frente y reverso, en el orden en que las tocas</label>
        <div class="ci-lote-asignar">${elegir}
          <button class="btn" type="button" id="ci-lote-pasar" ${L.sel.length ? "" : "disabled"}>Pasar ${L.sel.length || ""} a esa habitación</button></div>` : ""}
      ${habs.map((h) => {
        const fs = L.fotos.filter((f) => f.hab === h);
        return `<div class="ci-lote-hab"><div class="ci-lote-cab"><b>${esc(h)}</b><span class="meta">${fs.length} foto${fs.length === 1 ? "" : "s"}</span>
            ${L.cola.includes(h) ? `<span class="meta">En espera: se abre al enviar la actual</span>` : ""}
            <button class="btn chico" type="button" data-lote-abrir="${esc(h)}">Leer ahora</button></div>
          <div class="ci-minis">${fs.map((f, i) => `<div class="ci-mini-caja"><div class="ci-mini">${img(f)}</div>
            ${i ? `<button type="button" class="btn sec chico ${f.reverso ? "ci-on" : ""}" data-lote-reverso="${f.id}">${f.reverso ? "Reverso ✓" : "¿Es reverso?"}</button>` : ""}
            <button type="button" class="btn sec chico" data-lote-girar="${f.id}">↻ Girar</button>
            <button type="button" class="btn sec chico" data-lote-soltar="${f.id}">Quitar</button></div>`).join("")}</div></div>`;
      }).join("")}
      ${L?.fotos.length ? `<p class="ayuda">Con “de a dos” activo, la segunda foto de cada par queda como reverso del mismo documento. Sin esa marca, cada foto es un huésped.</p>
        <button class="btn sec chico" type="button" id="ci-lote-borrar">Descartar todas</button>` : ""}
    </div>`;
  };
  async function abrirLote(hab) {
    if (CI.huespedes.some((h) => h.leido) && !(await confirmar(`Hay un check-in en pantalla sin enviar. ¿Cambiarlo por ${hab}? Lo de pantalla se borra (las fotos ya quedaron en Drive).`, { boton: "Cambiar" }))) return;
    const fs = CI_LOTE.fotos.filter((f) => f.hab === hab);
    const huespedes = [];
    fs.forEach((f) => {
      const a = { mime: f.mime, base64: f.base64, vista: f.vista };
      const ultimo = huespedes[huespedes.length - 1];
      if (f.reverso && ultimo && !ultimo.archivos.reverso) ultimo.archivos.reverso = a;
      else { const h = huespedNuevo(); h.archivos.frente = a; huespedes.push(h); }
    });
    CI = checkinNuevo("tomar");
    CI.habitacion = hab; CI.otra = !lista.includes(hab); CI.huespedes = huespedes.length ? huespedes : [huespedNuevo()];
    CI_LOTE.fotos = CI_LOTE.fotos.filter((f) => f.hab !== hab);
    CI_LOTE.cola = CI_LOTE.cola.filter((x) => x !== hab);
    pintar();
    raiz.querySelector("#ci-huespedes")?.scrollIntoView({ behavior: "smooth" });
    CI.huespedes.forEach((h, i) => { if (h.archivos.frente) leer(i); });
  }
  async function abrirCamara() {
    if (!navigator.mediaDevices?.getUserMedia) return aviso("Este celular no deja usar la cámara aquí. Usa “Elegir de la galería”.", true);
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    } catch { return aviso("No se pudo abrir la cámara. Revisa el permiso de cámara del navegador o usa “Elegir de la galería”.", true); }
    cerrarCamara();
    const el = document.createElement("div");
    el.className = "ci-camara";
    el.innerHTML = `<video autoplay playsinline muted></video><div class="ci-marco" aria-hidden="true"></div>
      <p class="ci-cam-tip">Documento dentro del marco, sin reflejos</p>
      <div class="ci-cam-barra"><span class="ci-cam-n">0 fotos</span>
        <button type="button" class="ci-disparo" aria-label="Tomar foto"></button>
        <button type="button" class="btn" data-cam-listo>Listo</button></div>`;
    document.body.appendChild(el);
    const video = el.querySelector("video");
    video.srcObject = stream;
    ciCamara = { stream, el };
    window.addEventListener("hashchange", cerrarCamara, { once: true });
    let n = 0;
    el.querySelector(".ci-disparo").onclick = async () => {
      if (!video.videoWidth) return;
      const c = document.createElement("canvas");
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext("2d").drawImage(video, 0, 0);
      el.classList.add("ci-flash"); setTimeout(() => el.classList.remove("ci-flash"), 150);
      const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.92));
      try {
        agregarAlLote([await fotoDocumento(blob)]);
        guardarBorrador();
        n++; el.querySelector(".ci-cam-n").textContent = n + (n === 1 ? " foto" : " fotos");
      } catch (err) { aviso(err.message, true); }
    };
    el.querySelector("[data-cam-listo]").onclick = () => { cerrarCamara(); if (ahi()) pintar(); };
  }

  const tomar = () => {
    const listos = CI.huespedes.some((h) => h.leido);
    const contacto = ciNuevo()
      ? `<p class="meta">${CI.autoriza ? "El huésped autorizó el uso de sus datos." : "Escríbelos aquí o pásale el celular al huésped para que los escriba y autorice sus datos. No verá los datos del documento."}</p>`
      : CI.correo || CI.whatsapp
        ? `<p>${esc(CI.correo || "Sin correo")} · ${esc(CI.whatsapp || "Sin WhatsApp")}${CI.autoriza ? " · Autorizó datos" : ""}</p>`
        : `<p class="meta">Pásale el celular al huésped para que escriba su correo y WhatsApp. No verá los datos del documento.</p>`;
    return `<p class="meta">Las fotos quedan en el Drive de recepción de ${esc(S.hotel.nombre)}, en la carpeta del día que elijas.</p>
      <div class="ci-fecha"><label for="ci-fecha">Fecha (carpeta en Drive)</label>
        <input id="ci-fecha" type="date" value="${esc(fechaCheckin())}" max="${esc(hoyBogota())}">
        ${fechaCheckin() !== hoyBogota() ? `<button class="btn sec chico" type="button" id="ci-fecha-hoy">Volver a hoy</button>` : ""}</div>
      ${ciNuevo() ? lotePanel() : ""}
      <label for="ci-hab">Habitación</label>
      <select id="ci-hab"><option value="">Elige…</option>${lista.map((n) => `<option ${n === CI.habitacion && !CI.otra ? "selected" : ""}>${esc(n)}</option>`).join("")}
        <option value="__otra" ${CI.otra ? "selected" : ""}>Otra…</option></select>
      ${CI.otra ? `<input id="ci-otra" type="text" placeholder="Escribe la habitación" maxlength="30" autocapitalize="characters" value="${esc(CI.habitacion)}" style="margin-top:8px">` : ""}
      <div id="ci-huespedes">${CI.huespedes.map(huesped).join("")}</div>
      <button class="btn sec ancho" type="button" id="ci-agregar">+ Agregar acompañante</button>
      <div class="tarjeta"><div class="titulo">Contacto del titular</div>
        ${ciNuevo() ? `<div class="ci-campos"><div><label for="ci-r-correo">Correo</label><input id="ci-r-correo" type="email" inputmode="email" autocomplete="off" autocapitalize="off" value="${esc(CI.correo)}"></div>
          <div><label for="ci-r-wa">WhatsApp</label><input id="ci-r-wa" type="text" inputmode="tel" autocomplete="off" value="${esc(CI.whatsapp)}"></div></div>` : ""}
        ${contacto}
        <button class="btn sec ancho" type="button" id="ci-pasar">${CI.correo || CI.whatsapp ? "Volver a pasar al huésped" : "Pasar al huésped"}</button></div>
      <button class="btn ancho" type="button" id="ci-enviar" ${listos && !CI.enviando ? "" : "disabled"}>${CI.enviando ? "Enviando…" : "Enviar al PC de recepción"}</button>
      <p class="ayuda" style="text-align:center">Aparece en el PC en “Por pasar a NH”, listo para copiar.</p>
      <div class="acciones"><button class="btn sec ancho" type="button" id="ci-nuevo">Empezar de nuevo</button></div>`;
  };

  // ----- Celular en manos del huésped: solo su contacto -----
  const modoHuesped = () => `<div class="ci-huesped">
      <h1>Bienvenido a ${esc(S.hotel.nombre)}</h1>
      <p>Escribe tus datos de contacto, por favor.</p>
      <label for="ci-correo">Correo electrónico</label>
      <input id="ci-correo" type="email" inputmode="email" autocomplete="off" autocapitalize="off" placeholder="correo@ejemplo.com" value="${esc(CI.correo)}">
      <label for="ci-wa">WhatsApp</label>
      <input id="ci-wa" type="text" inputmode="tel" autocomplete="off" placeholder="+57 300 000 0000" value="${esc(CI.whatsapp)}">
      <label class="check"><input type="checkbox" id="ci-autoriza" ${CI.autoriza ? "checked" : ""}> ${esc(CI_AUTORIZACION)}</label>
      <button class="btn ancho" type="button" id="ci-listo">Listo, devolver a recepción</button>
    </div>`;

  // ----- PC: por pasar a NH -----
  const tarjetaNH = (c) => `<div class="tarjeta ${c.enNH ? "ci-hecho" : ""}">
      <div class="titulo">${esc(c.habitacion)} · ${esc(c.titular)}</div>
      <p class="meta">${esc(haceTexto(c.creado))} · por ${esc(c.por)}${c.enNH ? ` · En NH por ${esc(c.enNH.por)}` : ""}</p>
      ${c.enNH ? "" : c.huespedes.map((h) => `<p class="ci-quien" data-fotos="${esc(JSON.stringify((h.fotos ?? []).map((f) => f.id)))}">${esc(h.titulo)}</p>${h.lineas.map(fila).join("")}`).join("")}
      <div class="acciones">${c.enNH
        ? `<button class="btn sec chico" type="button" data-marcar="${esc(c.id)}" data-listo="0">Deshacer</button>`
        : `<button class="btn sec" type="button" data-copiar-todo="${esc(c.id)}">Copiar todo</button>
           <button class="btn" type="button" data-marcar="${esc(c.id)}" data-listo="1" style="flex:1">Ya está en NH</button>`}</div></div>`;
  const porPasar = () => {
    const l = ciLista.checkins;
    const pend = (l ?? []).filter((c) => !c.enNH), hechos = (l ?? []).filter((c) => c.enNH);
    return `<div class="acciones" style="margin-top:0"><button class="btn sec chico" type="button" id="ci-actualizar" ${ciLista.cargando ? "disabled" : ""}>${ciLista.cargando ? "Actualizando…" : "Actualizar"}</button></div>
      ${ciLista.error ? `<p class="ci-aviso">${esc(ciLista.error)}</p>` : ""}
      ${!l ? `<p class="cargando">Cargando…</p>` : pend.length ? pend.map(tarjetaNH).join("") : `<p class="vacio">No hay check-ins por pasar a NH. Se actualiza sola cada 20 segundos.</p>`}
      ${hechos.length ? `<details class="ci-pasados"><summary>Ya pasados a NH (${hechos.length})</summary>${hechos.map(tarjetaNH).join("")}</details>` : ""}`;
  };

  const pintar = () => {
    document.body.classList.toggle("modo-huesped", CI.huesped);
    raiz.innerHTML = CI.huesped ? modoHuesped() : `<h1>Check-in</h1>${pestanas()}${CI.pestana === "nh" ? porPasar() : tomar()}`;    guardarBorrador();
  };
  const copiar = async (t) => {
    try { await navigator.clipboard.writeText(t); aviso("Copiado."); } catch { aviso("No se pudo copiar. Mantén presionado el texto para copiarlo.", true); }
  };
  async function cargarLista() {
    if (ciLista.cargando) return;
    ciLista.cargando = true; if (ahi() && CI.pestana === "nh" && !CI.huesped) pintar();
    try {
      const filas = await q(sb.from("checkins").select("*, por:perfiles!checkins_creado_por_fkey(nombre), nh:perfiles!checkins_en_nh_por_fkey(nombre)")
        .eq("hotel_id", S.hotel.id).order("creado_en", { ascending: false }));
      ciLista.checkins = filas.map((c) => ({ id: c.id, habitacion: c.habitacion, titular: c.titular, creado: c.creado_en, por: c.por?.nombre ?? "—",
        huespedes: c.huespedes, enNH: c.en_nh_en ? { por: c.nh?.nombre ?? "—", cuando: c.en_nh_en } : null }));
      ciLista.error = "";
    }
    catch (err) { ciLista.error = err.message; }
    ciLista.cargando = false;
    // No repinta si la persona está escribiendo o leyendo un documento en la otra pestaña
    if (ahi() && !CI.huesped && (CI.pestana === "nh" || !raiz.contains(document.activeElement))) pintar();
  }
  // Si casi no se leyó, prueba la foto girada a la derecha y a la izquierda (muchas quedan de lado).
  // El Apps Script se queda con la que más datos da y cambia la foto de Drive por la derecha.
  const CLAVES_CI = ["nombres", "primer_apellido", "numero_documento", "fecha_nacimiento", "sexo", "nacionalidad"];
  async function probarGirada(h, r) {
    const antes = typeof r.puntaje === "number" ? r.puntaje : CLAVES_CI.filter((k) => r.campos?.[k]).length;
    const lados = ["frente", "reverso"].filter((l) => h.archivos[l]?.vista && h.archivos[l].mime !== "application/pdf");
    if (antes >= 5 || !lados.length || !h.fotos?.length) return;
    h.aviso = "Casi no se leyó: probando la foto girada…"; if (ahi() && !CI.huesped) pintar();
    try {
      const variantes = [];
      for (const giro of [90, 270]) {
        const archivos = [];
        for (const l of lados) {
          let a = h.archivos[l];
          for (let k = 0; k < giro / 90; k++) a = await girarFoto(a);
          archivos.push({ lado: l, mime: a.mime, base64: a.base64, _a: a });
        }
        variantes.push({ giro, archivos });
      }
      const r2 = await llamarCheckin({ accion: "releer", habitacion: CI.habitacion, fotos: h.fotos, puntajeAntes: antes,
        variantes: variantes.map((v) => ({ giro: v.giro, archivos: v.archivos.map(({ _a, ...x }) => x) })) });
      if (r2.campos && r2.giro) {
        h.campos = r2.campos;
        variantes.find((v) => v.giro === r2.giro).archivos.forEach((x) => { h.archivos[x.lado] = x._a; });
        h.aviso = "La foto estaba de lado: la giré y la volví a leer.";
      } else h.aviso = r.aviso || "";
    } catch (err) { h.aviso = [r.aviso, "No se pudo probar la foto girada: " + err.message].filter(Boolean).join(" "); }
  }
  async function leer(i) {
    const h = CI.huespedes[i];
    if (!CI.habitacion) return aviso("Primero elige la habitación.", true);
    const archivos = ["frente", "reverso"].filter((l) => h.archivos[l]).map((l) => ({ lado: l, mime: h.archivos[l].mime, base64: h.archivos[l].base64 }));
    h.leyendo = true; h.aviso = ""; pintar();
    try {
      const r = await llamarCheckin({ accion: "leer", habitacion: CI.habitacion, numeroHuesped: i + 1, archivos, fecha: fechaCheckin() });
      h.leido = true; h.aviso = r.aviso || "";
      h.fotos = Array.isArray(r.fotos) ? r.fotos.slice(0, 4) : [];
      if (r.campos) h.campos = r.campos;
      // La versión nueva del Apps Script siempre devuelve "fotos": si no llega, se está usando la anterior
      if (!Array.isArray(r.fotos)) h.aviso = [h.aviso, "Ojo: el Apps Script publicado es la versión anterior. Falta Implementar → Gestionar implementaciones → lápiz → Nueva versión."].filter(Boolean).join(" ");
      else await probarGirada(h, r);
    } catch (err) { h.aviso = err.message; }
    h.leyendo = false;
    if (ahi() && !CI.huesped) pintar();
  }

  pintar();
  cargarLista();
  const reloj = setInterval(() => { if (!ahi()) clearInterval(reloj); else if (CI.pestana === "nh" && !CI.huesped) cargarLista(); }, 20000);

  raiz.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.id === "ci-hab") {
      CI.otra = t.value === "__otra"; CI.habitacion = CI.otra ? "" : t.value; pintar();
      if (CI.otra) raiz.querySelector("#ci-otra")?.focus();
    } else if (t.id === "ci-autoriza") CI.autoriza = t.checked;
    else if (t.id === "ci-fecha") {
      ciFecha = t.value ? { valor: t.value, puesta: t.value !== hoyBogota() } : { valor: hoyBogota(), puesta: false };
      pintar();
    }
    else if (t.id === "ci-lote-hab") { if (CI_LOTE) CI_LOTE.hab = t.value; }
    else if (t.id === "ci-lote-pares") { if (CI_LOTE) CI_LOTE.pares = t.checked; }
    else if (t.id === "ci-lote-galeria") {
      const archivos = [...(t.files ?? [])];
      for (const f of archivos) {
        try { agregarAlLote([await fotoDocumento(f)]); } catch (err) { aviso(err.message, true); }
      }
      pintar();
    }
    else if (t.dataset.foto !== undefined) {
      const f = t.files?.[0]; if (!f) return;
      try { CI.huespedes[+t.dataset.foto].archivos[t.dataset.lado] = await fotoDocumento(f); pintar(); }
      catch (err) { aviso(err.message, true); }
    }
  });
  raiz.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.h !== undefined) { CI.huespedes[+t.dataset.h].campos[t.dataset.c] = t.value; t.classList.toggle("ci-vacio", !t.value); }
    else if (t.id === "ci-otra") CI.habitacion = MAY(t.value);
    else if (t.id === "ci-lote-hab" && CI_LOTE) CI_LOTE.hab = MAY(t.value);
    else if (t.id === "ci-correo" || t.id === "ci-r-correo") CI.correo = t.value;
    else if (t.id === "ci-wa" || t.id === "ci-r-wa") CI.whatsapp = t.value;
    guardarBorrador();
  });
  raiz.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b || !CI) return;
    if (b.dataset.pestana) { CI.pestana = b.dataset.pestana; pintar(); if (CI.pestana === "nh") cargarLista(); }
    else if (b.dataset.leer !== undefined) leer(+b.dataset.leer);
    else if (b.id === "ci-camara") abrirCamara();
    else if (b.dataset.girarFoto !== undefined) {
      const hu = CI.huespedes[+b.dataset.girarFoto];
      if (hu?.archivos[b.dataset.lado]) {
        try { hu.archivos[b.dataset.lado] = await girarFoto(hu.archivos[b.dataset.lado]); } catch (err) { aviso(err.message, true); }
        pintar();
      }
    }
    else if (b.dataset.ver !== undefined) {
      const a = CI.huespedes[+b.dataset.ver]?.archivos[b.dataset.lado];
      if (!a?.vista) return;
      const v = document.createElement("div");
      v.className = "ci-visor";
      const hu = CI.huespedes[+b.dataset.ver], lado = b.dataset.lado;
      v.innerHTML = `<img src="${a.vista}" alt="Foto del documento">
        <div class="ci-visor-barra"><button type="button" class="btn sec" data-girar>↻ Girar</button><button type="button" class="btn" data-cerrar>Cerrar</button></div>`;
      v.querySelector("[data-girar]").onclick = async () => {
        try { hu.archivos[lado] = await girarFoto(hu.archivos[lado]); v.querySelector("img").src = hu.archivos[lado].vista; } catch (err) { aviso(err.message, true); }
      };
      v.querySelector("[data-cerrar]").onclick = () => { v.remove(); if (ahi()) pintar(); };
      window.addEventListener("hashchange", () => v.remove(), { once: true });
      document.body.appendChild(v);
    }
    else if (b.dataset.loteFoto && CI_LOTE) {
      const i = CI_LOTE.sel.indexOf(b.dataset.loteFoto);
      if (i === -1) CI_LOTE.sel.push(b.dataset.loteFoto); else CI_LOTE.sel.splice(i, 1);
      pintar();
    } else if (b.id === "ci-lote-pasar" && CI_LOTE) {
      const hab = MAY(CI_LOTE.hab);
      if (!hab) return aviso("Primero elige la habitación.", true);
      if (CI_LOTE.fotos.some((f) => f.hab === hab && !CI_LOTE.sel.includes(f.id)) || (CI.habitacion === hab && CI.huespedes.some((h) => h.leido || h.leyendo)))
        return aviso(`${hab} ya tiene fotos. Elige otra habitación o quita las de ${hab}.`, true);
      // En el orden en que se tocaron; "de a dos" marca como reverso la segunda de cada par
      const elegidas = CI_LOTE.sel.map((id) => CI_LOTE.fotos.find((f) => f.id === id)).filter(Boolean);
      elegidas.forEach((f, i) => { f.hab = hab; f.reverso = CI_LOTE.pares && i % 2 === 1; });
      CI_LOTE.fotos = [...CI_LOTE.fotos.filter((f) => !elegidas.includes(f)), ...elegidas];
      CI_LOTE.sel = []; CI_LOTE.hab = "";
      const ocupado = CI.huespedes.some((h) => h.leido || h.leyendo);
      if (ocupado) { CI_LOTE.cola.push(hab); aviso(`${hab} queda en espera: se abre al enviar la habitación actual.`); pintar(); }
      else abrirLote(hab);
    } else if (b.dataset.loteReverso && CI_LOTE) {
      const f = CI_LOTE.fotos.find((x) => x.id === b.dataset.loteReverso); if (f) f.reverso = !f.reverso; pintar();
    } else if (b.dataset.loteGirar && CI_LOTE) {
      const k = CI_LOTE.fotos.findIndex((x) => x.id === b.dataset.loteGirar);
      if (k === -1) return;
      try { CI_LOTE.fotos[k] = await girarFoto(CI_LOTE.fotos[k]); } catch (err) { aviso(err.message, true); }
      pintar();
    } else if (b.dataset.loteSoltar && CI_LOTE) {
      const f = CI_LOTE.fotos.find((x) => x.id === b.dataset.loteSoltar); if (f) { f.hab = ""; f.reverso = false; } pintar();
    } else if (b.dataset.loteAbrir && CI_LOTE) abrirLote(b.dataset.loteAbrir);
    else if (b.id === "ci-lote-borrar") {
      if (!(await confirmar("¿Descartar todas las fotos que no se han leído? Se borran de esta pantalla.", { boton: "Descartar" }))) return;
      CI_LOTE = null; pintar();
    }
    else if (b.dataset.quitar !== undefined) { CI.huespedes.splice(+b.dataset.quitar, 1); pintar(); }
    else if (b.dataset.copiar !== undefined) copiar(b.dataset.copiar);
    else if (b.dataset.copiarTodo) {
      const c = ciLista.checkins?.find((x) => x.id === b.dataset.copiarTodo);
      if (c) copiar(c.huespedes.map((h) => `--- ${h.titulo} ---\n` + h.lineas.map((x) => x[0] + ": " + x[1]).join("\n")).join("\n\n"));
    } else if (b.dataset.marcar) {
      b.disabled = true;
      try {
        await q(sb.rpc("marcar_checkin", { p_id: b.dataset.marcar, p_listo: b.dataset.listo === "1" }));
        const c = ciLista.checkins?.find((x) => x.id === b.dataset.marcar);
        if (c) c.enNH = b.dataset.listo === "1" ? { por: S.perfil.nombre, cuando: new Date().toISOString() } : null;
      } catch (err) { aviso(err.message, true); }
      if (ahi()) pintar();
    } else if (b.id === "ci-actualizar") cargarLista();
    else if (b.id === "ci-fecha-hoy") { ciFecha = { valor: hoyBogota(), puesta: false }; pintar(); }
    else if (b.id === "ci-agregar") { CI.huespedes.push(huespedNuevo()); pintar(); }
    else if (b.id === "ci-pasar") { CI.huesped = true; pintar(); window.scrollTo(0, 0); raiz.querySelector("#ci-correo")?.focus(); }
    else if (b.id === "ci-listo") { CI.huesped = false; pintar(); window.scrollTo(0, 0); }
    else if (b.id === "ci-enviar") {
      const huespedes = CI.huespedes.map((h, i) => ({ h, i })).filter(({ h }) => h.leido)
        .map(({ h, i }) => ({ titulo: i ? "ACOMPAÑANTE " + i : "TITULAR", lineas: lineasHuesped(h.campos, i === 0), fotos: h.fotos ?? [] }));
      const c = CI.huespedes[0].campos;
      CI.enviando = true; pintar();
      try {
        const datos = { habitacion: CI.habitacion, titular: MAY([c.primer_apellido, c.nombres].join(" ")).slice(0, 80), huespedes };
        // Primero Drive: guarda el .txt y une frente y reverso de cada huésped en un PDF. Así el PC
        // y la extensión ya reciben el PDF. Si Drive falla, igual se envía con las fotos sueltas.
        let sinDrive = false;
        try {
          const r = await llamarCheckin({ accion: "guardar", ...datos, fecha: fechaCheckin() });
          (Array.isArray(r?.pdfs) ? r.pdfs : []).forEach((x) => { if (huespedes[x.i] && x.id) huespedes[x.i].fotos = [{ id: x.id, lado: "pdf" }]; });
        } catch { sinDrive = true; }
        await q(sb.from("checkins").insert({ hotel_id: S.hotel.id, ...datos }));
        aviso(sinDrive ? "Enviado al PC, pero no se guardó el registro en Drive." : "Enviado. Ya aparece en el PC en “Por pasar a NH”.", sinDrive);
        CI = checkinNuevo("tomar");
        cargarLista();
        const siguiente = CI_LOTE?.hotel === S.hotel.id ? CI_LOTE.cola[0] : null;
        if (siguiente && ahi()) { abrirLote(siguiente); return; }
      } catch (err) { aviso(err.message, true); CI.enviando = false; }
      if (ahi()) { pintar(); window.scrollTo(0, 0); }
    } else if (b.id === "ci-nuevo") {
      if (CI.huespedes.some((h) => h.leido) && !(await confirmar("¿Empezar de nuevo? Lo de esta pantalla no se ha enviado y se borra (las fotos ya quedaron en Drive).", { boton: "Empezar de nuevo" }))) return;
      CI = checkinNuevo("tomar"); pintar(); window.scrollTo(0, 0);
    }
  });
}

// ===== Arranque =====
async function arrancar() {
  // Si la última vez se dejó abierta y pasó el tiempo, se pide el PIN otra vez
  if (inactivo()) { guardar("bloqueada", "1"); guardar("actividad", null); }
  // Si ya se está en la entrada, ir() no cambia la dirección y hay que pintarla aquí
  const aEntrar = () => (location.hash === "#/entrar" || rutaActual() === "e" ? enrutar() : ir("entrar"));
  if (leer("bloqueada")) return aEntrar();
  try {
    if (!(await cargarUsuario())) return aEntrar();
  } catch (err) {
    S.user = null;
    if (/Sin señal/.test(err.message)) {
      aviso("Sin señal, y este celular todavía no tiene tus datos guardados. Abre la página una vez con señal.", true);
      return aEntrar();
    }
    aviso(err.message, true);
    await sb.auth.signOut();
    return ir("entrar");
  }
  let guardado = null;
  try { guardado = localStorage.getItem("hotel"); } catch { /* sin almacenamiento */ }
  const elegido = S.membresias.find((m) => m.hotel_id === guardado) ?? (S.membresias.length === 1 ? S.membresias[0] : null);
  if (elegido) await entrarAlHotel(elegido.hotel_id);
  guardar("actividad", String(Date.now()));
  const destino = location.hash.replace(/^#\/?/, "").split("/")[0];
  let volver = null;
  try { volver = sessionStorage.getItem("volver"); sessionStorage.removeItem("volver"); } catch { /* sin almacenamiento */ }
  if (volver && destino === "entrar") location.hash = volver;
  else if (!S.hotel && RUTAS_EQUIPO.includes(destino)) enrutar();
  else if (!S.hotel) ir("hotel");
  else if (!destino || ["entrar", "hotel"].includes(destino)) ir("inicio");
  else enrutar();
  pintarSenal();
  enviarPendientes();
}

document.getElementById("btn-cuenta").addEventListener("click", abrirCuenta);
document.getElementById("senal").addEventListener("click", abrirPendientes);
document.getElementById("btn-mas").addEventListener("click", abrirMas);
document.querySelector("#menu .nueva").addEventListener("click", abrirNueva);
document.getElementById("btn-hotel").addEventListener("click", () => { if (S.membresias.length > 1) { S.hotel = null; ir("hotel"); } });
window.addEventListener("hashchange", enrutar);
sb.auth.onAuthStateChange((evento) => { if (evento === "SIGNED_OUT" && S.user) { S.user = null; S.hotel = null; ir("entrar"); } });
arrancar();

// Para abrir la página sin señal (sw.js). Se le pasa la librería de Supabase ya cargada para que la guarde.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready).then((reg) => {
    const urls = performance.getEntriesByType("resource").map((r) => r.name).filter((u) => u.startsWith("https://cdn.jsdelivr.net/"));
    reg.active?.postMessage({ tipo: "guardar", urls });
  }).catch(() => { /* sin esto la página funciona igual, solo que no abre sin señal */ });
}
