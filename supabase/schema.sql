-- Breast RRSS Studio — Esquema Supabase (Postgres + Realtime + RLS)
-- Ejecutar en Supabase SQL Editor una sola vez al crear el proyecto.

create table if not exists public.pieces (
  slug text primary key,
  title text not null,
  status text not null check (
    status in ('radar', 'draft', 'to_record', 'to_edit', 'edited', 'published', 'discarded')
  ),
  format text not null,
  style_example boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sources jsonb not null default '[]'::jsonb,
  visual_cues jsonb not null default '[]'::jsonb,
  platforms jsonb not null default '{
    "instagram": {"status": "pending", "scheduled_at": null, "published_at": null, "copy": "", "hashtags": []},
    "tiktok": {"status": "pending", "scheduled_at": null, "published_at": null, "copy": "", "hashtags": []},
    "youtube": {"status": "pending", "scheduled_at": null, "published_at": null, "copy": "", "hashtags": []}
  }'::jsonb,
  media jsonb not null default '{"raw": null, "edited": null}'::jsonb,
  script jsonb not null default '{"hook": "", "body": "", "cta": "", "visual_notes": ""}'::jsonb,
  version text not null
);

create index if not exists pieces_updated_at_idx on public.pieces (updated_at desc);
create index if not exists pieces_status_idx on public.pieces (status);

create table if not exists public.context_documents (
  name text primary key,
  content text not null default '',
  updated_at timestamptz not null default now()
);

-- Row Level Security:
-- La app web usa Supabase Auth solo para recibir eventos Realtime (SELECT).
-- Todas las lecturas/escrituras de API pasan por Vercel Functions con SUPABASE_SERVICE_ROLE_KEY.
alter table public.pieces enable row level security;
alter table public.context_documents enable row level security;

drop policy if exists "authenticated_can_read_pieces" on public.pieces;
create policy "authenticated_can_read_pieces"
  on public.pieces
  for select
  to authenticated
  using (true);

drop policy if exists "authenticated_can_read_context" on public.context_documents;
create policy "authenticated_can_read_context"
  on public.context_documents
  for select
  to authenticated
  using (true);

-- Activar Realtime para sincronización en vivo cuando un agente o pestaña guarda cambios
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'pieces'
  ) then
    alter publication supabase_realtime add table public.pieces;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'context_documents'
  ) then
    alter publication supabase_realtime add table public.context_documents;
  end if;
end $$;
