-- ===========================================================================
-- Plero Technologies: customer accounts, orders and the cloud trade journal.
-- Run this ONCE in Supabase: Dashboard → SQL Editor → New query → paste → Run.
-- It is safe to run again.
-- ===========================================================================

-- ---------- Profiles: one per signed-up person ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 100),
  phone text not null default '' check (char_length(phone) <= 30),
  deriv_id text not null default '' check (char_length(deriv_id) <= 20),
  country text not null default 'Nigeria' check (char_length(country) <= 60),
  email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A profile is made the moment someone signs up, with the name they gave.
create or replace function public.make_profile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 100), coalesce(new.email, ''))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.make_profile();

-- People who signed up before this script ran get a profile too.
alter table public.profiles add column if not exists email text not null default '';
insert into public.profiles (id, full_name, email)
select id, left(coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name', ''), 100), coalesce(email, '') from auth.users
on conflict (id) do update set email = excluded.email where public.profiles.email = '';

-- ---------- Orders: deposits, withdrawals, USDT, Airtm, China payments, gift cards ----------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default ('PL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))) check (reference ~ '^PL-[A-Z0-9]{6}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  service text not null check (service in ('deriv_deposit', 'deriv_withdraw', 'usdt', 'airtm', 'china', 'giftcard')),
  side text not null default '' check (side in ('', 'buy', 'sell')),
  amount numeric not null check (amount > 0 and amount < 100000000),
  unit text not null default '' check (char_length(unit) <= 10),
  naira numeric not null default 0 check (naira >= 0),
  rate numeric not null default 0 check (rate >= 0),
  details text not null default '' check (char_length(details) <= 300),
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'cancelled')),
  admin_note text not null default '' check (char_length(admin_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_user on public.orders (user_id, created_at desc);
-- Lets the admin page show who placed each order.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orders_profile_fk') then
    alter table public.orders add constraint orders_profile_fk foreign key (user_id) references public.profiles (id) on delete cascade;
  end if;
end $$;
create index if not exists orders_status on public.orders (status, created_at desc);

drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- A customer may only cancel their own pending order. Everything else about an order is set by Plero.
create or replace function public.guard_order()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if old.status <> 'pending' or new.status <> 'cancelled'
     or (new.service, new.side, new.amount, new.unit, new.naira, new.rate, new.details, new.admin_note, new.user_id, new.reference)
        is distinct from (old.service, old.side, old.amount, old.unit, old.naira, old.rate, old.details, old.admin_note, old.user_id, old.reference) then
    raise exception 'Only a pending order can be cancelled.';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_guard on public.orders;
create trigger orders_guard before update on public.orders
  for each row execute function public.guard_order();

-- ---------- The trade journal, one row per trade ----------
create table if not exists public.journal_trades (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (char_length(id) <= 60),
  data jsonb not null check (pg_column_size(data) < 8000),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- ---------- Access ----------
-- A customer can change only these parts of their own profile.
revoke insert, update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone, deriv_id, country) on public.profiles to authenticated;
grant select, insert, update on public.orders to authenticated;
grant select, insert, update, delete on public.journal_trades to authenticated;
grant all on public.profiles, public.orders, public.journal_trades to service_role;

alter table public.profiles enable row level security;
alter table public.orders enable row level security;
alter table public.journal_trades enable row level security;

drop policy if exists "profiles own" on public.profiles;
create policy "profiles own" on public.profiles for all to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

drop policy if exists "orders read" on public.orders;
create policy "orders read" on public.orders for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "orders add" on public.orders;
create policy "orders add" on public.orders for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and admin_note = '');
drop policy if exists "orders change" on public.orders;
create policy "orders change" on public.orders for update to authenticated
  using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "journal own" on public.journal_trades;
create policy "journal own" on public.journal_trades for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Stop one account from flooding the orders table.
create or replace function public.limit_orders()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.orders where user_id = new.user_id and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Too many orders today. Please contact Plero on WhatsApp.';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_limit on public.orders;
create trigger orders_limit before insert on public.orders
  for each row execute function public.limit_orders();
