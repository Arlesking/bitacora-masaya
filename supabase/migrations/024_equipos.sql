-- Módulo "Equipos": mantenimiento de aparatos con código QR (diciembre 2026).
--
-- 1. Cada aparato tiene su ficha (código, qué es, dónde está, áreas responsables, estado, marca,
--    modelo, preventivo cada X días...). Se enciende por hotel en Ajustes → Módulos, como el
--    checklist. Las "áreas del módulo" son las que arreglan (Mantenimiento).
-- 2. El QR de cada aparato abre una página pública (sin entrar) con lo básico: qué es, dónde está,
--    el estado y las fechas de mantenimiento. Nada de nombres, notas, fotos ni historial.
-- 3. Reportar daño: cualquiera con usuario en el hotel. Crea una tarea en la bandeja de
--    Mantenimiento ligada al aparato (urgencia Alta si afecta a un huésped ahora).
-- 4. Registrar mantenimiento (preventivo o correctivo): solo quien es del área de Mantenimiento.
--    Lo firma siempre quien entró a la app; si lo hizo un técnico externo se anotan sus datos.
--    Si el aparato queda funcionando, se cierran solas las tareas abiertas del aparato.
-- 5. Ven las fichas: Mantenimiento, los líderes de las áreas responsables, el gerente y el
--    administrador. Agregan, editan y dan de baja: el líder de Mantenimiento, el gerente y el
--    administrador.
-- 6. Cada día a las 6 a. m. (Colombia) se crea sola la tarea del preventivo 7 días antes de la fecha.
-- 7. Todo queda en el registro de actividad (el líder ve lo de los aparatos que ve).
--
-- Para deshacer: supabase/deshacer/024_quitar_equipos.sql

-- ===== El módulo =====
alter table modulos_hotel drop constraint if exists modulos_hotel_modulo_check;
alter table modulos_hotel add constraint modulos_hotel_modulo_check check (modulo in ('checklist', 'equipos'));
-- Apagado en todos los hoteles; el área que arregla es Mantenimiento si existe
insert into modulos_hotel (hotel_id, modulo, activo, areas)
select h.id, 'equipos', false, coalesce((select array_agg(a.id) from areas a where a.hotel_id = h.id and a.activa and lower(a.nombre) = 'mantenimiento'), '{}')
from hoteles h
on conflict (hotel_id, modulo) do nothing;

-- ===== Fichas =====
create table equipos (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hoteles(id),
  codigo text not null check (length(btrim(codigo)) between 1 and 20),
  tipo text not null check (length(btrim(tipo)) between 1 and 80),
  lugar text not null check (length(btrim(lugar)) between 1 and 80),
  areas uuid[] not null default '{}',                  -- áreas responsables (reciben los avisos)
  estado text check (estado in ('funciona', 'falla', 'fuera')),   -- null = sin confirmar
  falla_desde timestamptz,
  marca text, modelo text, capacidad text, serie text, proveedor text, notas text,
  instalado date,                                      -- null = no se sabe
  instalado_aprox boolean not null default false,      -- true = solo se sabe el año
  frecuencia_dias integer check (frecuencia_dias between 1 and 3650),   -- null = aún no se sabe
  proximo_preventivo date,
  ultimo_mant date,
  ultimo_mant_tipo text check (ultimo_mant_tipo in ('preventivo', 'correctivo')),
  ultimo_preventivo date,
  creado_en timestamptz not null default now(),
  creado_por uuid references perfiles(id) default auth.uid(),
  baja_en date,
  baja_motivo text,
  reemplazado_por uuid references equipos(id),
  unique (hotel_id, codigo)
);
create index equipos_hotel_idx on equipos (hotel_id) where baja_en is null;

-- Daños, mantenimientos y bajas de cada aparato (su hoja de vida)
create table equipo_registros (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references hoteles(id),
  equipo_id uuid not null references equipos(id),
  tipo text not null check (tipo in ('dano', 'preventivo', 'correctivo', 'baja')),
  fecha date not null default current_date,           -- cuándo se hizo (puede ser un día anterior)
  creado_en timestamptz not null default now(),
  autor_id uuid references perfiles(id) default auth.uid(),   -- null = cargado de la hoja de vida en papel
  texto text,
  queda text check (queda in ('funciona', 'falla', 'fuera')),
  afecta_huesped boolean,
  tarea_id uuid references tareas(id),
  externo_nombre text, externo_empresa text, externo_tel text
);
create index equipo_registros_equipo_idx on equipo_registros (equipo_id, fecha desc);

alter table tareas add column if not exists equipo_id uuid references equipos(id);
alter table tareas add column if not exists equipo_motivo text check (equipo_motivo in ('dano', 'preventivo'));
create index if not exists tareas_equipo_idx on tareas (equipo_id) where equipo_id is not null;

-- ===== Permisos =====
-- Áreas que arreglan (las del módulo) y si el módulo está encendido
create or replace function areas_mantenimiento(p_hotel uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce((select areas from modulos_hotel where hotel_id = p_hotel and modulo = 'equipos'), '{}')
$$;
create or replace function equipos_activo(p_hotel uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select activo from modulos_hotel where hotel_id = p_hotel and modulo = 'equipos'), false)
$$;
-- Soy de Mantenimiento en este hotel (el administrador siempre, para configurarlo y probarlo)
create or replace function soy_de_mantenimiento(p_hotel uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select es_admin() or (equipos_activo(p_hotel) and areas_mantenimiento(p_hotel) && mis_areas(p_hotel))
$$;
-- Ve la ficha: Mantenimiento, el líder de un área responsable, el gerente y el administrador
create or replace function puedo_ver_equipo(p_hotel uuid, p_areas uuid[]) returns boolean
language sql stable security definer set search_path = public as $$
  select es_admin() or (equipos_activo(p_hotel) and (
    mi_rol(p_hotel) >= 'gerente'
    or areas_mantenimiento(p_hotel) && mis_areas(p_hotel)
    or (mi_rol(p_hotel) >= 'lider' and p_areas && mis_areas(p_hotel))))
$$;
-- Agrega, edita y da de baja: el líder de Mantenimiento, el gerente y el administrador
create or replace function puedo_editar_equipos(p_hotel uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select es_admin() or (equipos_activo(p_hotel) and (
    mi_rol(p_hotel) >= 'gerente'
    or (mi_rol(p_hotel) >= 'lider' and areas_mantenimiento(p_hotel) && mis_areas(p_hotel))))
$$;
revoke execute on function areas_mantenimiento(uuid), equipos_activo(uuid), soy_de_mantenimiento(uuid),
  puedo_ver_equipo(uuid, uuid[]), puedo_editar_equipos(uuid) from public, anon;
grant execute on function areas_mantenimiento(uuid), equipos_activo(uuid), soy_de_mantenimiento(uuid),
  puedo_ver_equipo(uuid, uuid[]), puedo_editar_equipos(uuid) to authenticated;

alter table equipos enable row level security;
alter table equipo_registros enable row level security;
create policy ver on equipos for select using (puedo_ver_equipo(hotel_id, areas));
create policy crear on equipos for insert with check (puedo_editar_equipos(hotel_id));
create policy editar on equipos for update using (puedo_editar_equipos(hotel_id)) with check (puedo_editar_equipos(hotel_id));
-- Los registros se escriben solo con las funciones de abajo; se ven si se ve el aparato
create policy ver on equipo_registros for select using (exists (select 1 from equipos e where e.id = equipo_id));

-- Al guardar la ficha: códigos en mayúscula, el próximo preventivo se calcula si cambia la frecuencia,
-- y no se cambia de hotel. La fecha de alta y quién la creó no se tocan.
create or replace function fn_equipo() returns trigger
language plpgsql set search_path = public as $$
begin
  new.codigo := upper(btrim(new.codigo));
  new.tipo := btrim(new.tipo);
  new.lugar := btrim(new.lugar);
  if tg_op = 'UPDATE' then
    new.hotel_id := old.hotel_id;
    new.creado_en := old.creado_en;
    new.creado_por := old.creado_por;
    if new.frecuencia_dias is distinct from old.frecuencia_dias and new.proximo_preventivo is not distinct from old.proximo_preventivo then
      new.proximo_preventivo := case when new.frecuencia_dias is null then null
        else coalesce(new.ultimo_preventivo, current_date) + new.frecuencia_dias end;
    end if;
    if new.proximo_preventivo is null and new.frecuencia_dias is not null then
      new.proximo_preventivo := coalesce(new.ultimo_preventivo, current_date) + new.frecuencia_dias;
    end if;
    if new.estado = 'funciona' then new.falla_desde := null;
    elsif new.estado in ('falla', 'fuera') and new.falla_desde is null then new.falla_desde := now(); end if;
  else
    new.creado_en := now();
    if new.proximo_preventivo is null and new.frecuencia_dias is not null then
      new.proximo_preventivo := coalesce(new.ultimo_preventivo, current_date) + new.frecuencia_dias;
    end if;
  end if;
  return new;
end $$;
revoke execute on function fn_equipo() from public, anon, authenticated;
create trigger trg_equipo before insert or update on equipos for each row execute function fn_equipo();
create trigger trg_audit_equipos after insert or update or delete on equipos for each row execute function fn_auditar();
create trigger trg_audit_equipo_registros after insert or update or delete on equipo_registros for each row execute function fn_auditar();

-- ===== Página pública del QR =====
-- La puede abrir cualquiera que tenga el enlace (el id no se puede adivinar), sin entrar.
-- Solo responde si el módulo está encendido en el hotel (o si quien mira es el administrador).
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

-- ===== Reportar daño =====
-- Crea la tarea en la bandeja de Mantenimiento y deja el aparato "con falla" o "fuera de servicio".
-- Devuelve el id de la tarea (las fotos van en la tarea).
create or replace function reportar_dano(p_equipo uuid, p_texto text, p_se_puede_usar boolean, p_afecta_huesped boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare e equipos; v_area uuid; v_tarea uuid; v_texto text := nullif(btrim(p_texto), '');
begin
  select * into e from equipos where id = p_equipo;
  if e.id is null then raise exception 'Ese aparato no existe.'; end if;
  if e.baja_en is not null then raise exception 'Este aparato está dado de baja.'; end if;
  if not (es_admin() or (equipos_activo(e.hotel_id) and mi_rol(e.hotel_id) is not null)) then
    raise exception 'No tienes acceso a este hotel.';
  end if;
  if v_texto is null then raise exception 'Cuenta qué le pasa al aparato.'; end if;
  v_area := (areas_mantenimiento(e.hotel_id))[1];
  if v_area is null then raise exception 'Falta elegir el área de Mantenimiento en Ajustes → Módulos.'; end if;
  insert into tareas (hotel_id, creado_por, titulo, descripcion, area_id, urgencia, equipo_id, equipo_motivo)
  values (e.hotel_id, auth.uid(), 'Daño ' || e.codigo || ' · ' || e.lugar,
          v_texto || case when p_afecta_huesped then E'\n\nAfecta a un huésped ahora.' else '' end
                  || case when not p_se_puede_usar then E'\nNo se puede usar.' else '' end,
          v_area, case when p_afecta_huesped then 'alta'::urgencia_t else 'media'::urgencia_t end, e.id, 'dano')
  returning id into v_tarea;
  insert into equipo_registros (hotel_id, equipo_id, tipo, texto, queda, afecta_huesped, tarea_id)
  values (e.hotel_id, e.id, 'dano', v_texto, case when p_se_puede_usar then 'falla' else 'fuera' end, p_afecta_huesped, v_tarea);
  update equipos set estado = case when not p_se_puede_usar or estado = 'fuera' then 'fuera' else 'falla' end,
    falla_desde = coalesce(falla_desde, now())
  where id = e.id;
  return v_tarea;
end $$;
revoke execute on function reportar_dano(uuid, text, boolean, boolean) from public, anon;
grant execute on function reportar_dano(uuid, text, boolean, boolean) to authenticated;

-- ===== Registrar mantenimiento =====
-- p_id lo pone la página para poder subir las fotos a este registro.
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

-- ===== Dar de baja =====
-- Sale de las listas y de los avisos; su historial queda. Las tareas abiertas del aparato se cancelan.
create or replace function dar_de_baja_equipo(p_equipo uuid, p_fecha date, p_motivo text, p_reemplazo uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare e equipos; v_motivo text := nullif(btrim(p_motivo), '');
begin
  select * into e from equipos where id = p_equipo;
  if e.id is null then raise exception 'Ese aparato no existe.'; end if;
  if e.baja_en is not null then raise exception 'Este aparato ya está dado de baja.'; end if;
  if not puedo_editar_equipos(e.hotel_id) then raise exception 'Solo el líder de Mantenimiento, el gerente o el administrador dan de baja.'; end if;
  if v_motivo is null then raise exception 'Escribe el motivo.'; end if;
  if p_fecha is null or p_fecha > current_date then raise exception 'Revisa la fecha.'; end if;
  if p_reemplazo is not null and not exists (select 1 from equipos r where r.id = p_reemplazo and r.hotel_id = e.hotel_id and r.id <> e.id) then
    raise exception 'El aparato que lo reemplaza no es de este hotel.';
  end if;
  insert into equipo_registros (hotel_id, equipo_id, tipo, fecha, texto)
  values (e.hotel_id, e.id, 'baja', p_fecha, v_motivo);
  update equipos set baja_en = p_fecha, baja_motivo = v_motivo, reemplazado_por = p_reemplazo where id = e.id;
  update tareas set estado = 'cancelada', nota_cierre = 'El aparato se dio de baja.'
  where equipo_id = e.id and estado in ('pendiente', 'en_curso');
end $$;
revoke execute on function dar_de_baja_equipo(uuid, date, text, uuid) from public, anon;
grant execute on function dar_de_baja_equipo(uuid, date, text, uuid) to authenticated;

-- ===== Fotos del aparato y de cada mantenimiento =====
alter table fotos add column if not exists equipo_id uuid references equipos(id);
alter table fotos add column if not exists equipo_registro_id uuid references equipo_registros(id);
alter table fotos drop constraint if exists fotos_check;
alter table fotos add constraint fotos_un_destino check (num_nonnulls(novedad_id, tarea_id, equipo_id, equipo_registro_id) = 1);
create index if not exists fotos_equipo_idx on fotos (equipo_id) where equipo_id is not null;
create index if not exists fotos_equipo_registro_idx on fotos (equipo_registro_id) where equipo_registro_id is not null;

create or replace function fn_foto() returns trigger
language plpgsql set search_path = public as $$
declare v_cuantas int;
begin
  if tg_op = 'UPDATE' then
    -- Lo único que cambia es que se borró el archivo
    if (to_jsonb(new) - 'borrada_en') <> (to_jsonb(old) - 'borrada_en') or old.borrada_en is not null or new.borrada_en is null then
      raise exception 'Una foto no se puede cambiar.';
    end if;
    return new;
  end if;
  new.autor_id := auth.uid();
  new.borrada_en := null;
  new.hotel_id := coalesce((select hotel_id from novedades where id = new.novedad_id),
                           (select hotel_id from tareas where id = new.tarea_id),
                           (select hotel_id from equipos where id = new.equipo_id),
                           (select hotel_id from equipo_registros where id = new.equipo_registro_id));
  if new.comentario_id is not null and not exists (select 1 from comentarios c where c.id = new.comentario_id
      and c.novedad_id is not distinct from new.novedad_id and c.tarea_id is not distinct from new.tarea_id) then
    raise exception 'Ese comentario no es de esta novedad o tarea.';
  end if;
  if new.ruta <> new.hotel_id || '/' || new.id || '.jpg' then
    raise exception 'Ruta de foto no válida.';
  end if;
  select count(*) into v_cuantas from fotos f
  where f.novedad_id is not distinct from new.novedad_id and f.tarea_id is not distinct from new.tarea_id
    and f.equipo_id is not distinct from new.equipo_id and f.equipo_registro_id is not distinct from new.equipo_registro_id
    and f.comentario_id is not distinct from new.comentario_id and f.de_cierre = new.de_cierre
    and f.borrada_en is null;
  if v_cuantas >= 3 then raise exception 'Máximo 3 fotos.'; end if;
  return new;
end $$;
revoke execute on function fn_foto() from public, anon, authenticated;

alter policy ver on fotos using (
  (novedad_id is not null and exists (select 1 from novedades n where n.id = novedad_id))
  or (tarea_id is not null and exists (select 1 from tareas t where t.id = tarea_id))
  or (equipo_id is not null and exists (select 1 from equipos e where e.id = equipo_id))
  or (equipo_registro_id is not null and exists (select 1 from equipo_registros r where r.id = equipo_registro_id)));
alter policy crear on fotos with check (autor_id = auth.uid() and (
  (novedad_id is not null and exists (select 1 from novedades n where n.id = novedad_id))
  or (tarea_id is not null and exists (select 1 from tareas t where t.id = tarea_id))
  or (equipo_id is not null and exists (select 1 from equipos e where e.id = equipo_id and puedo_editar_equipos(e.hotel_id)))
  or (equipo_registro_id is not null and exists (select 1 from equipo_registros r where r.id = equipo_registro_id
      and r.autor_id = auth.uid() and r.creado_en > now() - interval '1 day'))));
-- ===== Registro de actividad =====
-- El líder ve también lo de los aparatos que puede ver.
create or replace function log_de_mis_areas(p_hotel uuid, p_tabla text, p_registro uuid, p_antes jsonb, p_despues jsonb)
returns boolean language sql stable set search_path = public as $$
  with d as (select coalesce(p_despues, p_antes) as j)
  select coalesce(case p_tabla
    when 'novedades' then exists (select 1 from novedades n where n.id = p_registro)
    when 'tareas' then exists (select 1 from tareas t where t.id = p_registro)
    when 'comentarios' then exists (select 1 from novedades n where n.id = ((select j from d)->>'novedad_id')::uuid)
                         or exists (select 1 from tareas t where t.id = ((select j from d)->>'tarea_id')::uuid)
    when 'avisos' then exists (select 1 from avisos a where a.id = p_registro)
    when 'turnos' then ((select j from d)->>'area_id')::uuid = any(mis_areas(p_hotel))
    when 'membresias' then ((select j from d)->>'area_id')::uuid = any(mis_areas(p_hotel))
                        or exists (select 1 from jsonb_array_elements_text(coalesce((select j from d)->'areas', '[]')) x
                                   where x::uuid = any(mis_areas(p_hotel)))
    when 'checklist_plantillas' then exists (select 1 from checklist_plantillas p where p.id = p_registro)
    when 'checklist_items' then exists (select 1 from checklist_plantillas p where p.id = ((select j from d)->>'plantilla_id')::uuid)
    when 'checklist_registros' then exists (select 1 from checklist_registros r where r.id = p_registro)
    when 'checklist_marcas' then exists (select 1 from checklist_registros r where r.id = ((select j from d)->>'registro_id')::uuid)
    when 'equipos' then exists (select 1 from equipos e where e.id = p_registro)
    when 'equipo_registros' then exists (select 1 from equipos e where e.id = ((select j from d)->>'equipo_id')::uuid)
    else false end, false)
$$;
revoke execute on function log_de_mis_areas(uuid, text, uuid, jsonb, jsonb) from public, anon;
grant execute on function log_de_mis_areas(uuid, text, uuid, jsonb, jsonb) to authenticated;

-- ===== Tarea automática del preventivo =====
-- 7 días antes de la fecha, si el aparato tiene frecuencia y no tiene ya una tarea de preventivo abierta.
-- La tarea queda a nombre de quien agregó el aparato (la base de datos no tiene un usuario propio).
create or replace function crear_tareas_preventivo() returns integer
language plpgsql security definer set search_path = public as $$
declare e record; n integer := 0;
begin
  for e in
    select q.*, (areas_mantenimiento(q.hotel_id))[1] as area_mant
    from equipos q
    where q.baja_en is null and q.frecuencia_dias is not null and q.proximo_preventivo <= current_date + 7
      and equipos_activo(q.hotel_id) and q.creado_por is not null
      and not exists (select 1 from tareas t where t.equipo_id = q.id and t.equipo_motivo = 'preventivo'
                      and t.estado in ('pendiente', 'en_curso'))
  loop
    continue when e.area_mant is null;
    insert into tareas (hotel_id, creado_por, titulo, descripcion, area_id, urgencia, fecha_limite, equipo_id, equipo_motivo)
    values (e.hotel_id, e.creado_por, 'Preventivo ' || e.codigo || ' · ' || e.lugar,
            'Tarea automática: el preventivo de este aparato toca el ' || to_char(e.proximo_preventivo, 'DD/MM/YYYY')
              || ' (cada ' || e.frecuencia_dias || ' días). Al registrar el mantenimiento preventivo se cierra sola.',
            e.area_mant, 'media', (e.proximo_preventivo + time '23:59') at time zone 'America/Bogota', e.id, 'preventivo');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function crear_tareas_preventivo() from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('bitacora-preventivos', '0 11 * * *', 'select public.crear_tareas_preventivo()');
