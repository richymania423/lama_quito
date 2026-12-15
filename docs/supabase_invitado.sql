-- =====================================================================
-- Acceso de INVITADO (sin iniciar sesión, solo lectura) · LAMA QuitoConnect
-- Ejecuta en: Supabase -> SQL Editor -> New query -> Run.
-- Es seguro ejecutarlo varias veces.
-- Requiere: supabase_documentos.sql, supabase_fotos_socios.sql, supabase_rodadas.sql
--           y supabase_galeria.sql ya ejecutados.
--
-- El invitado usa el rol "anon" de Supabase (la clave pública que va en la página).
-- Cualquier persona en internet puede usar ese acceso, por eso:
--   * NO se abren a "anon" las tablas con datos personales (socios, asistencia, perfiles...).
--   * Inicio y Directiva se sirven con dos funciones que devuelven SOLO lo que se ve en pantalla
--     (conteos, próximas rodadas, cumpleañeros del mes, últimas asambleas y nombres de la directiva;
--     teléfono y correo de la directiva solo de quien aprobó compartirlos, columna socios.comparte_contacto).
--   * Documentos: solo la categoría "Reglamentos".
--   * Galería: portafolios y fotos.
--   * Fotos de socios: solo las de la directiva y las de los cumpleañeros del mes.
--   * "anon" no recibe permisos de crear, editar ni borrar.
-- Para quitar el acceso de invitado ejecuta el bloque "DESHACER" del final.
-- =====================================================================

-- 1) Resumen del Inicio -----------------------------------------------------
create or replace function public.invitado_resumen()
returns json
language sql
stable
security definer
set search_path = public
as $$
  with
  hoy as (select (now() at time zone 'America/Guayaquil')::date as d),
  s as (select count(*) as total, count(*) filter (where activo) as activos from socios),
  a as (select count(*) as total,
               count(*) filter (where extract(year from fecha) = extract(year from (select d from hoy))
                                  and fecha < (select d from hoy)) as realizadas
        from asambleas),
  p as (select count(*) filter (where presente) as presentes from asistencia),
  r as (select count(*) as realizadas, coalesce(sum(distancia_km), 0) as km
        from rodadas
        where extract(year from fecha) = extract(year from (select d from hoy)) and fecha <= (select d from hoy))
  select json_build_object(
    'socios', (select total from s),
    'activos', (select activos from s),
    'asambleas_realizadas', (select realizadas from a),
    'promedio', case when (select total from a) > 0 and (select activos from s) > 0
                     then round(100.0 * (select presentes from p) / ((select total from a) * (select total from s)))
                     else 0 end,
    'rodadas_realizadas', (select realizadas from r),
    'km', (select km from r),
    'proximas_rodadas', coalesce((
      select json_agg(x order by x.fecha, x.hora_encuentro) from (
        select ro.fecha, to_char(ro.hora_encuentro, 'HH24:MI') as hora_encuentro, ro.destino, ro.tipo,
               ro.lugar_encuentro, so.nombre as encargado
        from rodadas ro left join socios so on so.id = ro.socio_encargado_id
        where ro.fecha >= (select d from hoy)
        order by ro.fecha, ro.hora_encuentro
        limit 5) x), '[]'::json),
    'cumpleaneros', coalesce((
      select json_agg(x order by x.dia) from (
        select nombre, extract(day from fecha_nacimiento)::int as dia, foto_path
        from socios
        where fecha_nacimiento is not null
          and extract(month from fecha_nacimiento) = extract(month from (select d from hoy))) x), '[]'::json),
    'ultimas_asambleas', coalesce((
      select json_agg(x order by x.fecha desc) from (
        select am.fecha, am.lugar, am.mes_correspondencia,
               (select count(*) from asistencia t where t.asamblea_id = am.id and t.presente) as asistentes
        from asambleas am
        order by am.fecha desc
        limit 5) x), '[]'::json)
  );
$$;

-- 2) Directiva: nombre, cargo y foto; teléfono y correo SOLO si el socio lo aprobó ----
-- Casilla "Aprueba compartir su teléfono y correo con los invitados" de la ficha del socio.
alter table public.socios add column if not exists comparte_contacto boolean not null default false;

-- se borra antes porque cambió la lista de columnas que devuelve
drop function if exists public.invitado_directiva();
create function public.invitado_directiva()
returns table (rango text, nombre text, foto_path text, telefono text, email text)
language sql
stable
security definer
set search_path = public
as $$
  select s.rango, s.nombre, s.foto_path,
         case when s.comparte_contacto then nullif(s.telefono, '') end,
         case when s.comparte_contacto then nullif(s.email, '') end
  from socios s
  where s.rango in ('Presidente', 'Vicepresidente', 'Tesorero', 'Secretario', 'Oficial de Mototurismo', 'Gerente de Negocios');
$$;

-- 3) ¿Qué archivos puede ver el invitado? -----------------------------------
create or replace function public.invitado_foto_visible(ruta text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from socios s
    where s.foto_path = ruta
      and (s.rango in ('Presidente', 'Vicepresidente', 'Tesorero', 'Secretario', 'Oficial de Mototurismo', 'Gerente de Negocios')
           or extract(month from s.fecha_nacimiento) = extract(month from (now() at time zone 'America/Guayaquil')::date)));
$$;

create or replace function public.invitado_documento_visible(ruta text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from documentos d where d.archivo_path = ruta and d.categoria = 'Reglamentos');
$$;

revoke all on function public.invitado_resumen() from public;
revoke all on function public.invitado_directiva() from public;
revoke all on function public.invitado_foto_visible(text) from public;
revoke all on function public.invitado_documento_visible(text) from public;
grant execute on function public.invitado_resumen() to anon, authenticated;
grant execute on function public.invitado_directiva() to anon, authenticated;
grant execute on function public.invitado_foto_visible(text) to anon, authenticated;
grant execute on function public.invitado_documento_visible(text) to anon, authenticated;

-- 4) Tablas: solo lectura y solo lo indicado ---------------------------------
grant usage on schema public to anon;

grant select on public.documentos to anon;
drop policy if exists "documentos_select_invitado" on public.documentos;
create policy "documentos_select_invitado" on public.documentos
  for select to anon using (categoria = 'Reglamentos');

grant select on public.galeria_portafolios to anon;
grant select on public.galeria_fotos to anon;
drop policy if exists "galeria_portafolios_select_invitado" on public.galeria_portafolios;
create policy "galeria_portafolios_select_invitado" on public.galeria_portafolios
  for select to anon using (true);
drop policy if exists "galeria_fotos_select_invitado" on public.galeria_fotos;
create policy "galeria_fotos_select_invitado" on public.galeria_fotos
  for select to anon using (true);

-- 5) Archivos (Storage): solo lectura para generar URLs firmadas -------------
drop policy if exists "galeria_storage_select_invitado" on storage.objects;
create policy "galeria_storage_select_invitado" on storage.objects
  for select to anon using (bucket_id = 'galeria');

drop policy if exists "documentos_storage_select_invitado" on storage.objects;
create policy "documentos_storage_select_invitado" on storage.objects
  for select to anon using (bucket_id = 'documentos' and public.invitado_documento_visible(name));

drop policy if exists "fotos_socios_select_invitado" on storage.objects;
create policy "fotos_socios_select_invitado" on storage.objects
  for select to anon using (bucket_id = 'fotos-socios' and public.invitado_foto_visible(name));

-- 6) Revisión recomendada ------------------------------------------------------
-- Scripts antiguos (supabase_schema.sql, supabase_fix_rls.sql) pudieron dejar políticas "*_anon"
-- que permiten a "anon" leer o modificar socios, asambleas o asistencia. Con el acceso de invitado
-- la clave pública se usa más, así que conviene revisarlas. Esta consulta las lista:
--
--   select schemaname, tablename, policyname, cmd from pg_policies
--   where 'anon' = any(roles) order by tablename, policyname;
--
-- Las únicas que deben aparecer son las "*_invitado" de este script.

-- =====================================================================
-- DESHACER (quitar el acceso de invitado): copia y ejecuta estas líneas.
-- =====================================================================
-- drop policy if exists "documentos_select_invitado" on public.documentos;
-- drop policy if exists "galeria_portafolios_select_invitado" on public.galeria_portafolios;
-- drop policy if exists "galeria_fotos_select_invitado" on public.galeria_fotos;
-- drop policy if exists "galeria_storage_select_invitado" on storage.objects;
-- drop policy if exists "documentos_storage_select_invitado" on storage.objects;
-- drop policy if exists "fotos_socios_select_invitado" on storage.objects;
-- revoke select on public.documentos, public.galeria_portafolios, public.galeria_fotos from anon;
-- drop function if exists public.invitado_resumen();
-- drop function if exists public.invitado_directiva();
-- drop function if exists public.invitado_foto_visible(text);
-- drop function if exists public.invitado_documento_visible(text);
-- (la columna socios.comparte_contacto se puede dejar; sin las funciones no se usa)
