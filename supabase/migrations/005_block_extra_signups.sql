-- Single-user app: refuse to create a second account.
--
-- The dashboard has an "Allow new users to sign up" toggle that does this, but
-- it lives in project config rather than in the schema — invisible from the
-- repo, and silently reversible by anyone with dashboard access. Enforcing it
-- here means the rule travels with the migrations and survives that toggle
-- being flipped back on.
--
-- This is defence in depth, not the main protection: RLS already scopes every
-- row to its owner, so a second account would see an empty portfolio and could
-- not read or touch these transactions. It just closes off the noise.
--
-- To allow more users later: drop trigger block_extra_signups on auth.users;

create or replace function public.block_extra_signups()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from auth.users) >= 1 then
    raise exception 'Signups are disabled for this project.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists block_extra_signups on auth.users;

create trigger block_extra_signups
  before insert on auth.users
  for each row
  execute function public.block_extra_signups();
