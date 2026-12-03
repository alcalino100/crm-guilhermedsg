-- Custos da API oficial: categoria de cobrança informada pela Meta no status da mensagem.
alter table public.whatsapp_mensagens
  add column if not exists categoria_cobranca text,
  add column if not exists cobravel boolean;

create index if not exists whatsapp_mensagens_oficial_custos_idx
  on public.whatsapp_mensagens (criado_em)
  where canal = 'oficial' and de_mim = true;
