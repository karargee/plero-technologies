-- ===========================================================================
-- Plero Technologies: daily limits for the AI trading tools (/trading)
-- Run this ONCE in Supabase: Dashboard, SQL Editor, New query, paste, Run.
-- It is safe to run again.
-- ===========================================================================

-- One row per visitor per day, plus a row called '*' for the whole site.
-- "visitor" is a one-way code that changes every day. No addresses are stored.
create table if not exists public.ai_usage (
  day date not null,
  visitor text not null,
  used int not null default 0,
  primary key (day, visitor)
);

-- Counts one request and answers 'ok', or answers 'visitor' or 'site' when that limit is reached.
create or replace function public.use_ai(p_visitor text, p_visitor_max int, p_site_max int)
returns text
language plpgsql
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  site_used int;
  visitor_used int;
begin
  if p_site_max <= 0 then
    return 'site';
  end if;
  insert into ai_usage (day, visitor) values (today, '*') on conflict do nothing;
  -- Locking this row makes requests that arrive together wait their turn.
  select used into site_used from ai_usage where day = today and visitor = '*' for update;
  if site_used >= p_site_max then
    return 'site';
  end if;
  select used into visitor_used from ai_usage where day = today and visitor = p_visitor;
  if coalesce(visitor_used, 0) >= p_visitor_max then
    return 'visitor';
  end if;
  insert into ai_usage as a (day, visitor, used) values (today, p_visitor, 1)
    on conflict (day, visitor) do update set used = a.used + 1;
  update ai_usage set used = used + 1 where day = today and visitor = '*';
  delete from ai_usage where day < today - 60;
  return 'ok';
end;
$$;

-- Only the website's server (secret key) may use these.
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant all on public.ai_usage to service_role;
revoke execute on function public.use_ai(text, int, int) from public, anon, authenticated;
grant execute on function public.use_ai(text, int, int) to service_role;

-- To see how much the AI has been used each day:
--   select day, used from public.ai_usage where visitor = '*' order by day desc;
