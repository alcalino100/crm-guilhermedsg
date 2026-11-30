-- O CRM assina leads e visitas em tempo real; os scripts herdados da Colucci nao as adicionavam
-- (na Colucci isso foi feito a mao no painel). Sem isso, lead novo so aparece ao recarregar a pagina.
-- usuarios fica de fora de proposito: o realtime envia a linha inteira e a tabela guarda senha_hash.
do $$ begin alter publication supabase_realtime add table public.leads; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.visitas; exception when duplicate_object then null; end $$;
