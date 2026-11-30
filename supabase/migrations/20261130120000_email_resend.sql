-- E-mail (Resend): conversas e mensagens enviadas/recebidas. Leitura pelo navegador (JWT do CRM); escrita só pelo servidor.
create table if not exists public.email_threads (
  id uuid primary key default gen_random_uuid(),
  -- token curto no Reply-To (contato+<token>@dominio): liga a resposta do cliente a esta conversa sem depender de cabecalhos
  token text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  lead_id uuid references public.leads(id) on delete set null,
  contact_email text not null,
  contact_name text,
  subject text not null default '',
  subject_key text not null default '',
  status text not null default 'open' check (status in ('open','closed','archived')),
  last_message_at timestamptz not null default now(),
  last_snippet text,
  last_direction text check (last_direction in ('inbound','outbound')),
  unread_count integer not null default 0,
  assigned_to uuid references public.usuarios(id) on delete set null,
  workspace_id text not null default 'main',
  created_at timestamptz not null default now()
);
create index if not exists email_threads_last_idx on public.email_threads (last_message_at desc);
create index if not exists email_threads_contact_idx on public.email_threads (lower(contact_email), subject_key);
create index if not exists email_threads_lead_idx on public.email_threads (lead_id);

create table if not exists public.email_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.email_threads(id) on delete cascade,
  direction text not null check (direction in ('inbound','outbound')),
  resend_email_id text,
  message_id text,
  in_reply_to text,
  refs text,
  from_email text not null,
  from_name text,
  to_emails text[] not null default '{}',
  cc_emails text[] not null default '{}',
  subject text not null default '',
  text_body text,
  html_body text,
  status text not null default 'received' check (status in ('received','sending','sent','delivered','bounced','complained','failed')),
  error text,
  sent_by uuid references public.usuarios(id) on delete set null,
  sent_by_name text,
  attachments jsonb not null default '[]',
  workspace_id text not null default 'main',
  created_at timestamptz not null default now()
);
-- idempotencia: o mesmo e-mail da Resend nunca entra duas vezes (webhook pode ser reenviado)
create unique index if not exists email_messages_resend_uq on public.email_messages (resend_email_id) where resend_email_id is not null;
create index if not exists email_messages_msgid_idx on public.email_messages (message_id);
create index if not exists email_messages_thread_idx on public.email_messages (thread_id, created_at);

alter table public.email_threads enable row level security;
alter table public.email_messages enable row level security;
drop policy if exists crm_read on public.email_threads;
drop policy if exists crm_read on public.email_messages;
create policy crm_read on public.email_threads for select to authenticated using (public.is_crm_user());
create policy crm_read on public.email_messages for select to authenticated using (public.is_crm_user());
revoke all on public.email_threads, public.email_messages from anon, authenticated;
grant select on public.email_threads, public.email_messages to authenticated;

do $$ begin alter publication supabase_realtime add table public.email_threads; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.email_messages; exception when duplicate_object then null; end $$;

-- anexos recebidos: bucket PRIVADO (sem politicas: so o servidor acessa, via URL assinada de curta duracao)
insert into storage.buckets (id, name, public, file_size_limit) values ('email-anexos', 'email-anexos', false, 26214400) on conflict (id) do nothing;
notify pgrst, 'reload schema';
