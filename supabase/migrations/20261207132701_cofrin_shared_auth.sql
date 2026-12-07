-- Additive integration. Does not alter Integriscale tables or global Auth settings.
create schema cofrin;
revoke all on schema cofrin from public;
grant usage on schema cofrin to anon, authenticated;

create table cofrin.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  username text not null unique check (
    username ~ '^[a-z0-9_.]{3,30}$' and
    username not in ('admin','administrator','root','api','auth','login','logout','register','signup',
      'profile','profiles','user','users','me','settings','social','support','system','cofrin')
  ),
  bio text check (char_length(bio) <= 160),
  avatar_path text, avatar_version integer not null default 0 check (avatar_version >= 0),
  cover_path text, cover_version integer not null default 0 check (cover_version >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table cofrin.profiles enable row level security;
-- Public usernames and signed-in public profiles support Cofrin's social feature.
create policy public_usernames on cofrin.profiles for select to anon using (true);
create policy public_profiles on cofrin.profiles for select to authenticated using (true);
create policy enroll_self on cofrin.profiles for insert to authenticated
  with check (user_id = (select auth.uid()) and coalesce((select auth.jwt())->>'is_anonymous','false') = 'false');
create policy update_self on cofrin.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select(username) on cofrin.profiles to anon;
grant select on cofrin.profiles to authenticated;
grant insert(user_id, display_name, username) on cofrin.profiles to authenticated;
grant update(display_name, username, bio, avatar_path, avatar_version, cover_path, cover_version, updated_at) on cofrin.profiles to authenticated;

create table cofrin.sessions (
  id uuid primary key, user_id uuid not null references cofrin.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '7 days',
  last_seen_at timestamptz not null default now(), revoked_at timestamptz, user_agent text check (char_length(user_agent) <= 180)
);
create index cofrin_sessions_user_id_idx on cofrin.sessions(user_id);
alter table cofrin.sessions enable row level security;
create policy read_own on cofrin.sessions for select to authenticated using (user_id = (select auth.uid()));
create policy create_current on cofrin.sessions for insert to authenticated with check (
  user_id = (select auth.uid()) and id = (((select auth.jwt())->>'session_id')::uuid)
);
-- A revoked row is never updateable, preventing token refresh from resurrecting it.
create policy update_active_own on cofrin.sessions for update to authenticated
  using (user_id = (select auth.uid()) and revoked_at is null)
  with check (user_id = (select auth.uid()));
grant select on cofrin.sessions to authenticated;
grant insert(id, user_id, user_agent) on cofrin.sessions to authenticated;
grant update(last_seen_at, revoked_at) on cofrin.sessions to authenticated;

create function public.cofrin_username_available(p_username text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select not exists(select username from cofrin.profiles where username = p_username);
$$;
create function public.cofrin_profile(p_user_id uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select to_jsonb(p) from cofrin.profiles p where user_id = coalesce(p_user_id, auth.uid());
$$;
create function public.cofrin_find_profiles(p_username text default null, p_search text default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) from (
    select * from cofrin.profiles
    where (p_username is not null and username = p_username)
      or (p_search is not null and char_length(p_search) >= 2
        and (username ilike '%' || p_search || '%' or display_name ilike '%' || p_search || '%'))
    order by username limit 50
  ) p;
$$;
create function public.cofrin_enroll(p_display_name text, p_username text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  insert into cofrin.profiles(user_id, display_name, username)
    values (auth.uid(), btrim(p_display_name), p_username)
    on conflict (user_id) do nothing;
  select to_jsonb(p) into result from cofrin.profiles p where user_id = auth.uid();
  return result;
end;
$$;
create function public.cofrin_update_profile(p_profile jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  update cofrin.profiles set
    display_name = p_profile->>'display_name', username = p_profile->>'username', bio = p_profile->>'bio',
    avatar_path = p_profile->>'avatar_path', avatar_version = (p_profile->>'avatar_version')::integer,
    cover_path = p_profile->>'cover_path', cover_version = (p_profile->>'cover_version')::integer, updated_at = now()
  where user_id = auth.uid();
  select to_jsonb(p) into result from cofrin.profiles p where user_id = auth.uid();
  return result;
end;
$$;
create function public.cofrin_touch_session(p_session_id uuid, p_user_agent text default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare result jsonb;
begin
  if p_session_id is distinct from ((auth.jwt()->>'session_id')::uuid) then return null; end if;
  -- Do not conflict-update revoked rows: RLS must not allow their resurrection.
  if exists(select 1 from cofrin.sessions where id=p_session_id) then
    update cofrin.sessions set last_seen_at=now()
      where id=p_session_id and revoked_at is null and expires_at>now()
        and last_seen_at>now()-interval '24 hours'
      returning to_jsonb(cofrin.sessions.*) into result;
  else
    insert into cofrin.sessions(id,user_id,user_agent) values(p_session_id,auth.uid(),left(p_user_agent,180)) on conflict (id) do nothing
      returning to_jsonb(cofrin.sessions.*) into result;
    if result is null then
      select to_jsonb(s) into result from cofrin.sessions s where id=p_session_id and revoked_at is null
        and expires_at>now() and last_seen_at>now()-interval '24 hours';
    end if;
  end if;
  return result;
end;
$$;
create function public.cofrin_list_sessions() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc),'[]'::jsonb)
    from cofrin.sessions s where user_id=auth.uid() and revoked_at is null
      and expires_at>now() and last_seen_at>now()-interval '24 hours';
$$;
create function public.cofrin_revoke_sessions(p_except_id uuid default null, p_only_id uuid default null) returns void
language sql security invoker set search_path = '' as $$
  update cofrin.sessions set revoked_at=now() where user_id=auth.uid() and revoked_at is null
    and (p_except_id is null or id<>p_except_id) and (p_only_id is null or id=p_only_id);
$$;

revoke all on function public.cofrin_username_available(text) from public;
revoke all on function public.cofrin_profile(uuid) from public;
revoke all on function public.cofrin_find_profiles(text,text) from public;
revoke all on function public.cofrin_enroll(text,text) from public;
revoke all on function public.cofrin_update_profile(jsonb) from public;
revoke all on function public.cofrin_touch_session(uuid,text) from public;
revoke all on function public.cofrin_list_sessions() from public;
revoke all on function public.cofrin_revoke_sessions(uuid,uuid) from public;
grant execute on function public.cofrin_username_available(text) to anon,authenticated;
grant execute on function public.cofrin_profile(uuid), public.cofrin_find_profiles(text,text),
  public.cofrin_enroll(text,text),public.cofrin_update_profile(jsonb),
  public.cofrin_touch_session(uuid,text),public.cofrin_list_sessions(),
  public.cofrin_revoke_sessions(uuid,uuid) to authenticated;
