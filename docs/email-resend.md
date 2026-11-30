# E-mail pela Resend (enviar e receber)

O CRM envia e recebe e-mails pela [Resend](https://resend.com). Tela: **E-mail** no menu. Código: `lib/email/*`, `app/api/email/*`, `app/(app)/email`.

## Como funciona
- **Envio:** `POST /api/email/send` (sessão do CRM). O remetente é `EMAIL_FROM` (ou `contato@EMAIL_DOMAIN`). O `Reply-To` leva um token da conversa (`contato+<token>@dominio`), então a resposta do cliente volta para a mesma conversa, mesmo que o programa de e-mail dele troque o assunto ou apague os cabeçalhos.
- **Recebimento:** a Resend chama `POST /api/email/webhook` (assinatura Svix verificada) no evento `email.received`. O CRM busca o conteúdo pela API e grava na conversa. É idempotente: o mesmo e-mail nunca entra duas vezes.
- **Conversa:** resolvida nesta ordem: (1) token no endereço de destino, (2) cabeçalhos `In-Reply-To`/`References`, (3) mesmo contato + mesmo assunto nos últimos 60 dias, senão nasce uma conversa nova.
- **Lead:** se o e-mail do remetente já é de um lead, a conversa é vinculada. Remetente desconhecido **não** vira lead sozinho (evita spam no funil): use "Criar lead".
- **Status do envio:** `email.delivered`, `email.bounced`, `email.complained` e `email.failed` atualizam o status mostrado na conversa.
- **Anexos recebidos:** ficam no bucket **privado** `email-anexos` (até 10 MB cada) e são baixados por link assinado de 60 s.
- **HTML de terceiros:** o texto é mostrado por padrão; "Ver original" abre em iframe sem scripts e com CSP restrita.

## Configuração (uma vez)
1. **Domínio na Resend.** Em *Domains*, o domínio precisa estar **verificado** com *Sending* e *Receiving* ligados (registros DKIM, SPF e o MX de recebimento da Resend, em "DNS only" na Cloudflare). Atenção: o MX de recebimento do domínio passa a ser o da Resend (`receive-...rmta.net`), então **todo e-mail enviado para esse domínio chega ao CRM**; se o domínio tiver outra caixa de e-mail em uso, prefira um subdomínio (ex.: `mail.seudominio.com.br`).
2. **Webhook.** Em *Webhooks* → *Add Endpoint*: URL `https://SEU-CRM/api/email/webhook`; eventos `email.received`, `email.delivered`, `email.bounced`, `email.complained`, `email.failed`. Copie o *Signing Secret* (`whsec_...`).
3. **Variáveis na Vercel (projeto do CRM):**

| Variável | Valor |
|---|---|
| `RESEND_API_KEY` | chave da API da Resend (permissão de envio e leitura) |
| `RESEND_WEBHOOK_SECRET` | `whsec_...` do passo 2 |
| `EMAIL_DOMAIN` | o domínio verificado na Resend (ex.: `guilhermegarciadsg.com.br`) |
| `EMAIL_FROM_NAME` | nome exibido (ex.: `GA Gestão de Tráfego`) |
| `EMAIL_REPLY_LOCAL` | parte local do endereço (padrão `contato`) |
| `EMAIL_FROM` | opcional; sobrescreve o remetente completo |

   Depois de salvar as variáveis, faça um **Redeploy**.
4. **Teste.** Envie um e-mail do CRM para uma caixa sua; responda por lá e confira se a resposta aparece na mesma conversa. Depois escreva de fora para `contato@EMAIL_DOMAIN`.

## Problemas comuns
| Sintoma | Causa provável |
|---|---|
| "E-mail não configurado" ao enviar | falta `EMAIL_DOMAIN` (ou `EMAIL_FROM`) |
| "A Resend recusou o envio" | domínio ainda não verificado, ou chave sem permissão de envio |
| E-mails de fora não chegam | MX de recebimento do subdomínio ausente ou em proxy; Receiving desligado no domínio |
| Webhook responde 401 | `RESEND_WEBHOOK_SECRET` diferente do *Signing Secret* do endpoint |
| Webhook responde 503 | `RESEND_WEBHOOK_SECRET` não definido |
| Resposta do cliente cria conversa nova | o cliente respondeu para outro endereço (sem o token); entra por contato + assunto |

## Banco
Migration `supabase/migrations/20261130120000_email_resend.sql`: `email_threads`, `email_messages` (RLS: leitura só com o JWT do CRM; escrita só pelo servidor) e o bucket privado `email-anexos`.
