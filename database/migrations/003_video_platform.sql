
-- NEXUS VIDEO: access policies and permissions

-- Enable Row Level Security
alter table public.videos enable row level security;
alter table public.video_reactions enable row level security;
alter table public.comments enable row level security;

-- Remove previous policies before creating them

drop policy if exists "Videos are publicly readable" on public.videos;
drop policy if exists "Users can upload own videos" on public.videos;
drop policy if exists "Users can update own videos" on public.videos;
drop policy if exists "Users can delete own videos" on public.videos;

drop policy if exists "Video reactions are publicly readable" on public.video_reactions;
drop policy if exists "Users can add own reactions" on public.video_reactions;
drop policy if exists "Users can update own reactions" on public.video_reactions;
drop policy if exists "Users can delete own reactions" on public.video_reactions;

drop policy if exists "Comments are publicly readable" on public.comments;
drop policy if exists "Users can add own comments" on public.comments;
drop policy if exists "Users can update own comments" on public.comments;
drop policy if exists "Users can delete own comments" on public.comments;

-- Videos

create policy "Videos are publicly readable"
on public.videos
for select
to anon, authenticated
using (
    visibility in ('public', 'unlisted')
    or author_id = auth.uid()
);

create policy "Users can upload own videos"
on public.videos
for insert
to authenticated
with check (
    author_id = auth.uid()
);

create policy "Users can update own videos"
on public.videos
for update
to authenticated
using (
    author_id = auth.uid()
)
with check (
    author_id = auth.uid()
);

create policy "Users can delete own videos"
on public.videos
for delete
to authenticated
using (
    author_id = auth.uid()
);

-- Video reactions

create policy "Video reactions are publicly readable"
on public.video_reactions
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.videos
        where videos.id = video_reactions.video_id
        and (
            videos.visibility in ('public', 'unlisted')
            or videos.author_id = auth.uid()
        )
    )
);

create policy "Users can add own reactions"
on public.video_reactions
for insert
to authenticated
with check (
    user_id = auth.uid()
    and exists (
        select 1
        from public.videos
        where videos.id = video_reactions.video_id
        and videos.visibility in ('public', 'unlisted')
    )
);

create policy "Users can update own reactions"
on public.video_reactions
for update
to authenticated
using (
    user_id = auth.uid()
)
with check (
    user_id = auth.uid()
);

create policy "Users can delete own reactions"
on public.video_reactions
for delete
to authenticated
using (
    user_id = auth.uid()
);

-- Comments

create policy "Comments are publicly readable"
on public.comments
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.videos
        where videos.id = comments.video_id
        and (
            videos.visibility in ('public', 'unlisted')
            or videos.author_id = auth.uid()
        )
    )
);

create policy "Users can add own comments"
on public.comments
for insert
to authenticated
with check (
    author_id = auth.uid()
    and exists (
        select 1
        from public.videos
        where videos.id = comments.video_id
        and videos.visibility in ('public', 'unlisted')
    )
);

create policy "Users can update own comments"
on public.comments
for update
to authenticated
using (
    author_id = auth.uid()
)
with check (
    author_id = auth.uid()
);

create policy "Users can delete own comments"
on public.comments
for delete
to authenticated
using (
    author_id = auth.uid()
);

-- Database permissions

grant select on public.videos to anon, authenticated;
grant insert, update, delete on public.videos to authenticated;

grant select on public.video_reactions to anon, authenticated;
grant insert, update, delete on public.video_reactions to authenticated;

grant select on public.comments to anon, authenticated;
grant insert, update, delete on public.comments to authenticated;

-- Storage: upload files only into the user's own folder

drop policy if exists "Users can upload own video files" on storage.objects;
drop policy if exists "Users can update own video files" on storage.objects;
drop policy if exists "Users can delete own video files" on storage.objects;

create policy "Users can upload own video files"
on storage.objects
for insert
to authenticated
with check (
    bucket_id = 'nexus-videos'
    and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "Users can update own video files"
on storage.objects
for update
to authenticated
using (
    bucket_id = 'nexus-videos'
    and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
    bucket_id = 'nexus-videos'
    and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "Users can delete own video files"
on storage.objects
for delete
to authenticated
using (
    bucket_id = 'nexus-videos'
    and (storage.foldername(name))[1] = auth.uid()::text
);
