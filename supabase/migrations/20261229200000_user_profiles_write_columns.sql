-- Users may write only their own preferences on user_profiles, and firm owners
-- only the firm's name on law_firms. Plan, billing, role and firm membership
-- are written by the server (service role) only.

revoke insert, update, delete, truncate on public.user_profiles from anon, authenticated;

grant update (
  full_name,
  preferred_jurisdiction,
  preferred_language,
  theme_preference,
  welcome_modal_seen_at
) on public.user_profiles to authenticated;

revoke insert, update, delete, truncate on public.law_firms from anon, authenticated;

grant update (name) on public.law_firms to authenticated;

-- Profiles are created by the signup trigger, never by the client.
drop policy if exists "Users can insert own profile" on public.user_profiles;

-- The signup trigger takes only name and jurisdiction from the signup data.
-- An unknown jurisdiction falls back to the default instead of failing signup.
create or replace function public.create_profile_on_signup()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  meta_jurisdiction text := new.raw_user_meta_data->>'preferred_jurisdiction';
begin
  insert into public.user_profiles (
    id,
    full_name,
    preferred_jurisdiction,
    preferred_language,
    subscription_tier,
    subscription_status,
    trial_ends_at,
    active,
    created_at,
    updated_at
  ) values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    case
      when meta_jurisdiction = any (enum_range(null::public.jurisdiction)::text[])
        then meta_jurisdiction::public.jurisdiction
      else 'serbia'::public.jurisdiction
    end,
    'en',
    'firm'::subscription_tier,
    'trial'::subscription_status,
    now() + interval '30 days',
    true,
    now(),
    now()
  )
  on conflict (id) do nothing;

  return new;
end;
$function$;
