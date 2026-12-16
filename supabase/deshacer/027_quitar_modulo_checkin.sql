-- Deshace 027: quita el interruptor del módulo Check-in. No borra nada del huésped porque la
-- bitácora nunca guardó nada (todo está en el Drive de recepción). Antes, revertir la página.
delete from modulos_hotel where modulo = 'checkin';
alter table modulos_hotel drop constraint if exists modulos_hotel_modulo_check;
alter table modulos_hotel add constraint modulos_hotel_modulo_check check (modulo in ('checklist', 'equipos'));
