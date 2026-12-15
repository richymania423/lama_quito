-- =====================================================================
-- Galería: portafolios de fotos, fotos y fotos favoritas (carrete)
-- Ejecuta en: Supabase -> SQL Editor -> New query -> Run.
-- Es seguro ejecutarlo varias veces.
-- Requiere la función public.rol_actual() (docs/supabase_auth_perfiles.sql).
--
-- Permisos: todos los usuarios con sesión ven la galería.
-- Solo admin y secretario crean portafolios, suben, marcan favoritas y eliminan.
-- =====================================================================

-- 1) Tablas
create table if not exists public.galeria_portafolios (
  id           text primary key,
  nombre       text not null check (char_length(nombre) between 1 and 100),
  descripcion  text check (descripcion is null or char_length(descripcion) <= 500),
  fecha        date,                -- fecha del evento (opcional)
  portada_id   text,                -- foto usada como portada (opcional)
  creado_por   text,                -- cédula de quien lo creó
  creado       timestamptz default now()
);

create table if not exists public.galeria_fotos (
  id              text primary key,
  portafolio_id   text not null references public.galeria_portafolios(id) on delete cascade,
  archivo_path    text not null,    -- imagen grande (máx. 1600 px) dentro del bucket
  miniatura_path  text not null,    -- miniatura (máx. 480 px)
  titulo          text check (titulo is null or char_length(titulo) <= 200),
  favorita        boolean not null default false,
  ancho           integer,
  alto            integer,
  tamano          bigint,           -- bytes de la imagen grande
  subido_por      text,
  creado          timestamptz default now()
);

create index if not exists galeria_fotos_portafolio_idx on public.galeria_fotos (portafolio_id);
create index if not exists galeria_fotos_favorita_idx on public.galeria_fotos (favorita) where favorita;

-- 2) Seguridad por filas
alter table public.galeria_portafolios enable row level security;
alter table public.galeria_fotos enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.galeria_portafolios to authenticated;
grant select, insert, update, delete on public.galeria_fotos to authenticated;

drop policy if exists "galeria_portafolios_select" on public.galeria_portafolios;
create policy "galeria_portafolios_select" on public.galeria_portafolios
  for select to authenticated using (true);
drop policy if exists "galeria_portafolios_insert" on public.galeria_portafolios;
create policy "galeria_portafolios_insert" on public.galeria_portafolios
  for insert to authenticated with check (public.rol_actual() in ('admin', 'secretario'));
drop policy if exists "galeria_portafolios_update" on public.galeria_portafolios;
create policy "galeria_portafolios_update" on public.galeria_portafolios
  for update to authenticated
  using (public.rol_actual() in ('admin', 'secretario'))
  with check (public.rol_actual() in ('admin', 'secretario'));
drop policy if exists "galeria_portafolios_delete" on public.galeria_portafolios;
create policy "galeria_portafolios_delete" on public.galeria_portafolios
  for delete to authenticated using (public.rol_actual() in ('admin', 'secretario'));

drop policy if exists "galeria_fotos_select" on public.galeria_fotos;
create policy "galeria_fotos_select" on public.galeria_fotos
  for select to authenticated using (true);
drop policy if exists "galeria_fotos_insert" on public.galeria_fotos;
create policy "galeria_fotos_insert" on public.galeria_fotos
  for insert to authenticated with check (public.rol_actual() in ('admin', 'secretario'));
drop policy if exists "galeria_fotos_update" on public.galeria_fotos;
create policy "galeria_fotos_update" on public.galeria_fotos
  for update to authenticated
  using (public.rol_actual() in ('admin', 'secretario'))
  with check (public.rol_actual() in ('admin', 'secretario'));
drop policy if exists "galeria_fotos_delete" on public.galeria_fotos;
create policy "galeria_fotos_delete" on public.galeria_fotos
  for delete to authenticated using (public.rol_actual() in ('admin', 'secretario'));

-- 3) Bucket PRIVADO "galeria": máximo 5 MB por archivo, solo JPEG y WEBP
--    (el portal reduce cada foto en el navegador antes de subirla)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('galeria', 'galeria', false, 5242880, array['image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

-- 4) Políticas del bucket
drop policy if exists "galeria_storage_select" on storage.objects;
create policy "galeria_storage_select" on storage.objects
  for select to authenticated using (bucket_id = 'galeria');
drop policy if exists "galeria_storage_insert" on storage.objects;
create policy "galeria_storage_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'galeria' and public.rol_actual() in ('admin', 'secretario'));
drop policy if exists "galeria_storage_update" on storage.objects;
create policy "galeria_storage_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'galeria' and public.rol_actual() in ('admin', 'secretario'))
  with check (bucket_id = 'galeria' and public.rol_actual() in ('admin', 'secretario'));
drop policy if exists "galeria_storage_delete" on storage.objects;
create policy "galeria_storage_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'galeria' and public.rol_actual() in ('admin', 'secretario'));
