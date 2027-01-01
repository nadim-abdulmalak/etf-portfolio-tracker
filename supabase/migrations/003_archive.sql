-- In-database recycle bin.
--
-- The transactions table is the only copy of the portfolio's history and the
-- free plan has no point-in-time recovery, so a delete was final. This copies
-- every deleted row into an archive table automatically, from a trigger, which
-- means it catches every delete path there is: the per-row delete in the UI,
-- Clear All in Settings, a stray query in the SQL editor, and anything added
-- later that nobody remembers to wire up.
--
-- Recover a deleted row:
--   select * from transactions_archive order by deleted_at desc;
--   insert into transactions (id, etf, date, price, quantity, notes, created_at)
--   select id, etf, date, price, quantity, notes, created_at
--   from transactions_archive where archive_id = '<archive_id>';

create table if not exists public.transactions_archive (
  archive_id  uuid primary key default gen_random_uuid(),
  -- Deliberately not a foreign key to transactions: the whole point is that
  -- this row outlives the one it came from. Not unique either — a row can be
  -- deleted, restored, and deleted again.
  id          uuid not null,
  etf         text not null,
  date        date not null,
  price       numeric(10,4) not null,
  quantity    numeric(12,4) not null,
  notes       text,
  created_at  timestamptz,
  deleted_at  timestamptz not null default now()
);

create index if not exists transactions_archive_deleted_at_idx
  on public.transactions_archive (deleted_at desc);

create or replace function public.archive_deleted_transaction()
returns trigger
language plpgsql
-- security definer so the archive insert runs as the function owner and is not
-- blocked by the archive table's own row-level security. Without it, the very
-- policies that stop a client emptying the recycle bin would also stop the
-- trigger filling it.
security definer
set search_path = public
as $$
begin
  insert into public.transactions_archive
    (id, etf, date, price, quantity, notes, created_at)
  values
    (old.id, old.etf, old.date, old.price, old.quantity, old.notes, old.created_at);
  return old;
end;
$$;

drop trigger if exists transactions_archive_on_delete on public.transactions;

create trigger transactions_archive_on_delete
  after delete on public.transactions
  for each row
  execute function public.archive_deleted_transaction();
