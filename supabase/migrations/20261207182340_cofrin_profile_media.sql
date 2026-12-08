-- Public profile images only. Private finances never go into this bucket.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('cofrin-media','cofrin-media',true,8388608,array['image/webp'])
on conflict(id) do nothing;

create function cofrin.active_session() returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from cofrin.sessions where user_id=auth.uid()
   and id=(auth.jwt()->>'session_id')::uuid and revoked_at is null
   and expires_at>now() and last_seen_at>now()-interval '24 hours');
$$;
revoke all on function cofrin.active_session() from public,anon;
grant execute on function cofrin.active_session() to authenticated;

create policy cofrin_media_read_own on storage.objects for select to authenticated
using(bucket_id='cofrin-media' and (storage.foldername(name))[2]=(select auth.uid())::text and (select cofrin.active_session()));
create policy cofrin_media_insert_own on storage.objects for insert to authenticated
with check(bucket_id='cofrin-media' and (storage.foldername(name))[1] in ('avatars','covers')
 and (storage.foldername(name))[2]=(select auth.uid())::text and (select cofrin.active_session()));
create policy cofrin_media_delete_own on storage.objects for delete to authenticated
using(bucket_id='cofrin-media' and (storage.foldername(name))[2]=(select auth.uid())::text and (select cofrin.active_session()));
