-- Deshace la migración 024 (Equipos con QR). Solo con permiso de Andrew; antes, volver la página a la versión anterior.
-- OJO: borra los aparatos, su historial y las fotos de aparatos (los archivos quedan en Storage).
-- Las tareas que se crearon desde un aparato se quedan, solo pierden el enlace al aparato.
select cron.unschedule('bitacora-preventivos') where exists (select 1 from cron.job where jobname = 'bitacora-preventivos');
drop function if exists crear_tareas_preventivo();

-- Fotos: quitar las de aparatos y volver a las reglas de la 019
alter table fotos disable trigger trg_no_borrar_fotos;
delete from fotos where equipo_id is not null or equipo_registro_id is not null;
alter table fotos enable trigger trg_no_borrar_fotos;
alter table fotos drop constraint if exists fotos_un_destino;
drop index if exists fotos_equipo_idx;
drop index if exists fotos_equipo_registro_idx;
alter policy ver on fotos using (
  (novedad_id is not null and exists (select 1 from novedades n where n.id = novedad_id))
  or (tarea_id is not null and exists (select 1 from tareas t where t.id = tarea_id)));
alter policy crear on fotos with check (autor_id = auth.uid() and (
  (novedad_id is not null and exists (select 1 from novedades n where n.id = novedad_id))
  or (tarea_id is not null and exists (select 1 from tareas t where t.id = tarea_id))));
alter table fotos drop column if exists equipo_registro_id;
alter table fotos drop column if exists equipo_id;
alter table fotos add constraint fotos_check check ((novedad_id is null) <> (tarea_id is null));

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
                           (select hotel_id from tareas where id = new.tarea_id));
  if new.comentario_id is not null and not exists (select 1 from comentarios c where c.id = new.comentario_id
      and c.novedad_id is not distinct from new.novedad_id and c.tarea_id is not distinct from new.tarea_id) then
    raise exception 'Ese comentario no es de esta novedad o tarea.';
  end if;
  if new.ruta <> new.hotel_id || '/' || new.id || '.jpg' then
    raise exception 'Ruta de foto no válida.';
  end if;
  select count(*) into v_cuantas from fotos f
  where f.novedad_id is not distinct from new.novedad_id and f.tarea_id is not distinct from new.tarea_id
    and f.comentario_id is not distinct from new.comentario_id and f.de_cierre = new.de_cierre;
  if v_cuantas >= 3 then raise exception 'Máximo 3 fotos.'; end if;
  return new;
end $$;
revoke execute on function fn_foto() from public, anon, authenticated;

-- Log del líder: versión de la 014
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
    else false end, false)
$$;
revoke execute on function log_de_mis_areas(uuid, text, uuid, jsonb, jsonb) from public, anon;
grant execute on function log_de_mis_areas(uuid, text, uuid, jsonb, jsonb) to authenticated;

drop function if exists dar_de_baja_equipo(uuid, date, text, uuid);
drop function if exists registrar_mantenimiento(uuid, uuid, text, date, text, text, text, text, text);
drop function if exists reportar_dano(uuid, text, boolean, boolean);
drop function if exists equipo_publico(uuid);

drop index if exists tareas_equipo_idx;
alter table tareas drop column if exists equipo_motivo;
alter table tareas drop column if exists equipo_id;

drop table if exists equipo_registros;
drop table if exists equipos;
drop function if exists fn_equipo();
drop function if exists puedo_editar_equipos(uuid);
drop function if exists puedo_ver_equipo(uuid, uuid[]);
drop function if exists soy_de_mantenimiento(uuid);
drop function if exists equipos_activo(uuid);
drop function if exists areas_mantenimiento(uuid);

delete from modulos_hotel where modulo = 'equipos';
alter table modulos_hotel drop constraint if exists modulos_hotel_modulo_check;
alter table modulos_hotel add constraint modulos_hotel_modulo_check check (modulo in ('checklist'));
