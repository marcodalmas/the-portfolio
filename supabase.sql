-- The Portfolio — tabella per la sincronizzazione su Supabase.
-- Va eseguita una volta nello STESSO progetto Supabase di The Ledger: SQL Editor → New query → incolla → Run.
-- Come per The Ledger, la tabella contiene solo dati cifrati sul dispositivo: senza la password sono illeggibili.

create table if not exists public.portfolio_records (
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id        text not null,
  updated   bigint not null,
  deleted   boolean not null default false,
  iv        text not null default '',
  ct        text not null,
  server_ts timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists portfolio_records_user_ts on public.portfolio_records (user_id, server_ts);

alter table public.portfolio_records enable row level security;

drop policy if exists "pf_select_own" on public.portfolio_records;
drop policy if exists "pf_insert_own" on public.portfolio_records;
drop policy if exists "pf_update_own" on public.portfolio_records;
drop policy if exists "pf_delete_own" on public.portfolio_records;
create policy "pf_select_own" on public.portfolio_records for select to authenticated using (auth.uid() = user_id);
create policy "pf_insert_own" on public.portfolio_records for insert to authenticated with check (auth.uid() = user_id);
create policy "pf_update_own" on public.portfolio_records for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "pf_delete_own" on public.portfolio_records for delete to authenticated using (auth.uid() = user_id);

grant select, insert, update, delete on public.portfolio_records to authenticated;
revoke all on public.portfolio_records from anon;

create or replace function public.portfolio_records_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.server_ts := now();
  return new;
end $$;

drop trigger if exists portfolio_records_touch on public.portfolio_records;
create trigger portfolio_records_touch before insert or update on public.portfolio_records
for each row execute function public.portfolio_records_touch();
