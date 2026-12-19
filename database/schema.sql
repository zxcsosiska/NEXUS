

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username varchar(30) not null unique,
  display_name varchar(60),
  avatar_url text,
  role varchar(20) not null default 'user'
    check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.genres (
  id bigint generated always as identity primary key,
  name varchar(60) not null unique
);

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  title varchar(160) not null,
  slug varchar(180) not null unique,
  description text,
  cover_url text,
  release_date date,
  developer varchar(120),
  publisher varchar(120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.game_genres (
  game_id uuid not null references public.games(id) on delete cascade,
  genre_id bigint not null references public.genres(id) on delete cascade,
  primary key (game_id, genre_id)
);

create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  title varchar(180) not null,
  description text,
  storage_key text not null,
  thumbnail_key text,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  visibility varchar(20) not null default 'public'
    check (visibility in ('public', 'unlisted', 'private', 'blocked')),
  views_count bigint not null default 0 check (views_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.video_reactions (
  video_id uuid not null references public.videos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction smallint not null check (reaction in (-1, 1)),
  created_at timestamptz not null default now(),
  primary key (video_id, user_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  parent_id uuid references public.comments(id) on delete cascade,
  content varchar(2000) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id bigint generated always as identity primary key,
  name varchar(80) not null unique,
  slug varchar(100) not null unique
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id bigint references public.categories(id) on delete set null,
  name varchar(180) not null,
  slug varchar(200) not null unique,
  description text,
  price numeric(12, 2) not null check (price >= 0),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  image_key text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, product_id)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  status varchar(20) not null default 'created'
    check (status in ('created', 'processing', 'completed', 'cancelled')),
  total_amount numeric(12, 2) not null check (total_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name varchar(180) not null,
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  quantity integer not null check (quantity > 0),
  line_total numeric(12, 2) not null check (line_total >= 0)
);

create index if not exists idx_videos_author_created
  on public.videos(author_id, created_at desc);
create index if not exists idx_videos_visibility_created
  on public.videos(visibility, created_at desc);
create index if not exists idx_comments_video_created
  on public.comments(video_id, created_at);
create index if not exists idx_products_category
  on public.products(category_id);
create index if not exists idx_orders_user_created
  on public.orders(user_id, created_at desc);


alter table public.profiles
  add column if not exists steam_id varchar(32) unique,
  add column if not exists steam_persona_name varchar(100),
  add column if not exists steam_avatar_url text;

alter table public.videos
  alter column storage_key drop not null;

alter table public.videos
  add column if not exists source_type varchar(20) not null default 'file',
  add column if not exists youtube_url text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'videos_source_type_check'
  ) then
    alter table public.videos
      add constraint videos_source_type_check
      check (source_type in ('file', 'youtube'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'videos_source_location_check'
  ) then
    alter table public.videos
      add constraint videos_source_location_check
      check (
        (source_type = 'file' and storage_key is not null)
        or
        (source_type = 'youtube' and youtube_url is not null)
      );
  end if;
end
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  base_username text;
begin
  base_username := left(
    regexp_replace(
      coalesce(
        new.raw_user_meta_data ->> 'username',
        split_part(coalesce(new.email, 'player'), '@', 1)
      ),
      '[^[:alnum:]_]',
      '',
      'g'
    ),
    20
  );

  if base_username = '' then
    base_username := 'player';
  end if;

  insert into public.profiles (
    id,
    username,
    display_name
  )
  values (
    new.id,
    base_username || '_' || left(replace(new.id::text, '-', ''), 8),
    coalesce(
      new.raw_user_meta_data ->> 'display_name',
      new.raw_user_meta_data ->> 'username',
      'Новый игрок'
    )
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

create index if not exists idx_videos_source_type
  on public.videos(source_type);

create index if not exists idx_profiles_steam_id
  on public.profiles(steam_id);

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
