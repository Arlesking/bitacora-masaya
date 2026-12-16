-- Deshace 027: quita el módulo Check-in y los datos pendientes de pasar a NH (duran máximo 3 días).
-- Las fotos siguen en el Drive de recepción: esto no las toca. Antes, revertir la página.
select cron.unschedule('bitacora-borrar-checkins');
drop function if exists borrar_checkins_viejos();
drop function if exists marcar_checkin(uuid, boolean);
drop table if exists checkins;
delete from modulos_hotel where modulo = 'checkin';
alter table modulos_hotel drop constraint if exists modulos_hotel_modulo_check;
alter table modulos_hotel add constraint modulos_hotel_modulo_check check (modulo in ('checklist', 'equipos'));
