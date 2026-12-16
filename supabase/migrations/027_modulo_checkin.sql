-- Módulo Check-in: foto del documento del huésped, lectura automática y datos para copiar a NewHotel.
-- La bitácora NO guarda nada del huésped: fotos y datos van a la carpeta de Drive de cada recepción
-- (apps-script/checkin). Aquí solo se agrega el interruptor del módulo, que queda APAGADO en todos
-- los hoteles y con Recepción como área que lo usa. El administrador lo enciende en Ajustes → Módulos.
-- El Apps Script pregunta puedo_usar_modulo(hotel, 'checkin') con la sesión de la persona antes de guardar.

alter table modulos_hotel drop constraint if exists modulos_hotel_modulo_check;
alter table modulos_hotel add constraint modulos_hotel_modulo_check check (modulo in ('checklist', 'equipos', 'checkin'));

insert into modulos_hotel (hotel_id, modulo, activo, areas)
select h.id, 'checkin', false, coalesce(array_agg(a.id) filter (where a.id is not null), '{}')
from hoteles h
left join areas a on a.hotel_id = h.id and a.activa and a.nombre ilike 'recepci%'
group by h.id
on conflict (hotel_id, modulo) do nothing;
