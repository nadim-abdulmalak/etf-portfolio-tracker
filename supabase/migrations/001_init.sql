create table transactions (
  id uuid primary key default gen_random_uuid(),
  etf text not null,
  date date not null,
  price numeric(10,4) not null,
  quantity numeric(12,4) not null,
  notes text,
  created_at timestamptz default now()
);
create index on transactions(etf, date);

