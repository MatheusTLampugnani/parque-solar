# Supabase — saves cloud do Parque Solar

O save cloud usa a tabela `public.parque_solar_saves` (uma linha por
usuário/slot, `save_data` em JSONB). O SQL versionado fica em
[`migrations/20261224230000_parque_solar_saves_rls.sql`](migrations/20261224230000_parque_solar_saves_rls.sql)
e cria/garante:

- tabela com PK `(user_id, slot)`, `user_id` com `default auth.uid()`;
- coluna `saved_at` (epoch ms do save) com backfill a partir do JSON;
- **Row Level Security** com policies de select/insert/update/delete
  restritas a `user_id = auth.uid()` — sem isso, qualquer pessoa com a
  anon key (que vai no bundle do site) poderia ler/escrever o save de
  qualquer usuário;
- RPC `upsert_park_save(p_slot, p_save_data, p_saved_at)` que decide o
  last-write-wins **no servidor**: só aplica se o `saved_at` for maior
  que o atual e limita o timestamp ao relógio do servidor + 5 minutos
  (relógio de aparelho adiantado não vence para sempre).

## O que você precisa fazer no painel (uma vez)

> Este passo é manual: o código não tem acesso ao seu painel do Supabase,
> então nada aqui foi conferido/aplicado automaticamente.

1. Abra o projeto no [painel do Supabase](https://supabase.com/dashboard)
   → **SQL Editor** → cole o conteúdo da migration → **Run**.
   (Ou, com a Supabase CLI configurada: `supabase db push`.)
2. Confira em **Table Editor → parque_solar_saves** que o RLS está
   habilitado e que existem as 4 policies `parque_solar_saves_*_own`.
   Se já existirem policies antigas mais permissivas (ex.: `using (true)`),
   **apague-as** — policy permissiva antiga continua valendo junto com as novas.
3. Confira em **Database → Functions** que `upsert_park_save` existe.

A migration é idempotente (pode rodar de novo) e não apaga saves.

## Comportamento do cliente antes/depois da migration

- **Antes de aplicar**: o cliente tenta a RPC, detecta que ela não existe
  e cai para o upsert direto na tabela (com fallback também para banco
  sem a coluna `saved_at`). O jogo continua salvando, mas sem a garantia
  de LWW no servidor e — se o RLS também não estiver aplicado — sem a
  proteção entre usuários. Aplique a migration antes de divulgar o cloud.
- **Depois de aplicar**: o cliente usa a RPC; o `user_id` é definido pelo
  servidor (`auth.uid()`), então o cliente nem precisa enviá-lo nessa rota.
  Na rota de fallback (upsert direto) ele ainda envia o próprio `user_id`,
  e a policy `with check (user_id = auth.uid())` rejeita qualquer tentativa
  de escrever no slot de outra pessoa.

## Limitação conhecida

O LWW compara o `savedAt` gerado no aparelho, limitado a servidor + 5 min.
Um aparelho com relógio adiantado ainda pode vencer saves legítimos feitos
dentro dessa janela de 5 minutos. Eliminar isso de vez exigiria versionar
os saves por contador/revisão no servidor, o que ficou fora desta fase.
