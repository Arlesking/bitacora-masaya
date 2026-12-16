# Check-in: la parte que guarda en Drive

La pantalla de check-in está dentro de la bitácora (Más → Check-in). Este Apps Script es lo que
guarda las fotos y el .txt en la carpeta de Drive de cada recepción y lee el documento con el OCR
gratis de Drive. La bitácora (Supabase) no guarda nada del huésped.

Quién puede usarlo lo decide la bitácora: el script pregunta, con la sesión de la persona, si tiene
el módulo Check-in activo en ese hotel. Ya no hay PIN aparte.

## Instalar (una vez)
1. Entra a script.google.com **con la cuenta dueña de las carpetas de recepción** (o una que pueda
   escribir en ellas). Nuevo proyecto → nómbralo "Check-in bitácora".
2. Copia los cuatro archivos: `Codigo.gs`, `Lector.gs`, `Config.gs` y `appsscript.json`
   (este último: Configuración del proyecto → "Mostrar el archivo de manifiesto").
3. En `Config.gs` cambia cada `PEGAR_ID_CARPETA_...` por el id de la carpeta (lo que va después de
   `/folders/` en la dirección de la carpeta). Para el Hotel de pruebas usa una carpeta de prueba.
4. Ejecuta `probarCarpetas` una vez: Google pide permisos; acéptalos. El registro debe mostrar la carpeta de hoy de cada hotel.
5. Implementar → Nueva implementación → Aplicación web. Ejecutar como: **yo**. Quién tiene acceso: **cualquier usuario**.
6. Copia la dirección que termina en `/exec` y pégala en `js/config.js` de la bitácora, en `CHECKIN_URL`.
7. En la bitácora: Ajustes → Módulos → Check-in → Activo, con Recepción marcada. Primero en el Hotel de pruebas.

Si después cambias el código: Implementar → Administrar implementaciones → editar → Nueva versión
(así la dirección `/exec` no cambia).

## Ojo
- Guarda documentos de identidad (Ley 1581): revisa quién tiene acceso a esas carpetas de Drive.
- "Cualquier usuario" solo significa que la dirección responde; sin una sesión válida de la bitácora con
  el módulo activo, el script no guarda ni lee nada.
