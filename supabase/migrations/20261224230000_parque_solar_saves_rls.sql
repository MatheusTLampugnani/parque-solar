-- Parque Solar — tabela de saves cloud, RLS e escrita LWW no servidor.
--
-- Aplique no painel do Supabase (SQL Editor) ou via Supabase CLI
-- (`supabase db push`). É idempotente: pode rodar de novo sem duplicar
-- policies nem apagar dados. Veja supabase/README.md.

create table if not exists public.parque_solar_saves (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slot integer not null check (slot between 1 and 3),
  save_data jsonb not null,
  saved_at bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, slot)
);

-- Bancos criados antes desta migration podem não ter saved_at.
alter table public.parque_solar_saves
  add column if not exists saved_at bigint not null default 0;

-- Backfill do saved_at a partir do JSON já gravado.
update public.parque_solar_saves
set saved_at = coalesce((save_data ->> 'savedAt')::bigint, 0)
where saved_at = 0
  and (save_data ->> 'savedAt') ~ '^[0-9]+$';

alter table public.parque_solar_saves enable row level security;

-- Cada usuário só enxerga/escreve os próprios saves. Sem estas policies,
-- a anon key permitiria ler/escrever o save de qualquer usuário.
drop policy if exists "parque_solar_saves_select_own" on public.parque_solar_saves;
create policy "parque_solar_saves_select_own"
  on public.parque_solar_saves
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "parque_solar_saves_insert_own" on public.parque_solar_saves;
create policy "parque_solar_saves_insert_own"
  on public.parque_solar_saves
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "parque_solar_saves_update_own" on public.parque_solar_saves;
create policy "parque_solar_saves_update_own"
  on public.parque_solar_saves
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "parque_solar_saves_delete_own" on public.parque_solar_saves;
create policy "parque_solar_saves_delete_own"
  on public.parque_solar_saves
  for delete
  to authenticated
  using (user_id = auth.uid());

-- Escrita last-write-wins decidida no servidor:
-- - user_id vem de auth.uid() (o cliente não escolhe o dono);
-- - só aplica se p_saved_at for maior que o saved_at atual, então um
--   upsert antigo em voo não ressuscita slot apagado nem sobrescreve
--   save mais novo de outro aparelho;
-- - p_saved_at é limitado ao relógio do servidor + 5 minutos, para um
--   aparelho com relógio adiantado não vencer para sempre (janela de
--   5 min ainda pode favorecer o relógio adiantado nesse intervalo).
-- Retorna true se aplicou, false se recusou por estar desatualizado.
create or replace function public.upsert_park_save(
  p_slot integer,
  p_save_data jsonb,
  p_saved_at bigint
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_server_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_effective_saved_at bigint := least(coalesce(p_saved_at, 0), v_server_now_ms + 300000);
  v_applied boolean;
begin
  if v_user_id is null then
    raise exception 'upsert_park_save requer usuário autenticado';
  end if;
  if p_slot is null or p_slot < 1 or p_slot > 3 then
    raise exception 'slot inválido: %', p_slot;
  end if;

  insert into public.parque_solar_saves (user_id, slot, save_data, saved_at, updated_at)
  values (v_user_id, p_slot, p_save_data, v_effective_saved_at, now())
  on conflict (user_id, slot) do update
    set save_data = excluded.save_data,
        saved_at = excluded.saved_at,
        updated_at = now()
    where excluded.saved_at > public.parque_solar_saves.saved_at
  returning true into v_applied;

  return coalesce(v_applied, false);
end;
$$;

revoke all on function public.upsert_park_save(integer, jsonb, bigint) from public;
grant execute on function public.upsert_park_save(integer, jsonb, bigint) to authenticated;
