# Extensión "Check-in Bitácora → NewHotel" (prototipo 0.5.1)

Pasa los datos del check-in de la Bitácora (Check-in → Por pasar a NH) a la ficha del huésped en NewHotel.
**No guarda nada en NewHotel:** recepción revisa y presiona Guardar. No cambia nada en la Bitácora.

## Cómo se usa
1. En el celular: Bitácora → Check-in → foto del documento → enviar (como ya funciona).
2. En el PC, en el mismo Chrome, deja abierta la Bitácora en Check-in → **Por pasar a NH** (en cualquier pestaña).
3. En NewHotel: abrir la reserva → lápiz del huésped → botón azul abajo a la izquierda **"Llenar desde check-in"**
   (muestra cuántos hay por pasar) → tocar el huésped. Arriba sale primero el de la misma habitación o el mismo apellido.
4. Revisar la ficha, Guardar, y en la Bitácora marcar **"Ya está en NH"**.

También se puede elegir a mano: en "Por pasar a NH", botón **"Llenar en NewHotel"** del huésped; ese queda de primero.

## Qué llena
- Perfil: sexo, título (Sr./Sra.), nombre, apellidos, fecha de nacimiento, nacionalidad, Check-In y Check-Out
  (iguales a Llegada y Salida de la reserva). El email solo si está vacío (los acompañantes con el del titular).
- Información > Personal: dirección (colombiano: ciudad donde nació; extranjero: país del pasaporte), país,
  ciudad (la de nacimiento; si es extranjero y no existe, una ciudad grande de su país) y la provincia que pone
  NewHotel sola. Luego toca el botón de copiar para que quede igual en Fiscal.
- Información > Contactos: teléfono y móvil con el WhatsApp (escoge el indicativo del país).
- Información > Documentos: Doc. Identificación o Pasaporte (número, fechas, lugar y país), marca "Nº Fiscal",
  régimen fiscal 49 y responsabilidad R-99-PN.
- Cardex: con la reserva ya guardada, abre "Cardex" desde la ficha del huésped y toca "Subir documento del check-in".
  Arma un PDF con el frente y el reverso (NewHotel solo acepta PDF) llamado "HABITACIÓN - NOMBRE.pdf" y lo sube en
  Documentos → Adicionar. Las fotos las trae la Bitácora (debe estar abierta en Por pasar a NH y decir "fotos listas").
- Nunca guarda: recepción revisa y presiona Guardar. Si algo no se pudo, la extensión dice cuáles campos revisar.
- Funciona con NewHotel en español o en inglés.

## Instalación (una vez por computador de recepción)
1. Descomprimir la carpeta `checkin-extension` en el computador.
2. En Chrome: abrir `chrome://extensions` → activar **Modo de desarrollador** (arriba a la derecha)
   → **Cargar descomprimida** → elegir la carpeta.
3. Recargar la Bitácora (F5) y NewHotel. Junto a "Actualizar" en Por pasar a NH debe decir "Extensión de NewHotel conectada".

No necesita PIN, claves ni otro Apps Script.

## Ojo
- El botón de la Bitácora aparece si la Bitácora se abre en una dirección `...github.io/...bitacora...`.
  Si se abre en otra dirección, hay que ajustar `manifest.json`.
- Lo elegido en la Bitácora queda en ese Chrome hasta 2 horas o hasta que se llena la ficha (se borra al llenar).
- Si NewHotel cambia la ficha, algún campo puede dejar de llenarse: la extensión avisa cuáles revisar.
- Sirve hasta el paso a Cloudbeds (3 feb 2027).
