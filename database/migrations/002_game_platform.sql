alter table public.profiles
  add column if not exists steam_id varchar(32) unique,
  add column if not exists steam_persona_name varchar(100),
  add column if not exists steam_avatar_url text;

create table if not exists public.user_game_favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  steam_app_id bigint not null check (steam_app_id > 0),
  title varchar(180) not null,
  cover_url text,
  created_at timestamptz not null default now(),
  unique (user_id, steam_app_id)
);

create index if not exists idx_user_game_favorites_user_created
  on public.user_game_favorites(user_id, created_at desc);

alter table public.user_game_favorites enable row level security;

drop policy if exists "Users can read own game favorites" on public.user_game_favorites;
create policy "Users can read own game favorites"
  on public.user_game_favorites for select
  using (auth.uid() = user_id);

drop policy if exists "Users can add own game favorites" on public.user_game_favorites;
create policy "Users can add own game favorites"
  on public.user_game_favorites for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own game favorites" on public.user_game_favorites;
create policy "Users can delete own game favorites"
  on public.user_game_favorites for delete
  using (auth.uid() = user_id);

grant select, insert, delete on public.user_game_favorites to authenticated;
grant all on public.user_game_favorites to service_role;
