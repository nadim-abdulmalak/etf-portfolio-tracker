-- Authentication and row-level security.
--
-- Until now the transactions table had no owner column and no RLS, while the
-- publishable (anon) key was baked into the deployed JavaScript bundle, as it
-- always is. That combination is only safe when RLS is on. It was not, so
-- anyone who loaded the site — or simply read its bundle —
-- could select every transaction and DELETE the entire table with one request.
--
-- Session 1 recorded the decision to skip auth as "personal app, not publicly
-- deployed". The app was deployed publicly in session 3 and the decision was
-- never revisited. This migration reverses it.
--
-- PREREQUISITE: create your account first in the Supabase dashboard under
-- Authentication -> Users -> Add user (tick "Auto Confirm User"). The backfill
-- below refuses to run unless exactly one auth user exists, rather than
-- guessing which account owns the portfolio.

alter table public.transactions
  add column if not exists user_id uuid references auth.users(id) on delete cascade;

alter table public.transactions_archive
  add column if not exists user_id uuid;

do $$
declare
  owner_id   uuid;
  n_users    int;
  n_updated  int;
begin
  select count(*) into n_users from auth.users;
  if n_users <> 1 then
    raise exception
      'Expected exactly one auth user, found %. Create your account under Authentication -> Users first (and remove any others) so there is no ambiguity about who owns these transactions.',
      n_users;
  end if;

  select id into owner_id from auth.users;

  update public.transactions set user_id = owner_id where user_id is null;
  get diagnostics n_updated = row_count;
  raise notice 'Backfilled % transactions to owner %', n_updated, owner_id;

  update public.transactions_archive set user_id = owner_id where user_id is null;
end
$$;

-- Only safe after the backfill: any row left without an owner would become
-- invisible the moment RLS is enabled — not deleted, just silently gone from
-- the app and from every future backup.
alter table public.transactions alter column user_id set not null;

-- The database stamps ownership itself, so no insert path in the client has to
-- remember to send user_id — including the CSV bulk import.
alter table public.transactions alter column user_id set default auth.uid();

alter table public.transactions_archive alter column user_id set not null;

create index if not exists transactions_user_id_idx on public.transactions (user_id);

-- Carry ownership into the recycle bin, or archived rows would be unreadable
-- under the archive's own select policy.
create or replace function public.archive_deleted_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.transactions_archive
    (id, etf, date, price, quantity, notes, created_at, user_id)
  values
    (old.id, old.etf, old.date, old.price, old.quantity, old.notes, old.created_at, old.user_id);
  return old;
end;
$$;

alter table public.transactions enable row level security;

-- Scoped to `authenticated` explicitly. The anon role is left with no policy at
-- all, so the publishable key in the bundle can no longer read or write a thing.
create policy transactions_select_own on public.transactions
  for select to authenticated using (auth.uid() = user_id);

create policy transactions_insert_own on public.transactions
  for insert to authenticated with check (auth.uid() = user_id);

create policy transactions_update_own on public.transactions
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy transactions_delete_own on public.transactions
  for delete to authenticated using (auth.uid() = user_id);

alter table public.transactions_archive enable row level security;

-- Select only, deliberately. The client can read the recycle bin and restore
-- from it (restoring is an insert into transactions, which is allowed above),
-- but has no policy permitting delete or update — so nothing reachable from the
-- browser can empty the recycle bin, including a compromised session.
-- The archiving trigger is security definer and so is unaffected.
create policy transactions_archive_select_own on public.transactions_archive
  for select to authenticated using (auth.uid() = user_id);
