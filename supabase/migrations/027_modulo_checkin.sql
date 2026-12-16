-- Módulo Check-in: foto del documento del huésped, lectura automática y datos para pasar a NewHotel.
-- Las FOTOS van a la carpeta de Drive de cada recepción (apps-script/checkin), nunca a la bitácora.
-- Aquí quedan, por poco tiempo, solo los datos para copiar y pegar en NewHotel: el celular los envía
-- y el PC de recepción los ve en "Por pasar a NH". Se borran solos:
--   * 1 día después de marcarlos "Ya está en NH", o
--   * 3 días después de enviarlos, aunque nadie los haya marcado.
-- No llevan registro de actividad (el log guardaría los datos para siempre).
-- El módulo queda APAGADO en todos los hoteles, con Recepción como área. Se enciende en Ajustes → Módulos.

alter table modulos_hotel drop constraint if exists modulos_hotel_modulo_check;
alter table modulos_hotel add constraint modulos_hotel_modulo_check check (modulo in ('checklist', 'equipos', 'checkin'));

insert into modulos_hotel (hotel_id, modulo, activo, areas)
select h.id, 'checkin', false, coalesce(array_agg(a.id) filter (where a.id is not null), '{}')
from hoteles h
left join areas a on a.hotel_id = h.id and a.activa and a.nombre ilike 'recepci%'
group by h.id
on conflict (hotel_id, modulo) do nothing;

create table checkins (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hoteles(id),
  habitacion text not null check (length(habitacion) between 1 and 30),
  titular text not null default '' check (length(titular) <= 80),
  -- [{ "titulo": "TITULAR", "lineas": [["NOMBRES", "JUAN"], ...] }, ...]
  huespedes jsonb not null check (jsonb_typeof(huespedes) = 'array' and pg_column_size(huespedes) < 20000),
  creado_por uuid not null default auth.uid() references perfiles(id),
  creado_en timestamptz not null default now(),
  en_nh_por uuid references perfiles(id),
  en_nh_en timestamptz
);
create index checkins_hotel on checkins (hotel_id, creado_en desc);

alter table checkins enable row level security;
-- Lo ve y lo marca quien tiene el módulo en ese hotel (Recepción, gerente, administrador)
create policy ver on checkins for select using (puedo_usar_modulo(hotel_id, 'checkin'));
create policy crear on checkins for insert
  with check (puedo_usar_modulo(hotel_id, 'checkin') and creado_por = auth.uid() and en_nh_en is null and en_nh_por is null);
-- Marcar "Ya está en NH" o deshacerlo: solo esas dos columnas, con quien lo hace
create or replace function marcar_checkin(p_id uuid, p_listo boolean) returns checkins
language plpgsql security definer set search_path = public as $$
declare c checkins;
begin
  select * into c from checkins where id = p_id;
  if c.id is null or not puedo_usar_modulo(c.hotel_id, 'checkin') then
    raise exception 'Ese check-in ya no está en la lista.';
  end if;
  update checkins set en_nh_en = case when p_listo then now() end, en_nh_por = case when p_listo then auth.uid() end
  where id = p_id returning * into c;
  return c;
end $$;
revoke execute on function marcar_checkin(uuid, boolean) from public, anon;
grant execute on function marcar_checkin(uuid, boolean) to authenticated;
revoke all on checkins from anon;

-- Borrado automático cada hora
create or replace function borrar_checkins_viejos() returns void
language sql security definer set search_path = public as $$
  delete from checkins where en_nh_en < now() - interval '1 day' or creado_en < now() - interval '3 days';
$$;
revoke execute on function borrar_checkins_viejos() from public, anon, authenticated;
select cron.schedule('bitacora-borrar-checkins', '17 * * * *', 'select public.borrar_checkins_viejos()');
