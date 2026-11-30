import { type ConfigEmail, replyToDaConversa } from "./resend"
import { assuntoResposta, emailValido, escaparHtml, extrairEmail, idsDaCadeia, montarReferences, normalizarAssunto, textoParaHtml, trecho } from "./texto"
import { leadPorEmail, type Db } from "./receber"

type ResendEnvio = {
  emails: { send: (p: Record<string, unknown>, o?: { idempotencyKey?: string }) => Promise<{ data: { id: string } | null; error: { message: string } | null }> }
}

export type EntradaEnvio = {
  threadId?: string
  leadId?: string | null
  para?: string
  cc?: string[]
  assunto?: string
  texto: string
  autor: { id: string; nome: string }
}
export type ResultadoEnvio = { ok: true; threadId: string; mensagemId: string; resendId: string } | { ok: false; status: number; erro: string }

const ERRO = (status: number, erro: string): ResultadoEnvio => ({ ok: false, status, erro })

/** Envia um e-mail pela Resend e registra na conversa. Em resposta, mantém a cadeia (In-Reply-To/References) e o Reply-To com token. */
export async function enviarEmail(db: Db, resend: ResendEnvio, cfg: ConfigEmail, entrada: EntradaEnvio): Promise<ResultadoEnvio> {
  const texto = String(entrada.texto ?? "").trim()
  if (!texto) return ERRO(400, "Escreva a mensagem.")
  if (texto.length > 20_000) return ERRO(400, "Mensagem longa demais (máximo 20.000 caracteres).")
  if (!cfg.from || !cfg.dominio) return ERRO(503, "E-mail não configurado: defina EMAIL_DOMAIN (e, se quiser, EMAIL_FROM) no servidor.")

  type Conversa = { id: string; token: string; subject: string; contact_email: string }
  let existente: Conversa | null = null
  if (entrada.threadId) {
    const { data } = await db.from("email_threads").select("id, token, subject, contact_email").eq("id", entrada.threadId).maybeSingle()
    if (!data) return ERRO(404, "Conversa não encontrada.")
    existente = data as Conversa
  }

  const para = extrairEmail(entrada.para || existente?.contact_email || "")
  if (!emailValido(para)) return ERRO(400, "Informe um e-mail de destino válido.")
  const cc = (entrada.cc ?? []).map(extrairEmail).filter(Boolean)
  if (cc.some((c) => !emailValido(c)) || cc.length > 10) return ERRO(400, "E-mail em cópia inválido.")

  const assunto = (entrada.assunto?.trim() || (existente ? assuntoResposta(existente.subject) : "")).slice(0, 500)
  if (!assunto) return ERRO(400, "Informe o assunto.")

  let conversa: Conversa
  if (existente) {
    conversa = existente
  } else {
    const lead = entrada.leadId ?? (await leadPorEmail(db, para))
    const { data, error } = await db
      .from("email_threads")
      .insert({ contact_email: para, subject: assunto, subject_key: normalizarAssunto(assunto), lead_id: lead })
      .select("id, token, subject, contact_email").single()
    if (error || !data) return ERRO(500, `Não foi possível criar a conversa: ${error?.message ?? "erro"}`)
    conversa = data as Conversa
  }

  // Cadeia de resposta: aponta para o último e-mail recebido da conversa.
  const headers: Record<string, string> = {}
  let inReplyTo: string | null = null
  let refs: string | null = null
  const { data: ultimos } = await db
    .from("email_messages").select("message_id, refs").eq("thread_id", conversa.id).not("message_id", "is", null)
    .order("created_at", { ascending: false }).limit(1)
  const ultimo = ultimos?.[0]
  if (ultimo?.message_id) {
    inReplyTo = ultimo.message_id
    refs = montarReferences(idsDaCadeia(ultimo.refs), ultimo.message_id)
    headers["In-Reply-To"] = `<${ultimo.message_id}>`
    headers["References"] = refs
  }

  const assinaturaTxt = `\n\n--\n${entrada.autor.nome}${cfg.nome ? `\n${cfg.nome}` : ""}`
  const assinaturaHtml = `<div style="margin-top:16px;color:#555;font-family:Arial,Helvetica,sans-serif;font-size:13px">— ${escaparHtml(entrada.autor.nome)}${cfg.nome ? `<br>${escaparHtml(cfg.nome)}` : ""}</div>`
  const html = textoParaHtml(texto) + assinaturaHtml

  const mensagemId = crypto.randomUUID()
  const { error: errIns } = await db.from("email_messages").insert({
    id: mensagemId, thread_id: conversa.id, direction: "outbound", from_email: cfg.fromEmail, from_name: cfg.nome || null,
    to_emails: [para], cc_emails: cc, subject: assunto, text_body: texto, html_body: html, status: "sending",
    sent_by: entrada.autor.id, sent_by_name: entrada.autor.nome, in_reply_to: inReplyTo, refs,
  })
  if (errIns) return ERRO(500, `Não foi possível registrar o e-mail: ${errIns.message}`)

  const { data: enviado, error: errEnvio } = await resend.emails.send(
    {
      from: cfg.from, to: [para], ...(cc.length ? { cc } : {}), subject: assunto, html, text: texto + assinaturaTxt,
      replyTo: replyToDaConversa(cfg, conversa.token), ...(Object.keys(headers).length ? { headers } : {}),
      tags: [{ name: "thread", value: conversa.token }],
    },
    { idempotencyKey: `crm-email-${mensagemId}` },
  )
  if (errEnvio || !enviado) {
    await db.from("email_messages").update({ status: "failed", error: errEnvio?.message ?? "Falha desconhecida no envio." }).eq("id", mensagemId)
    return ERRO(502, `A Resend recusou o envio: ${errEnvio?.message ?? "erro desconhecido"}`)
  }

  await db.from("email_messages").update({ resend_email_id: enviado.id, status: "sent" }).eq("id", mensagemId)
  await db.from("email_threads").update({
    last_message_at: new Date().toISOString(), last_snippet: trecho(texto), last_direction: "outbound", unread_count: 0, status: "open",
  }).eq("id", conversa.id)
  return { ok: true, threadId: conversa.id, mensagemId, resendId: enviado.id }
}
