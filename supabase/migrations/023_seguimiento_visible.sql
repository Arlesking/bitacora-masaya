-- Que el seguimiento se vea y que los avisos no se pierdan (diciembre 2026).
--
-- 1. Cada novedad guarda su último movimiento: cuándo, quién, qué fue (creada, seguimiento o
--    cambio de estado), las primeras palabras y cuántos seguimientos lleva. Lo llena la base
--    de datos; la página no lo puede cambiar a mano. Sirve para mostrarlo en la tarjeta,
--    ordenar por lo último que se movió y saber qué novedades esperan respuesta.
-- 2. "Leída" ahora guarda la última vez que la persona la abrió (antes solo la primera), para
--    que un seguimiento nuevo la devuelva a "Por leer".
-- 3. Avisos: quién dio "Entendido" a cada aviso. Lo ve cada quien de sí mismo, y de todos
--    quien creó el aviso, el jefe o líder de sus áreas y el gerente.
-- 4. "Las que sigo": cada quien sigue sola las novedades que escribió, las dirigidas a él y
--    las que comentó; puede dejar de seguir o seguir a mano.
-- 5. "Necesito ayuda": el operador puede subir a Alta una novedad que le toca (antes solo
--    podía cambiar el estado).

-- El registro de actividad no anota cuando solo cambia el último movimiento (ya está el comentario)
create or replace function fn_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_hotel uuid; v_new jsonb; v_old jsonb;
  mov text[] := array['mov_en', 'mov_por', 'mov_que', 'mov_texto', 'seguimientos'];
begin
  v_new := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  if tg_op = 'UPDATE' and (v_new - mov) = (v_old - mov) then
    return new;
  end if;
  v_hotel := coalesce((v_new->>'hotel_id')::uuid, (v_old->>'hotel_id')::uuid);
  insert into log_auditoria(hotel_id, tabla, accion, registro_id, antes, despues)
  values (v_hotel, tg_table_name, tg_op,
          coalesce((v_new->>'id')::uuid, (v_old->>'id')::uuid), v_old, v_new);
  return coalesce(new, old);
end $$;

-- ===== 1. Último movimiento =====
alter table novedades
  add column if not exists mov_en timestamptz,
  add column if not exists mov_por uuid references perfiles(id),
  add column if not exists mov_que text check (mov_que in ('creada', 'comentario', 'estado')),
  add column if not exists mov_texto text,
  add column if not exists seguimientos integer not null default 0;

-- Lo que ya existe: el último comentario, o la creación si no tiene
update novedades n set
  seguimientos = c.total,
  mov_en = coalesce(c.ultimo_en, n.creado_en),
  mov_por = coalesce(c.ultimo_por, n.autor_id),
  mov_que = case when c.total > 0 then 'comentario' else 'creada' end,
  mov_texto = left(c.ultimo_texto, 160)
from (
  select nv.id, count(co.id)::int as total,
    (array_agg(co.creado_en order by co.creado_en desc))[1] as ultimo_en,
    (array_agg(co.autor_id order by co.creado_en desc))[1] as ultimo_por,
    (array_agg(co.texto order by co.creado_en desc))[1] as ultimo_texto
  from novedades nv left join comentarios co on co.novedad_id = nv.id
  group by nv.id) c
where c.id = n.id;
-- Si el último cambio de estado es posterior al último comentario, ese es el último movimiento
update novedades n set mov_en = l.en, mov_por = l.perfil_id, mov_que = 'estado', mov_texto = null
from (
  select distinct on (registro_id) registro_id, en, perfil_id
  from log_auditoria
  where tabla = 'novedades' and accion = 'UPDATE' and antes->>'estado' is distinct from despues->>'estado'
  order by registro_id, en desc) l
where l.registro_id = n.id and l.en > n.mov_en;

alter table novedades alter column mov_en set default now();
alter table novedades alter column mov_en set not null;
create index if not exists novedades_mov_en_idx on novedades (hotel_id, mov_en desc);

-- La página no escribe estos campos: solo los triggers. Un cambio de estado cuenta como movimiento.
create or replace function fn_mov_novedad() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.mov_en := new.creado_en; new.mov_por := new.autor_id; new.mov_que := 'creada';
    new.mov_texto := null; new.seguimientos := 0;
    return new;
  end if;
  if coalesce(current_setting('bitacora.mov', true), '') <> '1' then
    new.mov_en := old.mov_en; new.mov_por := old.mov_por; new.mov_que := old.mov_que;
    new.mov_texto := old.mov_texto; new.seguimientos := old.seguimientos;
  end if;
  if new.estado is distinct from old.estado then
    new.mov_en := now();
    new.mov_por := coalesce(auth.uid(), old.mov_por);
    new.mov_que := 'estado';
    -- Si la misma persona acaba de escribir un seguimiento (p. ej. la nota al cerrar), se conserva
    new.mov_texto := case when old.mov_que = 'comentario' and old.mov_por = auth.uid()
      and old.mov_en > now() - interval '3 minutes' then old.mov_texto
      when new.estado = 'anulada' then left(new.motivo_anulacion, 160) end;
  end if;
  return new;
end $$;
revoke execute on function fn_mov_novedad() from public, anon, authenticated;
drop trigger if exists trg_mov_novedad on novedades;
create trigger trg_mov_novedad before insert or update on novedades
for each row execute function fn_mov_novedad();

-- Cada seguimiento nuevo actualiza su novedad (aunque quien comenta no pueda editarla)
create or replace function fn_mov_por_comentario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.novedad_id is null then return new; end if;
  perform set_config('bitacora.mov', '1', true);
  update novedades set
    seguimientos = seguimientos + 1,
    mov_en = greatest(mov_en, new.creado_en),
    mov_por = case when new.creado_en >= mov_en then new.autor_id else mov_por end,
    mov_que = case when new.creado_en >= mov_en then 'comentario' else mov_que end,
    mov_texto = case when new.creado_en >= mov_en then left(new.texto, 160) else mov_texto end
  where id = new.novedad_id;
  perform set_config('bitacora.mov', '', true);
  insert into novedad_seguidas (novedad_id, perfil_id) values (new.novedad_id, new.autor_id)
  on conflict do nothing;
  return new;
end $$;
revoke execute on function fn_mov_por_comentario() from public, anon, authenticated;

-- El operador solo cambia el estado; ahora también puede subir la urgencia a Alta ("Necesito ayuda").
-- Los campos del último movimiento no cuentan: los pone la base de datos.
create or replace function fn_operador_solo_estado() returns trigger
language plpgsql security definer set search_path = public as $$
declare quitar text[] := array['estado', 'creado_en', 'mov_en', 'mov_por', 'mov_que', 'mov_texto', 'seguimientos'];
begin
  if auth.uid() is null or old.autor_id = auth.uid() or mi_rol(old.hotel_id) >= 'jefe_servicio'
     or coalesce(current_setting('bitacora.mov', true), '') = '1' then
    return new;
  end if;
  if new.estado not in ('abierta', 'seguimiento', 'cerrada') or old.estado = 'anulada' then
    raise exception 'Solo quien escribió la novedad o un jefe puede anularla.';
  end if;
  if new.urgencia is distinct from old.urgencia then
    if new.urgencia = 'alta' and old.urgencia in ('baja', 'media') then
      quitar := quitar || 'urgencia'::text;
    else
      raise exception 'Solo puedes subir la urgencia a Alta.';
    end if;
  end if;
  if (to_jsonb(new) - quitar) <> (to_jsonb(old) - quitar) then
    raise exception 'Solo puedes cambiar el estado de esta novedad.';
  end if;
  return new;
end $$;

-- ===== 2. Leída: la última vez que se abrió =====
create or replace function fn_hora_lectura() returns trigger
language plpgsql set search_path = public as $$
begin
  new.leido_en := now();
  return new;
end $$;
revoke execute on function fn_hora_lectura() from public, anon, authenticated;
drop trigger if exists trg_hora_lectura on novedad_lecturas;
create trigger trg_hora_lectura before insert or update on novedad_lecturas
for each row execute function fn_hora_lectura();
drop policy if exists releer on novedad_lecturas;
create policy releer on novedad_lecturas for update
  using (perfil_id = auth.uid()) with check (perfil_id = auth.uid());

-- ===== 3. Avisos: quién dio "Entendido" =====
create table if not exists aviso_vistos (
  aviso_id uuid not null references avisos(id),
  perfil_id uuid not null default auth.uid() references perfiles(id),
  visto_en timestamptz not null default now(),
  primary key (aviso_id, perfil_id)
);
alter table aviso_vistos enable row level security;
drop policy if exists ver on aviso_vistos;
create policy ver on aviso_vistos for select using (
  perfil_id = auth.uid()
  or exists (select 1 from avisos a where a.id = aviso_id and (
    a.autor_id = auth.uid() or puedo_avisar(a.hotel_id, a.areas) or coalesce(mi_rol(a.hotel_id) >= 'gerente', false))));
drop policy if exists marcar on aviso_vistos;
create policy marcar on aviso_vistos for insert with check (
  perfil_id = auth.uid() and exists (select 1 from avisos a where a.id = aviso_id));
grant select, insert on aviso_vistos to authenticated;

-- ===== 4. Las que sigo =====
create table if not exists novedad_seguidas (
  novedad_id uuid not null references novedades(id),
  perfil_id uuid not null default auth.uid() references perfiles(id),
  sigue boolean not null default true,
  desde timestamptz not null default now(),
  primary key (novedad_id, perfil_id)
);
create index if not exists novedad_seguidas_perfil_idx on novedad_seguidas (perfil_id) where sigue;
alter table novedad_seguidas enable row level security;
drop policy if exists ver on novedad_seguidas;
create policy ver on novedad_seguidas for select using (perfil_id = auth.uid());
drop policy if exists seguir on novedad_seguidas;
create policy seguir on novedad_seguidas for insert with check (
  perfil_id = auth.uid() and exists (select 1 from novedades n where n.id = novedad_id));
drop policy if exists cambiar on novedad_seguidas;
create policy cambiar on novedad_seguidas for update using (perfil_id = auth.uid()) with check (perfil_id = auth.uid());
grant select, insert, update on novedad_seguidas to authenticated;

-- Quien escribe una novedad y a quien va dirigida la siguen desde el principio
create or replace function fn_seguir_novedad() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into novedad_seguidas (novedad_id, perfil_id)
  select new.id, x from unnest(array[new.autor_id, new.para_perfil_id]) x where x is not null
  on conflict do nothing;
  return new;
end $$;
revoke execute on function fn_seguir_novedad() from public, anon, authenticated;
drop trigger if exists trg_seguir_novedad on novedades;
create trigger trg_seguir_novedad after insert on novedades
for each row execute function fn_seguir_novedad();

drop trigger if exists trg_mov_por_comentario on comentarios;
create trigger trg_mov_por_comentario after insert on comentarios
for each row execute function fn_mov_por_comentario();

-- Lo que ya existe: autores, destinatarios y quienes comentaron
insert into novedad_seguidas (novedad_id, perfil_id, desde)
select id, autor_id, creado_en from novedades
union select id, para_perfil_id, creado_en from novedades where para_perfil_id is not null
union select novedad_id, autor_id, min(creado_en) from comentarios where novedad_id is not null group by novedad_id, autor_id
on conflict do nothing;

-- Para deshacer (solo con permiso): supabase/deshacer/023_quitar_seguimiento_visible.sql
