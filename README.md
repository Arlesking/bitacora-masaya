# Bitácora Masaya

Bitácora web de turnos para hoteles: novedades, entrega de turno, tareas y registro de actividad. Funciona en el navegador del celular o del computador, sin instalar nada.

## Cómo está hecha

- **Página**: HTML, CSS y JavaScript sin compilación (`index.html`, `css/`, `js/`). Se publica gratis con GitHub Pages.
- **Datos y usuarios**: Supabase (plan gratis). La seguridad vive en la base de datos: cada consulta pasa por reglas por fila (RLS) según el hotel y el rol de la persona.
- **Creación de usuarios y cambio de PIN**: función `supabase/functions/gestionar-usuario`, porque necesita la clave de servicio, que nunca va en la página.

## Roles

| Rol | Puede |
| --- | --- |
| Administrador | Todo, en todos los hoteles. Crea hoteles, grupos y gerentes. Es el único que cambia áreas, tipos de novedad y módulos. |
| Gerente | Todo su hotel: ve todo, manda avisos a todo el hotel o a cualquier área, agrega y cambia personas (hasta líder) y ve el registro. No cambia ajustes. |
| Líder | Una o varias áreas: ve lo de ellas, les manda avisos, asigna sus tareas, arma sus turnos y checklists y ve el registro de lo que toca a sus áreas. |
| Jefe de servicio | Su área: asigna sus tareas, le manda avisos y cierra novedades. |
| Operador | Crear novedades y mandar tareas a la bandeja de cualquier área, comentar, marcar checklists, tomar y completar tareas de su área y pasarlas a un compañero (con motivo, hasta 2 veces). |

Las novedades no se borran: se anulan con un motivo. Todo cambio queda en `log_auditoria`, escrito por la base de datos.

## Seguimiento de novedades

- **Último movimiento**: cada novedad guarda quién la movió por última vez, cuándo, qué fue (un seguimiento o un cambio de estado) y cuántos seguimientos lleva. Lo llena la base de datos (migración 023); la tarjeta lo muestra sin abrirla y las listas se ordenan por eso.
- **Por leer**: una novedad vuelve a "Por leer" cuando otra persona le agrega un seguimiento o le cambia el estado después de la última vez que la abriste. Entran las movidas en los últimos 3 días y las que sigues de las últimas 2 semanas.
- **Las que sigo**: cada quien sigue sola las novedades que escribió, las dirigidas a él y las que comentó. Se puede dejar de seguir o seguir a mano.
- **Grupos**: Esperan respuesta (abiertas sin ningún seguimiento), En seguimiento, Cerradas hoy, Las que sigo, Urgentes, Mi área y Todas. El buscador también busca en los seguimientos.
- **Alerta de olvido**: abierta sin respuesta desde hace 2 horas, o un día sin movimiento.
- **Por dentro**: el seguimiento se ve como conversación, con una línea "Nuevo desde tu última visita" y botones rápidos: Sigue igual, Ya se resolvió (pide una nota y la cierra) y Necesito ayuda (sube la urgencia a Alta; el operador puede hacerlo en lo que le toca).

## Avisos (Tener en cuenta)

Los avisos vigentes se ven en una franja arriba de todas las pantallas (menos Mi turno, que los muestra completos). Al entrar al hotel, los que la persona no ha visto salen primero en "Antes de empezar" con un botón "Entendido". Quien creó el aviso, el jefe o líder de sus áreas y el gerente ven cuántos lo vieron y quién falta.

## Tareas

Toda tarea pertenece a un área. Cualquiera puede mandar una tarea a la bandeja de cualquier área del hotel (por ejemplo, recepción le pide a mantenimiento arreglar algo). Allí alguien del área la toma, o el jefe, el líder o el gerente se la asigna a una persona; elegir persona es solo de ellos. Quien tiene una tarea puede pasarla a un compañero del área o devolverla a la bandeja, con un motivo que queda en la tarea, hasta 2 veces; después solo el jefe, el líder o el gerente la mueve. Las tareas que llevan más de 2 horas en la bandeja sin que nadie las tome se marcan en rojo. La base de datos aplica estas reglas (migración 021).

## Módulos

Algunas secciones son módulos que el administrador enciende por hotel en **Ajustes → Módulos**, eligiendo qué áreas los usan. El gerente los ve siempre que estén encendidos; el resto del personal (líderes incluidos) solo en sus áreas elegidas. La base de datos aplica la misma regla (`puedo_usar_modulo`), así que ocultarlo en el menú no es la única barrera.

- **Checklist**: el líder arma listas por área y por turno (o para todos los turnos) en **Ajustes → Checklists**. El personal del área marca cada punto en su turno; queda guardado quién y cuándo, y cada día y turno queda en el historial. Los días anteriores no se pueden cambiar.

## Sin señal

En Tayrona la señal se cae seguido, así que la página sigue funcionando sin ella:

- **Abrir y ver**: `sw.js` guarda la página y lo último que se cargó. Siempre intenta primero la red; sin señal, o si no responde en unos segundos, muestra lo guardado.
- **Anotar**: las novedades, los comentarios y las marcas del checklist que no se pueden enviar quedan en el celular como "pendientes de enviar" (franja amarilla arriba) y salen solos, en orden, cuando vuelve la señal. Cada cosa lleva su id desde el celular, así que reintentar nunca la duplica. Lo demás (cambiar estados, asignar tareas, ajustes) necesita señal.
- **Entrar**: tras 10 minutos sin uso se pide el PIN otra vez, pero la sesión queda guardada para poder entrar sin señal. Sin señal solo entra quien entró por última vez en ese celular, con su PIN (se guarda una huella del PIN, no el PIN; tras 5 intentos fallidos hay que entrar con señal). **Cerrar sesión** borra todo del celular.

## Base de datos

Las migraciones están en `supabase/migrations/` y se aplican en orden.

## Hotel de pruebas

Existe un "Hotel de pruebas" separado para ensayar sin mezclar datos reales.
