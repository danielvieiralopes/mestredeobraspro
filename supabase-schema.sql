create table if not exists public.user_app_data (
    user_id uuid primary key references auth.users (id) on delete cascade,
    data jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
);

alter table public.user_app_data enable row level security;

drop policy if exists "Users can read their own app data" on public.user_app_data;
create policy "Users can read their own app data"
    on public.user_app_data for select
    to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own app data" on public.user_app_data;
create policy "Users can insert their own app data"
    on public.user_app_data for insert
    to authenticated
    with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own app data" on public.user_app_data;
create policy "Users can update their own app data"
    on public.user_app_data for update
    to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

grant select, insert, update on public.user_app_data to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'payment-proofs',
    'payment-proofs',
    false,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'work-evidence',
    'work-evidence',
    false,
    52428800,
    array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can read their own payment proofs" on storage.objects;
create policy "Users can read their own payment proofs"
    on storage.objects for select
    to authenticated
    using (
        bucket_id = 'payment-proofs'
        and (storage.foldername(name))[1] = (select auth.uid()::text)
    );

drop policy if exists "Users can upload their own payment proofs" on storage.objects;
create policy "Users can upload their own payment proofs"
    on storage.objects for insert
    to authenticated
    with check (
        bucket_id = 'payment-proofs'
        and (storage.foldername(name))[1] = (select auth.uid()::text)
    );

drop policy if exists "Users can delete their own payment proofs" on storage.objects;
create policy "Users can delete their own payment proofs"
    on storage.objects for delete
    to authenticated
    using (
        bucket_id = 'payment-proofs'
        and (storage.foldername(name))[1] = (select auth.uid()::text)
    );

drop policy if exists "Users can read their own work evidence" on storage.objects;
create policy "Users can read their own work evidence"
    on storage.objects for select
    to authenticated
    using (
        bucket_id = 'work-evidence'
        and (storage.foldername(name))[1] = (select auth.uid()::text)
    );

drop policy if exists "Users can upload their own work evidence" on storage.objects;
create policy "Users can upload their own work evidence"
    on storage.objects for insert
    to authenticated
    with check (
        bucket_id = 'work-evidence'
        and (storage.foldername(name))[1] = (select auth.uid()::text)
    );

drop policy if exists "Users can delete their own work evidence" on storage.objects;
create policy "Users can delete their own work evidence"
    on storage.objects for delete
    to authenticated
    using (
        bucket_id = 'work-evidence'
        and (storage.foldername(name))[1] = (select auth.uid()::text)
    );
