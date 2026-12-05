-- Deshace la migración 023 (solo con permiso de Andrew; antes, volver la página a la versión anterior).
-- Borra quién dio "Entendido" a los avisos y quién sigue qué novedad; las novedades y comentarios no se tocan.
drop trigger if exists trg_mov_por_comentario on comentarios;
drop trigger if exists trg_seguir_novedad on novedades;
drop trigger if exists trg_mov_novedad on novedades;
drop trigger if exists trg_hora_lectura on novedad_lecturas;
drop policy if exists releer on novedad_lecturas;
drop table if exists novedad_seguidas;
drop table if exists aviso_vistos;
drop function if exists fn_mov_por_comentario(), fn_seguir_novedad(), fn_mov_novedad(), fn_hora_lectura();
-- fn_operador_solo_estado y fn_auditar: volver a pegar las versiones de 017 y 001 antes de quitar las columnas
create or replace function fn_operador_solo_estado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or old.autor_id = auth.uid() or mi_rol(old.hotel_id) >= 'jefe_servicio' then
    return new;
  end if;
  if new.estado not in ('abierta', 'seguimiento', 'cerrada') or old.estado = 'anulada' then
    raise exception 'Solo quien escribió la novedad o un jefe puede anularla.';
  end if;
  if (to_jsonb(new) - 'estado' - 'creado_en') <> (to_jsonb(old) - 'estado' - 'creado_en') then
    raise exception 'Solo puedes cambiar el estado de esta novedad.';
  end if;
  return new;
end $$;
create or replace function fn_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_hotel uuid; v_new jsonb; v_old jsonb;
begin
  v_new := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_hotel := coalesce((v_new->>'hotel_id')::uuid, (v_old->>'hotel_id')::uuid);
  insert into log_auditoria(hotel_id, tabla, accion, registro_id, antes, despues)
  values (v_hotel, tg_table_name, tg_op,
          coalesce((v_new->>'id')::uuid, (v_old->>'id')::uuid), v_old, v_new);
  return coalesce(new, old);
end $$;
alter table novedades drop column if exists mov_en, drop column if exists mov_por, drop column if exists mov_que,
  drop column if exists mov_texto, drop column if exists seguimientos;
