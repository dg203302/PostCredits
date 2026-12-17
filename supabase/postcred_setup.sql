-- =========================================
--  PostCredits – tablas del schema "PostCred" en Supabase (mismo proyecto que HabitX)
--  Ya aplicado como migraciones "postcred_tablas_iniciales" y "postcred_favoritos_orden". Se deja acá como referencia.
--  Además: Project Settings → Data API → Exposed schemas → agregar "PostCred".
-- =========================================

create schema if not exists "PostCred";
grant usage on schema "PostCred" to authenticated, service_role;

-- Cuenta y ajustes (glass, idioma, fondo, velocidad...). Una fila por usuario.
create table if not exists "PostCred".perfiles (
  id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  nombre   text check (char_length(nombre) <= 60),
  avatar   text,
  ajustes  jsonb not null default '{}'::jsonb,
  creado   timestamptz not null default now(),
  editado  timestamptz not null default now()
);

-- Mis favoritos (también alimentan el fondo de Inicio)
create table if not exists "PostCred".favoritos (
  id        bigint generated always as identity primary key,
  usuario   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tmdb_id   integer not null,
  tipo      text not null check (tipo in ('movie', 'tv')),
  titulo    text not null,
  poster    text,
  backdrop  text,
  orden     integer not null default 0,   -- el orden que elegís en Ajustes
  creado    timestamptz not null default now(),
  unique (usuario, tmdb_id, tipo)
);
create index if not exists favoritos_usuario_orden_idx on "PostCred".favoritos (usuario, orden);

-- Diario: cada vez que viste algo. Se puede repetir (volver a verla).
create table if not exists "PostCred".vistas (
  id          bigint generated always as identity primary key,
  usuario     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tmdb_id     integer not null,
  tipo        text not null check (tipo in ('movie', 'tv')),
  titulo      text not null,
  poster      text,
  fecha_vista date not null default current_date,
  nota        numeric(2, 1) check (nota between 0.5 and 5 and nota * 2 = floor(nota * 2)),
  me_gusto    boolean not null default false,
  resena      text check (char_length(resena) <= 5000),
  publica     boolean not null default false,
  creado      timestamptz not null default now(),
  editado     timestamptz not null default now()
);
create index if not exists vistas_usuario_fecha_idx on "PostCred".vistas (usuario, fecha_vista desc);
create index if not exists vistas_obra_idx on "PostCred".vistas (tmdb_id, tipo);

-- Lista para ver
create table if not exists "PostCred".por_ver (
  id       bigint generated always as identity primary key,
  usuario  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tmdb_id  integer not null,
  tipo     text not null check (tipo in ('movie', 'tv')),
  titulo   text not null,
  poster   text,
  creado   timestamptz not null default now(),
  unique (usuario, tmdb_id, tipo)
);

-- Trivia: créditos y temas comprados. Una fila por usuario.
create table if not exists "PostCred".trivia (
  usuario   uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  creditos  integer not null default 0 check (creditos >= 0),
  temas     text[] not null default '{}',
  editado   timestamptz not null default now()
);

-- "editado" se actualiza solo
create or replace function "PostCred".tocar_editado()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.editado := now();
  return new;
end;
$$;

drop trigger if exists perfiles_editado on "PostCred".perfiles;
create trigger perfiles_editado before update on "PostCred".perfiles
  for each row execute function "PostCred".tocar_editado();
drop trigger if exists vistas_editado on "PostCred".vistas;
create trigger vistas_editado before update on "PostCred".vistas
  for each row execute function "PostCred".tocar_editado();
drop trigger if exists trivia_editado on "PostCred".trivia;
create trigger trivia_editado before update on "PostCred".trivia
  for each row execute function "PostCred".tocar_editado();

-- Permisos de la API: solo usuarios con sesión (anon no ve nada)
grant select, insert, update, delete on all tables in schema "PostCred" to authenticated, service_role;
grant usage, select on all sequences in schema "PostCred" to authenticated, service_role;

-- RLS: cada usuario solo ve y modifica lo suyo
alter table "PostCred".perfiles  enable row level security;
alter table "PostCred".favoritos enable row level security;
alter table "PostCred".vistas    enable row level security;
alter table "PostCred".por_ver   enable row level security;
alter table "PostCred".trivia    enable row level security;

do $$
declare
  t record;
begin
  for t in select * from (values
      ('perfiles', 'id'), ('favoritos', 'usuario'), ('vistas', 'usuario'),
      ('por_ver', 'usuario'), ('trivia', 'usuario')) as x(tabla, col)
  loop
    execute format('drop policy if exists %I on "PostCred".%I', t.tabla || '_propio', t.tabla);
    execute format(
      'create policy %I on "PostCred".%I for all to authenticated
         using ((select auth.uid()) = %I) with check ((select auth.uid()) = %I)',
      t.tabla || '_propio', t.tabla, t.col, t.col);
  end loop;
end;
$$;

-- Etapa 3 (reseñas públicas), cuando llegue: sumar esta regla de lectura
-- create policy vistas_publicas on "PostCred".vistas for select to anon, authenticated using (publica);
-- y: grant select on "PostCred".vistas to anon;
