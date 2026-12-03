-- Memória consultiva por conversa: fatos do cliente extraídos pela IA (nicho, público, orçamento, momento...).
create table if not exists public.ai_memoria_conversa (
  ai_id text not null,
  telefone text not null,
  lead_id uuid,
  fatos jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now(),
  workspace_id text not null default 'main',
  primary key (ai_id, telefone)
);
-- Só o servidor (service role) lê/escreve: sem policies para o navegador.
alter table public.ai_memoria_conversa enable row level security;
create index if not exists ai_memoria_conversa_lead_idx on public.ai_memoria_conversa (lead_id);
