import { Resend } from "resend"

/**
 * Configuração do e-mail (Resend). Tudo por variável de ambiente; sem valor padrão de marca ou domínio.
 *  RESEND_API_KEY        chave da API (enviar e buscar e-mails recebidos)
 *  RESEND_WEBHOOK_SECRET segredo do webhook (assinatura Svix; whsec_...)
 *  EMAIL_DOMAIN          domínio verificado na Resend com envio e recebimento (ex.: mail.seudominio.com.br)
 *  EMAIL_REPLY_LOCAL     parte local do endereço (padrão "contato")
 *  EMAIL_FROM_NAME       nome exibido no remetente
 *  EMAIL_FROM            remetente completo (opcional; padrão: "Nome <local@dominio>")
 */
let cliente: Resend | null = null

export function getResend(): Resend {
  const chave = process.env.RESEND_API_KEY
  if (!chave) throw new Error("RESEND_API_KEY não configurada.")
  return (cliente ??= new Resend(chave))
}

export type ConfigEmail = { dominio: string; local: string; nome: string; from: string; fromEmail: string }

export function configEmail(env: Record<string, string | undefined> = process.env): ConfigEmail {
  const dominio = (env.EMAIL_DOMAIN || "").trim().toLowerCase()
  const local = (env.EMAIL_REPLY_LOCAL || "contato").trim().toLowerCase()
  const nome = (env.EMAIL_FROM_NAME || "").trim()
  const padrao = dominio ? (nome ? `${nome} <${local}@${dominio}>` : `${local}@${dominio}`) : ""
  const from = (env.EMAIL_FROM || padrao).trim()
  const m = from.match(/<([^<>\s]+@[^<>\s]+)>/)
  return { dominio, local, nome, from, fromEmail: (m ? m[1] : from).toLowerCase() }
}

/** Reply-To com o token da conversa: a resposta do cliente volta para a mesma conversa. */
export function replyToDaConversa(cfg: ConfigEmail, token: string): string | undefined {
  return cfg.dominio ? `${cfg.local}+${token}@${cfg.dominio}` : undefined
}
