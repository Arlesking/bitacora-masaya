-- Deshace la 026 (solo con permiso de Andrew; antes, volver la página a la versión anterior).
-- El QR vuelve a ser público y el correctivo deja de preguntar por limpieza/preventivo.
drop function if exists registrar_mantenimiento(uuid, uuid, text, date, text, text, text, text, text, boolean);
alter table equipo_registros drop column if exists incluye_preventivo;
create or replace function equipo_publico(p_id uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', e.id, 'hotel_id', e.hotel_id, 'hotel', h.nombre, 'codigo', e.codigo, 'tipo', e.tipo, 'lugar', e.lugar,
    'estado', e.estado, 'falla_desde', e.falla_desde,
    'tomada', exists (select 1 from tareas t where t.equipo_id = e.id and t.equipo_motivo = 'dano'
                      and t.estado in ('pendiente', 'en_curso') and t.asignada_a is not null),
    'ultimo_mant', e.ultimo_mant, 'ultimo_mant_tipo', e.ultimo_mant_tipo, 'proximo_preventivo', e.proximo_preventivo,
    'baja_en', e.baja_en,
    'reemplazo', (select json_build_object('id', r.id, 'codigo', r.codigo, 'lugar', r.lugar) from equipos r where r.id = e.reemplazado_por))
  from equipos e join hoteles h on h.id = e.hotel_id
  where e.id = p_id and (equipos_activo(e.hotel_id) or es_admin())
$$;
revoke execute on function equipo_publico(uuid) from public;
grant execute on function equipo_publico(uuid) to anon, authenticated;

create or replace function registrar_mantenimiento(p_id uuid, p_equipo uuid, p_tipo text, p_fecha date, p_texto text, p_queda text,
  p_externo_nombre text default null, p_externo_empresa text default null, p_externo_tel text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare e equipos; v_texto text := nullif(btrim(p_texto), ''); v_ext text := nullif(btrim(p_externo_nombre), '');
begin
  select * into e from equipos where id = p_equipo;
  if e.id is null then raise exception 'Ese aparato no existe.'; end if;
  if e.baja_en is not null then raise exception 'Este aparato está dado de baja.'; end if;
  if not soy_de_mantenimiento(e.hotel_id) then raise exception 'Solo el área de Mantenimiento registra mantenimientos.'; end if;
  if p_tipo not in ('preventivo', 'correctivo') then raise exception 'Elige si fue preventivo o correctivo.'; end if;
  if p_queda not in ('funciona', 'falla', 'fuera') then raise exception 'Elige cómo queda el aparato.'; end if;
  if v_texto is null then raise exception 'Cuenta qué se hizo.'; end if;
  if p_fecha is null or p_fecha > current_date or p_fecha < current_date - 365 then raise exception 'Revisa la fecha.'; end if;
  insert into equipo_registros (id, hotel_id, equipo_id, tipo, fecha, texto, queda, externo_nombre, externo_empresa, externo_tel)
  values (coalesce(p_id, gen_random_uuid()), e.hotel_id, e.id, p_tipo, p_fecha, v_texto, p_queda,
          v_ext, case when v_ext is not null then nullif(btrim(p_externo_empresa), '') end,
          case when v_ext is not null then nullif(btrim(p_externo_tel), '') end)
  returning id into p_id;
  update equipos set
    estado = p_queda,
    falla_desde = case when p_queda = 'funciona' then null else coalesce(falla_desde, now()) end,
    ultimo_mant_tipo = case when ultimo_mant is null or p_fecha >= ultimo_mant then p_tipo else ultimo_mant_tipo end,
    ultimo_mant = greatest(ultimo_mant, p_fecha),
    ultimo_preventivo = case when p_tipo = 'preventivo' then greatest(ultimo_preventivo, p_fecha) else ultimo_preventivo end,
    proximo_preventivo = case when p_tipo = 'preventivo' and frecuencia_dias is not null
      then greatest(ultimo_preventivo, p_fecha) + frecuencia_dias else proximo_preventivo end
  where id = e.id;
  -- Tareas del aparato que quedan resueltas
  update tareas set estado = 'hecha', completada_en = now(),
    nota_cierre = 'Resuelta con el mantenimiento ' || p_tipo || ' del ' || to_char(p_fecha, 'DD/MM/YYYY') || '.'
  where equipo_id = e.id and estado in ('pendiente', 'en_curso')
    and ((p_queda = 'funciona') or (p_tipo = 'preventivo' and equipo_motivo = 'preventivo'));
  return p_id;
end $$;
revoke execute on function registrar_mantenimiento(uuid, uuid, text, date, text, text, text, text, text) from public, anon;
grant execute on function registrar_mantenimiento(uuid, uuid, text, date, text, text, text, text, text) to authenticated;

