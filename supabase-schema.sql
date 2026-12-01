-- Run this file in the Supabase SQL Editor for your project.
-- Add admin accounts through Supabase Auth, then grant each account access
-- by inserting its Auth user UUID into public.admin_users.
-- Example after creating an account privately in Supabase Auth:
-- insert into public.admin_users (user_id) values ('AUTH_USER_UUID_HERE');

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.music_tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 90),
  artist text not null check (char_length(artist) between 1 and 90),
  listen_url text not null check (listen_url ~* '^https?://'),
  audio_url text check (audio_url is null or audio_url ~* '^https?://'),
  artwork_url text check (artwork_url is null or artwork_url ~* '^https?://'),
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 90),
  event_date date,
  location text not null check (char_length(location) between 1 and 90),
  description text not null check (char_length(description) between 1 and 300),
  image_url text check (image_url is null or image_url ~* '^https?://'),
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  email text not null check (
    char_length(btrim(email)) between 3 and 254
    and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  message text not null check (char_length(btrim(message)) between 1 and 5000),
  status text not null default 'new' check (status in ('new', 'read', 'replied', 'closed')),
  created_at timestamptz not null default now(),
  replied_at timestamptz
);

create index if not exists contact_messages_created_at_idx
  on public.contact_messages (created_at desc);
create index if not exists contact_messages_status_created_at_idx
  on public.contact_messages (status, created_at desc);

alter table public.music_tracks
  add column if not exists album_name text,
  add column if not exists genre text,
  add column if not exists release_date date,
  add column if not exists description text,
  add column if not exists lyrics text,
  add column if not exists audio_path text,
  add column if not exists artwork_path text,
  add column if not exists is_featured boolean not null default false,
  add column if not exists duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  add column if not exists stream_count bigint not null default 0;

alter table public.events
  add column if not exists image_path text;

update public.music_tracks
set audio_path = split_part(audio_url, '/storage/v1/object/public/music-assets/', 2)
where audio_path is null
  and audio_url like '%/storage/v1/object/public/music-assets/%';

update public.music_tracks
set artwork_path = split_part(artwork_url, '/storage/v1/object/public/music-assets/', 2)
where artwork_path is null
  and artwork_url like '%/storage/v1/object/public/music-assets/%';

update public.events
set image_path = split_part(image_url, '/storage/v1/object/public/music-assets/', 2)
where image_path is null
  and image_url like '%/storage/v1/object/public/music-assets/%';

create table if not exists public.artists (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 90),
  artwork_url text check (artwork_url is null or artwork_url ~* '^https?://'),
  created_at timestamptz not null default now()
);

create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 90),
  artist_name text,
  artwork_url text check (artwork_url is null or artwork_url ~* '^https?://'),
  release_date date,
  created_at timestamptz not null default now()
);

create table if not exists public.genres (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 90),
  description text,
  is_featured boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.playlist_tracks (
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  track_id uuid not null references public.music_tracks(id) on delete cascade,
  position integer not null default 0,
  primary key (playlist_id, track_id)
);

create table if not exists public.stream_events (
  id bigserial primary key,
  track_id uuid not null references public.music_tracks(id) on delete cascade,
  played_at timestamptz not null default now()
);

alter table public.artists enable row level security;
alter table public.albums enable row level security;
alter table public.genres enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_tracks enable row level security;
alter table public.stream_events enable row level security;

alter table public.admin_users enable row level security;
alter table public.music_tracks enable row level security;
alter table public.events enable row level security;
alter table public.contact_messages enable row level security;

revoke all on public.admin_users, public.music_tracks, public.events,
  public.artists, public.albums, public.genres, public.playlists,
  public.playlist_tracks, public.stream_events
  from anon, authenticated;
revoke all on public.contact_messages from anon, authenticated;
grant select on public.music_tracks, public.events, public.artists,
  public.albums, public.genres, public.playlists, public.playlist_tracks
  to anon, authenticated;
grant insert, update, delete on public.music_tracks, public.events,
  public.artists, public.albums, public.genres, public.playlists,
  public.playlist_tracks
  to authenticated;
grant insert (name, email, message) on public.contact_messages to anon, authenticated;
grant select, update, delete on public.contact_messages to authenticated;

create or replace function public.is_site_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_users
    where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_site_admin() from public, anon;
grant execute on function public.is_site_admin() to anon, authenticated;

create or replace function public.record_music_stream(track_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.music_tracks
    where id = track_id
      and is_published = true
  ) then
    raise exception 'Track is not available';
  end if;

  update public.music_tracks
  set stream_count = stream_count + 1
  where id = track_id;

  insert into public.stream_events (track_id)
  values (track_id);
end;
$$;

revoke all on function public.record_music_stream(uuid) from public;
grant execute on function public.record_music_stream(uuid) to anon, authenticated;

drop policy if exists "Anyone can submit contact messages" on public.contact_messages;
create policy "Anyone can submit contact messages"
  on public.contact_messages for insert to anon, authenticated
  with check (true);

drop policy if exists "Admins can read contact messages" on public.contact_messages;
create policy "Admins can read contact messages"
  on public.contact_messages for select to authenticated
  using ((select public.is_site_admin()));

drop policy if exists "Admins can update contact messages" on public.contact_messages;
create policy "Admins can update contact messages"
  on public.contact_messages for update to authenticated
  using ((select public.is_site_admin()))
  with check ((select public.is_site_admin()));

drop policy if exists "Admins can delete contact messages" on public.contact_messages;
create policy "Admins can delete contact messages"
  on public.contact_messages for delete to authenticated
  using ((select public.is_site_admin()));

drop policy if exists "Anyone can read published music" on public.music_tracks;
create policy "Anyone can read published music"
  on public.music_tracks for select to anon, authenticated
  using (is_published or (select public.is_site_admin()));

drop policy if exists "Admins can insert music" on public.music_tracks;
create policy "Admins can insert music"
  on public.music_tracks for insert to authenticated
  with check ((select public.is_site_admin()));

drop policy if exists "Admins can update music" on public.music_tracks;
create policy "Admins can update music"
  on public.music_tracks for update to authenticated
  using ((select public.is_site_admin()))
  with check ((select public.is_site_admin()));

drop policy if exists "Admins can delete music" on public.music_tracks;
create policy "Admins can delete music"
  on public.music_tracks for delete to authenticated
  using ((select public.is_site_admin()));

drop policy if exists "Anyone can read published events" on public.events;
create policy "Anyone can read published events"
  on public.events for select to anon, authenticated
  using (is_published or (select public.is_site_admin()));

drop policy if exists "Admins can insert events" on public.events;
create policy "Admins can insert events"
  on public.events for insert to authenticated
  with check ((select public.is_site_admin()));

drop policy if exists "Admins can update events" on public.events;
create policy "Admins can update events"
  on public.events for update to authenticated
  using ((select public.is_site_admin()))
  with check ((select public.is_site_admin()));

drop policy if exists "Admins can delete events" on public.events;
create policy "Admins can delete events"
  on public.events for delete to authenticated
  using ((select public.is_site_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'music-assets',
  'music-assets',
  false,
  52428800,
  array['audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/aac', 'audio/flac',
        'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Anyone can read published music assets" on storage.objects;
create policy "Anyone can read published music assets"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'music-assets'
    and (
      (select public.is_site_admin())
      or exists (
        select 1
        from public.music_tracks
        where is_published
          and (audio_path = name or artwork_path = name)
      )
      or exists (
        select 1
        from public.events
        where is_published
          and image_path = name
      )
    )
  );

drop policy if exists "Admins can upload music assets" on storage.objects;
create policy "Admins can upload music assets"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'music-assets' and (select public.is_site_admin()));

drop policy if exists "Admins can update music assets" on storage.objects;
create policy "Admins can update music assets"
  on storage.objects for update to authenticated
  using (bucket_id = 'music-assets' and (select public.is_site_admin()))
  with check (bucket_id = 'music-assets' and (select public.is_site_admin()));

drop policy if exists "Admins can delete music assets" on storage.objects;
create policy "Admins can delete music assets"
  on storage.objects for delete to authenticated
  using (bucket_id = 'music-assets' and (select public.is_site_admin()));

drop policy if exists "Anyone can read music library metadata" on public.artists;
create policy "Anyone can read music library metadata"
  on public.artists for select to anon, authenticated
  using (true);

drop policy if exists "Admins can manage artists" on public.artists;
create policy "Admins can manage artists"
  on public.artists for all to authenticated
  using ((select public.is_site_admin()))
  with check ((select public.is_site_admin()));

drop policy if exists "Anyone can read music albums" on public.albums;
create policy "Anyone can read music albums"
  on public.albums for select to anon, authenticated
  using (true);

drop policy if exists "Admins can manage albums" on public.albums;
create policy "Admins can manage albums"
  on public.albums for all to authenticated
  using ((select public.is_site_admin()))
  with check ((select public.is_site_admin()));

drop policy if exists "Anyone can read genres" on public.genres;
create policy "Anyone can read genres"
  on public.genres for select to anon, authenticated
  using (true);

drop policy if exists "Admins can manage genres" on public.genres;
create policy "Admins can manage genres"
  on public.genres for all to authenticated
  using ((select public.is_site_admin()))
  with check ((select public.is_site_admin()));

drop policy if exists "Anyone can read featured playlists" on public.playlists;
create policy "Anyone can read featured playlists"
  on public.playlists for select to anon, authenticated
  using (true);

drop policy if exists "Admins can manage playlists" on public.playlists;
create policy "Admins can manage playlists"
  on public.playlists for all to authenticated
  using ((select public.is_site_admin()))
  with check ((select public.is_site_admin()));

drop policy if exists "Anyone can read playlist tracks" on public.playlist_tracks;
create policy "Anyone can read playlist tracks"
  on public.playlist_tracks for select to anon, authenticated
  using (true);

drop policy if exists "Admins can manage playlist tracks" on public.playlist_tracks;
create policy "Admins can manage playlist tracks"
  on public.playlist_tracks for all to authenticated
  using ((select public.is_site_admin()))
  with check ((select public.is_site_admin()));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'contact_messages'
    ) then
    alter publication supabase_realtime add table public.contact_messages;
  end if;
end
$$;
