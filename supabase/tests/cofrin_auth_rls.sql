-- Disposable transaction: does not send mail or leave users, profiles or sessions.
begin;
insert into auth.users(id, email) values
 ('00000000-0000-4000-8000-000000000001','cofrin-rls-a@example.invalid'),
 ('00000000-0000-4000-8000-000000000002','cofrin-rls-b@example.invalid');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000011"}',true);
select public.cofrin_enroll('RLS A','cofrin_rls_a');
select public.cofrin_touch_session('00000000-0000-4000-8000-000000000011','RLS test');
do $$ begin
 if jsonb_array_length(public.cofrin_list_sessions()) <> 1 then raise exception 'Own session missing'; end if;
 if public.cofrin_touch_session('00000000-0000-4000-8000-000000000012','forged') is not null then raise exception 'Forged session accepted'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000022"}',true);
select public.cofrin_enroll('RLS B','cofrin_rls_b');
do $$ begin
 if jsonb_array_length(public.cofrin_list_sessions()) <> 0 then raise exception 'Other user sessions leaked'; end if;
 update cofrin.profiles set display_name='Tampered' where user_id='00000000-0000-4000-8000-000000000001';
 if found then raise exception 'Other user profile updated'; end if;
 perform public.cofrin_revoke_sessions();
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ begin
 if jsonb_array_length(public.cofrin_list_sessions()) <> 1 then raise exception 'Other user revoked own session'; end if;
end $$;
select public.cofrin_revoke_sessions();
do $$ begin
 if public.cofrin_touch_session('00000000-0000-4000-8000-000000000011','replay') is not null then raise exception 'Revoked session resurrected'; end if;
 update cofrin.sessions set revoked_at=null where id='00000000-0000-4000-8000-000000000011';
 if found then raise exception 'Revoked row was writable'; end if;
end $$;
set local role anon;
select set_config('request.jwt.claims','{}',true);
do $$ begin
 if public.cofrin_username_available('cofrin_rls_a') then raise exception 'Taken username reported free'; end if;
 if not public.cofrin_username_available('cofrin_rls_unused') then raise exception 'Free username reported taken'; end if;
 begin
   perform public.cofrin_list_sessions();
   raise exception 'Anonymous session access allowed';
 exception when insufficient_privilege then null;
 end;
 begin
   perform user_id from cofrin.profiles;
   raise exception 'Anonymous profile IDs exposed';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
select 'passed: anonymous access, profile ownership, session ownership, forged session, permanent revocation' as cofrin_rls_checks;
